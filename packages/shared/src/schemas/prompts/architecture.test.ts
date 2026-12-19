import { describe, expect, it } from "vitest";

import { chapterBriefsSchema } from "./architecture";

function fiche(histoires: string[], mots: string[]): Record<string, unknown> {
  return {
    principe: "Principe.",
    questionLecteur: "Question ?",
    reponse: "Réponse.",
    reprend: "rien",
    prepare: "Suite.",
    histoiresReservees: histoires,
    motsExpliques: mots.map((mot) => ({ mot, explication: "def", exempleLocal: false })),
  };
}

function plan(fiches: Array<Record<string, unknown> | undefined>, extra = {}): unknown {
  return {
    briefs: fiches.map((clarte, i) => ({
      position: i + 1,
      workingTitle: `Chapitre ${i + 1}`,
      brief: { objective: "o", promise: "p", targetWords: 1000, ...(clarte ? { clarte } : {}) },
    })),
    totalTargetWords: fiches.length * 1000,
    wordBudgetNote: "ok",
    ...extra,
  };
}

describe("chapterBriefsSchema — A4 en clarte-1 (4a.4-A)", () => {
  it("accepte le plan actuel sans `clarte`, sans registre, sans elementsTitre", () => {
    expect(chapterBriefsSchema.safeParse(plan([undefined, undefined])).success).toBe(true);
  });

  it("accepte des fiches complètes, un registre et des éléments de titre", () => {
    const r = chapterBriefsSchema.safeParse(
      plan([fiche(["h1"], ["a"]), fiche(["h2"], ["b"])], {
        registre: { personnages: ["Nadia"], motsMaison: ["enveloppe"], filsSuivis: ["le budget"] },
        elementsTitre: ["un", "deux"],
      }),
    );
    expect(r.success).toBe(true);
  });

  it("refuse une histoire réservée dans deux chapitres", () => {
    const r = chapterBriefsSchema.safeParse(plan([fiche(["h1"], []), fiche(["h1"], [])]));
    expect(r.success).toBe(false);
  });

  it("refuse une histoire réservée deux fois dans le même chapitre", () => {
    expect(chapterBriefsSchema.safeParse(plan([fiche(["h1", "h1"], [])])).success).toBe(false);
  });

  it("refuse un mot expliqué deux fois (casse et accents ignorés)", () => {
    const r = chapterBriefsSchema.safeParse(plan([fiche([], ["Épargne"]), fiche([], ["epargne"])]));
    expect(r.success).toBe(false);
  });

  it("refuse un registre ou une clé inconnue", () => {
    expect(chapterBriefsSchema.safeParse(plan([undefined], { registre: { x: 1 } })).success).toBe(
      false,
    );
  });
});
