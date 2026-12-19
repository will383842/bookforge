/**
 * LA FICHE AUTEUR (tâche 3.8m, point 2) : schéma Zod, normalisation, comparaison.
 * Module PUR (aucun accès disque) : le client et le serveur l'importent tous deux.
 *
 * Règle d'AUTEUR.md : aucun fait inventé. La fiche ne contient que ce que l'auteur a saisi.
 */

import { z } from "zod";

export const LIMITES = {
  nom: 120,
  phrase: 300,
  texte: 8000,
  vrac: 20000,
  site: 300,
  profil: 300,
  profils: 10,
} as const;

const sansNul = (s: string): boolean => !s.includes("\0");
const texte = (max: number) =>
  z
    .string()
    .max(max, `Trop long : ${max} caractères au plus.`)
    .refine(sansNul, "Caractère interdit dans le texte.");

/** http(s) seulement : un `javascript:` ou un `data:` n'entre jamais dans la fiche. */
export const siteSchema = texte(LIMITES.site).refine((s) => {
  if (s === "") return true;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}, "Le site doit commencer par http:// ou https://.");

export const photoSchema = z
  .object({
    type: z.enum(["jpeg", "png"]),
    octets: z
      .number()
      .int()
      .min(1)
      .max(10 * 1024 * 1024),
    /** « C'est bien ma photo » : sans cette case cochée, la photo n'est jamais utilisée. */
    confirmee: z.boolean(),
  })
  .strict();

/** Les champs que l'auteur écrit. */
export const saisieSchema = z
  .object({
    nom: texte(LIMITES.nom)
      .transform((s) => s.trim())
      .pipe(z.string().min(1, "Le nom est obligatoire.")),
    phrase: texte(LIMITES.phrase),
    parcours: texte(LIMITES.texte),
    creations: texte(LIMITES.texte),
    moments: texte(LIMITES.texte),
    pourquoi: texte(LIMITES.texte),
    site: siteSchema,
    profils: z.array(texte(LIMITES.profil)).max(LIMITES.profils, "Dix profils au plus."),
    vrac: texte(LIMITES.vrac),
  })
  .strict();
export type SaisieAuteur = z.infer<typeof saisieSchema>;

export const ficheSchema = saisieSchema
  .extend({
    schema: z.literal(1),
    id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
    photo: photoSchema.nullable(),
    version: z.number().int().min(1),
    creeLe: z.string().datetime(),
    modifieLe: z.string().datetime(),
    archive: z.boolean(),
    /**
     * Biographie reprise d'un ancien livre : tant que l'auteur ne l'a pas relue et validée,
     * rien de cette fiche n'entre dans un texte imprimé ni dans l'aperçu.
     */
    aRelire: z.boolean().default(false),
  })
  .strict();
export type FicheAuteur = z.infer<typeof ficheSchema>;

export const CHAMPS_SAISIE = [
  "nom",
  "phrase",
  "parcours",
  "creations",
  "moments",
  "pourquoi",
  "site",
  "profils",
  "vrac",
] as const;

export function saisieVide(): SaisieAuteur {
  return {
    nom: "",
    phrase: "",
    parcours: "",
    creations: "",
    moments: "",
    pourquoi: "",
    site: "",
    profils: [],
    vrac: "",
  };
}

export function saisieDepuisFiche(f: FicheAuteur): SaisieAuteur {
  const { nom, phrase, parcours, creations, moments, pourquoi, site, profils, vrac } = f;
  return { nom, phrase, parcours, creations, moments, pourquoi, site, profils, vrac };
}

/** Normalise sans changer le sens : fins de ligne unifiées, bords nettoyés, profils non vides. */
export function normaliser(s: SaisieAuteur): SaisieAuteur {
  const t = (x: string): string => x.replace(/\r\n?/g, "\n").trim();
  return {
    nom: t(s.nom),
    phrase: t(s.phrase),
    parcours: t(s.parcours),
    creations: t(s.creations),
    moments: t(s.moments),
    pourquoi: t(s.pourquoi),
    site: t(s.site),
    profils: s.profils.map(t).filter((p) => p !== ""),
    vrac: t(s.vrac),
  };
}

/** Vrai si la saisie (normalisée) diffère de celle de la fiche : seul cas où la version monte. */
export function aChange(fiche: FicheAuteur, saisie: SaisieAuteur): boolean {
  return (
    JSON.stringify(normaliser(saisie)) !== JSON.stringify(normaliser(saisieDepuisFiche(fiche)))
  );
}

export function profilsDepuisTexte(texteBrut: string): string[] {
  return texteBrut
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
}

/** Part de la fiche remplie, de 0 à 1 (nom, phrase, parcours, créations, moments, pourquoi, site, profils, photo). */
export function tauxRemplissage(f: FicheAuteur): number {
  const rempli = [
    f.nom,
    f.phrase,
    f.parcours,
    f.creations,
    f.moments,
    f.pourquoi,
    f.site,
    f.profils.length > 0 ? "x" : "",
    f.photo !== null && f.photo.confirmee ? "x" : "",
  ].filter((v) => v.trim() !== "").length;
  return rempli / 9;
}
