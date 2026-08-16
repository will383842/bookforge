/**
 * Le Tribunal — mécanique pure (docs/08).
 *
 * Trois exigences chiffrées du dossier sont tenues ICI, et nulle part ailleurs : la
 * citation vérifiée par sous-chaîne normalisée (§2.1), la convergence bornée à trois
 * boucles sans JAMAIS toucher un seuil (§2.3), et le garde-fou de lisibilité « purement
 * mécanique et testé : textes fixtures de difficulté connue, bornes vérifiées de part et
 * d'autre » (§1 bis).
 */

import { describe, expect, it } from "vitest";
import { BookForgeError, judgeRubricSchema } from "@bookforge/shared";
import type { LlmGateway, LlmResult } from "@bookforge/llm";
import {
  DEFAULT_READABILITY_BOUNDS,
  LONG_SENTENCE_WORDS,
  checkReadability,
  countSyllables,
  measureReadability,
  splitSentences,
  splitWords,
  tightenBounds,
} from "./readability";
import {
  buildJudgePrompt,
  computeScore,
  findUnverifiableQuotes,
  normalizeForQuoteSearch,
  runJudge,
  type JudgeInfo,
  type VerdictPayload,
} from "./verdict";
import { MAX_JUDGE_LOOPS, decideLoop, passForJudge } from "./loop";
import { buildQualityReport } from "./report";
import { buildBenchJudgeText, createClaudeRunner, runBench, type TestRunner } from "./bench";

/* ------------------------------------------------------------------ fixtures */

/** Texte SIMPLE : phrases courtes, mots courants. Doit passer toutes les bornes. */
const TEXTE_SIMPLE =
  "Je garde mes photos dans deux endroits. Le premier est mon ordinateur. " +
  "Le second est un petit disque que je range dans un tiroir. Chaque semaine, je fais une copie. " +
  "Cela prend cinq minutes. Si mon ordinateur tombe en panne, je ne perds rien. " +
  "Ma famille fait pareil depuis deux ans. Personne ne pleure plus ses fichiers perdus.";

/** Texte DENSE : phrases interminables, vocabulaire technique. Doit déclencher. */
const TEXTE_DENSE =
  "L'implémentation de la réplication asynchrone multi-datacenter, nonobstant les considérations " +
  "d'idempotence transactionnelle inhérentes aux architectures distribuées éventuellement cohérentes, " +
  "nécessite une orchestration méticuleuse des mécanismes de réconciliation vectorielle dont la " +
  "paramétrisation, subordonnée aux exigences de durabilité différentielle caractéristiques des " +
  "infrastructures hétérogènes contemporaines, requiert une expertise approfondie des topologies de " +
  "quorum adaptatives et des stratégies d'invalidation probabilistes préconisées par la littérature.";

function rubric(overrides: Record<string, unknown> = {}) {
  return judgeRubricSchema.parse({
    mission: "Juger la clarté du texte pour un lecteur pressé.",
    criteria: [
      {
        key: "clarte",
        label: "Clarté",
        weight: 1,
        anchors: [
          { score: 4, meaning: "Un lecteur motivé relit deux fois chaque paragraphe." },
          { score: 8, meaning: "Un lecteur pressé comprend tout à la première lecture." },
        ],
      },
      {
        key: "rythme",
        label: "Rythme",
        weight: 0.5,
        anchors: [
          { score: 4, meaning: "Le lecteur pose le texte au deuxième paragraphe." },
          { score: 9, meaning: "Le lecteur ne voit pas les pages passer." },
        ],
      },
    ],
    targets: ["chapter_version"],
    ...overrides,
  });
}

function juge(overrides: Partial<JudgeInfo> = {}): JudgeInfo {
  return {
    key: "J1-enfant",
    language: "fr",
    name: "Juge Enfant de 10 ans",
    rubric: rubric(),
    blocking: true,
    ...overrides,
  };
}

