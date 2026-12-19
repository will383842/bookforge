/**
 * Le plan de run — docs/06 §2 et §3, docs/10 §1 et §4.
 *
 * Ce que ces tests protègent n'est pas du code mais un ORDRE : celui que l'audit adversarial
 * de docs/19 a dû corriger dans le dossier lui-même (« ordre du DAG corrigé — toutes les
 * pièces du livre existent avant les passes globales, le double jury et la fabrication »).
 * Une arête manquante ne casse rien de visible ; elle fait juste écrire un chapitre avant
 * ses briefs, ou fabriquer un livre dont la 4e de couverture n'a jamais été jugée.
 */

import { describe, expect, it } from "vitest";
import { buildRunPlan, chapterCount, subPlanThrough, visualCount, wordsPerChapter } from "./plan";
import type { RunPlanStep } from "./plan";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";
import type { MoldConfig } from "../schemas/mold";
import { readySteps, validatePlan } from "./dag";
import type { StepView } from "./dag";
import { BookForgeError } from "../errors";

/* ------------------------------------------------------------------ fixtures */

/**
 * Reproduction fidèle du moule `essai` seedé (packages/db/src/seed/molds.ts). Il est
 * recopié plutôt qu'importé : `packages/shared` ne dépend d'aucun autre paquet BookForge
 * (docs/02 §2), et un test qui importerait les seeds inverserait la dépendance.
 */
const structureNonFiction = moldStructureSchema.parse({
  items: [
    { kind: "preambule", presence: "required", targetWords: 500 },
    { kind: "introduction", presence: "required", targetWords: 900 },
    { kind: "chapitre", presence: "required" },
    { kind: "conclusion", presence: "required", targetWords: 800 },
    { kind: "essentiel", presence: "required", targetWords: 1_200 },
    { kind: "lexique", presence: "optional" },
  ],
});

function mold(overrides: Partial<MoldConfig> = {}): MoldConfig {
  return moldConfigSchema.parse({
    key: "essai",
    structure: structureNonFiction,
    wordsPerChapter: { min: 2_200, max: 3_000 },
    ...overrides,
  });
}

function options(overrides: Record<string, unknown> = {}) {
  return launchOptionsSchema.parse({ title: "Guide de test", ...overrides });
}

// Volontairement structurel : `readySteps` rend des `PlanStep` (la topologie seule), le plan
// rend des `RunPlanStep`. Les deux se lisent ici par leur clé, et rien d'autre.
const cles = (steps: readonly { key: string }[]): string[] => steps.map((step) => step.key);

/** Position d'une étape dans le plan — sert à formuler « X vient avant Y » lisiblement. */
function rang(steps: readonly RunPlanStep[], key: string): number {
  const index = steps.findIndex((step) => step.key === key);
  expect(index, `étape absente du plan : ${key}`).toBeGreaterThanOrEqual(0);
  return index;
}

/** Vrai si `key` dépend de `ancetre`, directement ou transitivement. */
function dependDe(steps: readonly RunPlanStep[], key: string, ancetre: string): boolean {
  const byKey = new Map(steps.map((step) => [step.key, step]));
  const vus = new Set<string>();
  const descendre = (courant: string): boolean => {
    if (vus.has(courant)) return false;
    vus.add(courant);
    for (const dep of byKey.get(courant)?.dependsOn ?? []) {
      if (dep === ancetre || descendre(dep)) return true;
    }
    return false;
  };
  return descendre(key);
}

/* ============================================ cascade de longueur (docs/06 §3) */

