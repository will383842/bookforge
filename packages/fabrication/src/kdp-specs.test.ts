/**
 * Table KDP + calcul du dos — zone ARGENT (CLAUDE.md : TDD obligatoire, tests AVANT
 * implémentation). Un dos mal calculé = un livre rejeté par KDP ou un texte coupé à la
 * pliure — sur un produit payant.
 *
 * Les valeurs attendues ici viennent de la documentation KDP officielle
 * (« Paperback and hardcover cover creation guidelines »), revérifiée le 2026-08-05
 * comme docs/11 §4.1 l'exige. Si KDP change ses specs, c'est la TABLE qu'on met à jour
 * (avec sa date), et ces tests avec elle — jamais le code de rendu.
 */

import { describe, expect, it } from "vitest";
import {
  KDP_SPECS,
  barcodeZone,
  fullWrapDimensions,
  inchesToPixels,
  spineTextAllowed,
  spineWidthIn,
} from "./kdp-specs.js";

describe("la table KDP elle-même", () => {
  it("porte sa date de vérification et sa source — l'honnêteté de docs/11 §4.1", () => {
    expect(KDP_SPECS.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(KDP_SPECS.source).toContain("kdp.amazon.com");
  });

  it("fond perdu 0,125 pouce — la valeur KDP, pas un réglage", () => {
    expect(KDP_SPECS.bleedIn).toBe(0.125);
  });

  it("marge de sécurité 0,25 pouce — plus stricte que le minimum KDP (0,125), jamais moins", () => {
    expect(KDP_SPECS.safetyMarginIn).toBe(0.25);
    expect(KDP_SPECS.safetyMarginIn).toBeGreaterThanOrEqual(0.125);
  });

  it("les quatre grammages KDP avec leurs épaisseurs par page exactes", () => {
    expect(KDP_SPECS.paperThicknessIn.white).toBe(0.002252);
    expect(KDP_SPECS.paperThicknessIn.cream).toBe(0.0025);
    expect(KDP_SPECS.paperThicknessIn["premium-color"]).toBe(0.002347);
    expect(KDP_SPECS.paperThicknessIn["standard-color"]).toBe(0.002252);
  });

  it("gabarit code-barres 2 × 1,2 pouce (docs/11 §4.1)", () => {
    expect(KDP_SPECS.barcode.widthIn).toBe(2);
    expect(KDP_SPECS.barcode.heightIn).toBe(1.2);
  });
});

describe("spineWidthIn — le dos, pageCount × épaisseur papier", () => {
  it("calcule le dos d'un 300 pages blanc : 0,6756 pouce exactement", () => {
    expect(spineWidthIn(300, "white")).toBeCloseTo(0.6756, 6);
  });

  it("calcule le dos d'un 120 pages crème : 0,3 pouce", () => {
    expect(spineWidthIn(120, "cream")).toBeCloseTo(0.3, 6);
  });

  it("distingue les grammages : 200 pages premium-color ≠ 200 pages white", () => {
    expect(spineWidthIn(200, "premium-color")).toBeCloseTo(0.4694, 6);
    expect(spineWidthIn(200, "premium-color")).not.toBeCloseTo(spineWidthIn(200, "white"), 4);
  });

  it("REFUSE moins de 24 pages — le minimum KDP d'un broché", () => {
    expect(() => spineWidthIn(23, "white")).toThrow(/24/);
  });

  it("refuse un nombre de pages non entier ou non fini", () => {
    expect(() => spineWidthIn(120.5, "white")).toThrow();
    expect(() => spineWidthIn(Number.NaN, "white")).toThrow();
    expect(() => spineWidthIn(Number.POSITIVE_INFINITY, "white")).toThrow();
  });

  it("refuse un grammage inconnu à l'exécution — zod à la frontière, pas seulement le type", () => {
    expect(() => spineWidthIn(120, "glossy" as never)).toThrow();
  });
});

describe("spineTextAllowed — le seuil des 79 pages, testé de part et d'autre (docs/16 §1)", () => {
  it("79 pages : PAS de texte de dos (KDP : « more than 79 pages »)", () => {
    expect(spineTextAllowed(79)).toBe(false);
  });

  it("80 pages : texte de dos autorisé", () => {
    expect(spineTextAllowed(80)).toBe(true);
  });

  it("le seuil vient de la TABLE, pas d'une constante recopiée", () => {
    expect(spineTextAllowed(KDP_SPECS.spineTextMinPageCount - 1)).toBe(false);
    expect(spineTextAllowed(KDP_SPECS.spineTextMinPageCount)).toBe(true);
  });
});

describe("fullWrapDimensions — panneau arrière, dos, face avant (docs/11 §4.1)", () => {
  // Le format du dossier : 6 × 9 pouces, 300 pages, papier blanc.
  const wrap = fullWrapDimensions({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 300,
    paper: "white",
  });

  it("largeur = 2 × page + dos + 2 × fond perdu", () => {
    expect(wrap.widthIn).toBeCloseTo(2 * 6 + 0.6756 + 2 * 0.125, 6);
  });

  it("hauteur = page + 2 × fond perdu", () => {
    expect(wrap.heightIn).toBeCloseTo(9 + 2 * 0.125, 6);
  });

  it("ordonne les panneaux de GAUCHE à droite : arrière, dos, avant", () => {
    expect(wrap.panels.back.xIn).toBeCloseTo(0.125, 6);
    expect(wrap.panels.spine.xIn).toBeCloseTo(0.125 + 6, 6);
    expect(wrap.panels.front.xIn).toBeCloseTo(0.125 + 6 + 0.6756, 6);
    expect(wrap.panels.back.widthIn).toBeCloseTo(6, 6);
    expect(wrap.panels.spine.widthIn).toBeCloseTo(0.6756, 6);
    expect(wrap.panels.front.widthIn).toBeCloseTo(6, 6);
  });

  it("les panneaux couvrent exactement la largeur hors fonds perdus", () => {
    const couverts =
      wrap.panels.back.widthIn + wrap.panels.spine.widthIn + wrap.panels.front.widthIn;
    expect(couverts).toBeCloseTo(wrap.widthIn - 2 * KDP_SPECS.bleedIn, 6);
  });

  it("porte le verdict texte de dos pour CE livre", () => {
    expect(wrap.spineTextAllowed).toBe(true);
    expect(
      fullWrapDimensions({ trimWidthIn: 6, trimHeightIn: 9, pageCount: 60, paper: "white" })
        .spineTextAllowed,
    ).toBe(false);
  });

  it("refuse un format de page absurde — zod à la frontière", () => {
    expect(() =>
      fullWrapDimensions({ trimWidthIn: 0, trimHeightIn: 9, pageCount: 300, paper: "white" }),
    ).toThrow();
    expect(() =>
      fullWrapDimensions({ trimWidthIn: 6, trimHeightIn: -9, pageCount: 300, paper: "white" }),
    ).toThrow();
  });
});

describe("barcodeZone — bas-droite du panneau ARRIÈRE, jamais ailleurs (docs/11 §4.4)", () => {
  const wrap = fullWrapDimensions({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 300,
    paper: "white",
  });
  const zone = barcodeZone(wrap);

  it("fait exactement 2 × 1,2 pouce", () => {
    expect(zone.widthIn).toBe(2);
    expect(zone.heightIn).toBe(1.2);
  });

  it("est ENTIÈREMENT dans le panneau arrière", () => {
    expect(zone.xIn).toBeGreaterThanOrEqual(wrap.panels.back.xIn);
    expect(zone.xIn + zone.widthIn).toBeLessThanOrEqual(
      wrap.panels.back.xIn + wrap.panels.back.widthIn,
    );
    expect(zone.yIn).toBeGreaterThanOrEqual(KDP_SPECS.bleedIn);
    expect(zone.yIn + zone.heightIn).toBeLessThanOrEqual(wrap.heightIn - KDP_SPECS.bleedIn);
  });

  it("est calée en bas à droite du panneau, en retrait de la marge code-barres", () => {
    expect(zone.xIn + zone.widthIn).toBeCloseTo(
      wrap.panels.back.xIn + wrap.panels.back.widthIn - KDP_SPECS.barcode.marginIn,
      6,
    );
    expect(zone.yIn + zone.heightIn).toBeCloseTo(
      wrap.heightIn - KDP_SPECS.bleedIn - KDP_SPECS.barcode.marginIn,
      6,
    );
  });
});

describe("inchesToPixels — la conversion unique vers le rendu 300 DPI", () => {
  it("convertit à 300 DPI par défaut : 6 pouces = 1800 px", () => {
    expect(inchesToPixels(6)).toBe(1800);
  });

  it("arrondit au pixel ENTIER — un rendu ne peut pas avoir 202,68 pixels", () => {
    expect(inchesToPixels(0.6756)).toBe(203);
    expect(Number.isInteger(inchesToPixels(Math.PI))).toBe(true);
  });

  it("refuse une valeur non finie", () => {
    expect(() => inchesToPixels(Number.NaN)).toThrow();
  });
});
