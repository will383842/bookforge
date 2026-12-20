/**
 * Histoires réservées, une seule source (PR 51, points 3 et 4) : en `clarte-1`, la fiche du
 * chapitre (`clarte.histoiresReservees`) décide, et une seule fonction dit quelles histoires
 * le livre connaît.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
} from "@bookforge/shared";
import { histoiresConnues, resolveVariables, type RunContext } from "../context";
import { controlerFichesA4 } from "../execute";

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

const R4 = {
  stories: [
    { id: "s01", title: "Le disque noyé", angle: "a", text: "Texte de la première histoire." },
    { id: "s02", title: "La clé perdue", angle: "b", text: "Texte de la seconde histoire." },
    { id: "s03", title: "Le café renversé", angle: "c", text: "Texte de la troisième." },
  ],
};

function fiche(surcharge: object = {}) {
  return {
    principe: "P.",
    questionLecteur: "Q ?",
    reponse: "R.",
    reprend: "rien",
    prepare: "rien",
    histoiresReservees: [] as string[],
    motsExpliques: [],
    ...surcharge,
  };
}

function contexte(
  briefs: { openingStory?: string; clarte?: object }[],
  chaine = true,
  r4: unknown = R4,
): RunContext {
  const options = launchOptionsSchema.parse({
    title: "Livre",
    forcedChapters: briefs.length,
    ...(chaine ? { chaine: "clarte-1" } : {}),
  });
  const plan = buildRunPlan({ options, mold: moule });
  const step = plan.steps.find((s) => s.key === "E3:chapitre:1");
  if (step === undefined) throw new Error("E3:chapitre:1");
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
      ["R4", r4],
      [
        "A4",
        {
          totalTargetWords: briefs.length * 2_000,
          wordBudgetNote: "ok",
          briefs: briefs.map((b, i) => ({
            position: i + 1,
            workingTitle: `C${i + 1}`,
            brief: {
              objective: "o",
              promise: "p",
              targetWords: 2_000,
              ...(b.openingStory === undefined ? {} : { openingStory: b.openingStory }),
              ...(b.clarte === undefined ? {} : { clarte: b.clarte }),
            },
          })),
        },
      ],
    ]),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  };
}

describe("point 3 : histoiresDuChapitre sert toute la fiche en clarte-1", () => {
  it("deux histoires réservées, une seule citée en ouverture : le texte des deux est servi", () => {
    const ctx = contexte([
      {
        openingStory: "[s01] Le disque noyé.",
        clarte: fiche({ histoiresReservees: ["s01", "s02"] }),
      },
      { clarte: fiche({ histoiresReservees: ["s03"] }) },
    ]);
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("Texte de la première histoire.");
    expect(texte).toContain("Texte de la seconde histoire.");
    expect(texte).not.toContain("Texte de la troisième.");
  });

  it("fiche sans histoire : aucune histoire, jamais la réserve entière", () => {
    const ctx = contexte([{ openingStory: "Une scène du lundi.", clarte: fiche() }, {}]);
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("AUCUNE histoire");
    expect(texte).not.toContain("Texte de la");
  });

  it("sans l'option : le comportement d'avant (seule l'ouverture compte)", () => {
    const ctx = contexte(
      [
        {
          openingStory: "[s01] Le disque noyé.",
          clarte: fiche({ histoiresReservees: ["s01", "s02"] }),
        },
      ],
      false,
    );
    const texte = resolveVariables(["chapterStories"], ctx).chapterStories as string;
    expect(texte).toContain("Texte de la première histoire.");
    expect(texte).not.toContain("Texte de la seconde histoire.");
  });

  it("A4 : un identifiant présent en ouverture et absent de la fiche est refusé", () => {
    const ctx = contexte([
      { openingStory: "[s01] Le disque noyé.", clarte: fiche({ histoiresReservees: ["s02"] }) },
    ]);
    const defauts = controlerFichesA4(ctx, ctx.outputs.get("A4"));
    expect(defauts.join("\n")).toMatch(/Chapitre 1[^\n]*s01[^\n]*ouverture/);
  });

  it("A4 : ouverture et fiche d'accord = aucun défaut", () => {
    const ctx = contexte([
      { openingStory: "[s01] Le disque noyé.", clarte: fiche({ histoiresReservees: ["s01"] }) },
    ]);
    expect(controlerFichesA4(ctx, ctx.outputs.get("A4"))).toEqual([]);
  });
});

describe("point 4 : une seule fonction rend les histoires connues", () => {
  it("rend les identifiants de R4", () => {
    expect(histoiresConnues(contexte([{}]))).toEqual(["s01", "s02", "s03"]);
  });

  it("R4 absent ou sans histoire lisible : liste vide", () => {
    expect(histoiresConnues(contexte([{}], true, null))).toEqual([]);
    expect(histoiresConnues(contexte([{}], true, { stories: [{ titre: "x" }] }))).toEqual([]);
  });

  it("R4 sans histoire lisible : le message le dit clairement", () => {
    const ctx = contexte([{ clarte: fiche({ histoiresReservees: ["s01"] }) }], true, {
      stories: [],
    });
    const defauts = controlerFichesA4(ctx, ctx.outputs.get("A4"));
    expect(defauts.join("\n")).toMatch(/R4 n'a fourni aucune histoire lisible/);
  });
});