describe("cascade de la longueur (docs/06 §3)", () => {
  it("retrouve les deux repères chiffrés du dossier pour le moule essai", () => {
    // docs/06 §3, littéralement : « essai : ~2 200-3 000 mots/chapitre → 5 000 mots = 2-3
    // chapitres compacts ; 50 000 = 14-18 ». Ce sont les deux seules valeurs que le dossier
    // engage ; si le calcul en sort, c'est le calcul qui a tort.
    const essai = mold();
    expect(chapterCount(essai, 5_000)).toBeGreaterThanOrEqual(2);
    expect(chapterCount(essai, 5_000)).toBeLessThanOrEqual(3);

    const long = chapterCount(essai, 50_000);
    expect(long).toBeGreaterThanOrEqual(14);
    expect(long).toBeLessThanOrEqual(18);
  });

  it("respecte le nombre de chapitres FORCÉ du mode avancé (docs/10 §1)", () => {
    // « Vous pouvez FORCER un nombre de chapitres dans le wizard ; l'architecte s'y plie. »
    expect(chapterCount(mold(), 25_000, 7)).toBe(7);
    const plan = buildRunPlan({ options: options({ forcedChapters: 7 }), mold: mold() });
    expect(plan.chapterCount).toBe(7);
    expect(cles(plan.steps)).toContain("E3:chapitre:7");
    expect(cles(plan.steps)).not.toContain("E3:chapitre:8");
  });

  it("reste dans la fourchette du moule dès que c'est arithmétiquement possible", () => {
    const guide = mold({ wordsPerChapter: { min: 1_600, max: 2_400 } });
    for (const cible of [10_000, 18_000, 25_000, 33_000, 42_000]) {
      const n = chapterCount(guide, cible);
      const mots = wordsPerChapter(guide, cible, n);
      expect(mots, `${cible} mots → ${n} chapitres de ${mots}`).toBeLessThanOrEqual(2_400);
      expect(mots, `${cible} mots → ${n} chapitres de ${mots}`).toBeGreaterThanOrEqual(1_600);
    }
  });

  it("préfère un chapitre court à un chapitre hors borne haute quand rien ne satisfait les deux", () => {
    // Sur un livre très court, aucun entier ne place les chapitres dans la fourchette. Le
    // choix est explicite : dépasser `max` produirait un pavé que le Juge Structure refuse,
    // alors que « chapitres compacts » est un cas nommé et accepté par docs/06 §3.
    const essai = mold();
    const n = chapterCount(essai, 5_000);
    expect(wordsPerChapter(essai, 5_000, n)).toBeLessThanOrEqual(3_000);
  });

  it("refuse de calculer des mots par chapitre sans chapitre", () => {
    // Zéro chapitre donnerait une division par zéro rendue en `Infinity`, que zod laisserait
    // ensuite filer jusqu'en base sous forme de `null` — l'absence déguisée en valeur.
    expect(() => wordsPerChapter(mold(), 25_000, 0)).toThrow(BookForgeError);
  });

  it("borne le nombre de visuels par le plafond du moule (docs/06 §3, docs/10 §4)", () => {
    expect(visualCount(mold(), 25_000)).toBe(21); // 25 000 / 1 200
    expect(visualCount(mold({ maxVisuals: 5 }), 50_000)).toBe(5);
    expect(visualCount(mold({ visualsPerWords: 5_000 }), 25_000)).toBe(5);
  });
});

/* ================================================ topologie du DAG (docs/06 §2) */

