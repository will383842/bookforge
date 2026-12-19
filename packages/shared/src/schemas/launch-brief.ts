/**
 * Le bref de lancement d'un livre (tâche 2.1) : ce que l'auteur a dit au départ, copié dans
 * `Book.launchBrief` pour que le livre ne dépende plus de la fiche d'auteur qui évolue.
 *
 * `.strict()` partout : un champ inconnu est un réglage que le moteur ignorerait en silence.
 * Longueurs maximales partout : le bref part dans des consignes, un texte sans borne serait
 * un coût sans borne. Pas de comptes A, B, C ici : la bascule est automatique (AUTEUR/LANGUES).
 */

import { z } from "zod";

export const LAUNCH_BRIEF_VERSION = 1 as const;

/** Modes d'appel : API facturée ou forfait. */
export const BRIEF_MODES = ["api", "forfait"] as const;

/** D'où vient une histoire ou un fait fourni par l'auteur. */
export const BRIEF_ORIGINES = ["auteur", "document", "entretien"] as const;

const texte = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Trop long (${max} caractères au plus).`);

const origineSchema = z.string().trim().min(1, "Dis d'où ça vient.").max(200);

/** Une histoire vraie ou un fait donné par l'auteur, AVEC son origine. */
export const briefElementSchema = z
  .object({
    texte: texte(2000, "Le texte est vide."),
    origine: origineSchema,
  })
  .strict();

export const briefStyleSchema = z
  .object({
    /** Clé du style choisi (profil de narration). */
    cle: z.string().trim().min(1).max(80),
    /** Livre modèle facultatif : sert à l'écran de l'auteur, JAMAIS imprimé. */
    livreModele: z
      .object({ titre: texte(200, "Titre vide."), auteur: texte(200, "Auteur vide.") })
      .strict()
      .optional(),
  })
  .strict();

/** La biographie, COPIÉE au lancement, avec la version de la fiche d'où elle vient. */
export const briefBiographieSchema = z
  .object({
    texte: z.string().trim().max(4000),
    versionFiche: z.string().trim().min(1).max(80),
  })
  .strict();

export const launchBriefSchema = z
  .object({
    version: z.literal(LAUNCH_BRIEF_VERSION),
    sujet: texte(500, "Le sujet est vide."),
    lecteur: texte(500, "Le lecteur est vide."),
    promesse: texte(500, "La promesse est vide."),
    style: briefStyleSchema,
    histoires: z.array(briefElementSchema).max(30).default([]),
    faits: z.array(briefElementSchema).max(50).default([]),
    mode: z.enum(BRIEF_MODES),
    nomAuteur: texte(120, "Le nom d'auteur est vide."),
    biographie: briefBiographieSchema,
  })
  .strict();

export type LaunchBrief = z.output<typeof launchBriefSchema>;
export type LaunchBriefInput = z.input<typeof launchBriefSchema>;
