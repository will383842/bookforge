/**
 * Registre des schémas zod miroirs des champs `Json` du schéma Prisma.
 *
 * docs/04 (préambule) : « tous les `Json` sont doublés d'un schéma zod dans
 * `packages/shared/schemas/`, source de vérité des structures internes ».
 *
 * docs/16 §2 exige une revue de cohérence inter-docs qui détecte « un champ ajouté en
 * base sans son schéma zod ». Ce registre rend cette vérification MÉCANIQUE : un test
 * lit `schema.prisma`, extrait tous les champs `Json`, et échoue si l'un d'eux n'a pas
 * d'entrée ici. Ajouter un champ `Json` sans son schéma casse donc le gate.
 */

import type { ZodTypeAny } from "zod";
import * as promptOutputSchemas from "./prompts";

export * from "./common";
export * from "./persona";
export * from "./mold";
export * from "./book";
export * from "./judge";
export * from "./pipeline";
export * from "./fabrication";
export * from "./launch";
export * from "./schema-modele";
export * from "./launch-brief";

import { launchBriefSchema } from "./launch-brief";
import { jsonSchemaDocumentSchema } from "./common";
import { narrationMechanicsSchema, sampleTextsSchema, styleGuideSchema } from "./persona";
import { moldConfigSchema } from "./mold";
import {
  bookBibleSchema,
  chapterBriefSchema,
  factUsedInSchema,
  identityCardSchema,
  sharedBibleSchema,
  slidersSchema,
} from "./book";
import { chargesSchema, judgeRubricSchema, qualityReportSchema } from "./judge";
import {
  appEventDataSchema,
  artifactRefSchema,
  commandPayloadSchema,
  costTokensSchema,
  promptSnapshotContentSchema,
  runPlanSchema,
  runScopeSchema,
  stepOutputSchema,
} from "./pipeline";
import {
  checksLogSchema,
  coverLayersSchema,
  kdpKitSchema,
  testedModelsSchema,
} from "./fabrication";

/** Clé de registre : `Modèle.champ`, exactement comme dans `schema.prisma`. */
export type JsonFieldKey = `${string}.${string}`;

/**
 * Le registre lui-même. Chaque champ `Json` du schéma Prisma DOIT y figurer.
 * Ordre : celui de docs/04, pour que la relecture croisée soit immédiate.
 */
export const JSON_FIELD_SCHEMAS: Readonly<Record<JsonFieldKey, ZodTypeAny>> = Object.freeze({
  // ---------------------------------------------------------------- référentiels
  "AuthorPersona.styleGuide": styleGuideSchema,
  "AuthorPersona.sampleTexts": sampleTextsSchema,
  "NarrationProfile.mechanics": narrationMechanicsSchema,
  "Mold.config": moldConfigSchema,
  "PromptTemplate.outputSchema": jsonSchemaDocumentSchema,
  "JudgeDefinition.rubric": judgeRubricSchema,

  // ------------------------------------------------------------ livre et éditions
  "Book.sliders": slidersSchema,
  "Book.launchBrief": launchBriefSchema,
  "Book.identityCard": identityCardSchema,
  "Book.bible": bookBibleSchema,
  "Series.sharedBible": sharedBibleSchema,
  "Edition.qualityReport": qualityReportSchema,
  "Edition.kdpKit": kdpKitSchema,

  // ------------------------------------------------------------------- manuscrit
  "Chapter.brief": chapterBriefSchema,

  // ------------------------------------------------------------ faits et sources
  "Fact.usedIn": factUsedInSchema,

  // -------------------------------------------------------------------- pipeline
  "PipelineRun.scope": runScopeSchema,
  "PipelineRun.costTokens": costTokensSchema,
  "PipelineRun.plan": runPlanSchema,
  "StepState.artifactRef": artifactRefSchema,
  "StepState.output": stepOutputSchema,
  "PromptSnapshot.content": promptSnapshotContentSchema,

  // ------------------------------------------------------------------- jugements
  "Verdict.charges": chargesSchema,

  // --------------------------------------------------------------------- visuels
  "CoverDesign.layers": coverLayersSchema,

  // ---------------------------------------------------------------- banc d'essai
  "BookArtifact.testedModels": testedModelsSchema,

  // --------------------------------------------------------- fabrication et divers
  "Export.checksLog": checksLogSchema,
  "CommandQueue.payload": commandPayloadSchema,
  "AppEvent.data": appEventDataSchema,
});

/** Le schéma miroir d'un champ `Json`, ou `undefined` s'il n'est pas enregistré. */
export function schemaForJsonField(key: JsonFieldKey): ZodTypeAny | undefined {
  return JSON_FIELD_SCHEMAS[key];
}

/** Toutes les clés enregistrées, triées — utilisé par le test de croisement. */
export function registeredJsonFields(): JsonFieldKey[] {
  return (Object.keys(JSON_FIELD_SCHEMAS) as JsonFieldKey[]).sort();
}

/* ------------------------------------------- schémas de sortie des 57 prompts (docs/07 §2) */

export * from "./prompts";

/**
 * Registre `nom → schéma` des sorties de prompts.
 *
 * Il est CONSTRUIT, pas maintenu à la main : un gabarit déclare son `outputSchema` par une
 * chaîne, et VÉRIF-PROMPTS doit pouvoir vérifier que ce nom existe réellement (docs/07 §4,
 * niveau 1). Une liste écrite à la main aurait divergé au premier schéma ajouté, et le
 * contrôle aurait validé des noms morts — exactement ce qu'il est censé empêcher.
 */
export const PROMPT_OUTPUT_SCHEMAS: Readonly<Record<string, ZodTypeAny>> = Object.freeze(
  Object.fromEntries(
    (Object.entries(promptOutputSchemas) as [string, unknown][]).filter(
      // Le double filtre est nécessaire : les familles exportent aussi des CONSTANTES
      // (`MIN_ATTESTED_KEYWORDS`, `SELECTED_QUOTES_COUNT`…). Se fier au seul suffixe `Schema`
      // laisserait entrer un nombre là où le linter attend un validateur.
      (entry): entry is [string, ZodTypeAny] =>
        entry[0].endsWith("Schema") &&
        typeof (entry[1] as { safeParse?: unknown } | null)?.safeParse === "function",
    ),
  ),
);

/** Les noms de schémas réellement disponibles — ce que le linter reçoit. */
export function knownOutputSchemaNames(): string[] {
  return Object.keys(PROMPT_OUTPUT_SCHEMAS).sort();
}
