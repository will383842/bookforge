/**
 * TEST D'OR de l'ancienne chaîne (4a.4-B, D-187).
 *
 * Un livre lancé SANS l'option `chaine` doit garder exactement : les clés et dépendances de son
 * plan, la demande compilée et l'empreinte (`computeInputHash`) de A4, E2, E3, I2 et Z5. Une
 * empreinte qui bouge fait repayer des étapes déjà finies : ce test se lit comme un contrat de
 * dépense. Les instantanés (`__snapshots__/`) ne se mettent JAMAIS à jour pour faire passer
 * un changement : on corrige le code, pas l'instantané.
 *
 * Il a été écrit et validé AVANT tout changement de la chaîne. Il construit ses options avec
 * `launchOptionsSchema` et NE passe PAS par `optionsFromBook` : ce passage-là est couvert par
 * `options.test.ts` (une option absente ne doit pas apparaître dans l'objet) et par
 * `preuves.integration.test.ts` (demande et empreinte par `executeStep`).
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  computeInputHash,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  type MoldConfig,
  type RunPlan,
} from "@bookforge/shared";
import { compilePrompt, loadTemplates } from "@bookforge/prompts";
import { resolveVariables, type RunContext } from "../context";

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
  title: "Livre de référence",
  forcedChapters: 3,
  locales: ["fr"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });
const GABARITS = new Map(loadTemplates().map((t) => [t.key, t]));

const A4 = {
  briefs: [1, 2, 3].map((position) => ({
    position,
    workingTitle: `Chapitre ${position}`,
    brief: {
      objective: `Objectif ${position}`,
      promise: `Promesse ${position}`,
      factIds: [],
      plannedVisuals: [],
      targetWords: 2_500,
    },
  })),
  totalTargetWords: 7_500,
  wordBudgetNote: "3 × 2 500",
};

const A5 = {
  visuals: [
    {
      figKey: "schema-un",
      chapterPosition: 1,
      type: "schema",
      title: "Un schéma",
      singleMessage: "Un seul message.",
      factIds: [],
      placement: "après le premier paragraphe",
      justification: "Pour montrer.",
    },
  ],
  totalVisuals: 1,
  ratioNote: "1 visuel",
  droppedIdeas: [],
};

const SORTIES = new Map<string, unknown>([
  ["S1", { dangers: [] }],
  ["S5", { promesse: "Promesse du livre" }],
  ["A2", { retenue: "essai" }],
  ["A3", { sommaire: ["Un", "Deux", "Trois"] }],
  ["A4", A4],
  ["A5", A5],
  ["R2", { faits: [] }],
  ["R4", { histoires: [] }],
  ["E10", { phrases: ["Une phrase forte."] }],
  ["E1", { styleGuide: "Phrases courtes." }],
  ["E2:chapitre:1", { content: "Une ouverture." }],
  ["R5", { analogies: [] }],
  ["I1", { artDirection: "Sobre." }],
]);

function contexte(stepKey: string): RunContext {
  const step = PLAN.steps.find((s) => s.key === stepKey);
  if (step === undefined) throw new Error(`étape absente du plan : ${stepKey}`);
  return {
    step,
    bookId: "livre-de-reference",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-12-01T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: SORTIES,
    pieces: [
      {
        position: 2,
        kind: "chapitre",
        title: "Un",
        content: "Texte du chapitre un, avec {{fig:schema-un}} au milieu.",
        wordCount: 9,
        summary: "Résumé un.",
      },
    ],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  };
}

const sha = (texte: string): string => createHash("sha256").update(texte).digest("hex");

describe("ancienne chaîne : un livre sans l'option reste identique", () => {
  it("le plan garde ses clés et ses dépendances", () => {
    expect(PLAN.steps.map((s) => `${s.key} <- ${s.dependsOn.join(" + ")}`)).toMatchSnapshot();
  });

  it("E8 et E10 sont au plan sans l'option", () => {
    const cles = PLAN.steps.map((s) => s.key);
    expect(cles).toContain("E8");
    expect(cles).toContain("E10");
  });

  it("l'option ne figure pas dans les options d'un livre ordinaire", () => {
    expect("chaine" in OPTIONS).toBe(false);
  });

  for (const cle of ["A4", "E2:chapitre:1", "E3:chapitre:1", "I2:visuel:1", "Z5"]) {
    it(`${cle} : demande compilée et empreinte inchangées`, () => {
      const ctx = contexte(cle);
      const gabarit = GABARITS.get(ctx.step.promptKey ?? "");
      expect(gabarit).toBeDefined();
      if (gabarit === undefined) return;
      const values = resolveVariables(gabarit.variables, ctx);
      const compiled = compilePrompt(gabarit, { values });
      expect({
        promptKey: gabarit.key,
        longueur: compiled.content.length,
        sha256: sha(compiled.content),
        empreinte: computeInputHash(cle, values),
      }).toMatchSnapshot();
    });
  }
});