function payload(overrides: Partial<VerdictPayload> = {}): VerdictPayload {
  return {
    criterionScores: [
      { criterion: "clarte", score: 9, reason: "Phrases courtes, mots simples." },
      { criterion: "rythme", score: 8, reason: "On avance sans effort." },
    ],
    charges: [
      {
        criterion: "clarte",
        severity: "mineur",
        quote: "je fais une copie",
        location: "paragraphe 1",
        explanation: "La fréquence pourrait être rappelée.",
      },
      {
        criterion: "clarte",
        severity: "mineur",
        quote: "un petit disque",
        location: "paragraphe 1",
        explanation: "Préciser la capacité aiderait.",
      },
      {
        criterion: "rythme",
        severity: "mineur",
        quote: "Ma famille fait pareil",
        location: "paragraphe 1",
        explanation: "La transition est abrupte.",
      },
    ],
    strengths: ["Concret de bout en bout."],
    summary: "Texte clair, rythme soutenu.",
    ...overrides,
  };
}

/** Passerelle factice : rend les charges utiles fournies, dans l'ordre. */
function passerelle(reponses: unknown[]): LlmGateway & { appels: number } {
  let index = 0;
  const fake = {
    appels: 0,
    run<T>(): Promise<LlmResult<T>> {
      fake.appels += 1;
      const reponse = reponses[Math.min(index, reponses.length - 1)];
      index += 1;
      return Promise.resolve({
        ok: true,
        data: reponse as T,
        usage: {
          durationMs: 1,
          resolvedModel: "mock",
          fellBack: false,
          schemaRetries: 0,
          networkRetries: 0,
        },
      });
    },
  };
  return fake as unknown as LlmGateway & { appels: number };
}

/* ================================================== lisibilité (docs/08 §1 bis) */

describe("garde-fou de lisibilité — mécanique, sans variance (docs/08 §1 bis)", () => {
  it("mesure un texte simple DANS les bornes, et deux fois pareil", () => {
    const entree = { content: TEXTE_SIMPLE, chapterPosition: 2 };
    const premiere = measureReadability(entree);
    const seconde = measureReadability(entree);
    // « Aucune variance entre deux exécutions » : c'est la promesse du document, mot à mot.
    expect(seconde).toEqual(premiere);

    expect(premiere.averageSentenceWords).toBeLessThanOrEqual(
      DEFAULT_READABILITY_BOUNDS.maxAverageSentenceWords,
    );
    expect(checkReadability(premiere).ok).toBe(true);
    expect(checkReadability(premiere).breaches).toEqual([]);
  });

  it("déclenche sur un texte dense, avec des motifs NOMMÉS", () => {
    const metrics = measureReadability({ content: TEXTE_DENSE, chapterPosition: 3 });
    const check = checkReadability(metrics);
    expect(check.ok).toBe(false);
    // Le motif part au rapport qualité : il doit se lire sans ouvrir le code.
    expect(check.breaches.join(" ")).toContain("Phrase moyenne");
    expect(metrics.longSentenceRatio).toBeGreaterThan(0);
    expect(metrics.rareWordRatio).toBeGreaterThan(
      measureReadability({ content: TEXTE_SIMPLE, chapterPosition: 1 }).rareWordRatio,
    );
  });

  it("vérifie les bornes DE PART ET D'AUTRE, à la phrase près", () => {
    // Une phrase de 25 mots exactement est LÉGALE (« jamais plus de 25 ») ; 26 ne l'est pas.
    const mots = (n: number): string => `${Array.from({ length: n }, () => "mot").join(" ")}.`;
    const legale = measureReadability({ content: mots(LONG_SENTENCE_WORDS), chapterPosition: 1 });
    const illegale = measureReadability({
      content: mots(LONG_SENTENCE_WORDS + 1),
      chapterPosition: 1,
    });
    expect(legale.longSentenceRatio).toBe(0);
    expect(illegale.longSentenceRatio).toBe(1);
  });

  it("compte des concepts nouveaux depuis le glossaire, pour mille mots", () => {
    const metrics = measureReadability({
      content: TEXTE_SIMPLE,
      chapterPosition: 1,
      glossaryTerms: ["copie", "disque"],
    });
    expect(metrics.newConceptsPerThousandWords).toBeGreaterThan(0);
    const sans = measureReadability({ content: TEXTE_SIMPLE, chapterPosition: 1 });
    expect(sans.newConceptsPerThousandWords).toBe(0);
  });

  it("ignore les balises pivot : une figure n'est pas un mot", () => {
    const avec = measureReadability({
      content: `Je garde mes photos.\n\n{{fig:schema-copie}}\n\nCela prend cinq minutes.`,
      chapterPosition: 1,
    });
    // Quatre mots avant la figure, quatre après : la balise n'en ajoute aucun.
    expect(avec.wordCount).toBe(8);
  });

  it("durcit les bornes quand le titre promet la simplicité (docs/08 §1 bis)", () => {
    const durcies = tightenBounds(DEFAULT_READABILITY_BOUNDS);
    expect(durcies.maxAverageSentenceWords).toBeLessThan(
      DEFAULT_READABILITY_BOUNDS.maxAverageSentenceWords,
    );
    // Durcir des bornes déjà plus dures ne les RELÂCHE jamais.
    const encore = tightenBounds({
      maxAverageSentenceWords: 10,
      maxLongSentenceRatio: 0.05,
      maxRareWordRatio: 0.1,
    });
    expect(encore.maxAverageSentenceWords).toBe(10);
    expect(encore.maxLongSentenceRatio).toBe(0.05);
  });

  it("découpe les phrases sans se laisser piéger par les abréviations", () => {
    expect(splitSentences("M. Dupont arrive. Il sourit.")).toHaveLength(2);
    expect(splitSentences("Rangez tout (papiers, photos, etc.) dans un carton.")).toHaveLength(1);
  });

  it("approxime les syllabes françaises de façon stable", () => {
    expect(countSyllables("table")).toBe(1); // e final muet
    expect(countSyllables("bateau")).toBe(2);
    expect(countSyllables("ordinateur")).toBe(4);
    expect(countSyllables("le")).toBe(1); // monosyllabe : le e est la seule voyelle
    expect(countSyllables("xyz")).toBe(1); // aucun groupe de voyelles : plancher à 1
  });

  it("découpe les mots en gardant nombres et élisions propres", () => {
    expect(splitWords("C'est l'heure : 3 copies, d'accord ?")).toEqual([
      "C'est",
      "l'heure",
      "3",
      "copies",
      "d'accord",
    ]);
  });
});

