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

/** La chaîne d'écriture « clarté » : absente = ancienne chaîne, sans exception. */
export const BRIEF_CHAINES = ["clarte-1"] as const;

/**
 * Où la marque de l'auteur peut paraître : nulle part, à la fin du livre seulement
 * (pages finales), ou dans tout le livre. Correspond à `brand` : aucune / mention-discrete /
 * livre-de-marque (voir `questionnaireVersLivre`).
 */
export const BRIEF_PLACES_MARQUE = ["aucune", "fin", "livre"] as const;

const MSG_NUL = "Le texte contient un caractère nul (NUL), que la base refuse : retire-le.";

/** Texte libre : borné, sans caractère NUL (PostgreSQL le refuse, mieux vaut le dire ici). */
const chaine = (max: number) =>
  z
    .string()
    .max(max, `Trop long (${max} caractères au plus).`)
    .refine((v) => !v.includes("\u0000"), MSG_NUL);

const texte = (max: number, message: string) => chaine(max).pipe(z.string().trim().min(1, message));

/** Une histoire vraie ou un fait donné par l'auteur, AVEC son origine (liste fermée). */
export const briefElementSchema = z
  .object({
    texte: texte(2000, "Le texte est vide."),
    origine: z.enum(BRIEF_ORIGINES, {
      message: "Dis d'où ça vient : auteur, document ou entretien.",
    }),
    /** Précision libre et facultative (« chapitre 3 du rapport 2024 »). */
    precision: chaine(200).optional(),
  })
  .strict();

/**
 * Une histoire de l'auteur : un élément, plus deux indications facultatives sur sa
 * publication. `accordPublication` : l'auteur a dit qu'on peut la publier telle quelle
 * (vrais noms compris). `nomsChanges` : les noms sont déjà changés dans le texte fourni.
 */
export const briefHistoireSchema = briefElementSchema
  .extend({
    accordPublication: z.boolean().optional(),
    nomsChanges: z.boolean().optional(),
  })
  .strict();

export const briefStyleSchema = z
  .object({
    /** Clé du style choisi (profil de narration). */
    cle: texte(80, "Choisis un style."),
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
    texte: texte(4000, "La biographie est vide."),
    versionFiche: texte(80, "La version de la fiche est vide."),
  })
  .strict();

export const launchBriefSchema = z
  .object({
    version: z.literal(LAUNCH_BRIEF_VERSION),
    sujet: texte(500, "Le sujet est vide."),
    lecteur: texte(500, "Le lecteur est vide."),
    promesse: texte(500, "La promesse est vide."),
    style: briefStyleSchema,
    histoires: z.array(briefHistoireSchema).max(30).default([]),
    faits: z.array(briefElementSchema).max(50).default([]),
    mode: z.enum(BRIEF_MODES),
    nomAuteur: texte(120, "Le nom d'auteur est vide."),
    biographie: briefBiographieSchema,
    /** Chaîne d'écriture. Absente = ancienne chaîne (jamais déduite d'autre chose). */
    chaine: z.enum(BRIEF_CHAINES).optional(),
    /** Place de la marque. Absente = comportement d'avant. */
    placeMarque: z.enum(BRIEF_PLACES_MARQUE).optional(),
  })
  .strict();

export type LaunchBrief = z.output<typeof launchBriefSchema>;
export type LaunchBriefInput = z.input<typeof launchBriefSchema>;
