/**
 * Les sources de contexte de l'adaptation orale (U1, U5) — branchées le 2026-08-09, après
 * que le premier livre complet du produit réel est mort sur « variables sans source
 * connue ». Ces variables n'avaient JAMAIS été résolues : le Livre d'Or lançait un plan
 * tronqué qui s'arrêtait avant U1.
 *
 * La couverture de ces résolveurs vit ICI, dans la suite vitest — le Livre d'Or les
 * traverse aussi, mais sa couverture ne compte pas dans le seuil du gate, et un résolveur
 * couvert seulement par l'e2e maître redeviendrait invisible au premier `until`.
 */

import { describe, expect, it } from "vitest";
import {
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  buildRunPlan,
  type MoldConfig,
  type RunPlan,
} from "@bookforge/shared";
import { resolveVariables, type PieceEcrite, type RunContext } from "./context";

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
  title: "Livre oral",
  forcedChapters: 3,
  locales: ["fr"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

function piece(overrides: Partial<PieceEcrite>): PieceEcrite {
  return {
    position: 4,
    kind: "chapitre",
    title: "Chapitre deux",
    content: "Le texte du chapitre, avec un NAS et le graphique-causes-de-perte.",
    wordCount: 10,
    summary: null,
    ...overrides,
  };
}

function contexte(stepKey: string, overrides: Partial<RunContext> = {}): RunContext {
  const step = PLAN.steps.find((candidate) => candidate.key === stepKey);
  if (step === undefined) throw new Error(`étape absente du plan de test : ${stepKey}`);
  return {
    step,
    bookId: "livre-oral",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-09T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>(),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
    ...overrides,
  };
}

/**
 * Les pièces écrites d'un manuscrit de 3 chapitres. Le chapitre 1 vit à la position
 * `POSITION_CHAPITRE_1` (= 2) — c'est le contrat du pivot, et le premier jet de ce test
 * l'avait faux : le résolveur a servi le chapitre « Un » là où le test attendait « Deux »,
 * exactement l'erreur d'off-by-one contre laquelle il protège.
 */
function manuscrit(): PieceEcrite[] {
  return [
    piece({ position: 0, kind: "preambule", title: "Préambule", content: "Avant tout." }),
    piece({ position: 2, kind: "chapitre", title: "Un", content: "Texte du chapitre un." }),
    piece({ position: 3, kind: "chapitre", title: "Deux" }),
    piece({ position: 4, kind: "chapitre", title: "Trois", content: "Texte du chapitre trois." }),
    piece({ position: 9, kind: "conclusion", title: "Conclusion", content: "Pour finir." }),
  ];
}

describe("U1 — la pièce à adapter est désignée par la clé, dans le manuscrit de SA langue", () => {
  it("sert le chapitre exact, par position et par kind", () => {
    const ctx = contexte("U1:chapitre:2", { pieces: manuscrit() });
    const valeurs = resolveVariables(["pieceTitle", "sourceText"], ctx);
    expect(valeurs.pieceTitle).toContain("Deux");
    expect(valeurs.sourceText).toContain("chapitre");
  });

  it("sert une pièce hors chapitres par son kind", () => {
    const ctx = contexte("U1:piece:conclusion", { pieces: manuscrit() });
    expect(resolveVariables(["pieceTitle"], ctx).pieceTitle).toContain("Conclusion");
  });

  it("REFUSE un chapitre non écrit plutôt que d'en adapter un autre", () => {
    // `ctx.pieces`, pas `ctx.piecesSource` : la source-pour-traduction est VIDE pour une
    // étape française, et c'est ce vide qui a fait échouer les sept U1 du premier passage.
    const ctx = contexte("U1:chapitre:2", { pieces: [] });
    expect(() => resolveVariables(["sourceText"], ctx)).toThrow(/n'est pas écrit/);
  });

  it("décrit les visuels de la pièce depuis le plan A5, et DIT quand il n'y en a pas", () => {
    const sansVisuel = contexte("U1:chapitre:1", {
      pieces: manuscrit(),
      outputs: new Map([["A5", { visuals: [] }]]),
    });
    expect(resolveVariables(["figDescriptions"], sansVisuel).figDescriptions).toContain("AUCUN");

    const avecVisuel = contexte("U1:chapitre:2", {
      pieces: manuscrit(),
      outputs: new Map([
        [
          "A5",
          {
            visuals: [
              { figKey: "graphique-causes-de-perte", message: "Les causes silencieuses pèsent." },
              { figKey: "schema-du-chapitre-trois", message: "Ailleurs." },
            ],
          },
        ],
      ]),
    });
    const rendu = resolveVariables(["figDescriptions"], avecVisuel).figDescriptions;
    // Seuls les visuels PRÉSENTS dans le texte de la pièce : décrire ceux d'un autre
    // chapitre ferait parler le narrateur d'un schéma que l'auditeur n'attend pas.
    expect(rendu).toContain("graphique-causes-de-perte");
    expect(rendu).not.toContain("schema-du-chapitre-trois");
  });
});

describe("U5 — le lexique lit le texte AUDIO-READY, pas le manuscrit écrit", () => {
  function sortiesU1(): Map<string, unknown> {
    return new Map<string, unknown>([
      ["U1:chapitre:1", { content: "Un NAS se dit nasse.", termsForPronunciation: ["NAS"] }],
      ["U1:chapitre:2", { content: "Le RAID cinq protège.", termsForPronunciation: ["RAID"] }],
    ]);
  }

  it("assemble les textes des U1 dans l'ordre du plan", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    const texte = resolveVariables(["sourceText"], ctx).sourceText;
    expect(texte).toContain("nasse");
    expect(texte).toContain("RAID");
  });

  it("REFUSE de bâtir un lexique sans aucun texte audio-ready", () => {
    const ctx = contexte("U5", { outputs: new Map() });
    expect(() => resolveVariables(["sourceText"], ctx)).toThrow(/audio-ready/);
  });

  it("unit les termes signalés par U1 et les sigles repérés mécaniquement, triés, dédupliqués", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    const termes = JSON.parse(
      resolveVariables(["candidateTerms"], ctx).candidateTerms ?? "[]",
    ) as string[];
    expect(termes).toContain("NAS");
    expect(termes).toContain("RAID");
    expect(new Set(termes).size).toBe(termes.length);
    expect([...termes].sort((a, b) => a.localeCompare(b, "fr"))).toEqual(termes);
  });

  it("dit qu'aucune règle maison n'existe, plutôt que de rendre une chaîne vide", () => {
    const ctx = contexte("U5", { outputs: sortiesU1() });
    expect(resolveVariables(["houseRules"], ctx).houseRules).toContain("AUCUNE");
  });
});
