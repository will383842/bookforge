/**
 * Estimation du nombre de pages — zone KDP (TDD). Recalibrée au lot 6 sur la pagination
 * RÉELLE de Paged.js : le Livre d'Or assemblé (5 263 mots, ~13 pièces) pagine 46 pages,
 * et l'estimation doit tomber dans la tolérance du dos (±8 pages, D-029) — c'est elle
 * qui compose le full-wrap AVANT le PDF intérieur (docs/13 §2).
 */

import { describe, expect, it } from "vitest";
import { KDP_SPECS } from "./kdp-specs.js";
import {
  DEFAULT_TRIM,
  FIXED_FRONT_PAGES,
  PAGES_PER_PIECE_OPENING,
  PARAMETRES_PAGES,
  WORDS_PER_PRINT_PAGE,
  estimatePageCount,
} from "./pages.js";
import { MESURES_RENDU_REEL } from "./pages.mesures.js";

describe("estimatePageCount", () => {
  it("le cas MESURÉ du Livre d'Or : 5 263 mots, 13 pièces → dans la tolérance de 38 pages réelles", () => {
    // 38 pages depuis l'imposition D-089 (option B) : les liminaires ne forcent plus de
    // belle page — l'ancienne mesure était 46 pour le MÊME livre. La tolérance reste celle
    // du dos (0,5 mm ≈ 9 pages, D-029) : au-delà, le full-wrap serait recomposé pour rien.
    const estime = estimatePageCount(5_263, 13);
    expect(Math.abs(estime - 38)).toBeLessThanOrEqual(8);
  });

  it("compte corps + ouvertures + pages fixes", () => {
    expect(estimatePageCount(30_000, 15)).toBe(
      Math.ceil(30_000 / WORDS_PER_PRINT_PAGE) + 15 * PAGES_PER_PIECE_OPENING + FIXED_FRONT_PAGES,
    );
  });

  it("est MONOTONE en mots et en pièces — un livre qui grossit n'a jamais moins de pages", () => {
    expect(estimatePageCount(10_000, 13)).toBeGreaterThan(estimatePageCount(5_000, 13));
    expect(estimatePageCount(5_000, 20)).toBeGreaterThan(estimatePageCount(5_000, 10));
  });

  it("ne descend JAMAIS sous le minimum KDP de 24 pages", () => {
    expect(estimatePageCount(0, 0)).toBe(KDP_SPECS.minPageCount);
  });

  it("un guide court reste sous le seuil du texte de dos — c'est une information, pas un bug", () => {
    expect(estimatePageCount(5_263, 13)).toBeLessThan(KDP_SPECS.spineTextMinPageCount);
  });

  it("refuse un compte de mots ou de pièces négatif ou non fini", () => {
    expect(() => estimatePageCount(-1)).toThrow();
    expect(() => estimatePageCount(Number.NaN)).toThrow();
    expect(() => estimatePageCount(1_000, -2)).toThrow();
  });
});

describe("DEFAULT_TRIM — le format unique de docs/13 §2", () => {
  it("broché 6×9 pouces, papier blanc (intérieur N&B)", () => {
    expect(DEFAULT_TRIM).toEqual({ trimWidthIn: 6, trimHeightIn: 9, paper: "white" });
  });
});

describe("estimatePageCount selon le format (6.10, D-188)", () => {
  const FORMATS = ["5x8", "5.5x8.5", "6x9", "4.33x7.09"] as const;

  it("sans format : le calcul d'avant, au mot près (un livre sans format se rend comme avant)", () => {
    expect(estimatePageCount(18_000, 9)).toBe(Math.ceil(Math.ceil(18_000 / 215) + 9 * 1.2 + 4));
    expect(estimatePageCount(18_000, 9, undefined)).toBe(estimatePageCount(18_000, 9));
  });

  it("le poche demande plus de pages que le 6×9 pour le même texte", () => {
    expect(estimatePageCount(25_000, 20, "4.33x7.09")).toBeGreaterThan(
      estimatePageCount(25_000, 20, "6x9"),
    );
    expect(estimatePageCount(25_000, 20, "5x8")).toBeGreaterThan(
      estimatePageCount(25_000, 20, "6x9"),
    );
  });

  it("chaque format a SES paramètres, tous connus", () => {
    for (const id of FORMATS) {
      expect(PARAMETRES_PAGES[id].motsParPage).toBeGreaterThan(100);
      expect(PARAMETRES_PAGES[id].pagesFixes).toBeGreaterThan(0);
    }
    expect(Object.keys(PARAMETRES_PAGES).sort()).toEqual([...FORMATS].sort());
  });

  it("est monotone en mots pour chaque format", () => {
    for (const id of FORMATS) {
      expect(estimatePageCount(50_000, 30, id)).toBeGreaterThan(estimatePageCount(25_000, 30, id));
      expect(estimatePageCount(25_000, 30, id)).toBeGreaterThan(estimatePageCount(5_000, 30, id));
    }
  });

  it("refuse un format inconnu au lieu de retomber sur le 6×9", () => {
    expect(() => estimatePageCount(5_000, 7, "7x10" as never)).toThrow(/format/i);
  });

  it("ne descend jamais sous le minimum KDP, quel que soit le format", () => {
    for (const id of FORMATS) expect(estimatePageCount(0, 0, id)).toBe(KDP_SPECS.minPageCount);
  });

  it.each(FORMATS)(
    "%s : l'estimation tient à ±8 pages des rendus réels (5 000 à 50 000 mots, trois structures)",
    (id) => {
      const mesures = MESURES_RENDU_REEL.filter((m) => m.format === id);
      expect(mesures).toHaveLength(15);
      const hors = mesures
        .map((m) => ({ ...m, estime: estimatePageCount(m.mots, m.pieces, id) }))
        .filter((m) => Math.abs(m.estime - m.pages) > 8)
        .map((m) => `${m.mots} mots, ${m.pieces} pièces : ${m.estime} pour ${m.pages}`);
      expect(hors).toEqual([]);
    },
  );
});