describe("le plan est un DAG valide", () => {
  it("passe `validatePlan` pour chaque combinaison d'options du wizard", () => {
    const combinaisons = [
      options(),
      options({ locales: ["fr"] }),
      options({ formats: ["ebook"] }),
      options({ formats: ["ebook", "print", "grands-caracteres", "audio"] }),
      options({ brand: "mention-discrete" }),
      options({ brand: "livre-de-marque" }),
      options({ checkpointToc: true }),
      options({ targetWords: 5_000 }),
      options({ targetWords: 50_000 }),
    ];
    for (const opts of combinaisons) {
      const plan = buildRunPlan({ options: opts, mold: mold() });
      expect(() => validatePlan(plan.steps)).not.toThrow();
      expect(new Set(cles(plan.steps)).size).toBe(plan.steps.length);
    }
  });

  it("démarre sur S1 et sur S1 seulement", () => {
    // Une seconde racine serait une étape qu'aucune dépendance ne retient : elle partirait
    // en même temps que S1, avant même que la Carte d'Identité existe.
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const racines = plan.steps.filter((step) => (step.dependsOn ?? []).length === 0);
    expect(cles(racines)).toEqual(["S1"]);
  });

  it("ne rend qu'une seule étape prête au départ", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const etats: StepView[] = plan.steps.map((step) => ({ key: step.key, status: "pending" }));
    expect(cles(readySteps(plan.steps, etats))).toEqual(["S1"]);
  });

  it("place VÉRIF-PROMPTS juste après S2, et le gel après le juge (docs/07 §4)", () => {
    const { steps } = buildRunPlan({ options: options(), mold: mold() });
    expect(rang(steps, "VERIF-PROMPTS:linter")).toBeGreaterThan(rang(steps, "S2"));
    expect(dependDe(steps, "VERIF-PROMPTS:linter", "S2")).toBe(true);
    expect(dependDe(steps, "VERIF-PROMPTS:juge", "VERIF-PROMPTS:linter")).toBe(true);
    // Figer avant le juge archiverait des prompts que la recompilation ciblée allait encore
    // corriger : le livre ne serait pas re-générable « avec ses prompts d'époque ».
    expect(dependDe(steps, "PROMPT-SNAPSHOT", "VERIF-PROMPTS:juge")).toBe(true);
    // Et rien de ce qui appelle un modèle ne part avant le gel.
    for (const step of steps) {
      if (step.promptKey === undefined) continue;
      if (["S1", "S2", "VERIF-PROMPTS:juge"].includes(step.key)) continue;
      expect(dependDe(steps, step.key, "PROMPT-SNAPSHOT"), step.key).toBe(true);
    }
  });

  it("écrit les chapitres en SÉRIE, jamais en parallèle (docs/06 §2)", () => {
    // E4 produit le résumé de continuité qui alimente le chapitre suivant, et le Tribunal
    // juge chaque chapitre AVANT que le suivant ne parte : écrire la suite d'un texte que
    // les juges vont faire réécrire propagerait les défauts avant leur correction.
    const plan = buildRunPlan({ options: options({ forcedChapters: 4 }), mold: mold() });
    for (let i = 2; i <= 4; i += 1) {
      expect(
        dependDe(plan.steps, `E2:chapitre:${i}`, `TRIBUNAL:chapitre:${i - 1}`),
        `chapitre ${i}`,
      ).toBe(true);
      expect(
        dependDe(plan.steps, `TRIBUNAL:chapitre:${i - 1}`, `E4:chapitre:${i - 1}`),
        `tribunal ${i - 1}`,
      ).toBe(true);
    }
    // Tout est fait jusqu'au premier chapitre JUGÉ inclus : un seul deuxième chapitre doit
    // pouvoir démarrer, et aucun troisième.
    const finPremierChapitre = rang(plan.steps, "TRIBUNAL:chapitre:1");
    const etats: StepView[] = plan.steps.map((step) => ({
      key: step.key,
      status: rang(plan.steps, step.key) <= finPremierChapitre ? "done" : "pending",
    }));
    const prets = cles(readySteps(plan.steps, etats)).filter((key) => key.startsWith("E2:"));
    expect(prets).toEqual(["E2:chapitre:2"]);
  });
});

/* ================================ l'ordre contractuel de docs/06 §2 (audit v1.1) */

describe("ordre contractuel — rien n'échappe au jugement final (docs/06 §2)", () => {
  const { steps } = buildRunPlan({ options: options(), mold: mold() });

  it("produit TOUTES les pièces du livre avant les passes globales W4-W6", () => {
    // La liste est celle du dossier, mot pour mot : « préambule, intro, conclusion,
    // essentiel, lexique, résumé, bio, citations ».
    for (const piece of ["E0", "E5", "E6", "E9", "LEXIQUE", "Z3", "Z7", "Z5"]) {
      expect(dependDe(steps, "W4", piece), `W4 doit dépendre de ${piece}`).toBe(true);
    }
  });

  it("enchaîne W4 → W5 → W6 dans cet ordre", () => {
    expect(dependDe(steps, "W5", "W4")).toBe(true);
    expect(dependDe(steps, "W6", "W5")).toBe(true);
  });

  it("juge le manuscrit complet avant toute fabrication", () => {
    for (const step of steps) {
      if (step.queue !== "fabrication") continue;
      expect(dependDe(steps, step.key, "DOUBLE-JURY"), step.key).toBe(true);
    }
  });

  it("ne fabrique jamais avant le contrôle de plagiat (N.15)", () => {
    expect(dependDe(steps, "FABRICATION:fr:ebook", "PLAGIAT")).toBe(true);
  });

  it("fait dépendre le checkpoint final humain de tout le livrable (ADR-9)", () => {
    // `U1:chapitre:1` transitivement via U5 : le checkpoint attend AUSSI l'audio-ready.
    for (const cle of ["PAQUET-WEB:fr", "KIT-KDP:en", "U1:chapitre:1", "U5", "Z6"]) {
      expect(dependDe(steps, "CHECKPOINT-FINAL", cle), cle).toBe(true);
    }
    const final = steps.find((step) => step.key === "CHECKPOINT-FINAL");
    expect(final?.humanGate).toBe(true);
  });

  it("traduit à partir du manuscrit FR complet, jamais des chapitres bruts (docs/12)", () => {
    expect(dependDe(steps, "T1:en", "MANUSCRIT-COMPLET")).toBe(true);
    expect(dependDe(steps, "TRIBUNAL:en", "T4:en")).toBe(true);
    expect(dependDe(steps, "FABRICATION:en:ebook", "TRIBUNAL:en")).toBe(true);
  });
});

