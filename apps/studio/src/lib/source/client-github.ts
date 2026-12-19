/**
 * LE CLIENT GITHUB (règles 14, 15, 20, 28). Le seul module qui parle au réseau.
 *
 * Il ne laisse sortir QUE des codes fermés : aucun en-tête, corps, `cause` ni `message`
 * d'erreur brut n'en sort (règle 14). Base, propriétaire et dépôt sont des constantes ;
 * l'URL signée d'une pièce de Release n'est jamais rendue à l'appelant.
 */
import { createHash } from "node:crypto";
import {
  BASE_API,
  ATTENTE_MAX_MS,
  BUDGET_HEURE,
  DELAI_MS,
  DEPOT,
  HOTES_PIECES,
  INACTIVITE_MS,
  PROPRIETAIRE,
  RESERVE_APPELS,
  SEUIL_RESTANT,
  VERSION_API,
} from "./constantes";
import type { Jeton } from "./jeton";
import { MESSAGES, type CodeErreur } from "./types";

export interface Reponse {
  status: number;
  etag: string | null;
  octets: Uint8Array;
  expiration: string | null;
  digest: string | null;
  /** Chemin (sous le dépôt) de la page suivante d'une liste, si GitHub en annonce une. */
  suivant: string | null;
}

export type Echec = { code: CodeErreur; message: string; reessayerLe?: string };
export type Appel = { ok: true; reponse: Reponse } | ({ ok: false } & Echec);

export interface OptionsAppel {
  /** Chemin sous `/repos/<proprio>/<dépôt>` — déjà encodé segment par segment. */
  chemin: string;
  accept?: string;
  max: number;
  etag?: string | null;
  /** Les écritures (déclenchement du workflow) ne subissent pas l'arrêt « quota restant ». */
  ecriture?: boolean;
  /** Marge réservée à « arrêter » : passe l'arrêt « quota restant » et dépasse un peu le budget. */
  reserve?: boolean;
  corps?: string;
  /** Statuts acceptés en plus de 200 et 304. */
  aussi?: number[];
}

export interface ClientDeps {
  fetch: typeof fetch;
  maintenant(): number;
  lireJeton(): Promise<Jeton | null>;
  oublierJeton?: () => void;
  /** Délais (tests) : en-têtes, puis inactivité du corps. */
  delais?: { entetes: number; inactivite: number };
}

const echec = (code: CodeErreur, reessayerLe?: string, message?: string): Appel => ({
  ok: false,
  code,
  message: message ?? MESSAGES[code],
  ...(reessayerLe === undefined ? {} : { reessayerLe }),
});

/** `Link: <url>; rel="next"` → chemin sous le dépôt ; tout autre hôte ou dépôt est ignoré. */
export function suivantDe(link: string | null): string | null {
  if (link === null || link.length > 2000) return null;
  const prefixe = `${BASE_API}/repos/${PROPRIETAIRE}/${DEPOT}`;
  for (const part of link.split(",")) {
    const m = /^\s*<([^>]+)>\s*;\s*rel="?next"?\s*$/.exec(part);
    if (m?.[1] === undefined) continue;
    if (m[1].startsWith(`${prefixe}/`)) return m[1].slice(prefixe.length);
  }
  return null;
}