/* ==================================================== citations (docs/08 §2.1) */

describe("citations vérifiées — l'anti-complaisance câblée (docs/08 §2)", () => {
  it("retrouve une citation malgré les variations de RECOPIE", () => {
    const texte = "Il a dit : « c'est l'heure — vraiment »… puis il est parti.";
    expect(findUnverifiableQuotes([charge("c'est l'heure — vraiment")], texte)).toEqual([]);
    // Apostrophe droite contre typographique, tiret court contre cadratin, espaces doublés.
    expect(findUnverifiableQuotes([charge("c'est   l'heure - vraiment")], texte)).toEqual([]);
  });

  it("REFUSE une paraphrase — normaliser plus fort rendrait le contrôle décoratif", () => {
    const texte = "La sauvegarde se fait chaque semaine.";
    expect(findUnverifiableQuotes([charge("la sauvegarde est hebdomadaire")], texte)).toEqual([
      "la sauvegarde est hebdomadaire",
    ]);
    // Même un seul mot changé est une paraphrase.
    expect(findUnverifiableQuotes([charge("la sauvegarde se fait chaque mois")], texte)).toEqual([
      "la sauvegarde se fait chaque mois",
    ]);
  });

  it("normalise symétriquement le texte et la citation", () => {
    expect(normalizeForQuoteSearch("  L'HEURE   du «test»…  ")).toBe(`l'heure du "test"...`);
  });

  function charge(quote: string) {
    return {
      criterion: "clarte",
      severity: "mineur" as const,
      quote,
      location: "p1",
      explanation: "x",
    };
  }
});

/* ============================================== note calculée, jamais lue */