/* ============================================== ce que les options changent */

describe("les options du wizard changent le plan, et rien d'autre (docs/10 §1)", () => {
  it("n'insère CHECKPOINT-1 que s'il est demandé — aucune trace sinon", () => {
    // Une étape « sautée » d'office apparaîtrait dans la timeline comme une attente humaine
    // qui n'a jamais eu lieu (docs/19 : « CHECKPOINT-1 désactivé par défaut »).
    const sans = buildRunPlan({ options: options(), mold: mold() });
    expect(cles(sans.steps)).not.toContain("CHECKPOINT-1");

    const avec = buildRunPlan({ options: options({ checkpointToc: true }), mold: mold() });
    expect(cles(avec.steps)).toContain("CHECKPOINT-1");
    expect(dependDe(avec.steps, "E2:chapitre:1", "CHECKPOINT-1")).toBe(true);
  });

  it("ne planifie R6 (corpus de marque) que si une marque est demandée (docs/06 §2)", () => {
    // « aucune » est un engagement de non-présence vérifié mécaniquement : produire un
    // corpus de marque pour ce livre serait fabriquer ce qu'on a promis d'exclure.
    expect(cles(buildRunPlan({ options: options(), mold: mold() }).steps)).not.toContain("R6");
    for (const brand of ["mention-discrete", "livre-de-marque"]) {
      const plan = buildRunPlan({ options: options({ brand }), mold: mold() });
      expect(cles(plan.steps), brand).toContain("R6");
    }
  });

  it("ne contrôle la marque que quand le livre n'est pas un livre de marque", () => {
    for (const brand of ["aucune", "mention-discrete"]) {
      expect(cles(buildRunPlan({ options: options({ brand }), mold: mold() }).steps)).toContain(
        "CONTROLE-MARQUE",
      );
    }
    const marque = buildRunPlan({ options: options({ brand: "livre-de-marque" }), mold: mold() });
    expect(cles(marque.steps)).not.toContain("CONTROLE-MARQUE");
  });

  it("ne planifie aucune branche EN quand seul le français est demandé", () => {
    const plan = buildRunPlan({ options: options({ locales: ["fr"] }), mold: mold() });
    expect(cles(plan.steps).filter((key) => key.includes(":en"))).toEqual([]);
    expect(plan.steps.every((step) => step.locale !== "en")).toBe(true);
  });

  it("fabrique une sortie par format demandé, et seulement ceux-là", () => {
    const plan = buildRunPlan({
      options: options({ locales: ["fr"], formats: ["ebook", "print", "grands-caracteres"] }),
      mold: mold(),
    });
    const fabrications = cles(plan.steps).filter((key) => key.startsWith("FABRICATION:"));
    expect(fabrications).toEqual([
      "FABRICATION:fr:ebook",
      "FABRICATION:fr:print",
      "FABRICATION:fr:grands-caracteres",
    ]);
  });

  it("archive le texte audio-ready même sans format audio, et n'ajoute la chaîne d'écoute que s'il est demandé", () => {
    // docs/06 §2 : « U1 adaptation orale + U5 lexique de prononciation (texte audio-ready
    // ARCHIVÉ — synthèse en V1.1) » figure dans le DAG type, format audio ou non.
    // U1 par PIÈCE, comme T2 : le gabarit adapte « la pièce », pas « le livre ». La
    // version mono-étape ne pouvait pas compiler (pieceTitle sans pièce désignée) — le
    // premier livre complet du produit réel est mort dessus le 2026-08-09.
    const sans = cles(buildRunPlan({ options: options(), mold: mold() }).steps);
    expect(sans).toContain("U1:chapitre:1");
    expect(sans).toContain("U1:piece:conclusion");
    expect(sans).not.toContain("U1");
    expect(sans).toContain("U5");
    expect(sans).not.toContain("U3");

    const avec = cles(
      buildRunPlan({
        options: options({ formats: ["ebook", "audio"] }),
        mold: mold(),
      }).steps,
    );
    // U2 (didascalies) et U4 (juge écoute) sont PAR PIÈCE pour la même raison que U1 : leurs
    // gabarits nomment « la pièce » et lisent son texte audio-ready. Seul U3 reste global —
    // il découpe le livre entier en pistes. La chaîne d'écoute mourait sur la panne de U1,
    // réparée pour U1 seul le 2026-08-09.
    expect(avec).toContain("U3");
    expect(avec).toContain("U2:chapitre:1");
    expect(avec).toContain("U2:piece:conclusion");
    expect(avec).toContain("U4:chapitre:1");
    expect(avec).not.toContain("U2");
    expect(avec).not.toContain("U4");
  });
});