export function creerClient(d: ClientDeps) {
  /** Après un 401 : plus aucun appel avant un nouveau test de connexion. */
  let refuse = false;
  let pasAvant = 0;
  let restant: number | null = null;
  let razQuota = 0;
  let appelsHeure: number[] = [];
  const enVol = new Map<string, Promise<Appel>>();

  const delaiEntetes = d.delais?.entetes ?? DELAI_MS;
  const delaiInactif = d.delais?.inactivite ?? INACTIVITE_MS;
  /** Un seul téléchargement de pièce à la fois (point 16). */
  let filePieces: Promise<unknown> = Promise.resolve();

  function limite(ecriture: boolean, reserve = false): Appel | null {
    const t = d.maintenant();
    if (refuse) return echec("jeton_refuse");
    if (t < pasAvant) return echec("limite_atteinte", new Date(pasAvant).toISOString());
    if (!ecriture && !reserve && restant !== null && restant < SEUIL_RESTANT && t < razQuota) {
      return echec("limite_atteinte", new Date(razQuota).toISOString());
    }
    appelsHeure = appelsHeure.filter((x) => t - x < 3_600_000);
    if (appelsHeure.length >= BUDGET_HEURE + (reserve ? RESERVE_APPELS : 0)) {
      return echec("limite_atteinte", new Date((appelsHeure[0] ?? t) + 3_600_000).toISOString());
    }
    return null;
  }

  function noterLimites(h: Headers): void {
    const r = h.get("x-ratelimit-remaining");
    if (r !== null && /^\d{1,9}$/.test(r)) restant = Number(r);
    const z = h.get("x-ratelimit-reset");
    // Une date de remise à zéro lointaine ou absurde n'est jamais crue.
    if (z !== null && /^\d{1,12}$/.test(z)) {
      const ms = Number(z) * 1000;
      if (ms <= d.maintenant() + ATTENTE_MAX_MS) razQuota = ms;
    }
  }

  /** Lit le corps ; sans nouvel octet pendant `delaiInactif`, on coupe (erreur → hors ligne). */
  async function lireCorps(
    rep: Response,
    max: number,
    coupe?: AbortController,
  ): Promise<Uint8Array | null> {
    const annonce = rep.headers.get("content-length");
    if (annonce !== null && /^\d+$/.test(annonce) && Number(annonce) > max) {
      await rep.body?.cancel().catch(() => undefined);
      return null;
    }
    if (rep.body === null) return new Uint8Array(0);
    const lecteur = rep.body.getReader();
    const morceaux: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const minuterie = setTimeout(() => coupe?.abort(), delaiInactif);
      let lu: ReadableStreamReadResult<Uint8Array>;
      try {
        lu = await lecteur.read();
      } finally {
        clearTimeout(minuterie);
      }
      const { done, value } = lu;
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await lecteur.cancel().catch(() => undefined);
        return null;
      }
      morceaux.push(value);
    }
    const sortie = new Uint8Array(total);
    let o = 0;
    for (const m of morceaux) {
      sortie.set(m, o);
      o += m.byteLength;
    }
    return sortie;
  }

  /** Convertit un statut d'erreur en code fermé (règles 14 et 28). */
  function classer(rep: Response): Appel {
    const s = rep.status;
    noterLimites(rep.headers);
    if (s === 401) {
      refuse = true;
      d.oublierJeton?.();
      return echec("jeton_refuse");
    }
    if (s === 403 || s === 429) {
      const apres = rep.headers.get("retry-after");
      const vide = rep.headers.get("x-ratelimit-remaining") === "0";
      if (apres !== null || vide || s === 429) {
        let jusqua = d.maintenant() + 60_000;
        if (apres !== null && /^\d{1,12}$/.test(apres)) {
          jusqua = d.maintenant() + Math.min(Number(apres) * 1000, ATTENTE_MAX_MS);
        } else if (vide && razQuota > d.maintenant()) jusqua = razQuota;
        pasAvant = Math.max(pasAvant, jusqua);
        return echec("limite_atteinte", new Date(jusqua).toISOString());
      }
      return echec("droit_manquant");
    }
    if (s === 404) return echec("introuvable");
    if (s >= 500) return echec("hors_ligne");
    return echec("reponse_invalide");
  }

  async function executer(o: OptionsAppel): Promise<Appel> {
    const bloque = limite(o.ecriture === true, o.reserve === true);
    if (bloque !== null) return bloque;
    const jeton = await d.lireJeton();
    if (jeton === null) return echec("jeton_absent");
    const entetes: Record<string, string> = {
      Accept: o.accept ?? "application/vnd.github+json",
      Authorization: `Bearer ${jeton.reveler()}`,
      "X-GitHub-Api-Version": VERSION_API,
      "User-Agent": "BookForge-Console",
    };
    if (o.etag) entetes["If-None-Match"] = o.etag;
    if (o.corps !== undefined) entetes["Content-Type"] = "application/json";
    appelsHeure.push(d.maintenant());
    let rep: Response;
    const coupe = new AbortController();
    const minuterie = setTimeout(() => coupe.abort(), delaiEntetes);
    try {
      rep = await d.fetch(`${BASE_API}/repos/${PROPRIETAIRE}/${DEPOT}${o.chemin}`, {
        method: o.corps === undefined ? "GET" : "POST",
        headers: entetes,
        body: o.corps,
        cache: "no-store",
        redirect: "manual",
        signal: coupe.signal,
      });
    } catch {
      return echec("hors_ligne");
    } finally {
      clearTimeout(minuterie);
    }
    noterLimites(rep.headers);
    const ok = rep.status === 200 || rep.status === 304 || (o.aussi ?? []).includes(rep.status);
    if (!ok) {
      await rep.body?.cancel().catch(() => undefined);
      return classer(rep);
    }
    let octets: Uint8Array | null;
    try {
      octets = rep.status === 304 ? new Uint8Array(0) : await lireCorps(rep, o.max, coupe);
    } catch {
      return echec("hors_ligne");
    }
    if (octets === null) return echec("trop_gros");
    return {
      ok: true,
      reponse: {
        status: rep.status,
        etag: rep.headers.get("etag"),
        octets,
        expiration: rep.headers.get("github-authentication-token-expiration"),
        digest: null,
        suivant: suivantDe(rep.headers.get("link")),
      },
    };
  }

  async function telecharger(id: number, digestAttendu: string, max: number): Promise<Appel> {
    const bloque = limite(false);
    if (bloque !== null) return bloque;
    const jeton = await d.lireJeton();
    if (jeton === null) return echec("jeton_absent");
    appelsHeure.push(d.maintenant());
    let octets: Uint8Array | null;
    try {
      const entetes = async (url: string, h: Record<string, string>) => {
        const coupe = new AbortController();
        const minuterie = setTimeout(() => coupe.abort(), delaiEntetes);
        try {
          const rep = await d.fetch(url, {
            headers: h,
            cache: "no-store",
            redirect: "manual",
            signal: coupe.signal,
          });
          return { rep, coupe };
        } finally {
          clearTimeout(minuterie);
        }
      };
      const un = await entetes(`${BASE_API}/repos/${PROPRIETAIRE}/${DEPOT}/releases/assets/${id}`, {
        Accept: "application/octet-stream",
        Authorization: `Bearer ${jeton.reveler()}`,
        "X-GitHub-Api-Version": VERSION_API,
        "User-Agent": "BookForge-Console",
      });
      const premiere = un.rep;
      noterLimites(premiere.headers);
      let finale = un;
      if (premiere.status === 302) {
        const lieu = premiere.headers.get("location");
        await premiere.body?.cancel().catch(() => undefined);
        let url: URL;
        try {
          url = new URL(lieu ?? "");
        } catch {
          return echec("reponse_invalide");
        }
        if (url.protocol !== "https:" || !HOTES_PIECES.includes(url.hostname) || url.port !== "") {
          return echec("reponse_invalide");
        }
        // Second appel : AUCUN en-tête d'autorisation vers l'hôte de stockage.
        finale = await entetes(url.toString(), { "User-Agent": "BookForge-Console" });
      } else if (premiere.status !== 200) {
        return classer(premiere);
      }
      if (finale.rep.status !== 200) {
        await finale.rep.body?.cancel().catch(() => undefined);
        return finale === un ? classer(finale.rep) : echec("reponse_invalide");
      }
      octets = await lireCorps(finale.rep, max, finale.coupe);
    } catch {
      return echec("hors_ligne");
    }
    if (octets === null) return echec("trop_gros");
    const calcule = `sha256:${createHash("sha256").update(octets).digest("hex")}`;
    if (calcule !== digestAttendu) return echec("reponse_invalide");
    return {
      ok: true,
      reponse: {
        status: 200,
        etag: null,
        octets,
        expiration: null,
        digest: calcule,
        suivant: null,
      },
    };
  }

  return {
    /** Lecture ; deux lectures identiques simultanées n'en font qu'une (règle 28). */
    lire(o: OptionsAppel): Promise<Appel> {
      const cle = `${o.chemin}|${o.accept ?? ""}|${o.etag ?? ""}`;
      const deja = enVol.get(cle);
      if (deja !== undefined) return deja;
      const p = executer(o).finally(() => enVol.delete(cle));
      enVol.set(cle, p);
      return p;
    },
    envoyerEcriture: (o: OptionsAppel): Promise<Appel> => executer({ ...o, ecriture: true }),

    /**
     * Télécharge une pièce de Release (règle 20) : `GET /releases/assets/<id>` → 200 ou 302 ;
     * une seule redirection, en https, vers un hôte autorisé, SANS `Authorization` ; le
     * `digest` fourni par GitHub est contrôlé. L'URL signée ne sort jamais d'ici.
     */
    piece(id: number, digestAttendu: string | null, max: number): Promise<Appel> {
      if (!Number.isSafeInteger(id) || id <= 0) return Promise.resolve(echec("reponse_invalide"));
      if (digestAttendu === null) {
        return Promise.resolve(
          echec(
            "reponse_invalide",
            undefined,
            "GitHub ne donne pas l'empreinte de cette pièce : elle n'est pas ouverte par précaution.",
          ),
        );
      }
      if (!/^sha256:[0-9a-f]{64}$/.test(digestAttendu)) {
        return Promise.resolve(echec("reponse_invalide"));
      }
      // Un seul téléchargement à la fois : les suivants attendent la fin du précédent.
      const tour = filePieces.then(() => telecharger(id, digestAttendu, max));
      filePieces = tour.catch(() => undefined);
      return tour.catch(() => echec("hors_ligne"));
    },

    /** Nouveau test de connexion : lève le blocage posé par un 401. */
    reinitialiserRefus(): void {
      refuse = false;
    },
    get refuse(): boolean {
      return refuse;
    },
  };
}

export type ClientGithub = ReturnType<typeof creerClient>;
