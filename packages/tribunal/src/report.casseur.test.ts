/**
 * RELECTURE ADVERSARIALE — LE RAPPORT QUALITÉ (docs/17 §5, rôle « casseur »).
 *
 * `Edition.qualityReport` est « le document de confiance du checkpoint final » (docs/08
 * §4, ADR-9) : c'est SUR LUI que l'humain décide de publier. Ce fichier l'attaque avec les
 * lignes `Verdict` que le run bilingue et le re-jugement sur diff produisent RÉELLEMENT :
 * un même juge dans deux langues, des boucles non contiguës (1 puis 4), des charges dont
 * la colonne Json ne contient pas un tableau.
 *
 * Chaque test dit POURQUOI l'attaque est pertinente ; les défauts trouvés sont marqués
 * `DÉFAUT TROUVÉ` — ils échouent volontairement, c'est leur rôle.
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_JUDGE_THRESHOLD } from "@bookforge/shared";
import { buildQualityReport, type VerdictRow } from "./report";

function ligne(overrides: Partial<VerdictRow> = {}): VerdictRow {
  return {
    judgeKey: "J1-enfant",
    language: "fr",
    loop: 1,
    score: 9,
    passed: true,
    humanOverride: false,
    charges: [{}, {}, {}],
    targetType: "chapter_version",
    targetId: "chapitre:1",
    ...overrides,
  };
}

describe("un juge, deux langues — le run bilingue contre la clé d'agrégation", () => {
  it("garde le verdict de CHAQUE langue : un refus EN ne doit pas disparaître derrière un succès FR", () => {
    // DÉFAUT TROUVÉ (majeur) : la clé d'agrégation est `judgeKey|targetType|targetId` —
    // SANS la langue. Or un run bilingue (docs/06 : chaîne T2, juges EN sur la traduction)
    // rend pour le MÊME juge et le MÊME `targetId` (« chapitre:1 ») un verdict par langue.
    // À boucle égale, le premier lu écrase l'autre (`loop > connu.loop` est faux) : ici le
    // refus ANGLAIS à 6,2 disparaît entièrement du rapport — zéro refus bloquant affiché,
    // « Tous les juges bloquants sont satisfaits » — alors que le manuscrit EN est refusé.
    // Le document sur lequel l'humain PUBLIE ment sur la moitié du livre.
    // CORRECTION PROPOSÉE : inclure `language` dans la clé (`judgeKey|language|targetType|
    // targetId`), comme `Verdict` la porte déjà en base.
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [
        ligne({ language: "fr", score: 9.1, passed: true }),
        ligne({ language: "en", score: 6.2, passed: false }),
      ],
      thresholds: new Map([["J1-enfant", 8.5]]),
      blocking: new Set(["J1-enfant"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });

    expect(report.scores).toHaveLength(2);
    expect(report.totals.blockingFailures).toBe(1);
  });
});

describe("boucles non contiguës — le re-jugement sur diff (boucle 1 puis 4, N.5)", () => {
  it("prend la boucle 4 comme note finale et compte l'historique tel qu'il est numéroté", () => {
    // Le re-jugement sur diff écrit ses verdicts en boucle MAX+1 (= 4) pour que « dernier
    // verdict = note finale » reste vrai. Ce test fige les deux conséquences :
    // 1. la note finale est bien celle de la boucle 4 (le texte réellement fabriqué) ;
    // 2. `loops` et `totalLoops` lisent le NUMÉRO de boucle (4), pas le nombre de salves
    //    réellement payées (2) — le rapport SURESTIME donc l'historique sur les cibles
    //    re-jugées. C'est un biais d'affichage assumé tant que ce test le documente ;
    //    quiconque veut « le vrai compte » doit compter les lignes, pas lire `loops`.
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [
        ligne({ loop: 1, score: 7.4, passed: false, charges: [{}, {}] }),
        ligne({ loop: 4, score: 8.9, passed: true, charges: [{}, {}, {}] }),
      ],
      thresholds: new Map([["J1-enfant", 8.5]]),
      blocking: new Set(["J1-enfant"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });

    const score = report.scores[0];
    expect(score?.score).toBe(8.9);
    expect(score?.loops).toBe(4);
    expect(report.totals.totalLoops).toBe(4);
    // Les reproches de la boucle 1 sont réputés résolus : la boucle 4 a jugé un texte qui
    // les avait traités.
    expect(report.totals.chargesResolved).toBe(2);
    expect(report.totals.chargesRemaining).toBe(0);
  });
});

describe("charges non-tableau — la colonne Json ne promet rien", () => {
  it("compte 0 reproche pour un objet, une chaîne ou null, sans jamais lever", () => {
    // `Verdict.charges` est une colonne Json : une migration ratée, un verdict archivé par
    // une version antérieure ou un outil externe peuvent y laisser autre chose qu'un
    // tableau. Le rapport doit se construire quand même (c'est LE document du checkpoint),
    // et la tolérance a un prix qu'il faut voir : un verdict final REFUSÉ dont les charges
    // sont illisibles affiche `remainingCharges: 0` — un refus « sans aucun reproche »,
    // graphiquement rassurant. Figé ici pour que la tolérance reste un choix conscient.
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [
        ligne({ judgeKey: "J6-ennui", passed: false, score: 6, charges: { count: 5 } }),
        ligne({ judgeKey: "J7-originalite", passed: false, score: 6, charges: "trois reproches" }),
        ligne({ judgeKey: "J9-langue", passed: false, score: 6, charges: null }),
      ],
      thresholds: new Map(),
      blocking: new Set(["J6-ennui", "J7-originalite", "J9-langue"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });

    expect(report.totals.blockingFailures).toBe(3);
    expect(report.totals.chargesRemaining).toBe(0);
    for (const score of report.scores) {
      expect(score.remainingCharges).toBe(0);
    }
  });

  it("applique LE MÊME seuil par défaut que le reste de la chaîne à un juge absent de la table", () => {
    // La table des seuils vient de `loadJudges` ; un verdict d'un juge retiré du moule
    // entre deux exécutions n'y figure plus. Le repli (docs/08 §1) évite un rapport qui
    // refuse de se construire — et ce test évite qu'un futur refactor le remplace par
    // `undefined`, que `qualityReportSchema` rejetterait au moment précis du checkpoint.
    //
    // Le repli est comparé à LA constante partagée, jamais à un chiffre recopié : ce test
    // était écrit `toBe(8.5)` et il est resté vert pendant que D-068 abaissait le seuil
    // partout ailleurs — verrouillant, au lieu de la dénoncer, la seule copie oubliée.
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [ligne({ judgeKey: "J99-disparu" })],
      thresholds: new Map(),
      blocking: new Set(),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });
    expect(report.scores[0]?.threshold).toBe(DEFAULT_JUDGE_THRESHOLD);
  });
});