/* ================================= un moule agit sans une ligne de code (docs/10 §4) */

describe("un moule agit par sa seule config (critère d'acceptation docs/10 §4)", () => {
  it("planifie une étape par gabarit déclaré par le moule, de phase `moule`", () => {
    const promptsBook = mold({
      key: "prompts",
      templates: [
        { key: "P1-fiche-artefact", phase: "moule", description: "Fiche complète d'un prompt" },
        { key: "P2-cas-de-test", phase: "moule", description: "Cas d'entrée pour le banc" },
      ],
      artifactBench: true,
    });
    const plan = buildRunPlan({ options: options(), mold: promptsBook });
    // Une étape par gabarit ET PAR CHAPITRE : chaque gabarit de moule rédige UNE fiche, pour
    // UN chapitre, et six sur neuf demandent `{{chapterBrief}}`.
    expect(cles(plan.steps)).toContain("MOULE:P1-fiche-artefact:chapitre:1");
    expect(cles(plan.steps)).toContain("MOULE:P2-cas-de-test:chapitre:1");
    // Ces pièces entrent dans le livre : elles précèdent donc les passes globales.
    expect(dependDe(plan.steps, "W4", "MOULE:P1-fiche-artefact:chapitre:1")).toBe(true);
    // P2 relit la fiche produite par P1 POUR LE MÊME CHAPITRE : l'ordre de déclaration du
    // moule est l'ordre de production, et c'est ce qui donne une source à `{{artifactCard}}`.
    expect(
      dependDe(plan.steps, "MOULE:P2-cas-de-test:chapitre:2", "MOULE:P1-fiche-artefact:chapitre:2"),
    ).toBe(true);
    // La fiche mère d'un chapitre attend celle du précédent : sans cette arête,
    // `{{previousExercises}}` (« les exercices déjà posés ») n'aurait rien à dire.
    expect(
      dependDe(
        plan.steps,
        "MOULE:P1-fiche-artefact:chapitre:2",
        "MOULE:P1-fiche-artefact:chapitre:1",
      ),
    ).toBe(true);
  });

  it("n'ajoute le banc d'essai que si le moule le déclare (docs/10 §5)", () => {
    expect(cles(buildRunPlan({ options: options(), mold: mold() }).steps)).not.toContain(
      "BANC-ESSAI",
    );
    const avecBanc = buildRunPlan({ options: options(), mold: mold({ artifactBench: true }) });
    expect(cles(avecBanc.steps)).toContain("BANC-ESSAI");
    expect(dependDe(avecBanc.steps, "FABRICATION:fr:ebook", "BANC-ESSAI")).toBe(true);
  });

  it("ne planifie que les pièces que le moule déclare (docs/09 §4, moule fiction)", () => {
    // Le moule fiction ne mentionne ni introduction, ni conclusion, ni essentiel, ni lexique.
    // Les planifier quand même produisait deux appels payés dont la sortie n'avait aucune
    // place dans le livre — et une pièce « Lexique » VIDE, puisque `glossaryMinTerms: 0`
    // rendait le seuil toujours franchi. C'était le contre-exemple du critère de docs/10 §4.
    const roman = mold({
      key: "fiction",
      fiction: true,
      wordsPerChapter: { min: 1_800, max: 3_500 },
      structure: moldStructureSchema.parse({
        items: [
          { kind: "preambule", presence: "optional" },
          { kind: "chapitre", presence: "required" },
          { kind: "annexe", presence: "optional" },
        ],
        requiresARetenir: false,
        glossaryMinTerms: 0,
      }),
    });
    const keys = cles(buildRunPlan({ options: options(), mold: roman }).steps);
    for (const absente of ["E5", "E6", "E9", "LEXIQUE"]) {
      expect(keys, `${absente} ne devrait pas être planifiée pour un roman`).not.toContain(absente);
    }
    // Le prologue reste OPTIONNEL, donc planifié : c'est à l'exécution de décider.
    expect(keys).toContain("E0");
  });

  it("retire aussi une pièce déclarée `removed`", () => {
    const sansEssentiel = mold({
      structure: moldStructureSchema.parse({
        items: [
          { kind: "introduction", presence: "required", targetWords: 900 },
          { kind: "chapitre", presence: "required" },
          { kind: "conclusion", presence: "required", targetWords: 800 },
          { kind: "essentiel", presence: "removed" },
        ],
      }),
    });
    const keys = cles(buildRunPlan({ options: options(), mold: sansEssentiel }).steps);
    expect(keys).not.toContain("E9");
    expect(keys).toContain("E6");
    // Et le plan reste un DAG : la chaîne s'est refermée sur la pièce précédente.
    expect(() =>
      validatePlan(buildRunPlan({ options: options(), mold: sansEssentiel }).steps),
    ).not.toThrow();
  });

  it("suit le ratio de visuels du moule sans code dédié", () => {
    const dense = buildRunPlan({ options: options(), mold: mold({ visualsPerWords: 2_500 }) });
    const rendus = cles(dense.steps).filter((key) => key.startsWith("RENDU:visuel:"));
    expect(rendus).toHaveLength(dense.visualCount);
    expect(dense.visualCount).toBe(10);
  });

  /* ------------------------------------------------------------------------------------
   * DT-20 — « un livre planifiant plusieurs graphiques ou illustrations n'en rend que le
   * premier ». Le plan ne réservait qu'UNE étape `I3` et UNE étape `I4` : un livre de
   * 8 000 mots budgète 7 visuels (un pour 1 200 mots, plafonné par le moule), et si A5 en
   * faisait trois graphiques, deux `{{fig:…}}` partaient en fabrication sans image.
   *
   * Ces trois tests portent sur du QUOTA — chaque créneau rempli est un appel payé — donc
   * ils sont écrits avant l'indexation qu'ils décrivent (CLAUDE.md).
   * ---------------------------------------------------------------------------------- */

  it("réserve autant de créneaux de GRAPHIQUE et d'ILLUSTRATION que de visuels (DT-20)", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const keys = cles(plan.steps);
    const compter = (prefixe: string): string[] => keys.filter((key) => key.startsWith(prefixe));

    // Le plan est figé au lancement : il ne SAIT PAS combien des `visualCount` figures
    // seront des schémas, des graphiques ou des illustrations — A5 le dira plus tard. Il
    // réserve donc autant de créneaux de chaque type qu'il y a de figures, et A5 remplit
    // ceux qu'il remplit. Un créneau sans objet ne coûte pas un appel (D-028).
    expect(compter("I2:visuel:")).toHaveLength(plan.visualCount);
    expect(compter("I3:graphique:")).toHaveLength(plan.visualCount);
    expect(compter("I4:illustration:")).toHaveLength(plan.visualCount);
    // Et chaque graphique conçu a son RENDU : sans lui, la spec Chart.js reste un JSON en
    // base et le graphique du livre n'existe jamais en pixels.
    expect(compter("RENDU:graphique:")).toHaveLength(plan.visualCount);

    // Les clés au singulier ont disparu : elles étaient la convention « le premier, et tant
    // pis pour les autres ».
    expect(keys).not.toContain("I3");
    expect(keys).not.toContain("I4");
    expect(keys).not.toContain("RENDU:graphique");
  });

  it("fait dépendre I5 de TOUS les rendus et de toutes les illustrations (DT-20)", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const i5 = plan.steps.find((step) => step.key === "I5");
    // Le contrôle J11 doit attendre la dernière image : s'il partait après le premier
    // graphique, les suivants entreraient dans le livre sans avoir été regardés.
    for (let n = 1; n <= plan.visualCount; n += 1) {
      expect(i5?.dependsOn, `rendu du schéma ${n}`).toContain(`RENDU:visuel:${n}`);
      expect(i5?.dependsOn, `rendu du graphique ${n}`).toContain(`RENDU:graphique:${n}`);
      expect(i5?.dependsOn, `illustration ${n}`).toContain(`I4:illustration:${n}`);
    }
    expect(() => validatePlan(plan.steps)).not.toThrow();
  });

  it("un livre sans aucun visuel laisse I5 accroché au plan, pas en tête de run", () => {
    // Le revers de l'indexation : sans visuel, il n'existe plus une seule clé `I3`/`I4` à
    // laquelle I5 pouvait s'accrocher. Sans dépendance, il partirait avec la stratégie.
    const sansVisuel = buildRunPlan({ options: options(), mold: mold({ maxVisuals: 0 }) });
    const i5 = sansVisuel.steps.find((step) => step.key === "I5");
    expect(sansVisuel.visualCount).toBe(0);
    expect(i5?.dependsOn.length ?? 0).toBeGreaterThan(0);
    expect(() => validatePlan(sansVisuel.steps)).not.toThrow();
  });
});

