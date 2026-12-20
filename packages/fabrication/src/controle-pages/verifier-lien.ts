/**
 * Vérifie qu'une adresse répond (tâche 6.4-A). Le réseau est injecté (`requete`).
 * HTTPS et hôtes permis seulement, à chaque redirection (suivie à la main, cinq au plus).
 * `non_fait` (panne, délai, 429, 5xx) bloque la livraison d'un vrai livre mais se relance
 * sans rien refabriquer.
 */

import type { EtatControle } from "./juger-pages.js";

export interface OptionsLien {
  requete: typeof fetch;
  hotesPermis: readonly string[];
  delaiMs: number;
  essais: number;
  /** Attente entre deux essais (injectable dans les tests). Défaut : `setTimeout`. */
  pause?: (ms: number) => Promise<void>;
}
export interface ResultatLien {
  etat: EtatControle;
  statut: number | null;
  adresseFinale: string | null;
  detail: string;
}

const REDIRECTIONS_MAX = 5;
const ATTENTE_MAX_MS = 10_000;
const ATTENTE_BASE_MS = 250;
/** Statuts pour lesquels HEAD est refusé alors que GET peut passer. */
const HEAD_REFUSE = new Set([403, 405, 501]);
/** Statuts qui se réessaient (avec les 5xx). */
const REESSAYABLES = new Set([408, 429]);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** HTTPS, hôte listé (comparé en minuscules), sans identifiant, sans port, ni IP ni localhost. */
function adresseAutorisee(u: URL, hotes: readonly string[]): boolean {
  if (u.protocol !== "https:") return false;
  if (u.username !== "" || u.password !== "" || u.port !== "") return false;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost")) return false;
  if (IPV4.test(h) || h.startsWith("[")) return false;
  return hotes.some((p) => p.toLowerCase() === h);
}

/** `Retry-After` (secondes ou date HTTP), plafonné ; `null` si absent ou illisible. */
function attenteDemandee(rep: Response): number | null {
  const v = rep.headers.get("retry-after");
  if (v === null) return null;
  const sec = Number(v);
  let ms: number;
  if (v.trim() !== "" && Number.isFinite(sec)) ms = sec * 1000;
  else {
    const d = Date.parse(v);
    if (Number.isNaN(d)) return null;
    ms = d - Date.now();
  }
  return Math.min(Math.max(ms, 0), ATTENTE_MAX_MS);
}

async function liberer(rep: Response): Promise<void> {
  try {
    await rep.body?.cancel();
  } catch {
    /* corps déjà consommé ou fermé : rien à libérer */
  }
}

async function appeler(url: string, methode: "HEAD" | "GET", o: OptionsLien): Promise<Response> {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), o.delaiMs);
  try {
    return await o.requete(url, { method: methode, redirect: "manual", signal: ctl.signal });
  } finally {
    clearTimeout(minuteur);
  }
}

export async function verifierLien(url: string, o: OptionsLien): Promise<ResultatLien> {
  let courante: URL;
  try {
    courante = new URL(url);
  } catch {
    return { etat: "echoue", statut: null, adresseFinale: null, detail: "adresse illisible" };
  }
  const refus = (u: URL): ResultatLien => ({
    etat: "echoue",
    statut: null,
    adresseFinale: null,
    detail: `adresse refusée (HTTPS et hôtes permis seulement) : ${u.protocol}//${u.hostname}`,
  });
  if (!adresseAutorisee(courante, o.hotesPermis)) return refus(courante);

  let derniereRaison = "aucune réponse";
  let redirections = 0;
  let methode: "HEAD" | "GET" = "HEAD";
  let tentatives = 0;
  const essaisMax = Math.max(1, o.essais);
  const pause = o.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attendre = async (demande: number | null): Promise<void> => {
    if (tentatives >= essaisMax) return;
    await pause(demande ?? Math.min(ATTENTE_BASE_MS * tentatives, ATTENTE_MAX_MS));
  };

  while (tentatives < essaisMax) {
    let rep: Response;
    try {
      rep = await appeler(courante.href, methode, o);
    } catch (e) {
      tentatives++;
      derniereRaison =
        e instanceof Error && e.name !== "AbortError" && e.message !== "abort"
          ? `panne réseau : ${e.message}`
          : "délai dépassé";
      await attendre(null);
      continue;
    }
    const s = rep.status;
    await liberer(rep);
    if (s >= 200 && s < 300) {
      return { etat: "reussi", statut: s, adresseFinale: courante.href, detail: "répond" };
    }
    if (s >= 300 && s < 400) {
      const loc = rep.headers.get("location");
      if (!loc || ++redirections > REDIRECTIONS_MAX) {
        return {
          etat: "echoue",
          statut: s,
          adresseFinale: courante.href,
          detail: "redirection invalide ou trop longue",
        };
      }
      let suivante: URL;
      try {
        suivante = new URL(loc, courante);
      } catch {
        return {
          etat: "echoue",
          statut: s,
          adresseFinale: courante.href,
          detail: "redirection illisible",
        };
      }
      if (!adresseAutorisee(suivante, o.hotesPermis)) {
        return { ...refus(suivante), statut: s };
      }
      courante = suivante;
      continue;
    }
    if (HEAD_REFUSE.has(s) && methode === "HEAD") {
      methode = "GET";
      continue;
    }
    if (REESSAYABLES.has(s) || s >= 500) {
      tentatives++;
      derniereRaison = `statut ${s}`;
      await attendre(attenteDemandee(rep));
      continue;
    }
    return { etat: "echoue", statut: s, adresseFinale: courante.href, detail: `statut ${s}` };
  }
  return {
    etat: "non_fait",
    statut: null,
    adresseFinale: null,
    detail: `non vérifié après ${essaisMax} essais : ${derniereRaison}`,
  };
}