describe("la note finale est calculée, jamais lue (docs/08 §2)", () => {
  it("fait la moyenne pondérée au dixième", () => {
    // (9 × 1 + 8 × 0,5) / 1,5 = 8,666… → 8,7 : l'arrondi est au pas de `scoreSchema`.
    expect(computeScore(rubric(), payload())).toBe(8.7);
  });

  it("refuse une grille incomplète et un critère inconnu", () => {
    expect(() =>
      computeScore(rubric(), payload({ criterionScores: [payload().criterionScores[0]!] })),
    ).toThrow(/non notés/);
    expect(() =>
      computeScore(
        rubric(),
        payload({
          criterionScores: [
            ...payload().criterionScores,
            { criterion: "inconnu", score: 5, reason: "x" },
          ],
        }),
      ),
    ).toThrow(/hors grille/);
  });

  /**
   * D-136 — le doublon se juge sur la NOTE, pas sur la clé.
   *
   * Ce test verrouillait auparavant le refus d'une simple RÉPÉTITION, et c'est ce refus qui a
   * tué deux runs. Le modèle, à qui la relance apprend qu'il s'est répété, ne peut pas
   * retirer ce qu'il a écrit — une sortie s'ajoute, elle ne se corrige pas. Il annote donc
   * son doublon d'une entrée supplémentaire, à la MÊME note. La moyenne pondérée calculée
   * là-dessus est exactement celle d'une entrée unique.
   */
  it("tolère un critère répété à la MÊME note, refuse deux notes qui divergent", () => {
    const doublonIdentique = payload({
      criterionScores: [...payload().criterionScores, payload().criterionScores[0]!],
    });
    // La note est celle du payload sans doublon : la répétition n'a rien changé.
    expect(computeScore(rubric(), doublonIdentique)).toBe(8.7);

    const doublonDivergent = payload({
      criterionScores: [
        ...payload().criterionScores,
        { ...payload().criterionScores[0]!, score: 3 },
      ],
    });
    // Le juge se contredit : personne ne peut choisir à sa place, et le message porte les
    // DEUX notes pour que la relance sache quoi corriger.
    expect(() => computeScore(rubric(), doublonDivergent)).toThrow(/notes DIFFÉRENTES/);
    expect(() => computeScore(rubric(), doublonDivergent)).toThrow(/9 puis 3/);
  });
});

/* ================================================== le juge de bout en bout */

