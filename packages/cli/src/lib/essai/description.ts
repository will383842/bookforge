/**
 * Description d'un essai (`description.json`) : ce que BookForge doit savoir du livre pour
 * réécrire trois passages, et où ils se trouvent. Schéma strict : une faute de frappe dans
 * la description est refusée, pas ignorée.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const passageSchema = z
  .object({
    fichier: z
      .string()
      .min(1)
      .max(120)
      .regex(/^[^/\\\0]+$/, "un nom de fichier, sans dossier")
      .refine((nom) => nom !== "." && nom !== "..", {
        message: "« . » et « .. » ne sont pas des noms de fichier : indique le fichier du passage",
      }),
    place: z.string().min(1).max(300),
    idee: z.string().min(1).max(500),
  })
  .strict();

export const descriptionEssaiSchema = z
  .object({
    titre: z.string().min(1).max(200),
    sujet: z.string().min(1).max(500),
    lecteur: z.string().min(1).max(500),
    style: z.string().min(1).max(500),
    /** Livres ou auteurs d'inspiration : JAMAIS cités dans le texte produit. */
    inspiration: z.array(z.string().min(2).max(200)).max(20).default([]),
    passages: z
      .object({
        introduction: passageSchema,
        chapitre1: passageSchema,
        milieu: passageSchema,
      })
      .strict(),
  })
  .strict();

export type DescriptionEssai = z.output<typeof descriptionEssaiSchema>;

export const CLES_PASSAGES = ["introduction", "chapitre1", "milieu"] as const;
export type ClePassage = (typeof CLES_PASSAGES)[number];

export const NOMS_PASSAGES: Record<ClePassage, string> = {
  introduction: "Introduction",
  chapitre1: "Chapitre 1",
  milieu: "Chapitre du milieu",
};

export interface EssaiCharge {
  description: DescriptionEssai;
  /** Texte original de chaque passage, tel que lu — jamais modifié. */
  originaux: Record<ClePassage, string>;
}

/** Lit le dossier d'essai. Lève une erreur en français claire si quelque chose manque. */
export function chargerEssai(dossier: string): EssaiCharge {
  const fichier = join(dossier, "description.json");
  if (!existsSync(fichier)) {
    throw new Error(`Fichier de description introuvable : ${fichier}`);
  }
  let brut: unknown;
  try {
    brut = JSON.parse(readFileSync(fichier, "utf8"));
  } catch {
    throw new Error(`Le fichier de description n'est pas du JSON valide : ${fichier}`);
  }
  const lu = descriptionEssaiSchema.safeParse(brut);
  if (!lu.success) {
    const premier = lu.error.issues[0];
    throw new Error(
      `Description invalide (${premier?.path.join(".") ?? "?"}) : ${premier?.message ?? "?"}`,
    );
  }
  const originaux = {} as Record<ClePassage, string>;
  for (const cle of CLES_PASSAGES) {
    const chemin = join(dossier, lu.data.passages[cle].fichier);
    if (!existsSync(chemin)) {
      throw new Error(`Texte introuvable pour « ${NOMS_PASSAGES[cle]} » : ${chemin}`);
    }
    const texte = readFileSync(chemin, "utf8");
    if (texte.trim().length < 20) {
      throw new Error(`Texte trop court pour « ${NOMS_PASSAGES[cle]} » : ${chemin}`);
    }
    originaux[cle] = texte;
  }
  return { description: lu.data, originaux };
}
