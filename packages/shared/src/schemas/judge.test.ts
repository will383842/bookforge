/**
 * Schémas zod du Tribunal (docs/08) — « fixtures valides ET invalides » (docs/16 §1).
 *
 * Les fixtures valides sont calquées sur les grilles RÉELLEMENT seedées
 * (`packages/db/src/seed/judges.ts`) : ici J1 « Juge Enfant de 10 ans », juge bloquant,
 * comparatif, dont le seuil est surchargé à 9 « si le titre promet la simplicité »
 * (docs/08 §1).
 *
 * Les notes sont le cœur du Tribunal : partout où `scoreSchema` est employé, les quatre
 * points de contrôle (0, 10, -0,1, 10,1) sont vérifiés.
 */

import { describe, expect, it } from "vitest";
import {
  chargeSchema,
  chargesSchema,
  judgeRubricSchema,
  judgeScoreSchema,
  qualityReportSchema,
  rubricCriterionSchema,
  scoreAnchorSchema,
} from "./judge";

/* ------------------------------------------------------------------------ outillage */

/** Les quatre points de contrôle d'un `scoreSchema` : 0 et 10 dedans, -0,1 et 10,1 dehors. */
interface Bounds {
  zero: boolean;
  ten: boolean;
  justBelow: boolean;
  justAbove: boolean;
}

const IN_BOUNDS: Bounds = { zero: true, ten: true, justBelow: false, justAbove: false };

function boundsOf(accepts: (score: number) => boolean): Bounds {
  return {
    zero: accepts(0),
    ten: accepts(10),
    justBelow: accepts(-0.1),
    justAbove: accepts(10.1),
  };
}

/* ------------------------------------------------------------------------ fixtures */

/** Une ancre réelle : « 6/10 = un lecteur motivé finit le chapitre… » (docs/08 §2). */
function anchor(): Record<string, unknown> {
  return { score: 6, meaning: "Une ou deux phrases par page demandent une relecture." };
}

/** Le critère « comprehension » de J1-enfant FR, tel qu'il est seedé. */
function criterion(): Record<string, unknown> {
  return {
    key: "comprehension",
    label: "Compréhension immédiate",
    weight: 0.5,
    anchors: [
      { score: 3, meaning: "Plus de cinq phrases par page sont incompréhensibles sans relire." },
      { score: 6, meaning: "Une ou deux phrases par page demandent une relecture." },
      { score: 9, meaning: "Tout se comprend à la première lecture, passages techniques compris." },
    ],
  };
}

/** La grille complète de J1-enfant FR (bloquant, comparatif, seuil surchargé à 9). */
function rubric(): Record<string, unknown> {
  return {
    mission:
      "Simuler un lecteur de 10 ans : citer chaque phrase incomprise, et mesurer longueur des phrases, mots rares, densité de concepts.",
    criteria: [
      criterion(),
      {
        key: "phrases",
        label: "Longueur et simplicité des phrases",
        weight: 0.25,
        anchors: [
          {
            score: 3,
            meaning: "Phrases de plus de 30 mots fréquentes, plusieurs idées par phrase.",
          },
          { score: 6, meaning: "Moyenne autour de 18 mots, quelques phrases dépassent 25 mots." },
          { score: 9, meaning: "Moyenne de 12 mots, jamais plus de 25 (annexe 99 D.3)." },
        ],
      },
    ],
    threshold: 9,
    minCharges: 3,
    targets: ["chapter_version", "book"],
    comparative: true,
    multimodal: false,
  };
}

/** Un reproche conforme à l'anti-complaisance : citation EXACTE + localisation (docs/08 §2). */
function charge(): Record<string, unknown> {
  return {
    criterion: "comprehension",
    severity: "important",
    quote: "L'orchestration événementielle idempotente conditionne la scalabilité du pipeline.",
    location: "Chapitre 2, paragraphe 4",
    explanation:
      "Trois concepts abstraits s'enchaînent sans analogie : un lecteur de 10 ans décroche.",
    suggestion:
      "Découper en deux phrases et introduire une analogie du quotidien avant le mot exact.",
  };
}

