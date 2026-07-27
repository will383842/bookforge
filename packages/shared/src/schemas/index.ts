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

export * from "./common";
export * from "./persona";
export * from "./mold";
export * from "./book";
export * from "./judge";
export * from "./pipeline";
export * from "./fabrication";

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
  runScopeSchema,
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
  "StepState.artifactRef": artifactRefSchema,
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
