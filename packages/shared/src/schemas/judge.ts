/**
 * Miroirs zod des champs `Json` du Tribunal (docs/04, docs/08) :
 * `JudgeDefinition.rubric`, `Verdict.charges`, `Edition.qualityReport`.
 */

import { z } from "zod";
import { localeSchema, scoreSchema } from "./common";

/**
 * Une ancre de note : docs/08 §2 exige des grilles ANCRÉES — « chaque note est définie
 * par des exemples concrets ("6/10 = un lecteur motivé finit le chapitre mais ne le
 * recommande pas"), pas par des adjectifs ».
 */
export const scoreAnchorSchema = z
  .object({
    score: scoreSchema,
    meaning: z.string().min(10),
  })
  .strict();

export const rubricCriterionSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    /** Poids relatif du critère dans la note du juge. */
    weight: z.number().min(0).max(1).default(1),
    anchors: z.array(scoreAnchorSchema).min(2),
  })
  .strict();

/**
 * `JudgeDefinition.rubric` — « critères, ancres de notes, seuil » (docs/04).
 * Seuil par défaut 8,5, surchargeable par moule/options (docs/08 §1).
 */
export const judgeRubricSchema = z
  .object({
    mission: z.string().min(10),
    criteria: z.array(rubricCriterionSchema).min(1),
    threshold: scoreSchema.default(8.5),
    /** Obligation de charge : nombre minimal de reproches cités (docs/08 §2). */
    minCharges: z.number().int().min(1).default(3),
    /** Cibles jugées par ce juge (docs/08 §3). */
    targets: z
      .array(z.enum(["chapter_version", "book", "asset", "audio_segment", "artifact"]))
      .min(1),
    /** Juge comparatif : note CONTRE un extrait de référence (docs/08 §2, N.7). */
    comparative: z.boolean().default(false),
    /** Juge multimodal : la passerelle lui transmet l'image (docs/05 §1, J11). */
    multimodal: z.boolean().default(false),
  })
  .strict();
export type JudgeRubric = z.output<typeof judgeRubricSchema>;

/**
 * Un reproche. docs/08 §2 (anti-complaisance) : « chaque reproche du verdict doit
 * contenir une citation exacte présente dans le texte cible » — la citation est donc
 * obligatoire, et sa présence est vérifiée mécaniquement par recherche de sous-chaîne
 * normalisée. Citation introuvable → verdict rejeté, juge relancé.
 */
export const chargeSchema = z
  .object({
    criterion: z.string().min(1),
    severity: z.enum(["mineur", "important", "majeur"]),
    /** Citation EXACTE extraite du texte jugé — vérifiée mécaniquement (N.12). */
    quote: z.string().min(1),
    /** Localisation lisible par un humain : chapitre, paragraphe. */
    location: z.string().min(1),
    explanation: z.string().min(1),
    suggestion: z.string().optional(),
  })
  .strict();
export type Charge = z.output<typeof chargeSchema>;

/** `Verdict.charges` — la liste des reproches d'un verdict. */
export const chargesSchema = z.array(chargeSchema);

/** Note finale d'un juge dans le rapport qualité. */
export const judgeScoreSchema = z
  .object({
    judgeKey: z.string().min(1),
    locale: localeSchema,
    score: scoreSchema,
    threshold: scoreSchema,
    passed: z.boolean(),
    loops: z.number().int().min(1),
    humanOverride: z.boolean().default(false),
    remainingCharges: z.number().int().min(0).default(0),
  })
  .strict();

/**
 * `Edition.qualityReport` — « notes finales par juge, historique des boucles, reproches
 * résolus/subsistants, overrides humains, comparaisons d'étalonnage » (docs/08 §4).
 * C'est le document de confiance du checkpoint final (ADR-9).
 */
export const qualityReportSchema = z
  .object({
    generatedAt: z.string().min(1),
    locale: localeSchema,
    scores: z.array(judgeScoreSchema).default([]),
    /** Synthèse lisible en 2 minutes (docs/08 §4). */
    summary: z.string().min(1),
    totals: z
      .object({
        judgesRun: z.number().int().min(0),
        blockingFailures: z.number().int().min(0),
        totalLoops: z.number().int().min(0),
        chargesResolved: z.number().int().min(0),
        chargesRemaining: z.number().int().min(0),
        humanOverrides: z.number().int().min(0),
      })
      .strict(),
    /** Écart juge/humain issu de `bookforge calibrate` (docs/08 §2). */
    calibration: z
      .array(
        z
          .object({
            judgeKey: z.string().min(1),
            humanScore: scoreSchema,
            judgeScore: scoreSchema,
          })
          .strict(),
      )
      .default([]),
    /** Double jury final sur le manuscrit complet assemblé (docs/08 §2, N.5). */
    doubleJury: z
      .object({
        run: z.boolean().default(false),
        judgeKeys: z.array(z.string()).default([]),
        passed: z.boolean().default(false),
      })
      .strict()
      .default({}),
  })
  .strict();
export type QualityReport = z.output<typeof qualityReportSchema>;