/** La note finale d'un juge dans le rapport (docs/08 §4). */
function judgeScore(): Record<string, unknown> {
  return {
    judgeKey: "J1-enfant",
    locale: "fr",
    score: 9.2,
    threshold: 9,
    passed: true,
    loops: 2,
    humanOverride: false,
    remainingCharges: 0,
  };
}

/** Les compteurs agrégés du rapport (docs/08 §4). */
function totals(): Record<string, unknown> {
  return {
    judgesRun: 12,
    blockingFailures: 0,
    totalLoops: 3,
    chargesResolved: 9,
    chargesRemaining: 0,
    humanOverrides: 0,
  };
}

/** Rapport minimal : seuls les champs sans valeur par défaut. */
function minimalReport(): Record<string, unknown> {
  return {
    generatedAt: "2026-08-03T09:12:00.000Z",
    locale: "fr",
    summary: "Édition FR conforme : 12 juges lancés, aucun échec bloquant, 3 boucles au total.",
    totals: totals(),
  };
}

/** Rapport complet : notes, étalonnage (docs/08 §2) et double jury final (N.5). */
function fullReport(): Record<string, unknown> {
  return {
    ...minimalReport(),
    scores: [
      judgeScore(),
      {
        judgeKey: "J6-ennui",
        locale: "fr",
        score: 8.6,
        threshold: 8.5,
        passed: true,
        loops: 3,
        humanOverride: true,
        remainingCharges: 1,
      },
    ],
    calibration: [{ judgeKey: "J1-enfant", humanScore: 8.5, judgeScore: 9.2 }],
    doubleJury: {
      run: true,
      judgeKeys: ["J1-enfant", "J4-coherence", "J6-ennui", "J7-originalite"],
      passed: true,
    },
  };
}

/* ------------------------------------------------------------------ scoreAnchorSchema */

describe("scoreAnchorSchema — ancres de notes (docs/08 §2)", () => {
  it("accepte une ancre réelle « note + exemple concret »", () => {
    const result = scoreAnchorSchema.safeParse(anchor());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.score).toBe(6);
  });

  it("tient les bornes exactes de la note : 0 et 10 dedans, -0,1 et 10,1 dehors", () => {
    expect(
      boundsOf((score) => scoreAnchorSchema.safeParse({ ...anchor(), score }).success),
    ).toEqual(IN_BOUNDS);
  });

  it("refuse un adjectif en guise d'ancre : docs/08 §2 exige un exemple concret", () => {
    // « pas par des adjectifs » : `meaning` est contraint à 10 caractères minimum.
    expect(scoreAnchorSchema.safeParse({ score: 6, meaning: "Correct." }).success).toBe(false);
    expect(scoreAnchorSchema.safeParse({ score: 6, meaning: "" }).success).toBe(false);
  });

  it("refuse une ancre sans note, sans signification, ou avec une clé inconnue (.strict)", () => {
    expect(scoreAnchorSchema.safeParse({ meaning: anchor().meaning }).success).toBe(false);
    expect(scoreAnchorSchema.safeParse({ score: 6 }).success).toBe(false);
    expect(scoreAnchorSchema.safeParse({ ...anchor(), comment: "note interne" }).success).toBe(
      false,
    );
  });

  it("refuse une note qui n'est pas un nombre", () => {
    expect(scoreAnchorSchema.safeParse({ ...anchor(), score: "6" }).success).toBe(false);
    expect(scoreAnchorSchema.safeParse({ ...anchor(), score: null }).success).toBe(false);
  });
});

/* --------------------------------------------------------------- rubricCriterionSchema */