/* ==================================================== sous-plan (gate du lot 3) */

describe("sous-plan jusqu'au manuscrit complet (gate du lot 3, docs/17)", () => {
  const plan = buildRunPlan({ options: options(), mold: mold() });
  const sousPlan = subPlanThrough(plan.steps, [plan.manuscriptCompleteKey]);

  it("reste un DAG valide — toutes les dépendances sont présentes", () => {
    expect(() => validatePlan(sousPlan)).not.toThrow();
  });

  it("contient toute la chaîne d'écriture et rien de la fabrication", () => {
    const keys = cles(sousPlan);
    for (const attendu of ["S1", "S2", "PROMPT-SNAPSHOT", "A3", "E1", "E3:chapitre:1", "W6"]) {
      expect(keys, attendu).toContain(attendu);
    }
    for (const exclu of ["FABRICATION:fr:ebook", "COUVERTURE", "T1:en", "CHECKPOINT-FINAL"]) {
      expect(keys, exclu).not.toContain(exclu);
    }
  });

  it("conserve l'ordre de lecture du plan complet", () => {
    const ordreComplet = cles(plan.steps).filter((key) => cles(sousPlan).includes(key));
    expect(cles(sousPlan)).toEqual(ordreComplet);
  });

  it("refuse une cible qui n'existe pas plutôt que de rendre un plan vide", () => {
    // Rendre `[]` pour une clé inconnue ferait passer un run pour « déjà terminé ».
    expect(() => subPlanThrough(plan.steps, ["ETAPE-IMAGINAIRE"])).toThrow(BookForgeError);
  });
});

