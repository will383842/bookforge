/**
 * LE SERVICE DES FICHES AUTEUR : lister, lire, créer, enregistrer (avec contrôle de
 * version), archiver, photo. Serveur seulement (passe par `depot-local`).
 *
 * Contrôle de version (point 2) : chaque enregistrement qui CHANGE quelque chose augmente
 * la version. Un enregistrement venu d'un onglet qui connaît une version plus ancienne est
 * REFUSÉ (`conflit`) ; l'appelant garde le texte saisi et décide (recharger, ou forcer).
 */

import { randomBytes } from "node:crypto";
import {
  ecrireJson,
  ecrireOctets,
  lireJson,
  lireOctets,
  listerAbimes,
  listerIdentifiants,
  sousVerrou,
  supprimerOctets,
} from "../depot-local";
import {
  aChange,
  ficheSchema,
  normaliser,
  saisieDepuisFiche,
  saisieSchema,
  type FicheAuteur,
  type SaisieAuteur,
} from "./fiche";
import { verifierPhoto } from "./photo";

const DOSSIER = "auteurs";
const DOSSIER_PHOTOS = "auteurs-photos";

export function nouvelIdentifiant(): string {
  return `a-${randomBytes(6).toString("hex")}`;
}

const extension = (type: "jpeg" | "png"): string => (type === "jpeg" ? ".jpg" : ".png");

export type Resultat<T> = { ok: true; valeur: T } | { ok: false; erreur: string };

export interface ListeAuteurs {
  fiches: FicheAuteur[];
  /**
   * Fichiers illisibles : mis de côté, jamais écrasés. Signalés à CHAQUE chargement tant
   * qu'ils ne sont pas réparés (le fichier mis de côté reste sur le disque).
   */
  abimes: { id: string; misDeCote: string | null }[];
  /** Fiches qu'on n'a pas pu lire cette fois (disque occupé…) : ce n'est PAS une fiche abîmée. */
  illisiblesPourLeMoment: string[];
}

export async function listerAuteurs(): Promise<ListeAuteurs> {
  const fiches: FicheAuteur[] = [];
  const abimes: ListeAuteurs["abimes"] = [];
  const illisiblesPourLeMoment: string[] = [];
  for (const id of await listerIdentifiants(DOSSIER)) {
    const r = await lireJson(DOSSIER, id, ficheSchema);
    if (r.etat === "ok") fiches.push(r.valeur);
    else if (r.etat === "abime") abimes.push({ id, misDeCote: r.misDeCote });
    else if (r.etat === "illisible") illisiblesPourLeMoment.push(id);
  }
  for (const a of await listerAbimes(DOSSIER)) {
    if (!abimes.some((x) => x.id === a.id)) abimes.push({ id: a.id, misDeCote: a.misDeCote });
  }
  fiches.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  return { fiches, abimes, illisiblesPourLeMoment };
}

/**
 * `abime` : fichier illisible, mis de côté (et toujours signalé). `illisible` : lecture
 * impossible cette fois-ci seulement, rien n'est touché, réessayer plus tard.
 */
export type LectureAuteur = FicheAuteur | "absent" | "abime" | "illisible";

export async function lireAuteur(id: string): Promise<LectureAuteur> {
  try {
    const r = await lireJson(DOSSIER, id, ficheSchema);
    if (r.etat === "ok") return r.valeur;
    if (r.etat === "illisible") return "illisible";
    if (r.etat === "abime") return "abime";
    // Plus de `.json`, mais un fichier mis de côté : la fiche reste « abîmée », pas « absente ».
    return (await listerAbimes(DOSSIER)).some((a) => a.id === id) ? "abime" : "absent";
  } catch {
    return "absent"; // identifiant refusé : traité comme inexistant
  }
}

const MSG_ILLISIBLE = "Cette fiche ne peut pas être lue pour le moment. Réessaie dans un instant.";
const MSG_ABIMEE = "Cette fiche était illisible : elle a été mise de côté.";
const erreurLecture = (l: "absent" | "abime" | "illisible"): string =>
  l === "illisible" ? MSG_ILLISIBLE : l === "abime" ? MSG_ABIMEE : "Cette fiche est introuvable.";

function messageZod(e: { issues: { message: string }[] }): string {
  return e.issues[0]?.message ?? "Saisie refusée.";
}

export async function creerAuteur(
  saisie: Partial<SaisieAuteur>,
  options: { aRelire?: boolean } = {},
): Promise<Resultat<FicheAuteur>> {
  const base = saisieSchema.safeParse(
    normaliser({
      nom: "",
      phrase: "",
      parcours: "",
      creations: "",
      moments: "",
      pourquoi: "",
      site: "",
      profils: [],
      vrac: "",
      ...saisie,
    }),
  );
  if (!base.success) return { ok: false, erreur: messageZod(base.error) };
  const maintenant = new Date().toISOString();
  const fiche: FicheAuteur = {
    ...base.data,
    schema: 1,
    id: nouvelIdentifiant(),
    photo: null,
    version: 1,
    creeLe: maintenant,
    modifieLe: maintenant,
    archive: false,
    aRelire: options.aRelire === true,
  };
  await ecrireJson(DOSSIER, fiche.id, ficheSchema, fiche);
  return { ok: true, valeur: fiche };
}

export type ResultatEnregistrement =
  | { ok: true; fiche: FicheAuteur; change: boolean }
  | { ok: false; conflit: true; versionActuelle: number }
  | { ok: false; conflit: false; erreur: string };

/**
 * `versionConnue` : la version que l'onglet croit modifier. Différente de celle du disque =
 * refus, sauf `forcer` (geste explicite de l'utilisateur, qui écrase par-dessus la version
 * actuelle ; elle monte quand même).
 */
