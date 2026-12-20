/**
 * Plan de la chaîne « clarte-1 » (4a.4-B) : plus d'étapes E8 ni E10, et un plan toujours valide.
 * Sans l'option, le plan reste celui d'avant (voir aussi le test d'or du worker).
 */
import { describe, expect, it } from "vitest";
import { validatePlan } from "./dag";
import { buildRunPlan } from "./plan";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";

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

const plan = (extra: Record<string, unknown> = {}) =>
  buildRunPlan({
    options: launchOptionsSchema.parse({ title: "Livre", forcedChapters: 3, ...extra }),
    mold: moule,
  });

describe("plan clarte-1", () => {
  it("n'a ni E8 ni E10, et reste valide", () => {
    const p = plan({ chaine: "clarte-1" });
    const cles = p.steps.map((s) => s.key);
    expect(cles).not.toContain("E8");
    expect(cles).not.toContain("E10");
    expect(() => validatePlan(p.steps)).not.toThrow();
  });

  it("aucune étape ne dépend d'une étape absente : E5 attend E7, Z5 attend la fin des pièces", () => {
    const p = plan({ chaine: "clarte-1" });
    const cles = new Set(p.steps.map((s) => s.key));
    for (const s of p.steps)
      for (const d of s.dependsOn) expect(cles.has(d), `${s.key} <- ${d}`).toBe(true);
    expect(p.steps.find((s) => s.key === "E5")?.dependsOn).toEqual(["E7"]);
    expect(p.steps.find((s) => s.key === "Z5")?.dependsOn).toEqual(["TRIBUNAL:pieces"]);
  });

  it("sans l'option, E8 et E10 restent au plan", () => {
    const cles = plan().steps.map((s) => s.key);
    expect(cles).toContain("E8");
    expect(cles).toContain("E10");
  });
});
