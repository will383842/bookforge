/**
 * Chaîne changée en cours de route (PR 51, point 8) : les options sont relues dans le livre à
 * chaque étape, le plan est figé. Quand les deux se contredisent, le plan figé l'emporte.
 */
import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
} from "@bookforge/shared";
import { alignerChaine } from "../run";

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

const options = (chaine: boolean) =>
  launchOptionsSchema.parse({
    title: "L",
    forcedChapters: 2,
    ...(chaine ? { chaine: "clarte-1" } : {}),
  });
const planDe = (chaine: boolean) => buildRunPlan({ options: options(chaine), mold: moule });

describe("alignerChaine : le plan figé l'emporte", () => {
  it("plan ancienne chaîne (E8, E10) + option clarte-1 : l'option disparaît", () => {
    const aligne = alignerChaine(options(true), planDe(false), "full");
    expect("chaine" in aligne).toBe(false);
  });

  it("plan clarte-1 (ni E8 ni E10) + option absente : l'option est posée", () => {
    expect(alignerChaine(options(false), planDe(true), "full").chaine).toBe("clarte-1");
  });

  it("les deux d'accord : rien ne change", () => {
    expect(alignerChaine(options(true), planDe(true), "full").chaine).toBe("clarte-1");
    expect("chaine" in alignerChaine(options(false), planDe(false), "full")).toBe(false);
  });

  it("un plan partiel (mise à jour) sans E8 ni E10 ne décide pas : l'option garde sa valeur", () => {
    const partiel = { ...planDe(false), steps: planDe(false).steps.filter((s) => s.key === "E7") };
    expect("chaine" in alignerChaine(options(false), partiel, "update")).toBe(false);
    expect(alignerChaine(options(true), partiel, "update").chaine).toBe("clarte-1");
  });
});