describe("rubricCriterionSchema — un critère de grille (docs/04 `JudgeDefinition.rubric`)", () => {
  it("accepte le critère « comprehension » de J1 et applique le poids par défaut 1", () => {
    const result = rubricCriterionSchema.safeParse(criterion());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.weight).toBe(0.5);

    const { weight: _omis, ...sansPoids } = criterion();
    const parDefaut = rubricCriterionSchema.safeParse(sansPoids);
    expect(parDefaut.success).toBe(true);
    if (parDefaut.success) expect(parDefaut.data.weight).toBe(1);
  });

  it("refuse un critère sans libellé (label vide ou absent)", () => {
    expect(rubricCriterionSchema.safeParse({ ...criterion(), label: "" }).success).toBe(false);
    const { label: _omis, ...sansLibelle } = criterion();
    expect(rubricCriterionSchema.safeParse(sansLibelle).success).toBe(false);
  });

  it("refuse un critère sans clé", () => {
    expect(rubricCriterionSchema.safeParse({ ...criterion(), key: "" }).success).toBe(false);
  });

  it("exige au moins deux ancres : une grille à une seule ancre n'est pas ancrée", () => {
    expect(rubricCriterionSchema.safeParse({ ...criterion(), anchors: [] }).success).toBe(false);
    expect(rubricCriterionSchema.safeParse({ ...criterion(), anchors: [anchor()] }).success).toBe(
      false,
    );
    expect(
      rubricCriterionSchema.safeParse({ ...criterion(), anchors: [anchor(), anchor()] }).success,
    ).toBe(true);
  });

  it("propage les bornes de note à l'intérieur des ancres", () => {
    expect(
      boundsOf(
        (score) =>
          rubricCriterionSchema.safeParse({
            ...criterion(),
            anchors: [{ ...anchor(), score }, anchor()],
          }).success,
      ),
    ).toEqual(IN_BOUNDS);
  });

  it("borne le poids relatif à [0, 1]", () => {
    expect(rubricCriterionSchema.safeParse({ ...criterion(), weight: 0 }).success).toBe(true);
    expect(rubricCriterionSchema.safeParse({ ...criterion(), weight: 1 }).success).toBe(true);
    expect(rubricCriterionSchema.safeParse({ ...criterion(), weight: -0.1 }).success).toBe(false);
    expect(rubricCriterionSchema.safeParse({ ...criterion(), weight: 1.1 }).success).toBe(false);
  });

  it("refuse une clé inconnue dans un critère (.strict)", () => {
    expect(rubricCriterionSchema.safeParse({ ...criterion(), poids: 0.5 }).success).toBe(false);
  });
});

/* ------------------------------------------------------------------ judgeRubricSchema */

