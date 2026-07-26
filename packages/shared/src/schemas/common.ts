/**
 * Briques communes des schémas zod miroirs des champs `Json` de docs/04.
 * Source de vérité des structures internes (docs/04, préambule).
 */

import { z } from "zod";
import { LOCALES } from "../constants";

/** Langue d'une ligne (la langue est une DIMENSION, docs/04 §2). */
export const localeSchema = z.enum(LOCALES);

/** Note sur 10 avec un chiffre après la virgule (grilles des juges, docs/08 §1). */
export const scoreSchema = z.number().min(0).max(10);

/** Curseur du wizard : 0-100 (docs/10 §1). */
export const sliderSchema = z.number().int().min(0).max(100);

/** Public cible — annexe 99 L.2bis, repris par `Book.audience` (docs/04). */
export const AUDIENCES = ["dirigeants", "grand-public", "debutants", "experts", "tous"] as const;
export const audienceSchema = z.enum(AUDIENCES);

/** Clés des 9 moules éditoriaux (docs/04 `Mold.key`, annexe 99 L.2). */
export const MOLD_KEYS = [
  "essai",
  "guide",
  "marque",
  "technique",
  "prompts",
  "skills",
  "automatisations",
  "workbook",
  "fiction",
] as const;
export const moldKeySchema = z.enum(MOLD_KEYS);

/** Phases du catalogue de prompts (docs/04 `PromptTemplate.phase`). */
export const PROMPT_PHASES = [
  "strategie",
  "recherche",
  "architecture",
  "ecriture",
  "reecriture",
  "images",
  "audio",
  "traduction",
  "buzz",
  "moule",
] as const;
export const promptPhaseSchema = z.enum(PROMPT_PHASES);

/** Intentions de modèle résolues par la passerelle (docs/05 §3). */
export const MODEL_INTENTS = ["opus", "sonnet"] as const;
export const modelIntentSchema = z.enum(MODEL_INTENTS);

/** Types de pièces du manuscrit (docs/04 `Chapter.kind`, docs/09 §1). */
export const CHAPTER_KINDS = [
  "preambule",
  "introduction",
  "chapitre",
  "conclusion",
  "essentiel",
  "lexique",
  "annexe",
] as const;
export const chapterKindSchema = z.enum(CHAPTER_KINDS);

/**
 * Référence à une URL de source. Une source sans URL n'est pas une source (N.1) ;
 * on accepte cependant une référence bibliographique hors ligne explicite.
 */
export const sourceRefSchema = z.object({
  url: z.string().url(),
  title: z.string().min(1),
  quote: z.string().optional(),
  date: z.string().optional(),
  reliability: z.number().int().min(1).max(5),
});
export type SourceRef = z.output<typeof sourceRefSchema>;

/**
 * Valeur JSON quelconque — utilisée uniquement là où le contenu est, par nature, un
 * document externe (un JSON Schema par exemple). Jamais un raccourci pour éviter
 * d'écrire un vrai schéma.
 */
export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(jsonValueSchema),
  ]),
);
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** JSON Schema d'une sortie de prompt (`PromptTemplate.outputSchema`, docs/04). */
export const jsonSchemaDocumentSchema = z
  .object({
    type: z.string().optional(),
    properties: z.record(jsonValueSchema).optional(),
    required: z.array(z.string()).optional(),
  })
  .passthrough();
export type JsonSchemaDocument = z.output<typeof jsonSchemaDocumentSchema>;
