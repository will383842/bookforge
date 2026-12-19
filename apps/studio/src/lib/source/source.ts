/**
 * LA SOURCE DES LIVRES (3.8b, règles 15 à 20, 28, 29). Dépendances injectées : ce module
 * ne touche ni au réseau, ni au disque, ni à l'horloge autrement que par `Dependances`.
 * Pas de `server-only` ici (testable) : seul `index.ts` le porte.
 */
import { lireEtatJson, type EtatLivre } from "@bookforge/shared";
import { creerCache, sha256 } from "./cache";
import { creerClient, type Appel } from "./client-github";
import { creerCommandes } from "./commandes";
import {
  DEPOT,
  FICHIER_ETAT,
  INTERVALLE_REFS_MS,
  MAX_ETAT,
  MAX_PAGES_REFS,
  MAX_IMAGE,
  MAX_PIECE,
  MAX_TEXTE,
  PAR_PAGE_REFS,
  PREFIXE_BRANCHE,
  PROPRIETAIRE,
} from "./constantes";
import { encoderChemin, livreValide, resoudreCible } from "./chemins";
import {
  MESSAGES,
  type CodeErreur,
  type Dependances,
  type ProblemeLivre,
  type RefContenu,
  type Resultat,
  type SourceLivres,
} from "./types";
import { MESSAGE_TYPE_INCONNU, detecterType, nomNettoye } from "./types-fichier";

interface RefsMeta {
  etag: string | null;
  lueLe: string;
  refs: Array<{ livre: string; sha: string }>;
  /** Nombre de pages lues : l'ETag ne vaut que pour une liste d'une seule page. */
  pages: number;
}

const SHA = /^[0-9a-f]{40}$/;

/** Forme du cache `refs.json` : tout ce qui n'y ressemble pas est ignoré (point 8). */
function refsMetaValide(x: unknown): x is RefsMeta {
  if (typeof x !== "object" || x === null) return false;
  const o = x as Record<string, unknown>;
  if (o.etag !== null && (typeof o.etag !== "string" || o.etag.length > 200)) return false;
  if (typeof o.lueLe !== "string" || !Number.isFinite(Date.parse(o.lueLe))) return false;
  if (!Number.isInteger(o.pages) || (o.pages as number) < 1) return false;
  if (!Array.isArray(o.refs) || o.refs.length > MAX_PAGES_REFS * PAR_PAGE_REFS) return false;
  return o.refs.every((r) => {
    const e = r as { livre?: unknown; sha?: unknown } | null;
    return e !== null && livreValide(e?.livre) && typeof e.sha === "string" && SHA.test(e.sha);
  });
}
const decoder = new TextDecoder("utf-8", { fatal: true });

