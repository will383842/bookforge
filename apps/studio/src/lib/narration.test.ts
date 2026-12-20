/**
 * La narration (docs/14 §2) : toute étape d'un plan a sa phrase en français, jamais la clé brute.
 * PR 61, deuxième passage, point 4 : `CONTROLE-SCHEMAS` n'en avait pas.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
} from "@bookforge/shared";
import { raconterEtape } from "./narration";

const moule = moldConfigSchema.parse({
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

describe("narration : chaque étape du plan clarte-1 a sa phrase", () => {
  const plan = buildRunPlan({
    options: launchOptionsSchema.parse({
      title: "Livre",
      forcedChapters: 3,
      chaine: "clarte-1",
      locales: ["fr", "en"],
    }),
    mold: moule,
  });

  it("le plan contient bien CONTROLE-SCHEMAS", () => {
    expect(plan.steps.map((s) => s.key)).toContain("CONTROLE-SCHEMAS");
  });

  it("aucune étape ne retombe sur sa clé technique", () => {
    const muettes = plan.steps.map((s) => s.key).filter((cle) => raconterEtape(cle) === cle);
    expect(muettes).toEqual([]);
  });

  it("CONTROLE-SCHEMAS se dit en phrase simple", () => {
    expect(raconterEtape("CONTROLE-SCHEMAS")).toMatch(/schémas/i);
  });
});
