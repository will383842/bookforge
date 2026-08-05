/**
 * Étalonnage des juges (docs/08 §2.2) — `bookforge calibrate`.
 *
 * « Fait noter par chaque juge un corpus de textes de qualité connue (vos livres exemples
 * notés par VOUS + fixtures) et affiche l'écart juge/humain. Les seuils se règlent sur ces
 * données, pas au doigt mouillé. À refaire quand les gabarits de juges changent. »
 *
 * Ce module rend des DONNÉES ; il ne règle rien lui-même. Régler un seuil reste un geste
 * humain (docs/08 §2.3 : « AUCUN abaissement automatique de seuil, jamais ») — l'outil
 * montre l'écart, l'humain décide.
 */

import type { LlmGateway } from "@bookforge/llm";
import { runJudge, type JudgeInfo } from "./verdict";

/** Un texte du corpus d'étalonnage, avec la note HUMAINE qui fait référence. */
export interface CalibrationSample {
  id: string;
  title: string;
  text: string;
  /** Note humaine, par clé de juge — seuls les juges notés ici sont étalonnés dessus. */
  humanScores: Readonly<Record<string, number>>;
}

export interface CalibrationEntry {
  judgeKey: string;
  sampleId: string;
  humanScore: number;
  judgeScore: number;
  /** Positif : le juge est plus généreux que l'humain — la complaisance mesurée. */
  gap: number;
}

export interface CalibrationReport {
  entries: CalibrationEntry[];
  /** Écart moyen par juge — le chiffre qu'on regarde pour régler un seuil. */
  byJudge: { judgeKey: string; meanGap: number; samples: number }[];
  /** Échecs d'appel, nommés : un juge qui n'a pas pu noter n'est pas un juge à écart nul. */
  failures: { judgeKey: string; sampleId: string; reason: string }[];
}

/**
 * Fait noter le corpus par les juges et mesure l'écart.
 *
 * Chaque couple (juge, texte noté par l'humain pour CE juge) donne une entrée. Un texte
 * sans note humaine pour un juge n'est pas noté par ce juge : l'écart ne se mesure que là
 * où il existe une référence.
 */
export async function calibrateJudges(
  gateway: LlmGateway,
  judges: readonly JudgeInfo[],
  corpus: readonly CalibrationSample[],
): Promise<CalibrationReport> {
  const entries: CalibrationEntry[] = [];
  const failures: CalibrationReport["failures"] = [];

  for (const judge of judges) {
    for (const sample of corpus) {
      const humanScore = sample.humanScores[judge.key];
      if (humanScore === undefined) continue;

      const outcome = await runJudge(gateway, {
        judge,
        target: {
          targetType: "chapter_version",
          targetId: `calibration:${sample.id}`,
          text: sample.text,
        },
        meta: { stepKey: `CALIBRATE:${judge.key}:${sample.id}` },
      });

      if (!outcome.ok || outcome.score === undefined) {
        failures.push({
          judgeKey: judge.key,
          sampleId: sample.id,
          reason: outcome.failure ?? "verdict sans note",
        });
        continue;
      }
      entries.push({
        judgeKey: judge.key,
        sampleId: sample.id,
        humanScore,
        judgeScore: outcome.score,
        gap: Math.round((outcome.score - humanScore) * 10) / 10,
      });
    }
  }

  const parJuge = new Map<string, { total: number; n: number }>();
  for (const entry of entries) {
    const agg = parJuge.get(entry.judgeKey) ?? { total: 0, n: 0 };
    agg.total += entry.gap;
    agg.n += 1;
    parJuge.set(entry.judgeKey, agg);
  }

  return {
    entries,
    byJudge: [...parJuge.entries()].map(([judgeKey, agg]) => ({
      judgeKey,
      meanGap: Math.round((agg.total / agg.n) * 100) / 100,
      samples: agg.n,
    })),
    failures,
  };
}
