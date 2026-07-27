/**
 * Miroirs zod des champs `Json` du livre et du manuscrit (docs/04) :
 * `Book.sliders`, `Book.identityCard`, `Book.bible`, `Series.sharedBible`,
 * `Chapter.brief`, `Fact.usedIn`.
 */

import { z } from "zod";
import { audienceSchema, localeSchema, sliderSchema, sourceRefSchema } from "./common";

/** `Book.sliders` — technicité, ton, densité, humour (0-100) — docs/04, docs/10 §1. */
export const slidersSchema = z
  .object({
    technicite: sliderSchema,
    ton: sliderSchema,
    densite: sliderSchema,
    humour: sliderSchema,
  })
  .strict();
export type Sliders = z.output<typeof slidersSchema>;

/**
 * `Book.identityCard` — la Carte d'Identité du Livre, produite par S1.
 * Contenu imposé par l'annexe 99 B.1 : « sujet exact, sous-genre, lecteur cible et son
 * niveau, promesse implicite du titre, ton attendu, angle qui fera la différence,
 * dangers spécifiques à ce sujet ».
 */
export const identityCardSchema = z
  .object({
    subject: z.string().min(1),
    subGenre: z.string().min(1),
    reader: z
      .object({
        audience: audienceSchema,
        level: z.string().min(1),
        description: z.string().min(1),
      })
      .strict(),
    implicitPromise: z.string().min(1),
    expectedTone: z.string().min(1),
    differentiatingAngle: z.string().min(1),
    /** Dangers du sujet : clichés, erreurs factuelles fréquentes, sujets sensibles. */
    dangers: z
      .object({
        cliches: z.array(z.string()).default([]),
        frequentFactualErrors: z.array(z.string()).default([]),
        sensitiveTopics: z.array(z.string()).default([]),
      })
      .strict()
      .default({}),
  })
  .strict();
export type IdentityCard = z.output<typeof identityCardSchema>;

/** Une entrée du glossaire imposé de la bible (A3) : un concept = UN seul mot. */
export const bibleTermSchema = z
  .object({
    term: z.string().min(1),
    definition: z.string().min(1),
    /** Synonymes explicitement INTERDITS : la terminologie ne doit pas dériver (J4). */
    forbiddenSynonyms: z.array(z.string()).default([]),
  })
  .strict();

/** Personnage ou exemple fil rouge réutilisé dans tout le livre (A3). */
export const recurringExampleSchema = z
  .object({
    name: z.string().min(1),
    role: z.string().min(1),
    description: z.string().min(1),
  })
  .strict();

/**
 * `Book.bible` — bible du livre (A3) : « Glossaire imposé, personnages/exemples fil
 * rouge, arcs, règles de style » (annexe 99 C.3). Pour le moule fiction, c'est la bible
 * narrative (annexe 99 M.1), d'où les champs optionnels `characters`/`world`.
 */
export const bookBibleSchema = z
  .object({
    glossary: z.array(bibleTermSchema).default([]),
    recurringExamples: z.array(recurringExampleSchema).default([]),
    arcs: z.array(z.string()).default([]),
    styleRules: z.array(z.string()).default([]),
    /** Le mantra central DOIT revenir ; ses formulations jamais (annexe 99 E.0, J5). */
    mantra: z.string().optional(),
    /** Concept-signature nommé (S6, annexe 99 E.0). */
    signatureConcept: z.string().optional(),
    /** Bible narrative — moule fiction uniquement (annexe 99 M.1). */
    characters: z
      .array(
        z
          .object({
            name: z.string().min(1),
            want: z.string().min(1),
            need: z.string().min(1),
            arc: z.string().min(1),
          })
          .strict(),
      )
      .optional(),
    world: z.string().optional(),
  })
  .strict();
export type BookBible = z.output<typeof bookBibleSchema>;

/** `Series.sharedBible` — bible partagée d'une collection (docs/04). */
export const sharedBibleSchema = z
  .object({
    glossary: z.array(bibleTermSchema).default([]),
    styleRules: z.array(z.string()).default([]),
    /** Ce qui NE doit pas être répété d'un tome à l'autre (J5 inter-livres). */
    coveredTopics: z.array(z.string()).default([]),
    positioning: z.string().optional(),
  })
  .strict();
export type SharedBible = z.output<typeof sharedBibleSchema>;

/**
 * `Chapter.brief` — brief A4 : « objectif, promesse, faits mobilisés, histoire
 * d'ouverture, visuels prévus, transition, mots cibles » (annexe 99 C.3).
 */
export const chapterBriefSchema = z
  .object({
    objective: z.string().min(1),
    promise: z.string().min(1),
    /** Identifiants des `Fact` mobilisés par ce chapitre. */
    factIds: z.array(z.string()).default([]),
    openingStory: z.string().optional(),
    /** Clés `{{fig:...}}` prévues par A5 (docs/09 §2). */
    plannedVisuals: z
      .array(
        z
          .object({
            figKey: z.string().min(1),
            type: z.enum(["schema", "chart", "illustration"]),
            message: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    transition: z.string().optional(),
    targetWords: z.number().int().positive(),
    /** Ce que le lecteur SAIT FAIRE à la fin du chapitre (J14 Transformation). */
    transformation: z.string().optional(),
  })
  .strict();
export type ChapterBrief = z.output<typeof chapterBriefSchema>;

/** `Fact.usedIn` — « positions de chapitres qui l'utilisent » (docs/04). */
export const factUsedInSchema = z
  .object({
    chapterPositions: z.array(z.number().int().min(0)).default([]),
    locale: localeSchema.optional(),
  })
  .strict();
export type FactUsedIn = z.output<typeof factUsedInSchema>;

/** Réexport pratique : une source telle que la FactBase la stocke. */
export const factSourceSchema = sourceRefSchema;
