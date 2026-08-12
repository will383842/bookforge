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
 * Seuil de publication par défaut du Tribunal (docs/08 §1).
 *
 * 8,5 à l'origine, 8,0 le 2026-08-12 (D-068), 7,5 le même jour (D-070) — deux arbitrages de
 * Will sur ses chiffres. Surchargeable juge par juge par le moule ou les options : les
 * surcharges PLUS HAUTES restent (J1 à 9 quand le titre promet la simplicité).
 *
 * **Une seule constante, partout.** D-068 avait déplacé cinq copies du chiffre et en avait
 * manqué une sixième — le repli du rapport qualité, resté à 8,5 : le document sur lequel
 * l'humain décide de publier annonçait donc un seuil auquel personne n'avait jugé. Un défaut
 * dupliqué se désynchronise au premier changement ; celui-ci ne peut plus.
 */
export const DEFAULT_JUDGE_THRESHOLD = 7.5;

/**
 * `JudgeDefinition.rubric` — « critères, ancres de notes, seuil » (docs/04).
 * Seuil par défaut {@link DEFAULT_JUDGE_THRESHOLD}, surchargeable par moule/options (docs/08 §1).
 */
export const judgeRubricSchema = z
  .object({
    mission: z.string().min(10),
    criteria: z.array(rubricCriterionSchema).min(1),
    threshold: scoreSchema.default(DEFAULT_JUDGE_THRESHOLD),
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
/**
 * Garde-fou chiffré de lisibilité (docs/08 §1 bis) — calculé par `packages/tribunal/
 * readability.ts` sur chaque `ChapterVersion`, AVANT tout appel LLM. Purement mécanique :
 * aucune variance entre deux exécutions.
 *
 * docs/08 §1 bis : « Les valeurs sont archivées dans `Edition.qualityReport` ». Sans ce
 * champ, `qualityReportSchema` étant `.strict()`, l'archivage exigé était IMPOSSIBLE —
 * l'exigence, déjà orpheline dans l'annexe 99 avant D-013, serait morte une seconde fois.
 */
export const readabilityMetricsSchema = z
  .object({
    /** Version mesurée : la lisibilité se suit chapitre par chapitre, pas en moyenne. */
    chapterPosition: z.number().int().min(0),
    /** Bornes de l'annexe 99 : ≈ 12 mots, jamais plus de 25. */
    // `.finite()` partout où il n'y a pas de `.max()` : `.min(0)` laisse passer `Infinity`,
    // que la sérialisation JSON transforme ensuite en `null`. Un indice « infini » ne
    // franchirait pas seulement toutes les bornes, il disparaîtrait du rapport.
    averageSentenceWords: z.number().finite().min(0),
    /** Part de phrases de plus de 25 mots, entre 0 et 1. */
    longSentenceRatio: z.number().min(0).max(1),
    averageWordLength: z.number().finite().min(0),
    /** Part de mots hors liste de fréquence du français, entre 0 et 1. */
    rareWordRatio: z.number().min(0).max(1),
    /** Termes du glossaire pour mille mots — densité de concepts nouveaux. */
    newConceptsPerThousandWords: z.number().finite().min(0),
    /** Indice de lisibilité adapté au français (Flesch adapté / Kandel-Moles). */
    readabilityIndex: z.number().finite(),
    /** Vrai si une borne est franchie : déclenche W3 SANS consommer de boucle de juge. */
    outOfBounds: z.boolean().default(false),
  })
  .strict();
export type ReadabilityMetrics = z.output<typeof readabilityMetricsSchema>;

export const qualityReportSchema = z
  .object({
    generatedAt: z.string().datetime(),
    locale: localeSchema,
    /** Indices mécaniques de lisibilité, une entrée par pièce mesurée (docs/08 §1 bis). */
    readability: z.array(readabilityMetricsSchema).default([]),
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
