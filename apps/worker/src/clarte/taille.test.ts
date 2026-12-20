/**
 * Taille des demandes à 20 chapitres avec des fiches longues (PR 51, point 5) : A5 ne reçoit
 * pas les fiches de clarté, et A4, A5, E2 et E3 restent sous la borne `maxChars` de leur gabarit.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
} from "@bookforge/shared";
import { compilePrompt, loadTemplates } from "@bookforge/prompts";
import { resolveVariables, type RunContext } from "../context";
import { consignesClarte } from "./consignes";

const NB = 20;
const moule = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});
const GABARITS = new Map(loadTemplates().map((t) => [t.key, t]));
const phrase = (n: number) => `${"Une phrase longue de la fiche. ".repeat(n)}`.trim();

function fiche(i: number) {
  return {
    principe: phrase(15),
    questionLecteur: phrase(15),
    reponse: phrase(15),
    reprend: phrase(15),
    prepare: phrase(15),
    histoiresReservees: [],
    motsExpliques: Array.from({ length: 8 }, (_, k) => ({
      mot: `mot${i}-${k}`,
      explication: phrase(8),
      exempleLocal: false,
    })),
    ideeRecue: phrase(10),
    limite: phrase(10),
    geste: phrase(10),
  };
}

function contexte(stepKey: string, chaine: boolean): RunContext {
  const options = launchOptionsSchema.parse({
    title: "Livre",
    forcedChapters: NB,
    targetWords: 50_000,
    ...(chaine ? { chaine: "clarte-1" } : {}),
  });
  const plan = buildRunPlan({ options, mold: moule });
  const step = plan.steps.find((s) => s.key === stepKey);
  if (step === undefined) throw new Error(stepKey);
  const briefs = Array.from({ length: NB }, (_, k) => ({
    position: k + 1,
    workingTitle: `Chapitre ${k + 1}`,
    brief: {
      objective: "Objectif.",
      promise: "Promesse.",
      factIds: [],
      plannedVisuals: [],
      targetWords: 2_500,
      ...(chaine ? { clarte: fiche(k) } : {}),
    },
  }));
  return {
    step,
    bookId: "b",
    plan,
    options,
    mold: moule,
    runDate: new Date("2026-12-01"),
    persona: { penName: "P", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>([
      ["S1", { dangers: [] }],
      ["S5", { promesse: "Promesse du livre" }],
      ["A2", { retenue: "essai" }],
      ["A3", { sommaire: briefs.map((b) => b.workingTitle) }],
      [
        "A4",
        {
          briefs,
          totalTargetWords: NB * 2_500,
          wordBudgetNote: "ok",
          ...(chaine
            ? {
                registre: {
                  personnages: [phrase(20)],
                  motsMaison: [phrase(20)],
                  filsSuivis: [phrase(20)],
                },
                elementsTitre: Array.from({ length: 7 }, () => phrase(10)),
              }
            : {}),
        },
      ],
      ["A5", { visuals: [], totalVisuals: 0, ratioNote: "0", droppedIdeas: [] }],
      ["R2", { faits: [] }],
      ["R4", { stories: [] }],
      ["E1", { styleGuide: "Phrases courtes." }],
      ["E2:chapitre:1", { content: "Une ouverture." }],
      ["R5", { analogies: [] }],
    ]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  };
}

describe("point 5 : A5 ne reçoit pas les fiches de clarté", () => {
  it("clarte-1 : chapterBriefs de A5 sans clarte, registre ni elementsTitre", () => {
    const ctx = contexte("A5", true);
    const gabarit = GABARITS.get(ctx.step.promptKey ?? "");
    if (gabarit === undefined) throw new Error("A5");
    const texte = String(resolveVariables(gabarit.variables, ctx).chapterBriefs);
    expect(texte).not.toContain('"clarte"');
    expect(texte).not.toContain('"registre"');
    expect(texte).not.toContain('"elementsTitre"');
    expect(texte).toContain("Chapitre 20");
  });

  it("sans l'option : chapterBriefs de A5 est la sortie d'A4 telle quelle", () => {
    const ctx = contexte("A5", false);
    const gabarit = GABARITS.get(ctx.step.promptKey ?? "");
    if (gabarit === undefined) throw new Error("A5");
    expect(resolveVariables(gabarit.variables, ctx).chapterBriefs).toBe(
      JSON.stringify(ctx.outputs.get("A4"), null, 2),
    );
  });
});

describe("la fiche n'est servie qu'une fois à E2 et E3", () => {
  for (const cle of ["E2:chapitre:1", "E3:chapitre:1"]) {
    const servir = () => {
      const ctx = contexte(cle, true);
      const gabarit = GABARITS.get(ctx.step.promptKey ?? "");
      if (gabarit === undefined) throw new Error(cle);
      const values = resolveVariables(gabarit.variables, ctx);
      const demande =
        compilePrompt(gabarit, { values }).content + (consignesClarte(cle, ctx) ?? "");
      return { demande, texte: String(values.chapterBrief) };
    };

    it(`${cle}, clarte-1 : aucune fiche en JSON brut dans la demande complète`, () => {
      const { demande, texte } = servir();
      expect(demande).not.toContain('"clarte"');
      expect(demande).not.toContain('"reponse"');
      expect(demande.split("DÉBUT DE LA FICHE DE CE CHAPITRE")).toHaveLength(2);
      expect(texte).toContain("Chapitre 1");
    });
  }
});

describe("point 5 : 20 chapitres, fiches longues, aucune demande hors borne", () => {
  for (const cle of ["A4", "A5", "E2:chapitre:1", "E3:chapitre:1"]) {
    it(`${cle} reste sous maxChars`, () => {
      const ctx = contexte(cle, true);
      const gabarit = GABARITS.get(ctx.step.promptKey ?? "");
      if (gabarit === undefined) throw new Error(cle);
      const values = resolveVariables(gabarit.variables, ctx);
      const base = compilePrompt(gabarit, { values }).content;
      const total = base.length + (consignesClarte(cle, ctx)?.length ?? 0);
      expect(total, `${cle} : ${total} / ${gabarit.maxChars}`).toBeLessThanOrEqual(
        gabarit.maxChars ?? Number.POSITIVE_INFINITY,
      );
    });
  }
});
