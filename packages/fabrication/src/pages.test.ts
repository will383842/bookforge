/**
 * Estimation du nombre de pages — zone KDP (TDD : tests écrits avant le code).
 *
 * docs/13 §2 impose l'ordre : le pageCount FINAL vient du PDF intérieur (lot 6) et la
 * fabrication rejette un `CoverDesign` composé sur un autre compte. Le studio couverture
 * (lot 5) compose donc sur une ESTIMATION — déclarée comme telle, archivée avec la
 * couverture pour que la fabrication puisse comparer.
 */

import { describe, expect, it } from "vitest";
import { KDP_SPECS } from "./kdp-specs.js";
import { DEFAULT_TRIM, WORDS_PER_PRINT_PAGE, estimatePageCount } from "./pages.js";

describe("estimatePageCount", () => {
  it("compte corps + liminaires : 25 000 mots ≈ 90 pages de corps + 12 liminaires", () => {
    expect(estimatePageCount(25_000)).toBe(Math.ceil(25_000 / WORDS_PER_PRINT_PAGE) + 12);
  });

  it("ne descend JAMAIS sous le minimum KDP de 24 pages", () => {
    expect(estimatePageCount(500)).toBe(KDP_SPECS.minPageCount);
  });

  it("un livre court reste sous le seuil du texte de dos — c'est une information, pas un bug", () => {
    expect(estimatePageCount(5_000)).toBeLessThan(KDP_SPECS.spineTextMinPageCount);
  });

  it("refuse un compte de mots négatif ou non fini", () => {
    expect(() => estimatePageCount(-1)).toThrow();
    expect(() => estimatePageCount(Number.NaN)).toThrow();
  });
});

describe("DEFAULT_TRIM — le format unique de docs/13 §2", () => {
  it("broché 6×9 pouces, papier blanc (intérieur N&B)", () => {
    expect(DEFAULT_TRIM).toEqual({ trimWidthIn: 6, trimHeightIn: 9, paper: "white" });
  });
});
