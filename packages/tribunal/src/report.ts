/**
 * Le rapport qualité (docs/08 §4) — « le document de confiance du checkpoint final ».
 *
 * « `Edition.qualityReport` agrège tout : notes finales par juge, historique des boucles,
 * reproches résolus/subsistants, overrides humains, comparaisons d'étalonnage. »
 *
 * Le rapport est CONSTRUIT depuis les lignes `Verdict`, jamais tenu à jour au fil de
 * l'eau : un agrégat entretenu à la main finit toujours par diverger de sa source, et ce
 * document est précisément celui sur lequel l'humain décide de publier (ADR-9). Il est
 * parsé par son schéma avant d'être rendu — c'est une colonne `Json` (docs/04).
 */

import {
  DEFAULT_JUDGE_THRESHOLD,
  qualityReportSchema,
  type QualityReport,
  type ReadabilityMetrics as SharedReadabilityMetrics,
} from "@bookforge/shared";

/** Vue d'une ligne `Verdict`, telle qu'elle sort de la base. */
export interface VerdictRow {
  judgeKey: string;
  language: string;
  loop: number;
  score: number;
  passed: boolean;
  humanOverride: boolean;
  charges: unknown;
  targetType: string;
  targetId: string;
}

export interface BuildReportInput {
  locale: "fr" | "en";
  verdicts: readonly VerdictRow[];
  /** Seuils effectifs par juge — celui du moule s'il surcharge (docs/08 §1). */
  thresholds: ReadonlyMap<string, number>;
  /** Juges bloquants — pour compter les échecs qui comptent. */
  blocking: ReadonlySet<string>;
  readability?: readonly SharedReadabilityMetrics[];
  calibration?: readonly { judgeKey: string; humanScore: number; judgeScore: number }[];
  doubleJury?: { run: boolean; judgeKeys: string[]; passed: boolean };
  generatedAt: Date;
}

/**
 * Agrège les verdicts d'un run en rapport qualité.
 *
 * La note FINALE d'un juge est celle de sa DERNIÈRE boucle sur chaque cible — c'est le
 * verdict qui a permis (ou refusé) la convergence. Les boucles précédentes ne disparaissent
 * pas : elles sont l'« historique des boucles » du document, comptées dans `totals`.
 */
export function buildQualityReport(input: BuildReportInput): QualityReport {
  // Dernier verdict par (juge, LANGUE, cible) : la note qui fait foi.
  //
  // La langue fait partie de la clé, et ce n'est pas un détail : un run bilingue rend pour
  // le MÊME juge et le MÊME `targetId` un verdict par langue (docs/08 §1 : « la version
  // anglaise passe devant le Tribunal COMPLET »). Sans elle, à boucle égale, le premier lu
  // écrasait l'autre — un refus ANGLAIS disparaissait derrière un succès français, et le
  // document sur lequel l'humain publie (ADR-9) mentait sur la moitié du livre.
  const cleDe = (verdict: VerdictRow): string =>
    `${verdict.judgeKey}|${verdict.language}|${verdict.targetType}|${verdict.targetId}`;

  const finals = new Map<string, VerdictRow>();
  for (const verdict of input.verdicts) {
    const cle = cleDe(verdict);
    const connu = finals.get(cle);
    if (connu === undefined || verdict.loop > connu.loop) finals.set(cle, verdict);
  }

  // Boucles par (juge, langue, cible) — l'historique.
  const boucles = new Map<string, number>();
  for (const verdict of input.verdicts) {
    const cle = cleDe(verdict);
    boucles.set(cle, Math.max(boucles.get(cle) ?? 0, verdict.loop));
  }

  const scores = [...finals.entries()].map(([cle, verdict]) => ({
    judgeKey: verdict.judgeKey,
    locale: verdict.language as "fr" | "en",
    score: verdict.score,
    threshold: input.thresholds.get(verdict.judgeKey) ?? DEFAULT_JUDGE_THRESHOLD,
    passed: verdict.passed,
    loops: boucles.get(cle) ?? verdict.loop,
    humanOverride: verdict.humanOverride,
    remainingCharges: verdict.passed ? 0 : compterCharges(verdict.charges),
  }));

  // Reproches : ceux des boucles NON finales sont réputés résolus (la boucle suivante a eu
  // lieu parce qu'on les a traités) ; ceux d'un verdict final refusé subsistent.
  let resolues = 0;
  let restantes = 0;
  for (const verdict of input.verdicts) {
    const cle = cleDe(verdict);
    const final = finals.get(cle);
    const nb = compterCharges(verdict.charges);
    if (verdict === final && !verdict.passed && !verdict.humanOverride) restantes += nb;
    else if (verdict !== final) resolues += nb;
  }

  const echecsBloquants = scores.filter(
    (score) => input.blocking.has(score.judgeKey) && !score.passed && !score.humanOverride,
  );

  const synthese =
    `${scores.length} verdict(s) finaux, ${echecsBloquants.length} refus bloquant(s) ` +
    `non arbitré(s), ${scores.filter((s) => s.humanOverride).length} arbitrage(s) humain(s). ` +
    (echecsBloquants.length === 0
      ? "Tous les juges bloquants sont satisfaits."
      : `Refus : ${echecsBloquants.map((score) => score.judgeKey).join(", ")}.`);

  return qualityReportSchema.parse({
    generatedAt: input.generatedAt.toISOString(),
    locale: input.locale,
    readability: input.readability ?? [],
    scores,
    summary: synthese,
    totals: {
      judgesRun: finals.size,
      blockingFailures: echecsBloquants.length,
      totalLoops: [...boucles.values()].reduce((total, loops) => total + loops, 0),
      chargesResolved: resolues,
      chargesRemaining: restantes,
      humanOverrides: scores.filter((score) => score.humanOverride).length,
    },
    calibration: input.calibration ?? [],
    doubleJury: input.doubleJury ?? { run: false, judgeKeys: [], passed: false },
  });
}

function compterCharges(charges: unknown): number {
  return Array.isArray(charges) ? charges.length : 0;
}
