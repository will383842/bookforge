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
  /**
   * Ce que le texte EST. Un extrait isolé est un `chapter_version` ; un texte qui porte
   * plusieurs chapitres — ou leurs coutures — est un `book`.
   *
   * Ce champ n'est pas décoratif : chaque grille déclare les cibles qu'elle accepte
   * (`rubric.targets`), et J17 n'accepte que `book` parce qu'il juge la LECTURE CONTINUE,
   * pas un chapitre isolé (docs/08 §1). Sans ce champ, tout le corpus était soumis en
   * `chapter_version` et J17 notait des coutures inexistantes.
   */
  targetType?: "chapter_version" | "book" | "asset" | "audio_segment" | "artifact";
  /** Contrat de lecture (S5) — la promesse contre laquelle le juge note. */
  readingContract?: string;
  /** Contexte propre au juge (coutures pour J17, FactBase pour J3 — docs/08 §1). */
  extraContext?: string;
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
  /**
   * Couples ÉCARTÉS avant tout appel : la grille du juge n'accepte pas ce que le texte est.
   *
   * Ils ne sont ni des réussites ni des échecs — ils n'auraient jamais dû être mesurés. Les
   * distinguer est tout l'objet du correctif : mesurés en silence, ils produisaient un écart
   * chiffré, crédible, et dépourvu de sens.
   */
  notApplicable: { judgeKey: string; sampleId: string; reason: string }[];
}

/**
 * Fait noter le corpus par les juges et mesure l'écart.
 *
 * Chaque couple (juge, texte noté par l'humain pour CE juge) donne une entrée. Un texte
 * sans note humaine pour un juge n'est pas noté par ce juge : l'écart ne se mesure que là
 * où il existe une référence.
 */
/**
 * Ce que l'étalonnage dit PENDANT qu'il travaille.
 *
 * Un étalonnage réel dure plus d'une heure et n'affichait rien avant la dernière seconde :
 * impossible de distinguer une mesure qui avance d'un processus mort. Trois exécutions ont
 * été interrompues sans qu'on sache jamais où elles en étaient.
 */
export interface CalibrationProgress {
  judgeKey: string;
  sampleId: string;
  kind: "measured" | "failed" | "not-applicable";
  /** Couples traités, sur le total à traiter — connu d'avance, donc annonçable. */
  done: number;
  total: number;
  /** Note du juge et écart, quand la mesure a abouti. */
  judgeScore?: number;
  gap?: number;
}

export async function calibrateJudges(
  gateway: LlmGateway,
  judges: readonly JudgeInfo[],
  corpus: readonly CalibrationSample[],
  options: { onProgress?: (progress: CalibrationProgress) => void } = {},
): Promise<CalibrationReport> {
  const entries: CalibrationEntry[] = [];
  const failures: CalibrationReport["failures"] = [];
  const notApplicable: CalibrationReport["notApplicable"] = [];

  // Le total est connu AVANT de commencer : c'est le nombre de couples (juge, texte noté
  // pour ce juge). L'annoncer permet de dire « 12 sur 84 » plutôt que « ça travaille ».
  const total = judges.reduce(
    (somme, judge) =>
      somme + corpus.filter((sample) => sample.humanScores[judge.key] !== undefined).length,
    0,
  );
  let done = 0;
  const signaler = (progress: Omit<CalibrationProgress, "done" | "total">): void => {
    done += 1;
    options.onProgress?.({ ...progress, done, total });
  };

  for (const judge of judges) {
    for (const sample of corpus) {
      const humanScore = sample.humanScores[judge.key];
      if (humanScore === undefined) continue;

      const targetType = sample.targetType ?? "chapter_version";

      // LA GRILLE DÉCIDE DE CE QU'ELLE PEUT JUGER. J17 déclare `targets: ["book"]` : il
      // note la lecture continue, pas un chapitre isolé. Soumis à un extrait, il notait
      // des coutures absentes — et rendait un écart de −3,25 qui passait pour une sévérité
      // excessive alors qu'il ne mesurait rien. Un appel qu'on n'a pas le droit de faire
      // ne se fait pas : il coûterait du quota pour produire un chiffre trompeur.
      if (!judge.rubric.targets.includes(targetType)) {
        notApplicable.push({
          judgeKey: judge.key,
          sampleId: sample.id,
          reason: `la grille n'accepte que ${judge.rubric.targets.join(", ")} — ce texte est un ${targetType}`,
        });
        signaler({ judgeKey: judge.key, sampleId: sample.id, kind: "not-applicable" });
        continue;
      }

      const outcome = await runJudge(gateway, {
        judge,
        target: {
          targetType,
          targetId: `calibration:${sample.id}`,
          text: sample.text,
          readingContract: sample.readingContract,
          extraContext: sample.extraContext,
        },
        meta: { stepKey: `CALIBRATE:${judge.key}:${sample.id}` },
      });

      if (!outcome.ok || outcome.score === undefined) {
        failures.push({
          judgeKey: judge.key,
          sampleId: sample.id,
          reason: outcome.failure ?? "verdict sans note",
        });
        signaler({ judgeKey: judge.key, sampleId: sample.id, kind: "failed" });
        continue;
      }
      const gap = Math.round((outcome.score - humanScore) * 10) / 10;
      entries.push({
        judgeKey: judge.key,
        sampleId: sample.id,
        humanScore,
        judgeScore: outcome.score,
        gap,
      });
      signaler({
        judgeKey: judge.key,
        sampleId: sample.id,
        kind: "measured",
        judgeScore: outcome.score,
        gap,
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
    notApplicable,
  };
}