describe("judgeRubricSchema — grille ancrée d'un juge (docs/08 §1)", () => {
  it("accepte la grille réelle de J1-enfant FR (seuil surchargé à 9, juge comparatif)", () => {
    const result = judgeRubricSchema.safeParse(rubric());
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.threshold).toBe(9);
    expect(result.data.comparative).toBe(true);
    expect(result.data.multimodal).toBe(false);
    expect(result.data.criteria).toHaveLength(2);
    expect(result.data.targets).toEqual(["chapter_version", "book"]);
  });

  it("applique les défauts de docs/08 §1 : seuil 7,0 (D-125), minCharges 3, ni comparatif ni multimodal", () => {
    const result = judgeRubricSchema.safeParse({
      mission: rubric().mission,
      criteria: [criterion()],
      targets: ["chapter_version"],
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    // 8,5 jusqu'au 2026-08-12 (D-068), puis 7,5 jusqu'au 2026-08-15 (D-125) : DEUX
    // arbitrages de Will, pour la raison écrite ici la première fois — « un seuil qu'aucune
    // production n'atteint ne mesure plus la qualité, il bloque la sortie ». Le premier
    // abaissement n'était pas allé assez bas : à 7,5, le livre pilote a rendu 230 verdicts
    // de chapitre et ZÉRO passage, et ses neuf chapitres sont tous partis en arbitrage
    // humain. Un contrôle automatique que rien ne franchit n'est plus un contrôle, c'est une
    // formalité qui coûte trois boucles de réécriture avant de rendre la main.
    expect(result.data.threshold).toBe(7.0);
    expect(result.data.minCharges).toBe(3);
    expect(result.data.comparative).toBe(false);
    expect(result.data.multimodal).toBe(false);
  });

  it("accepte la forme d'un juge multimodal sur asset (J11 : targets ['asset'], minCharges 1)", () => {
    const result = judgeRubricSchema.safeParse({
      ...rubric(),
      targets: ["asset"],
      minCharges: 1,
      comparative: false,
      multimodal: true,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.multimodal).toBe(true);
  });

  it("tient les bornes exactes du seuil : 0 et 10 dedans, -0,1 et 10,1 dehors", () => {
    expect(
      boundsOf((threshold) => judgeRubricSchema.safeParse({ ...rubric(), threshold }).success),
    ).toEqual(IN_BOUNDS);
  });

  it("refuse un seuil incohérent : au-dessus de 10, négatif, ou non numérique", () => {
    expect(judgeRubricSchema.safeParse({ ...rubric(), threshold: 11 }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), threshold: 85 }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), threshold: -1 }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), threshold: "8.5" }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), threshold: null }).success).toBe(false);
  });

  it("exige au moins un critère et au moins une cible", () => {
    expect(judgeRubricSchema.safeParse({ ...rubric(), criteria: [] }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), targets: [] }).success).toBe(false);
  });

  it("refuse une cible hors de la table de docs/08 §3", () => {
    expect(judgeRubricSchema.safeParse({ ...rubric(), targets: ["cover"] }).success).toBe(false);
    expect(
      judgeRubricSchema.safeParse({ ...rubric(), targets: ["chapter_version", "chapitre"] })
        .success,
    ).toBe(false);
  });

  it("exige une obligation de charge d'au moins 1 reproche, entière (docs/08 §2)", () => {
    expect(judgeRubricSchema.safeParse({ ...rubric(), minCharges: 1 }).success).toBe(true);
    expect(judgeRubricSchema.safeParse({ ...rubric(), minCharges: 0 }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), minCharges: -3 }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), minCharges: 2.5 }).success).toBe(false);
  });

  it("refuse une mission absente ou réduite à un adjectif", () => {
    const { mission: _omis, ...sansMission } = rubric();
    expect(judgeRubricSchema.safeParse(sansMission).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), mission: "Juger." }).success).toBe(false);
  });

  it("refuse une clé inconnue dans la grille (.strict) — y compris `blocking`", () => {
    // `blocking` est une colonne de `JudgeDefinition` (docs/04), PAS un champ de la
    // grille : l'y glisser doit échouer plutôt que d'être silencieusement ignoré.
    expect(judgeRubricSchema.safeParse({ ...rubric(), blocking: true }).success).toBe(false);
    expect(judgeRubricSchema.safeParse({ ...rubric(), seuil: 9 }).success).toBe(false);
  });

  it("refuse une grille qui n'est pas un objet", () => {
    expect(judgeRubricSchema.safeParse(null).success).toBe(false);
    expect(judgeRubricSchema.safeParse([rubric()]).success).toBe(false);
    expect(judgeRubricSchema.safeParse("J1-enfant").success).toBe(false);
  });
});

/* ---------------------------------------------------------------------- chargeSchema */

describe("chargeSchema — un reproche (docs/08 §2, anti-complaisance)", () => {
  it("accepte un reproche complet, et rend `suggestion` facultative", () => {
    expect(chargeSchema.safeParse(charge()).success).toBe(true);
    const { suggestion: _omis, ...sansSuggestion } = charge();
    expect(chargeSchema.safeParse(sansSuggestion).success).toBe(true);
  });

  it("exige une citation : « chaque reproche doit contenir une citation exacte »", () => {
    expect(chargeSchema.safeParse({ ...charge(), quote: "" }).success).toBe(false);
    const { quote: _omis, ...sansCitation } = charge();
    expect(chargeSchema.safeParse(sansCitation).success).toBe(false);
  });

  it("exige une localisation, une explication et un critère non vides", () => {
    expect(chargeSchema.safeParse({ ...charge(), location: "" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...charge(), explanation: "" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...charge(), criterion: "" }).success).toBe(false);
  });

  it("refuse une gravité hors de l'échelle mineur/important/majeur", () => {
    expect(chargeSchema.safeParse({ ...charge(), severity: "critique" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...charge(), severity: "major" }).success).toBe(false);
    expect(chargeSchema.safeParse({ ...charge(), severity: 2 }).success).toBe(false);
    for (const severity of ["mineur", "important", "majeur"]) {
      expect(chargeSchema.safeParse({ ...charge(), severity }).success).toBe(true);
    }
  });

  it("refuse une clé inconnue dans un reproche (.strict)", () => {
    expect(chargeSchema.safeParse({ ...charge(), citation: "…" }).success).toBe(false);
  });
});