export function enregistrerAuteur(
  id: string,
  versionConnue: number,
  saisie: unknown,
  forcer = false,
): Promise<ResultatEnregistrement> {
  return sousVerrou(`auteur:${id}`, async (): Promise<ResultatEnregistrement> => {
    const analyse = saisieSchema.safeParse(saisie);
    if (!analyse.success) return { ok: false, conflit: false, erreur: messageZod(analyse.error) };
    const actuelle = await lireAuteur(id);
    if (typeof actuelle === "string") {
      return {
        ok: false,
        conflit: false,
        erreur: actuelle === "absent" ? "Cette fiche n'existe plus." : erreurLecture(actuelle),
      };
    }
    if (!forcer && actuelle.version !== versionConnue) {
      return { ok: false, conflit: true, versionActuelle: actuelle.version };
    }
    const normalisee = normaliser(analyse.data);
    if (!aChange(actuelle, normalisee)) return { ok: true, fiche: actuelle, change: false };
    const suite: FicheAuteur = {
      ...actuelle,
      ...normalisee,
      version: actuelle.version + 1,
      modifieLe: new Date().toISOString(),
    };
    await ecrireJson(DOSSIER, id, ficheSchema, suite);
    return { ok: true, fiche: suite, change: true };
  });
}

/** Archiver (jamais supprimer) et désarchiver. La version monte. */
export function archiverAuteur(id: string, archive: boolean): Promise<Resultat<FicheAuteur>> {
  return modifier(id, (f) => ({ ...f, archive }));
}

function modifier(id: string, fn: (f: FicheAuteur) => FicheAuteur): Promise<Resultat<FicheAuteur>> {
  return sousVerrou(`auteur:${id}`, () => modifierSousVerrou(id, fn));
}

/** À n'appeler que sous le verrou `auteur:<id>`. */
async function modifierSousVerrou(
  id: string,
  fn: (f: FicheAuteur) => FicheAuteur,
): Promise<Resultat<FicheAuteur>> {
  const f = await lireAuteur(id);
  if (typeof f === "string") return { ok: false, erreur: erreurLecture(f) };
  const suite = { ...fn(f), version: f.version + 1, modifieLe: new Date().toISOString() };
  await ecrireJson(DOSSIER, id, ficheSchema, suite);
  return { ok: true, valeur: suite };
}

/** L'auteur a relu la biographie reprise d'un ancien livre : elle peut servir. */
export function validerRelecture(id: string): Promise<Resultat<FicheAuteur>> {
  return modifier(id, (f) => ({ ...f, aRelire: false }));
}

/**
 * La photo et la fiche changent ENSEMBLE, sous le même verrou : personne ne lit ni
 * n'enregistre entre les deux, et si la fiche ne peut pas être écrite, l'ancienne photo est
 * remise.
 */
export async function definirPhoto(
  id: string,
  octets: Uint8Array,
  confirmee: boolean,
): Promise<Resultat<FicheAuteur>> {
  if (!confirmee) {
    return {
      ok: false,
      erreur: "Coche « c'est bien ma photo » : on n'utilise jamais la photo d'une autre personne.",
    };
  }
  const v = verifierPhoto(octets);
  if (!v.ok) return { ok: false, erreur: v.erreur };
  return sousVerrou(`auteur:${id}`, async (): Promise<Resultat<FicheAuteur>> => {
    const avant = await lireAuteur(id);
    if (typeof avant === "string") return { ok: false, erreur: erreurLecture(avant) };
    const ext = extension(v.type);
    const ancienne = await lireOctets(DOSSIER_PHOTOS, id, ext);
    await ecrireOctets(DOSSIER_PHOTOS, id, ext, v.octets);
    let r: Resultat<FicheAuteur>;
    try {
      r = await modifierSousVerrou(id, (f) => ({
        ...f,
        photo: { type: v.type, octets: v.octets.length, confirmee: true },
      }));
    } catch (e) {
      await remettre(id, ext, ancienne);
      throw e;
    }
    if (!r.ok) {
      await remettre(id, ext, ancienne);
      return r;
    }
    // L'autre format, s'il y en avait un, n'a plus de raison d'exister.
    await supprimerOctets(DOSSIER_PHOTOS, id, extension(v.type === "jpeg" ? "png" : "jpeg"));
    return r;
  });
}

async function remettre(id: string, ext: string, ancienne: Buffer | null): Promise<void> {
  try {
    if (ancienne === null) await supprimerOctets(DOSSIER_PHOTOS, id, ext);
    else await ecrireOctets(DOSSIER_PHOTOS, id, ext, ancienne);
  } catch {
    /* au pire, l'octet orphelin n'est référencé par aucune fiche */
  }
}

export function retirerPhoto(id: string): Promise<Resultat<FicheAuteur>> {
  return sousVerrou(`auteur:${id}`, async (): Promise<Resultat<FicheAuteur>> => {
    const r = await modifierSousVerrou(id, (f) => ({ ...f, photo: null }));
    if (r.ok) {
      await supprimerOctets(DOSSIER_PHOTOS, id, ".jpg");
      await supprimerOctets(DOSSIER_PHOTOS, id, ".png");
    }
    return r;
  });
}

export async function lirePhoto(
  id: string,
): Promise<{ octets: Buffer; type: "jpeg" | "png" } | null> {
  const f = await lireAuteur(id);
  if (typeof f === "string" || f.photo === null || !f.photo.confirmee) return null;
  const octets = await lireOctets(DOSSIER_PHOTOS, id, extension(f.photo.type));
  return octets === null ? null : { octets, type: f.photo.type };
}

export { saisieDepuisFiche };
