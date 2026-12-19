/**
 * Miroirs zod des champs `Json` des référentiels d'auteur (docs/04) :
 * `AuthorPersona.styleGuide`, `AuthorPersona.sampleTexts`,
 * `NarrationProfile.mechanics`.
 */

import { z } from "zod";
import { localeSchema } from "./common";

/**
 * `AuthorPersona.styleGuide` — « ton, phrase, exemples, interdits » (docs/04).
 * Rempli par formulaire guidé ou interview éclair (docs/10 §2).
 */
export const styleGuideSchema = z
  .object({
    /** Ton général, en une phrase actionnable (« chaleureux mais direct »). */
    tone: z.string().min(3),
    /** Longueur de phrase visée — le standard « enfant de 10 ans » (annexe 99 D.3). */
    sentence: z
      .object({
        averageWords: z.number().int().min(6).max(30).default(12),
        maxWords: z.number().int().min(10).max(60).default(25),
      })
      .strict()
      .default({}),
    /** Personne grammaticale dominante. */
    person: z.enum(["je", "nous", "tu", "vous", "il-elle"]).default("vous"),
    /** Tournures et images caractéristiques à privilégier. */
    signatures: z.array(z.string().min(1)).default([]),
    /** Interdits absolus : tics IA, formules bannies, sujets à éviter. */
    forbidden: z.array(z.string().min(1)).default([]),
    /** Exemples de phrases « c'est exactement ça ». */
    examples: z.array(z.string().min(1)).default([]),
    /** Domaines d'analogies fil rouge (annexe 99 B.2). */
    analogyDomains: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type StyleGuide = z.output<typeof styleGuideSchema>;

/**
 * `AuthorPersona.sampleTexts` — extraits d'étalonnage ÉCRITS POUR ce persona.
 * N.7 : jamais d'extrait protégé d'un auteur réel.
 */
export const sampleTextsSchema = z
  .object({
    samples: z
      .array(
        z
          .object({
            label: z.string().min(1),
            locale: localeSchema.default("fr"),
            text: z.string().min(1),
            /** Confirmation explicite : texte original, pas une citation d'un tiers (N.7). */
            original: z.literal(true),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type SampleTexts = z.output<typeof sampleTextsSchema>;

/**
 * Recette de style (4a.3-A) : comment un livre s'ouvre, ce qui le fait avancer, combien
 * d'histoires par chapitre, où nommer le principe, comment finir. Texte analytique, sans
 * aucun nom d'auteur ni de livre d'inspiration (ceux-ci restent dans `analysisSources`).
 */
export const recetteStyleSchema = z
  .object({
    ouverture: z.string().min(3),
    moteur: z.string().min(3),
    histoiresParChapitre: z
      .object({ min: z.number().int().min(0), max: z.number().int().min(0) })
      .strict()
      .refine((h) => h.max >= h.min, { message: "max doit être ≥ min" }),
    placeDuPrincipe: z.string().min(3),
    fin: z.string().min(3),
  })
  .strict();
export type RecetteStyle = z.output<typeof recetteStyleSchema>;

/**
 * `NarrationProfile.mechanics` — « structure, rythme, rapport lecteur, tics »
 * (docs/04). Descriptions ANALYTIQUES uniquement, zéro extrait protégé (N.7, docs/10 §3).
 */
export const narrationMechanicsSchema = z
  .object({
    /** Comment le propos est mis en scène (ex. « fable à deux mentors »). */
    structure: z.string().min(3),
    /** Rythme et alternance des séquences. */
    rhythm: z.string().min(3),
    /** Rapport au lecteur (adresse directe, complicité, provocation…). */
    readerRelation: z.string().min(3),
    /** Procédés récurrents décrits, pas cités. */
    devices: z.array(z.string().min(1)).default([]),
    /** Ce que ce profil ne fait jamais. */
    avoids: z.array(z.string().min(1)).default([]),
    /**
     * Origine de l'analyse : sources publiques d'analyse littéraire consultées
     * (docs/10 §3). Aucune reproduction de texte source.
     */
    analysisSources: z.array(z.string().min(1)).default([]),
    /** Recette de style (4a.3-A). Facultative : un ancien profil n'en a pas. */
    recette: recetteStyleSchema.optional(),
  })
  .strict();
export type NarrationMechanics = z.output<typeof narrationMechanicsSchema>;
