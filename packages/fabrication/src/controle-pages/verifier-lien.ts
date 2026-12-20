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
}
export interface ResultatLien {
  etat: EtatControle;
  statut: number | null;
  adresseFinale: string | null;
  detail: string;
}

const REDIRECTIONS_MAX = 5;

function adresseAutorisee(u: URL, hotes: readonly string[]): boolean {
  return u.protocol === "https:" && hotes.includes(u.hostname.toLowerCase());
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
      continue;
    }
    const s = rep.status;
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
    if (s === 405 && methode === "HEAD") {
      methode = "GET";
      continue;
    }
    if (s === 429 || s >= 500) {
      tentatives++;
      derniereRaison = `statut ${s}`;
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
