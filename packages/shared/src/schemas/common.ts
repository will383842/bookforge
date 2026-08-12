/**
 * Briques communes des schémas zod miroirs des champs `Json` de docs/04.
 * Source de vérité des structures internes (docs/04, préambule).
 */

import { z } from "zod";
import { LOCALES } from "../constants";

/** Langue d'une ligne (la langue est une DIMENSION, docs/04 §2). */
export const localeSchema = z.enum(LOCALES);

/**
 * Note sur 10 avec UN chiffre après la virgule (grilles des juges, docs/08 §1).
 *
 * Le pas de 0,1 est imposé, pas seulement documenté : un juge LLM rend volontiers
 * `7.123456`, et une note à six décimales donne une fausse impression de précision à un
 * jugement qui n'en a pas. Les seuils de docs/08 §2 (7,5 ; 9 quand le titre promet la
 * simplicité) sont eux-mêmes au dixième — comparer un `7.44999` à un seuil au dixième
 * n'a aucun sens éditorial. `.finite()` écarte en outre `Infinity`, que `z.number()`
 * accepte : une note infinie franchirait tous les seuils.
 */
export const scoreSchema = z.number().finite().min(0).max(10).multipleOf(0.1);

/** Curseur du wizard : 0-100 (docs/10 §1). */
export const sliderSchema = z.number().int().min(0).max(100);

/** Public cible — annexe 99 L.2bis, repris par `Book.audience` (docs/04). */
export const AUDIENCES = ["dirigeants", "grand-public", "debutants", "experts", "tous"] as const;
export const audienceSchema = z.enum(AUDIENCES);
export type Audience = z.output<typeof audienceSchema>;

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
/** Phase d'un gabarit — l'en-tête d'un template la déclare (docs/07 §1). */
export type PromptPhase = (typeof PROMPT_PHASES)[number];

/** Intentions de modèle résolues par la passerelle (docs/05 §3). */
export const MODEL_INTENTS = ["opus", "sonnet"] as const;
export const modelIntentSchema = z.enum(MODEL_INTENTS);
/** L'INTENTION, jamais un identifiant de modèle : la résolution vit dans `packages/llm`. */
export type ModelIntent = (typeof MODEL_INTENTS)[number];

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
 * Vrai si `value` est une URL http(s) analysable. Le `try` n'est pas décoratif : dans zod,
 * l'échec de `.url()` marque le parcours « sale » mais N'INTERROMPT PAS les raffinements
 * suivants. Un `new URL()` nu ici LÈVE donc une `TypeError` non capturée dès que la chaîne
 * n'est pas une URL — `safeParse` cesse d'être sûr et le crash remonte à l'appelant, au
 * lieu du `success: false` attendu. Cas réel : un LLM qui renvoie « voir le rapport annuel »
 * en guise de lien (N.1).
 */
function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

/**
 * Référence à une URL de source. Une source sans URL n'est pas une source (N.1) : l'URL
 * est donc REQUISE, sans exception hors ligne — le commentaire d'origine en promettait
 * une que le schéma n'a jamais portée.
 *
 * Le protocole est restreint à `http`/`https`. `z.string().url()` se contente d'un
 * `new URL()` réussi et laisse donc passer `javascript:alert(1)` ou `ftp://…` — or ces
 * URL finissent en liens CLIQUABLES dans la bibliographie et dans l'EPUB livré au lecteur.
 */
export const sourceRefSchema = z.object({
  url: z.string().url().refine(isHttpUrl, {
    message: "La source doit être une URL http(s) — les autres protocoles sont refusés.",
  }),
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