/* --------------------------------------------------------------------- chargesSchema */

describe("chargesSchema — `Verdict.charges` (docs/04)", () => {
  it("accepte une liste de reproches et refuse ce qui n'est pas un tableau d'objets valides", () => {
    expect(chargesSchema.safeParse([charge(), { ...charge(), severity: "majeur" }]).success).toBe(
      true,
    );
    expect(chargesSchema.safeParse({ charges: [charge()] }).success).toBe(false);
    expect(chargesSchema.safeParse(["reproche"]).success).toBe(false);
    expect(chargesSchema.safeParse(null).success).toBe(false);
  });

  it("invalide toute la liste dès qu'un seul reproche est mal formé", () => {
    const mauvaise = [charge(), { ...charge(), quote: "" }];
    expect(chargesSchema.safeParse(mauvaise).success).toBe(false);
    const result = chargesSchema.safeParse(mauvaise);
    if (!result.success) expect(result.error.issues[0]?.path[0]).toBe(1);
  });

  it("LIMITE — un tableau de charges VIDE passe : l'obligation de charge n'est portée que par la grille", () => {
    // docs/08 §2 impose une « obligation de charge : nombre minimal de reproches
    // cités », et `judgeRubricSchema.minCharges` vaut 3 par défaut. `chargesSchema`
    // n'a lui aucun `.min()` : un verdict sans le moindre reproche est structurellement
    // valide, et seule la comparaison avec `rubric.minCharges` au moment du jugement
    // peut le rejeter. Ce test fige le contrat réel pour que le paquet `tribunal`
    // sache qu'il DOIT faire cette vérification lui-même.
    expect(chargesSchema.safeParse([]).success).toBe(true);
    const grille = judgeRubricSchema.safeParse(rubric());
    expect(grille.success).toBe(true);
    if (grille.success) expect(grille.data.minCharges).toBeGreaterThanOrEqual(1);
  });
});

/* ----------------------------------------------------------------- judgeScoreSchema */

describe("judgeScoreSchema — note finale d'un juge (docs/08 §4)", () => {
  it("accepte une note réelle et applique ses défauts (pas d'override, 0 reproche subsistant)", () => {
    const { humanOverride: _o, remainingCharges: _r, ...minimal } = judgeScore();
    const result = judgeScoreSchema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.humanOverride).toBe(false);
    expect(result.data.remainingCharges).toBe(0);
  });

  it("tient les bornes exactes de la note ET du seuil", () => {
    expect(
      boundsOf((score) => judgeScoreSchema.safeParse({ ...judgeScore(), score }).success),
    ).toEqual(IN_BOUNDS);
    expect(
      boundsOf((threshold) => judgeScoreSchema.safeParse({ ...judgeScore(), threshold }).success),
    ).toEqual(IN_BOUNDS);
  });

  it("refuse un verdict d'un juge inexistant : clé de juge vide ou absente", () => {
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), judgeKey: "" }).success).toBe(false);
    const { judgeKey: _omis, ...sansJuge } = judgeScore();
    expect(judgeScoreSchema.safeParse(sansJuge).success).toBe(false);
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), judgeKey: 1 }).success).toBe(false);
  });

  it("LIMITE — une clé de juge non vide mais inconnue du seed passe (aucun registre des 22 juges)", () => {
    // Les 44 `JudgeDefinition` vivent dans `packages/db/src/seed/judges.ts` ;
    // `packages/shared` n'expose aucune liste de clés, donc `judgeKey` reste une chaîne
    // libre. L'intégrité référentielle est assurée par la FK Prisma `Verdict.judgeId`,
    // pas par ce schéma.
    expect(
      judgeScoreSchema.safeParse({ ...judgeScore(), judgeKey: "J99-inexistant" }).success,
    ).toBe(true);
  });

  it("refuse une langue hors FR/EN (la langue est une dimension, docs/04 §2)", () => {
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), locale: "de" }).success).toBe(false);
    const { locale: _omis, ...sansLangue } = judgeScore();
    expect(judgeScoreSchema.safeParse(sansLangue).success).toBe(false);
  });

  it("exige au moins une boucle, entière (convergence bornée à 3, docs/08 §2)", () => {
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), loops: 1 }).success).toBe(true);
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), loops: 3 }).success).toBe(true);
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), loops: 0 }).success).toBe(false);
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), loops: 1.5 }).success).toBe(false);
  });

  it("refuse un nombre négatif de reproches subsistants et un `passed` non booléen", () => {
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), remainingCharges: -1 }).success).toBe(
      false,
    );
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), passed: "oui" }).success).toBe(false);
  });

  it("refuse une clé inconnue dans une note de juge (.strict)", () => {
    expect(judgeScoreSchema.safeParse({ ...judgeScore(), note: 9.2 }).success).toBe(false);
  });

  it("représente un échec sous le seuil sans jamais l'abaisser automatiquement", () => {
    // docs/08 §2 : « AUCUN abaissement automatique de seuil, jamais. » Un échec est donc
    // une note SOUS un seuil intact, éventuellement arbitré à la main (`humanOverride`).
    const echec = judgeScoreSchema.safeParse({
      ...judgeScore(),
      score: 7.4,
      threshold: 9,
      passed: false,
      loops: 3,
      remainingCharges: 2,
    });
    expect(echec.success).toBe(true);
    if (!echec.success) return;
    expect(echec.data.score).toBeLessThan(echec.data.threshold);
    expect(echec.data.passed).toBe(false);

    const arbitre = judgeScoreSchema.safeParse({
      ...judgeScore(),
      score: 7.4,
      threshold: 9,
      passed: true,
      loops: 3,
      humanOverride: true,
      remainingCharges: 2,
    });
    expect(arbitre.success).toBe(true);
    if (arbitre.success) expect(arbitre.data.humanOverride).toBe(true);
  });
});