/* ------------------------------------------------- ordre S3 → S6 (tâche 3.6) */

describe("mécaniques du livre après l'étude de marché", () => {
  const plan = buildRunPlan({ options: options(), mold: mold() });
  const etape = (cle: string) => plan.steps.find((s) => s.key === cle);

  it("S6 attend S3 et garde ses dépendances d'avant", () => {
    expect(etape("S6")?.dependsOn).toContain("S3");
    expect(etape("S6")?.dependsOn).toContain("PROMPT-SNAPSHOT");
  });

  it("S4 ne dépend pas de S3", () => {
    expect(etape("S4")?.dependsOn).not.toContain("S3");
  });

  it("S5 attend toujours S3, S4 et S6", () => {
    expect(etape("S5")?.dependsOn).toEqual(expect.arrayContaining(["S3", "S4", "S6"]));
  });

  it("le plan reste sans cycle et valide", () => {
    expect(() => validatePlan(plan.steps)).not.toThrow();
  });

  it("garde les mêmes clés et le même nombre d'étapes qu'avant", () => {
    expect(plan.steps.length).toBe(new Set(cles(plan.steps)).size);
    for (const cle of ["S1", "S2", "S3", "S4", "S5", "S6", "R1"]) {
      expect(etape(cle), cle).toBeDefined();
    }
    expect(rang(plan.steps, "S3")).toBeLessThan(rang(plan.steps, "S6"));
  });

  it("un plan archivé de l'ancienne forme (S6 sans S3) se relit sans erreur", () => {
    const ancien = {
      ...plan,
      steps: plan.steps.map((s) =>
        s.key === "S6" ? { ...s, dependsOn: s.dependsOn.filter((d) => d !== "S3") } : s,
      ),
    };
    expect(() => validatePlan(ancien.steps)).not.toThrow();
    expect(ancien.steps.find((s) => s.key === "S6")?.dependsOn).not.toContain("S3");
  });
});
