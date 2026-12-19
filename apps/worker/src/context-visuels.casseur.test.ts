/**
 * RELECTURE ADVERSARIALE — LE CONTEXTE DES VISUELS (docs/17 §5, rôle « casseur », lot 5).
 *
 * Cibles : `visuelPlanifie` (créneaux 0 et 99, clés non ancrées, schémas comptés parmi
 * les graphiques), `chapterExcerpt` (fig absente du texte, chapitre non écrit, fenêtre
 * autour de l'appel), l'estimation de pages injectée aux prompts, et l'écho de géométrie
 * fourni à I6 — qui doit repasser TEL QUEL par le schéma strict d'I6.
 *
 * Tout est PUR : contexte construit à la main, aucune base, aucun navigateur.
 */

import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  coverGeometrySchema,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  visualPlanSchema,
  type MoldConfig,
  type RunPlan,
  type RunPlanStep,
} from "@bookforge/shared";
import { estimatePageCount } from "@bookforge/fabrication";
import { resolveVariables, visuelPlanifie, type PieceEcrite, type RunContext } from "./context";

/* ------------------------------------------------------------------ fixtures */

const moule: MoldConfig = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

const OPTIONS = launchOptionsSchema.parse({
  title: "Livre du casseur des visuels",
  forcedChapters: 3,
  locales: ["fr"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

/** Le plan A5 : schéma, graphique, schéma — l'ordre qui piège les comptages naïfs. */
const A5 = visualPlanSchema.parse({
  visuals: [
    {
      figKey: "schema-flux",
      chapterPosition: 1,
      type: "schema",
      title: "Le flux 3-2-1",
      singleMessage: "Trois copies valent mieux qu'une.",
      factIds: [],
      placement: "après le premier exemple",
      justification: "Un processus se montre.",
    },
    {
      figKey: "graphique-pertes",
      chapterPosition: 2,
      type: "chart",
      title: "Les causes de perte",
      singleMessage: "La panne domine.",
      factIds: ["f04"],
      placement: "milieu du chapitre 2",
      justification: "Des parts comparées.",
    },
    {
      figKey: "schema-cycle",
      chapterPosition: 2,
      type: "schema",
      title: "Le cycle hebdomadaire",
      singleMessage: "La régularité fait la sûreté.",
      factIds: [],
      placement: "fin du chapitre 2",
      justification: "Un cycle se dessine.",
    },
  ],
  totalVisuals: 3,
  ratioNote: "3 visuels pour ~9 000 mots : sous le plafond du moule.",
});

function etape(key: string, extra: Partial<RunPlanStep> = {}): RunPlanStep {
  const trouvee = PLAN.steps.find((step) => step.key === key);
  const base: RunPlanStep = trouvee ?? {
    key,
    dependsOn: [],
    cost: 1,
    queue: "llm",
    mechanical: false,
    humanGate: false,
  };
  return { ...base, ...extra };
}

function piece(overrides: Partial<PieceEcrite> = {}): PieceEcrite {
  return {
    position: 2,
    kind: "chapitre",
    title: "Chapitre 1",
    content: "Du texte.",
    wordCount: 2,
    summary: null,
    ...overrides,
  };
}

function contexte(overrides: Partial<RunContext> = {}): RunContext {
  return {
    step: etape("I2:visuel:1"),
    bookId: "livre-casseur-visuels",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-04T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>([["A5", A5]]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
    ...overrides,
  };
}

/* ================================================================ visuelPlanifie */

describe("visuelPlanifie — créneaux hors plan, comptage par type", () => {
  it("I2:visuel:2 désigne le DEUXIÈME SCHÉMA, pas le deuxième visuel (le graphique est sauté)", () => {
    expect(visuelPlanifie(contexte(), "I2:visuel:2")?.figKey).toBe("schema-cycle");
  });

  it("RENDU:visuel:1 et I2:visuel:1 désignent le même schéma", () => {
    expect(visuelPlanifie(contexte(), "RENDU:visuel:1")?.figKey).toBe("schema-flux");
    expect(visuelPlanifie(contexte(), "I2:visuel:1")?.figKey).toBe("schema-flux");
  });

  it("RENDU:graphique:1 et I3:graphique:1 désignent le PREMIER graphique du plan", () => {
    expect(visuelPlanifie(contexte(), "RENDU:graphique:1")?.figKey).toBe("graphique-pertes");
    expect(visuelPlanifie(contexte(), "I3:graphique:1")?.figKey).toBe("graphique-pertes");
  });

  /**
   * DT-20 — les graphiques et les illustrations se comptent comme les schémas.
   *
   * La convention d'avant (D-028 §2) disait « `I3` le PREMIER graphique, `I4` la PREMIÈRE
   * illustration » : un plan A5 qui en portait deux n'en rendait qu'un, et la seconde figure
   * partait en fabrication comme un `{{fig:…}}` sans image. Ce test échoue sur la version
   * d'avant, où les clés indexées ne résolvaient rien du tout.
   */
  it("I3:graphique:2 désigne le DEUXIÈME graphique, pas le premier (DT-20)", () => {
    const deuxGraphiques = contexte({
      outputs: new Map([
        [
          "A5",
          visualPlanSchema.parse({
            visuals: [
              // Les graphiques partent du graphique du plan de référence : leur schéma exige
              // des `factIds` (« ses chiffres seraient inventés »), et un fixture qui les
              // oublierait ferait échouer le parse avant d'atteindre ce qu'on teste.
              { ...A5.visuals[1], figKey: "graphique-pertes" },
              { ...A5.visuals[1], figKey: "graphique-marges" },
              { ...A5.visuals[0], figKey: "illu-couv", type: "illustration" },
              { ...A5.visuals[0], figKey: "illu-fin", type: "illustration" },
            ],
            totalVisuals: 4,
            ratioNote: "Deux graphiques et deux illustrations.",
          }),
        ],
      ]),
    });
    expect(visuelPlanifie(deuxGraphiques, "I3:graphique:1")?.figKey).toBe("graphique-pertes");
    expect(visuelPlanifie(deuxGraphiques, "I3:graphique:2")?.figKey).toBe("graphique-marges");
    expect(visuelPlanifie(deuxGraphiques, "RENDU:graphique:2")?.figKey).toBe("graphique-marges");
    expect(visuelPlanifie(deuxGraphiques, "I4:illustration:1")?.figKey).toBe("illu-couv");
    expect(visuelPlanifie(deuxGraphiques, "I4:illustration:2")?.figKey).toBe("illu-fin");
    // Le créneau au-delà du plan reste « sans objet » : il ne coûte pas un appel (D-028).
    expect(visuelPlanifie(deuxGraphiques, "I3:graphique:3")).toBeUndefined();
    expect(visuelPlanifie(deuxGraphiques, "I4:illustration:3")).toBeUndefined();
  });

  it("créneau AU-DELÀ du plan (visuel 99) : « sans objet », jamais un plantage (D-028)", () => {
    expect(visuelPlanifie(contexte(), "I2:visuel:99")).toBeUndefined();
    expect(visuelPlanifie(contexte(), "RENDU:visuel:99")).toBeUndefined();
  });

  it("créneau ZÉRO (I2:visuel:0) : « sans objet » aussi — l'indice -1 ne repêche rien", () => {
    expect(visuelPlanifie(contexte(), "I2:visuel:0")).toBeUndefined();
    expect(visuelPlanifie(contexte(), "RENDU:visuel:0")).toBeUndefined();
  });

  it("clé étrangère (E3:chapitre:1) : aucun visuel, pas une exception", () => {
    expect(visuelPlanifie(contexte(), "E3:chapitre:1")).toBeUndefined();
  });

  it("la clé est ancrée aux DEUX bouts : « I2:visuel:1:regen » ne résout plus rien", () => {
    // La limite d'avant était assumée mais n'avait aucune raison de survivre à l'indexation
    // des trois familles : trois motifs non ancrés à droite, c'est trois façons de résoudre
    // une clé forgée vers une figure voisine. `RENDU:graphique:1:regen` aurait par exemple
    // fait rendre le premier graphique sous une clé qui n'existe dans aucun plan.
    expect(visuelPlanifie(contexte(), "I2:visuel:1:regen")).toBeUndefined();
    expect(visuelPlanifie(contexte(), "RENDU:graphique:1:regen")).toBeUndefined();
  });

  it("un plan A5 VIDE (livre sans visuels) : tous les créneaux sont sans objet", () => {
    const sansVisuels = contexte({
      outputs: new Map([
        [
          "A5",
          visualPlanSchema.parse({
            visuals: [],
            totalVisuals: 0,
            ratioNote: "Aucun visuel : essai.",
          }),
        ],
      ]),
    });
    expect(visuelPlanifie(sansVisuels, "I2:visuel:1")).toBeUndefined();
    expect(visuelPlanifie(sansVisuels, "I3:graphique:1")).toBeUndefined();
    expect(visuelPlanifie(sansVisuels, "I4:illustration:1")).toBeUndefined();
  });

  it("un A5 illisible LÈVE — un plan corrompu n'est pas un plan vide", () => {
    const corrompu = contexte({ outputs: new Map([["A5", { visuals: "aucun" }]]) });
    expect(() => visuelPlanifie(corrompu, "I2:visuel:1")).toThrowError(/A5/);
  });
});

/* ================================================================ chapterExcerpt */

describe("chapterExcerpt — la fenêtre autour de l'appel {{fig:…}}", () => {
  const marqueur = "{{fig:schema-flux}}";

  it("fig APPELÉE loin dans le chapitre : la fenêtre est centrée sur l'appel (1 200 avant, 1 300 après)", () => {
    const avant = "a".repeat(2_000);
    const apres = "z".repeat(2_000);
    const chapitre = piece({ position: 2, content: `${avant}${marqueur}${apres}` });
    const { chapterExcerpt } = resolveVariables(
      ["chapterExcerpt"],
      contexte({ pieces: [chapitre] }),
    );
    expect(chapterExcerpt).toContain(marqueur);
    // La fenêtre démarre à appel − 1 200 = 800, finit à appel + 1 300.
    expect(chapterExcerpt).toHaveLength(2_500);
    expect(chapterExcerpt?.startsWith("a".repeat(100))).toBe(true);
    expect(chapterExcerpt?.endsWith("z".repeat(100))).toBe(true);
  });

  it("fig PAS ENCORE appelée dans le texte : le début du chapitre fait foi (2 500 premiers caractères)", () => {
    const contenu = `debut-du-chapitre ${"x".repeat(5_000)}`;
    const chapitre = piece({ position: 2, content: contenu });
    const { chapterExcerpt } = resolveVariables(
      ["chapterExcerpt"],
      contexte({ pieces: [chapitre] }),
    );
    expect(chapterExcerpt).toBe(contenu.slice(0, 2_500));
  });

  it("appel PROCHE du début : la fenêtre ne déborde pas en négatif", () => {
    const chapitre = piece({ position: 2, content: `${marqueur}${"z".repeat(3_000)}` });
    const { chapterExcerpt } = resolveVariables(
      ["chapterExcerpt"],
      contexte({ pieces: [chapitre] }),
    );
    expect(chapterExcerpt?.startsWith(marqueur)).toBe(true);
  });

  it("chapitre NON ÉCRIT : une erreur qui nomme le visuel et le chapitre — pas un extrait vide", () => {
    // Le visuel 2 (schema-cycle) vise le chapitre 2 → position 3, absente des pièces.
    const ctx = contexte({ step: etape("I2:visuel:2"), pieces: [piece({ position: 2 })] });
    expect(() => resolveVariables(["chapterExcerpt"], ctx)).toThrowError(/schema-cycle|chapitre 2/);
  });

  it("créneau sans objet (I2:visuel:99) : chapterExcerpt LÈVE — le résolveur exige un visuel", () => {
    expect(() =>
      resolveVariables(["chapterExcerpt"], contexte({ step: etape("I2:visuel:99") })),
    ).toThrowError(/pas planifié/);
  });
});

/* ============================================== pages estimées et géométrie I6 */

describe("pageCount et coverGeometry — l'estimation injectée aux prompts", () => {
  it("avant l'écriture : l'objectif du wizard fait foi, pas zéro", () => {
    const { pageCount } = resolveVariables(["pageCount"], contexte({ pieces: [] }));
    // Le résolveur compte les liminaires assemblées à la fabrication (+6, lot 6).
    expect(Number(pageCount)).toBe(estimatePageCount(OPTIONS.targetWords, 6));
  });

  it("après l'écriture : les mots RÉELS priment sur l'objectif", () => {
    const ctx = contexte({
      pieces: [piece({ position: 2, wordCount: 10_000 }), piece({ position: 3, wordCount: 9_040 })],
    });
    const { pageCount } = resolveVariables(["pageCount"], ctx);
    // L'égalité avec l'estimation sur les mots RÉELS (≠ objectif wizard) prouve la
    // primauté du manuscrit écrit.
    expect(Number(pageCount)).toBe(estimatePageCount(19_040, 2 + 6));
    expect(Number(pageCount)).not.toBe(estimatePageCount(OPTIONS.targetWords, 2 + 6));
  });

  it("l'écho de géométrie fourni à I6 repasse TEL QUEL par le schéma STRICT d'I6", () => {
    const { coverGeometry } = resolveVariables(["coverGeometry"], contexte());
    const parse = coverGeometrySchema.safeParse(JSON.parse(coverGeometry ?? "null"));
    expect(parse.success, JSON.stringify(parse.success ? "" : parse.error.issues)).toBe(true);
  });

  it("la géométrie estimée suit l'estimation de pages : dos plus large quand le manuscrit grossit", () => {
    const mince = JSON.parse(
      resolveVariables(["coverGeometry"], contexte({ pieces: [] })).coverGeometry ?? "null",
    ) as { spineMm: number };
    const epais = JSON.parse(
      resolveVariables(["coverGeometry"], contexte({ pieces: [piece({ wordCount: 90_000 })] }))
        .coverGeometry ?? "null",
    ) as { spineMm: number };
    expect(epais.spineMm).toBeGreaterThan(mince.spineMm);
  });
});

describe("coverGeometry suit le format du livre (tâche 6.3)", () => {
  const geo = (trimFormat?: string | null) =>
    JSON.parse(
      resolveVariables(["coverGeometry"], contexte({ trimFormat })).coverGeometry ?? "null",
    ) as {
      pageWidthMm: number;
      heightMm: number;
      bleedMm: number;
      widthMm: number;
      spineMm: number;
    };

  it("un livre en 5×8 reçoit une couverture et un dos en 5×8", () => {
    const g = geo("5x8");
    expect(g.pageWidthMm).toBeCloseTo(5 * 25.4, 1);
    expect(g.heightMm).toBeCloseTo(8 * 25.4 + 2 * g.bleedMm, 1);
    expect(g.widthMm).toBeLessThan(geo(null).widthMm);
  });

  it("un ancien livre (sans format) reste en 6×9, inchangé", () => {
    const ancien = geo(null);
    expect(ancien.heightMm).toBeCloseTo(9 * 25.4 + 2 * ancien.bleedMm, 1);
    expect(geo(undefined)).toEqual(ancien);
  });
});