/* --------------------------------------------------------------- qualityReportSchema */

describe("qualityReportSchema — rapport qualité d'une édition (docs/08 §4)", () => {
  it("accepte un rapport MINIMAL et remplit scores, étalonnage et double jury par défaut", () => {
    const result = qualityReportSchema.safeParse(minimalReport());
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.scores).toEqual([]);
    expect(result.data.calibration).toEqual([]);
    expect(result.data.doubleJury).toEqual({ run: false, judgeKeys: [], passed: false });
  });

  it("accepte un rapport COMPLET : notes, étalonnage, double jury final (docs/08 §2, N.5)", () => {
    const result = qualityReportSchema.safeParse(fullReport());
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.scores).toHaveLength(2);
    expect(result.data.scores[1]?.humanOverride).toBe(true);
    expect(result.data.calibration[0]?.judgeKey).toBe("J1-enfant");
    expect(result.data.doubleJury.run).toBe(true);
    expect(result.data.doubleJury.judgeKeys).toContain("J4-coherence");
  });

  it("distingue un échec BLOQUANT d'un échec non bloquant", () => {
    // La grille ne porte pas `blocking` (colonne de `JudgeDefinition`, docs/04) : c'est
    // `totals.blockingFailures` qui rend l'échec bloquant représentable et DISTINCT.
    const bloquant = qualityReportSchema.safeParse({
      ...minimalReport(),
      summary: "Échec bloquant : J1 reste à 7,4/10 après 3 boucles, arbitrage humain requis.",
      scores: [{ ...judgeScore(), score: 7.4, passed: false, loops: 3, remainingCharges: 2 }],
      totals: { ...totals(), blockingFailures: 1, chargesRemaining: 2 },
    });
    const nonBloquant = qualityReportSchema.safeParse({
      ...minimalReport(),
      summary: "Réserve non bloquante : J13 sous son seuil, l'édition part quand même.",
      scores: [{ ...judgeScore(), judgeKey: "J13-buzz", score: 7.4, passed: false, loops: 3 }],
      totals: { ...totals(), blockingFailures: 0 },
    });
    expect(bloquant.success).toBe(true);
    expect(nonBloquant.success).toBe(true);
    if (!bloquant.success || !nonBloquant.success) return;
    expect(bloquant.data.totals.blockingFailures).toBe(1);
    expect(nonBloquant.data.totals.blockingFailures).toBe(0);
    expect(bloquant.data.totals.blockingFailures).not.toBe(
      nonBloquant.data.totals.blockingFailures,
    );
    // Les deux rapports portent bien un juge en échec : seul le total les sépare.
    expect(bloquant.data.scores[0]?.passed).toBe(false);
    expect(nonBloquant.data.scores[0]?.passed).toBe(false);
  });

  it("INVALIDE — refuse un compteur de totaux négatif ou fractionnaire", () => {
    expect(
      qualityReportSchema.safeParse({
        ...minimalReport(),
        totals: { ...totals(), blockingFailures: -1 },
      }).success,
    ).toBe(false);
    expect(
      qualityReportSchema.safeParse({
        ...minimalReport(),
        totals: { ...totals(), totalLoops: 2.5 },
      }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse un rapport sans totaux, sans synthèse ou sans date", () => {
    const { totals: _t, ...sansTotaux } = minimalReport();
    expect(qualityReportSchema.safeParse(sansTotaux).success).toBe(false);
    expect(qualityReportSchema.safeParse({ ...minimalReport(), summary: "" }).success).toBe(false);
    expect(qualityReportSchema.safeParse({ ...minimalReport(), generatedAt: "" }).success).toBe(
      false,
    );
    const { locale: _l, ...sansLangue } = minimalReport();
    expect(qualityReportSchema.safeParse(sansLangue).success).toBe(false);
  });

  it("INVALIDE — refuse des totaux incomplets (un seul compteur manquant suffit)", () => {
    const { humanOverrides: _omis, ...totalsIncomplets } = minimalReport().totals as Record<
      string,
      unknown
    >;
    expect(
      qualityReportSchema.safeParse({ ...minimalReport(), totals: totalsIncomplets }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue à la racine, dans les totaux et dans le double jury", () => {
    expect(qualityReportSchema.safeParse({ ...minimalReport(), readability: {} }).success).toBe(
      false,
    );
    expect(
      qualityReportSchema.safeParse({
        ...minimalReport(),
        totals: { ...totals(), judgesTotal: 12 },
      }).success,
    ).toBe(false);
    expect(
      qualityReportSchema.safeParse({
        ...minimalReport(),
        doubleJury: { run: true, judgeKeys: [], passed: true, ordre: "melange" },
      }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une note de juge hors bornes dans `scores` et propage les bornes", () => {
    expect(
      boundsOf(
        (score) =>
          qualityReportSchema.safeParse({
            ...minimalReport(),
            scores: [{ ...judgeScore(), score }],
          }).success,
      ),
    ).toEqual(IN_BOUNDS);
    expect(
      qualityReportSchema.safeParse({ ...minimalReport(), scores: [{ judgeKey: "J1-enfant" }] })
        .success,
    ).toBe(false);
    expect(qualityReportSchema.safeParse({ ...minimalReport(), scores: {} }).success).toBe(false);
  });

  it("INVALIDE — refuse un écart d'étalonnage hors bornes ou incomplet (docs/08 §2)", () => {
    expect(
      boundsOf(
        (humanScore) =>
          qualityReportSchema.safeParse({
            ...minimalReport(),
            calibration: [{ judgeKey: "J1-enfant", humanScore, judgeScore: 9.2 }],
          }).success,
      ),
    ).toEqual(IN_BOUNDS);
    expect(
      boundsOf(
        (judgeScoreValue) =>
          qualityReportSchema.safeParse({
            ...minimalReport(),
            calibration: [{ judgeKey: "J1-enfant", humanScore: 8.5, judgeScore: judgeScoreValue }],
          }).success,
      ),
    ).toEqual(IN_BOUNDS);
    expect(
      qualityReportSchema.safeParse({
        ...minimalReport(),
        calibration: [{ judgeKey: "J1-enfant", humanScore: 8.5 }],
      }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une langue de rapport inconnue et un rapport qui n'est pas un objet", () => {
    expect(qualityReportSchema.safeParse({ ...minimalReport(), locale: "es" }).success).toBe(false);
    expect(qualityReportSchema.safeParse(null).success).toBe(false);
    expect(qualityReportSchema.safeParse([minimalReport()]).success).toBe(false);
  });
});
