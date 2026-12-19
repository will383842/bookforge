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
  /** Fichiers illisibles : mis de côté, jamais écrasés, à signaler à l'utilisateur. */
  abimes: { id: string; misDeCote: string | null }[];
}

export async function listerAuteurs(): Promise<ListeAuteurs> {
  const fiches: FicheAuteur[] = [];
  const abimes: ListeAuteurs["abimes"] = [];
  for (const id of await listerIdentifiants(DOSSIER)) {
    const r = await lireJson(DOSSIER, id, ficheSchema);
    if (r.etat === "ok") fiches.push(r.valeur);
    else if (r.etat === "abime") abimes.push({ id, misDeCote: r.misDeCote });
  }
  fiches.sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  return { fiches, abimes };
}

export async function lireAuteur(id: string): Promise<FicheAuteur | "absent" | "abime"> {
  try {
    const r = await lireJson(DOSSIER, id, ficheSchema);
    if (r.etat === "ok") return r.valeur;
    return r.etat === "absent" ? "absent" : "abime";
  } catch {
    return "absent"; // identifiant refusé : traité comme inexistant
  }
}

function messageZod(e: { issues: { message: string }[] }): string {
  return e.issues[0]?.message ?? "Saisie refusée.";
}

export async function creerAuteur(saisie: Partial<SaisieAuteur>): Promise<Resultat<FicheAuteur>> {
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
    if (actuelle === "absent")
      return { ok: false, conflit: false, erreur: "Cette fiche n'existe plus." };
    if (actuelle === "abime") {
      return {
        ok: false,
        conflit: false,
        erreur: "Cette fiche était illisible : elle a été mise de côté.",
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
  return sousVerrou(`auteur:${id}`, async (): Promise<Resultat<FicheAuteur>> => {
    const f = await lireAuteur(id);
    if (f === "absent" || f === "abime")
      return { ok: false, erreur: "Cette fiche est introuvable." };
    const suite = { ...fn(f), version: f.version + 1, modifieLe: new Date().toISOString() };
    await ecrireJson(DOSSIER, id, ficheSchema, suite);
    return { ok: true, valeur: suite };
  });
}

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
  const avant = await lireAuteur(id);
  if (avant === "absent" || avant === "abime")
    return { ok: false, erreur: "Cette fiche est introuvable." };
  await ecrireOctets(DOSSIER_PHOTOS, id, extension(v.type), v.octets);
  const r = await modifier(id, (f) => ({
    ...f,
    photo: { type: v.type, octets: v.octets.length, confirmee: true },
  }));
  // L'autre format, s'il y en avait un, n'a plus de raison d'exister.
  if (r.ok) {
    await supprimerOctets(DOSSIER_PHOTOS, id, extension(v.type === "jpeg" ? "png" : "jpeg"));
  }
  return r;
}

export async function retirerPhoto(id: string): Promise<Resultat<FicheAuteur>> {
  const r = await modifier(id, (f) => ({ ...f, photo: null }));
  if (r.ok) {
    await supprimerOctets(DOSSIER_PHOTOS, id, ".jpg");
    await supprimerOctets(DOSSIER_PHOTOS, id, ".png");
  }
  return r;
}

export async function lirePhoto(
  id: string,
): Promise<{ octets: Buffer; type: "jpeg" | "png" } | null> {
  const f = await lireAuteur(id);
  if (f === "absent" || f === "abime" || f.photo === null || !f.photo.confirmee) return null;
  const octets = await lireOctets(DOSSIER_PHOTOS, id, extension(f.photo.type));
  return octets === null ? null : { octets, type: f.photo.type };
}

export { saisieDepuisFiche };