describe("runJudge — verdict, relance unique, rejet (docs/08 §2)", () => {
  const cible = {
    targetType: "chapter_version" as const,
    targetId: "ch-1",
    text: TEXTE_SIMPLE,
  };

  it("rend un verdict vérifié quand tout est conforme", async () => {
    const gateway = passerelle([payload()]);
    const outcome = await runJudge(gateway, { judge: juge(), target: cible, meta: {} });
    expect(outcome.ok).toBe(true);
    expect(outcome.score).toBe(8.7);
    expect(outcome.passed).toBe(true);
    expect(gateway.appels).toBe(1);
  });

  it("relance UNE fois sur citation introuvable, puis rejette (docs/08 §2.1)", async () => {
    const mauvaise = payload({
      charges: payload().charges.map((c, i) =>
        i === 0 ? { ...c, quote: "citation inventée de toutes pièces" } : c,
      ),
    });
    // Relance corrigée → verdict accepté au second appel.
    const repare = passerelle([mauvaise, payload()]);
    const bon = await runJudge(repare, { judge: juge(), target: cible, meta: {} });
    expect(bon.ok).toBe(true);
    expect(repare.appels).toBe(2);

    // Récidive → rejet franc, citations nommées.
    const recidive = passerelle([mauvaise, mauvaise]);
    const rejet = await runJudge(recidive, { judge: juge(), target: cible, meta: {} });
    expect(rejet.ok).toBe(false);
    expect(rejet.failure).toContain("introuvable");
    expect(rejet.unverifiableQuotes).toEqual(["citation inventée de toutes pièces"]);
    expect(recidive.appels).toBe(2);
  });

  it("exige l'obligation de charge : un juge qui ne reproche rien est relancé", async () => {
    const complaisant = payload({ charges: [] });
    const gateway = passerelle([complaisant, complaisant]);
    const outcome = await runJudge(gateway, { judge: juge(), target: cible, meta: {} });
    expect(outcome.ok).toBe(false);
    expect(outcome.failure).toContain("Obligation de charge");
    expect(gateway.appels).toBe(2);
  });

  it("applique le seuil SURCHARGÉ sans jamais toucher la grille", async () => {
    // 8,7 passe au seuil 8,5 de la grille, mais échoue au seuil 9 imposé par le moule
    // (« J1 à 9 si promesse de simplicité », docs/08 §1).
    const outcome = await runJudge(passerelle([payload()]), {
      judge: juge(),
      target: cible,
      meta: {},
      threshold: 9,
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.passed).toBe(false);
  });

  it("construit un prompt indépendant : grille, cible, contrat — rien d'autre", () => {
    const prompt = buildJudgePrompt(juge(), {
      ...cible,
      readingContract: "Promesse : zéro perte de fichiers.",
      calibrationExcerpts: ["Extrait de référence."],
    });
    expect(prompt).toContain("OBLIGATION DE CHARGE");
    expect(prompt).toContain("manuscrit anonyme");
    expect(prompt).toContain("Promesse : zéro perte");
    // Le juge n'est pas comparatif : les extraits ne circulent PAS (N.7).
    expect(prompt).not.toContain("Extrait de référence.");

    const comparatif = buildJudgePrompt(juge({ rubric: rubric({ comparative: true }) }), {
      ...cible,
      calibrationExcerpts: ["Extrait de référence."],
    });
    expect(comparatif).toContain("Extrait de référence.");
  });
});

/* ==================================================== la boucle (docs/08 §2.3) */

describe("convergence bornée — 3 boucles, puis arbitrage, jamais un seuil touché", () => {
  const vue = (judgeKey: string, passed: boolean, blocking = true) => ({
    judgeKey,
    passed,
    blocking,
  });

  it("converge quand tous les juges bloquants sont satisfaits", () => {
    const decision = decideLoop([vue("J1-enfant", true), vue("J9-langue", false, false)], 1);
    expect(decision.kind).toBe("converged");
  });

  it("cible les passes selon les juges en échec, dans l'ordre fond → style → simplification", () => {
    const decision = decideLoop(
      [vue("J1-enfant", false), vue("J3-exactitude", false), vue("J9-langue", false)],
      1,
    );
    expect(decision).toEqual({
      kind: "rewrite",
      loop: 1,
      passes: ["W1", "W2", "W3"],
      failedJudges: ["J1-enfant", "J3-exactitude", "J9-langue"],
    });
  });

  it("escalade en arbitrage à la troisième boucle — sans toucher au seuil", () => {
    const decision = decideLoop([vue("J1-enfant", false)], MAX_JUDGE_LOOPS);
    expect(decision.kind).toBe("arbitration");
  });

  it("refuse une salve vide : zéro verdict n'est pas une convergence", () => {
    expect(() => decideLoop([], 1)).toThrow(BookForgeError);
  });

  it("refuse une boucle hors bornes et un juge sans passe associée", () => {
    expect(() => decideLoop([vue("J1-enfant", false)], 0)).toThrow(BookForgeError);
    expect(() => decideLoop([vue("J1-enfant", false)], 4)).toThrow(BookForgeError);
    expect(() => decideLoop([vue("J99-inconnu", false)], 1)).toThrow(/PASS_BY_JUDGE/);
    expect(passForJudge("J8-voix-auteur")).toBe("W2");
    expect(passForJudge("J99-inconnu")).toBeUndefined();
  });
});

/* ================================================== rapport qualité (docs/08 §4) */

describe("le rapport qualité agrège les verdicts, boucles comprises", () => {
  it("prend la DERNIÈRE boucle comme note finale et compte l'historique", () => {
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [
        ligne("J6-ennui", 1, 7.4, false, [{}, {}, {}]),
        ligne("J6-ennui", 2, 8.9, true, [{}, {}, {}]),
        ligne("J1-enfant", 1, 9.1, true, [{}, {}, {}]),
      ],
      thresholds: new Map([
        ["J6-ennui", 8.5],
        ["J1-enfant", 8.5],
      ]),
      blocking: new Set(["J6-ennui", "J1-enfant"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });

    expect(report.totals.judgesRun).toBe(2);
    expect(report.totals.blockingFailures).toBe(0);
    expect(report.totals.totalLoops).toBe(3); // 2 boucles J6 + 1 boucle J1
    // Les reproches de la boucle 1 de J6 sont résolus : la boucle 2 a eu lieu.
    expect(report.totals.chargesResolved).toBe(3);
    expect(report.totals.chargesRemaining).toBe(0);
    const j6 = report.scores.find((score) => score.judgeKey === "J6-ennui");
    expect(j6?.score).toBe(8.9);
    expect(j6?.loops).toBe(2);
  });

  it("compte les refus bloquants non arbitrés, et les charges restantes", () => {
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [ligne("J7-originalite", 3, 6.2, false, [{}, {}])],
      thresholds: new Map([["J7-originalite", 8.5]]),
      blocking: new Set(["J7-originalite"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });
    expect(report.totals.blockingFailures).toBe(1);
    expect(report.totals.chargesRemaining).toBe(2);
    expect(report.summary).toContain("J7-originalite");
  });

  it("un override humain éteint le refus — c'est l'arbitrage d'ADR-9", () => {
    const arbitre = { ...ligne("J7-originalite", 3, 6.2, false, [{}]), humanOverride: true };
    const report = buildQualityReport({
      locale: "fr",
      verdicts: [arbitre],
      thresholds: new Map([["J7-originalite", 8.5]]),
      blocking: new Set(["J7-originalite"]),
      generatedAt: new Date("2026-08-05T12:00:00Z"),
    });
    expect(report.totals.blockingFailures).toBe(0);
    expect(report.totals.humanOverrides).toBe(1);
  });

  function ligne(
    judgeKey: string,
    loop: number,
    score: number,
    passed: boolean,
    charges: object[],
  ) {
    return {
      judgeKey,
      language: "fr",
      loop,
      score,
      passed,
      humanOverride: false,
      charges,
      targetType: "chapter_version",
      targetId: "ch-2",
    };
  }
});

/* ===================================================== banc d'essai (L.3) */

describe("banc d'essai — un artefact non exécuté n'existe pas (annexe 99 L.3)", () => {
  const artefact = {
    title: "Vérifier une sauvegarde",
    body: "Vérifie que {{fichier}} a une copie.",
  };
  const cas = [
    { input: "photos.zip", expectation: "Un plan de vérification en trois étapes." },
    { input: "comptes.ods", expectation: "Un plan qui mentionne la restauration." },
  ];

  function runner(model: string, available: boolean): TestRunner & { executions: string[] } {
    const fake = {
      targetModel: model,
      available,
      executions: [] as string[],
      run({ testInput }: { testInput: string }) {
        fake.executions.push(testInput);
        return Promise.resolve({
          output: `Sortie réelle pour ${testInput}`,
          resolvedModel: `${model}-v1`,
        });
      },
    };
    return fake;
  }

  it("exécute CHAQUE cas sur CHAQUE runner disponible, et l'affiche honnêtement", async () => {
    const claude = runner("claude", true);
    const chatgpt = runner("chatgpt", false);
    const result = await runBench(artefact, cas, [claude, chatgpt], {}, () => new Date(0));

    expect(claude.executions).toEqual(["photos.zip", "comptes.ods"]);
    expect(chatgpt.executions).toEqual([]);
    expect(result.testedModels).toEqual([
      { model: "claude", resolvedModel: "claude-v1", testedAt: new Date(0).toISOString() },
    ]);
    // docs/10 §5 : le périmètre non testé est AFFICHÉ, jamais tu.
    expect(result.unavailableModels).toEqual(["chatgpt"]);
    const texte = buildBenchJudgeText(artefact, cas, result);
    expect(texte).toContain("NON TESTÉ (connecteur absent) : chatgpt");
    expect(texte).toContain("SORTIE RÉELLE");
  });

  it("refuse moins de deux cas et zéro runner disponible", async () => {
    await expect(runBench(artefact, cas.slice(0, 1), [runner("claude", true)], {})).rejects.toThrow(
      /au moins 2/,
    );
    await expect(runBench(artefact, cas, [runner("chatgpt", false)], {})).rejects.toThrow(
      /Aucun runner/,
    );
  });

  it("le runner Claude exécute le corps PUBLIÉ, tel quel", async () => {
    let promptVu = "";
    const gateway = {
      run(request: { compiled: string }) {
        promptVu = request.compiled;
        return Promise.resolve({
          ok: true,
          data: { output: "réponse" },
          usage: {
            durationMs: 1,
            resolvedModel: "claude-sonnet",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        });
      },
    } as unknown as LlmGateway;

    const claude = createClaudeRunner(gateway);
    const { output, resolvedModel } = await claude.run({
      artifactBody: artefact.body,
      testInput: "photos.zip",
      meta: {},
    });
    expect(output).toBe("réponse");
    expect(resolvedModel).toBe("claude-sonnet");
    // Le corps copiable exact figure en tête du prompt — pas une version « améliorée ».
    expect(promptVu.startsWith(artefact.body)).toBe(true);
  });

  it("le runner Claude remonte un refus de la passerelle au lieu de le taire", async () => {
    const gateway = {
      run() {
        return Promise.resolve({
          ok: false,
          failure: { kind: "quota_exhausted", message: "quota" },
          usage: {
            durationMs: 1,
            resolvedModel: "claude",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        });
      },
    } as unknown as LlmGateway;
    await expect(
      createClaudeRunner(gateway).run({ artifactBody: "x", testInput: "y", meta: {} }),
    ).rejects.toThrow(/quota_exhausted/);
  });
});