export function creerSource(d: Dependances & { oublierJeton?: () => void }): SourceLivres {
  const client = creerClient(d);
  const cache = creerCache(d.dossier);
  const iso = () => new Date(d.maintenant()).toISOString();
  const ko = <T>(code: CodeErreur, message?: string, reessayerLe?: string): Resultat<T> => ({
    ok: false,
    code,
    message: message ?? MESSAGES[code],
    ...(reessayerLe === undefined ? {} : { reessayerLe }),
  });

  /** Lectures identiques simultanées regroupées (règle 28), au-delà du client. */
  const enVol = new Map<string, Promise<unknown>>();
  function grouper<T>(cle: string, f: () => Promise<T>): Promise<T> {
    const deja = enVol.get(cle);
    if (deja !== undefined) return deja as Promise<T>;
    const p = f().finally(() => enVol.delete(cle));
    enVol.set(cle, p);
    return p;
  }

  let refsMemoire: { meta: RefsMeta; a: number } | null = null;

  /** GET /git/matching-refs/heads/lecture/ — les SHA de TOUS les livres, page après page (règle 16). */
  function lireRefs(frais = false, reserve = false) {
    return grouper(`refs:${frais}:${reserve}`, () => lireRefsReel(frais, reserve));
  }
  async function lireRefsReel(
    frais: boolean,
    reserve: boolean,
  ): Promise<
    | { ok: true; meta: RefsMeta; depuisCache: boolean; enLigne: boolean; alerte?: CodeErreur }
    | { ok: false; code: CodeErreur; message: string; reessayerLe?: string }
  > {
    if (!frais && refsMemoire !== null && d.maintenant() - refsMemoire.a < INTERVALLE_REFS_MS) {
      return { ok: true, meta: refsMemoire.meta, depuisCache: true, enLigne: false };
    }
    const sur = refsMemoire?.meta ?? (await cache.lireMeta<unknown>("refs"));
    const connu = refsMetaValide(sur) ? sur : null;
    const refs: RefsMeta["refs"] = [];
    let chemin: string | null =
      `/git/matching-refs/heads/${PREFIXE_BRANCHE}?per_page=${PAR_PAGE_REFS}`;
    let etagPage1: string | null = null;
    let pages = 0;
    while (chemin !== null) {
      if (pages >= MAX_PAGES_REFS) {
        return {
          ok: false,
          code: "trop_gros",
          message:
            "Trop de livres sur GitHub : la liste serait incomplète, elle n'est pas affichée.",
        };
      }
      const r: Appel = await client.lire({
        chemin,
        max: MAX_ETAT,
        reserve,
        // L'ETag de la première page ne prouve rien sur les suivantes.
        etag: pages === 0 && connu !== null && connu.pages === 1 ? connu.etag : null,
      });
      if (!r.ok) {
        if (r.code === "introuvable") {
          return {
            ok: false,
            code: "introuvable",
            message: "Dépôt inaccessible : vérifie la clé et le dépôt.",
          };
        }
        if (connu !== null && (r.code === "hors_ligne" || r.code === "limite_atteinte")) {
          return { ok: true, meta: connu, depuisCache: true, enLigne: false, alerte: r.code };
        }
        return r;
      }
      if (r.reponse.status === 304 && connu !== null && pages === 0) {
        const meta = { ...connu, lueLe: iso() };
        refsMemoire = { meta, a: d.maintenant() };
        await cache.ecrireMeta("refs", meta);
        return { ok: true, meta, depuisCache: true, enLigne: true };
      }
      let brut: unknown;
      try {
        brut = JSON.parse(decoder.decode(r.reponse.octets));
      } catch {
        return { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide };
      }
      if (!Array.isArray(brut))
        return { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide };
      for (const e of brut as unknown[]) {
        const o = e as { ref?: unknown; object?: { sha?: unknown } } | null;
        const ref = typeof o?.ref === "string" ? o.ref : "";
        const sha = o?.object?.sha;
        const livre = ref.startsWith(`refs/heads/${PREFIXE_BRANCHE}`)
          ? ref.slice(`refs/heads/${PREFIXE_BRANCHE}`.length)
          : "";
        if (livreValide(livre) && typeof sha === "string" && SHA.test(sha))
          refs.push({ livre, sha });
      }
      if (pages === 0) etagPage1 = r.reponse.etag;
      pages++;
      chemin = r.reponse.suivant;
    }
    const meta: RefsMeta = { etag: etagPage1, lueLe: iso(), refs, pages };
    refsMemoire = { meta, a: d.maintenant() };
    await cache.ecrireMeta("refs", meta);
    return { ok: true, meta, depuisCache: false, enLigne: true };
  }

  /** Lit et valide l'état d'un livre AU SHA donné (règle 17). */
  function etatAuSha(livre: string, sha: string, reserve = false) {
    return grouper(`etat:${livre}:${sha}:${reserve}`, () => etatAuShaReel(livre, sha, reserve));
  }
  async function etatAuShaReel(
    livre: string,
    sha: string,
    reserve: boolean,
  ): Promise<
    | { ok: true; etat: EtatLivre; depuisCache: boolean; alerte?: CodeErreur }
    | { ok: false; code: CodeErreur; message: string; reessayerLe?: string }
  > {
    const enCache = await cache.lire(livre, sha, FICHIER_ETAT);
    if (enCache !== null) {
      const l = analyserEtat(enCache, livre);
      if (l.ok) return { ok: true, etat: l.etat, depuisCache: true };
    }
    const r = await client.lire({
      chemin: `/contents/${FICHIER_ETAT}?ref=${sha}`,
      accept: "application/vnd.github.raw+json",
      max: MAX_ETAT,
      reserve,
    });
    if (!r.ok) {
      if (r.code === "introuvable")
        return { ok: false, code: "introuvable", message: "Livre absent du dépôt." };
      return r;
    }
    const l = analyserEtat(r.reponse.octets, livre);
    if (!l.ok) return l;
    await cache.ecrire(livre, sha, FICHIER_ETAT, r.reponse.octets);
    return { ok: true, etat: l.etat, depuisCache: false };
  }

  function analyserEtat(
    octets: Uint8Array,
    livre: string,
  ): { ok: true; etat: EtatLivre } | { ok: false; code: CodeErreur; message: string } {
    let texte: string;
    try {
      texte = decoder.decode(octets);
    } catch {
      return { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide };
    }
    const l = lireEtatJson(texte);
    if (l.statut === "version_inconnue") {
      return { ok: false, code: "version_inconnue", message: MESSAGES.version_inconnue };
    }
    if (l.statut !== "valide")
      return { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide };
    // L'identifiant doit égaler le nom de branche : sinon un livre en usurperait un autre.
    if (l.etat.id !== livre)
      return { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide };
    return { ok: true, etat: l.etat };
  }

  async function lireLivreInterne(livre: string, frais = false, reserve = false) {
    if (!livreValide(livre))
      return {
        ok: false as const,
        code: "introuvable" as const,
        message: "Livre absent du dépôt.",
      };
    const refs = await lireRefs(frais, reserve);
    if (!refs.ok) return refs;
    const ref = refs.meta.refs.find((x) => x.livre === livre);
    if (ref === undefined)
      return {
        ok: false as const,
        code: "introuvable" as const,
        message: "Livre absent du dépôt.",
      };
    const e = await etatAuSha(livre, ref.sha, reserve);
    if (!e.ok) return e;
    return {
      ok: true as const,
      etat: e.etat,
      sha: ref.sha,
      lueLe: refs.meta.lueLe,
      depuisCache: refs.depuisCache && e.depuisCache,
      enLigne: refs.enLigne,
      alerte: refs.alerte,
    };
  }

  async function lireContenu(livre: string, sha: string, segments: string[], max: number) {
    const chemin = segments.join("/");
    const enCache = await cache.lire(livre, sha, chemin);
    if (enCache !== null) return { ok: true as const, octets: enCache, depuisCache: true };
    const r = await client.lire({
      chemin: `/contents/${encoderChemin(segments)}?ref=${sha}`,
      accept: "application/vnd.github.raw+json",
      max,
    });
    if (!r.ok) return r;
    return { ok: true as const, octets: r.reponse.octets, depuisCache: false, aEcrire: chemin };
  }

  let dernierTest: number | null = null;
  let enVolTest: Promise<Resultat<{ expireLe: string | null }>> | null = null;
  async function testerReel(): Promise<Resultat<{ expireLe: string | null }>> {
    // La clé gardée en mémoire est oubliée d'abord : on teste vraiment la nouvelle.
    d.oublierJeton?.();
    client.reinitialiserRefus();
    const r = await client.lire({ chemin: "", max: MAX_ETAT });
    if (!r.ok) return ko(r.code, r.message, r.reessayerLe);
    let depot: { private?: unknown; full_name?: unknown } | null;
    try {
      depot = JSON.parse(decoder.decode(r.reponse.octets)) as typeof depot;
    } catch {
      return ko("reponse_invalide");
    }
    if (typeof depot !== "object" || depot === null) return ko("reponse_invalide");
    if (depot.private !== true || depot.full_name !== `${PROPRIETAIRE}/${DEPOT}`)
      return ko("depot_public");
    let expireLe: string | null = null;
    if (r.reponse.expiration !== null) {
      const t = Date.parse(r.reponse.expiration);
      if (Number.isFinite(t)) expireLe = new Date(t).toISOString();
    }
    return { ok: true, valeur: { expireLe }, lueLe: iso(), depuisCache: false };
  }

  const source: SourceLivres = {
    async listerLivres() {
      const refs = await lireRefs();
      if (!refs.ok) return ko(refs.code, refs.message, refs.reessayerLe);
      const etats: EtatLivre[] = [];
      let toutCache = refs.depuisCache;
      let alerte = refs.alerte;
      const problemes: ProblemeLivre[] = [];
      for (const ref of refs.meta.refs) {
        const e = await etatAuSha(ref.livre, ref.sha);
        if (e.ok) {
          etats.push(e.etat);
          toutCache = toutCache && e.depuisCache;
        } else {
          if (e.code === "hors_ligne" || e.code === "limite_atteinte") alerte = e.code;
          // Un livre illisible ne masque pas les autres, mais il est TOUJOURS signalé.
          problemes.push({ livre: ref.livre, code: e.code, message: e.message });
        }
      }
      return {
        ok: true,
        valeur: etats,
        lueLe: refs.meta.lueLe,
        depuisCache: toutCache,
        ...(alerte ? { alerte } : {}),
        ...(problemes.length > 0 ? { problemes } : {}),
      };
    },

    async lireLivre(livre) {
      const l = await lireLivreInterne(livre);
      if (!l.ok) return ko(l.code, l.message, "reessayerLe" in l ? l.reessayerLe : undefined);
      return {
        ok: true,
        valeur: l.etat,
        lueLe: l.lueLe,
        depuisCache: l.depuisCache,
        ...(l.alerte ? { alerte: l.alerte } : {}),
      };
    },

    async lireTexte(livre, ref: RefContenu) {
      const l = await lireLivreInterne(livre);
      if (!l.ok) return ko(l.code, l.message);
      const cible = resoudreCible(l.etat, ref);
      if (cible === null || cible.release) return ko("introuvable");
      const c = await lireContenu(livre, l.sha, cible.segments, MAX_TEXTE);
      if (!c.ok) return ko(c.code, c.message);
      // L'empreinte de l'état et celle du contenu doivent concorder (règle 19).
      if (cible.empreinte !== null && sha256(c.octets) !== cible.empreinte) {
        return ko("reponse_invalide", "Texte en cours de mise à jour : réessaie dans un instant.");
      }
      let texte: string;
      try {
        texte = decoder.decode(c.octets);
      } catch {
        return ko("reponse_invalide");
      }
      if ("aEcrire" in c && c.aEcrire !== undefined)
        await cache.ecrire(livre, l.sha, c.aEcrire, c.octets);
      return {
        ok: true,
        valeur: { texte, empreinte: sha256(c.octets) },
        lueLe: l.lueLe,
        depuisCache: l.depuisCache && c.depuisCache,
        ...(l.alerte ? { alerte: l.alerte } : {}),
      };
    },

    async ouvrirFichier(livre, ref: RefContenu) {
      const l = await lireLivreInterne(livre);
      if (!l.ok) return ko(l.code, l.message);
      const cible = resoudreCible(l.etat, ref);
      if (cible === null) return ko("introuvable");
      const nom = cible.segments[cible.segments.length - 1] ?? "fichier";
      let octets: Uint8Array;
      let depuisCache = false;
      if (cible.release) {
        // Pièce de Release : étiquette `lecture-<livre>`, nom exact, jamais gardée en cache.
        const rel = await client.lire({
          chemin: `/releases/tags/lecture-${livre}`,
          max: MAX_ETAT,
        });
        if (!rel.ok)
          return ko(rel.code, rel.code === "introuvable" ? "Pièce introuvable." : rel.message);
        let pieces: Array<{ id?: unknown; name?: unknown; size?: unknown; digest?: unknown }> = [];
        try {
          const j = JSON.parse(decoder.decode(rel.reponse.octets)) as { assets?: unknown } | null;
          if (Array.isArray(j?.assets)) pieces = j.assets as typeof pieces;
        } catch {
          return ko("reponse_invalide");
        }
        const p = pieces.find((x) => typeof x === "object" && x !== null && x.name === nom);
        if (p === undefined || typeof p.id !== "number")
          return ko("introuvable", "Pièce introuvable.");
        if (typeof p.size === "number" && p.size > MAX_PIECE) return ko("trop_gros");
        const t = await client.piece(
          p.id,
          typeof p.digest === "string" ? p.digest : null,
          MAX_PIECE,
        );
        if (!t.ok) return ko(t.code, t.message, t.reessayerLe);
        octets = t.reponse.octets;
      } else {
        const c = await lireContenu(livre, l.sha, cible.segments, MAX_IMAGE);
        if (!c.ok) return ko(c.code, c.message);
        octets = c.octets;
        depuisCache = c.depuisCache;
        if (cible.empreinte !== null && sha256(octets) !== cible.empreinte) {
          return ko(
            "reponse_invalide",
            "Fichier en cours de mise à jour : réessaie dans un instant.",
          );
        }
        const type0 = detecterType(octets, nom);
        if (type0 === null) return ko("reponse_invalide", MESSAGE_TYPE_INCONNU);
        if ("aEcrire" in c && c.aEcrire !== undefined && type0.startsWith("image/")) {
          await cache.ecrire(livre, l.sha, c.aEcrire, octets);
        }
      }
      if (cible.release && cible.empreinte !== null && sha256(octets) !== cible.empreinte) {
        return ko(
          "reponse_invalide",
          "Fichier en cours de mise à jour : réessaie dans un instant.",
        );
      }
      const type = detecterType(octets, nom);
      if (type === null) return ko("reponse_invalide", MESSAGE_TYPE_INCONNU);
      const copie = octets;
      const flux = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(copie);
          c.close();
        },
      });
      return {
        ok: true,
        valeur: { flux, type, nom: nomNettoye(nom) },
        lueLe: l.lueLe,
        depuisCache,
        ...(l.alerte ? { alerte: l.alerte } : {}),
      };
    },

    testerConnexion() {
      // Un seul appel par 10 s : un test déjà en vol est partagé, un test récent est refusé.
      const t = d.maintenant();
      if (dernierTest !== null && t - dernierTest < INTERVALLE_REFS_MS) {
        return (
          enVolTest ??
          Promise.resolve(
            ko<{ expireLe: string | null }>(
              "limite_atteinte",
              "Un test de connexion vient d'avoir lieu : attends quelques secondes.",
              new Date(dernierTest + INTERVALLE_REFS_MS).toISOString(),
            ),
          )
        );
      }
      dernierTest = t;
      enVolTest = testerReel().finally(() => {
        enVolTest = null;
      });
      return enVolTest;
    },

    ...creerCommandes({
      d,
      client,
      iso,
      lireLivre: lireLivreInterne,
      refsFrais: async (reserve = false) => {
        const r = await lireRefs(true, reserve);
        return r.ok
          ? {
              ok: true as const,
              enLigne: r.enLigne,
              alerte: r.alerte,
              livres: r.meta.refs.map((x) => x.livre),
            }
          : r;
      },
      brancheExiste: async (livre: string) => {
        const r = await client.lire({
          chemin: `/git/ref/heads/${PREFIXE_BRANCHE}${encodeURIComponent(livre)}`,
          max: MAX_ETAT,
        });
        if (r.ok) return { ok: true as const, existe: true };
        if (r.code === "introuvable") return { ok: true as const, existe: false };
        return { ok: false as const, code: r.code, message: r.message };
      },
    }),
  };
  return protegee(source);
}

/**
 * Filet de sécurité (point 17) : une réponse mal formée que personne n'a prévue ne doit JAMAIS
 * sortir en exception — toujours un code fermé ou un refus.
 */
function protegee(s: SourceLivres): SourceLivres {
  const ko = { ok: false, code: "reponse_invalide", message: MESSAGES.reponse_invalide } as const;
  const refus = { statut: "refusee", raison: "Envoi impossible pour le moment." } as const;
  return {
    listerLivres: () => s.listerLivres().catch(() => ko),
    lireLivre: (l) => s.lireLivre(l).catch(() => ko),
    lireTexte: (l, r) => s.lireTexte(l, r).catch(() => ko),
    ouvrirFichier: (l, r) => s.ouvrirFichier(l, r).catch(() => ko),
    testerConnexion: () => s.testerConnexion().catch(() => ko),
    envoyer: (c) => s.envoyer(c).catch(() => refus),
    verifierEnvoi: (i) => s.verifierEnvoi(i).catch(() => refus),
    renvoyer: (c) => s.renvoyer(c).catch(() => refus),
  };
}
