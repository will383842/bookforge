/**
 * RELECTURE ADVERSARIALE — LA TABLE KDP ET LE DOS (docs/17 §5, rôle « casseur »).
 *
 * Zone ARGENT : un dos faux = un livre rejeté par KDP ou un texte coupé à la pliure sur
 * un produit VENDU. Chaque valeur ci-dessous est recalculée À LA MAIN depuis la table
 * (jamais depuis le code testé) : si le calcul et le test divergent, c'est le calcul qui
 * a un problème, pas le test.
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
import {
  DEFAULT_ASSEMBLED_PIECES,
  FIXED_FRONT_PAGES,
  PAGES_PER_PIECE_OPENING,
  WORDS_PER_PRINT_PAGE,
  estimatePageCount,
} from "./pages.js";

/* ================================================================= le dos */

describe("spineWidthIn — pageCount × épaisseur, RIEN d'autre", () => {
  it("300 pages papier blanc : 0,6756 pouce, à la main", () => {
    expect(spineWidthIn(300, "white")).toBeCloseTo(300 * 0.002252, 10);
  });

  it("le papier crème est PLUS épais que le blanc — l'inverse couperait le texte de dos", () => {
    expect(spineWidthIn(300, "cream")).toBeGreaterThan(spineWidthIn(300, "white"));
  });

  it("23 pages : refusé — un broché KDP fait au moins 24 pages", () => {
    expect(() => spineWidthIn(23, "white")).toThrowError();
    expect(spineWidthIn(24, "white")).toBeCloseTo(24 * 0.002252, 10);
  });

  it("un nombre de pages non entier est refusé : personne n'imprime 300,5 pages", () => {
    expect(() => spineWidthIn(300.5, "white")).toThrowError();
  });

  it("un grammage inconnu est refusé, jamais remplacé en silence", () => {
    expect(() => spineWidthIn(300, "papier-bible" as never)).toThrowError();
  });

  it("NaN et Infinity sont refusés — un dos NaN partirait en fabrication", () => {
    expect(() => spineWidthIn(Number.NaN, "white")).toThrowError();
    expect(() => spineWidthIn(Number.POSITIVE_INFINITY, "white")).toThrowError();
  });
});

describe("spineTextAllowed — « MORE than 79 pages », le seuil exact", () => {
  it("79 pages : interdit ; 80 pages : autorisé — pas d'à-peu-près sur la frontière", () => {
    expect(spineTextAllowed(79)).toBe(false);
    expect(spineTextAllowed(80)).toBe(true);
  });
});

/* ============================================================ le full-wrap */

describe("fullWrapDimensions — la géométrie recalculée à la main (6×9, 300 p., blanc)", () => {
  const wrap = fullWrapDimensions({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 300,
    paper: "white",
  });
  const dos = 300 * 0.002252; // 0.6756

  it("largeur = 2×6 + dos + 2×0,125 ; hauteur = 9 + 2×0,125", () => {
    expect(wrap.widthIn).toBeCloseTo(12 + dos + 0.25, 10);
    expect(wrap.heightIn).toBeCloseTo(9.25, 10);
  });

  it("l'ordre des panneaux est ARRIÈRE, dos, AVANT — l'inverse imprime la 4e en face", () => {
    expect(wrap.panels.back.xIn).toBeLessThan(wrap.panels.spine.xIn);
    expect(wrap.panels.spine.xIn).toBeLessThan(wrap.panels.front.xIn);
  });

  it("les panneaux sont JOINTIFS et referment exactement le document (fond perdu compris)", () => {
    const { back, spine, front } = wrap.panels;
    expect(back.xIn).toBeCloseTo(KDP_SPECS.bleedIn, 10);
    expect(back.xIn + back.widthIn).toBeCloseTo(spine.xIn, 10);
    expect(spine.xIn + spine.widthIn).toBeCloseTo(front.xIn, 10);
    expect(front.xIn + front.widthIn + KDP_SPECS.bleedIn).toBeCloseTo(wrap.widthIn, 10);
  });

  it("la pliure du dos tombe à trim + bleed : un décalage d'un dixième plie le titre", () => {
    expect(wrap.panels.spine.xIn).toBeCloseTo(6.125, 10);
    expect(wrap.panels.spine.widthIn).toBeCloseTo(dos, 10);
  });

  it('24 pages (dos minimal ~0,054") : la géométrie reste cohérente, pas de largeur négative', () => {
    const mince = fullWrapDimensions({
      trimWidthIn: 5,
      trimHeightIn: 8,
      pageCount: 24,
      paper: "white",
    });
    expect(mince.spineIn).toBeCloseTo(24 * 0.002252, 10);
    expect(mince.spineTextAllowed).toBe(false);
    expect(mince.panels.spine.widthIn).toBeGreaterThan(0);
  });

  it("une clé surnuméraire dans l'entrée est refusée (schéma strict) — pas d'option fantôme", () => {
    expect(() =>
      fullWrapDimensions({
        trimWidthIn: 6,
        trimHeightIn: 9,
        pageCount: 300,
        paper: "white",
        bleedIn: 0,
      } as never),
    ).toThrowError();
  });
});

/* ========================================================== le code-barres */

describe("barcodeZone — bas-droite du panneau ARRIÈRE, à la main", () => {
  const wrap = fullWrapDimensions({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 300,
    paper: "white",
  });
  const zone = barcodeZone(wrap);

  it('x = bleed + trim − marge − largeur = 3,875" ; y = 9,25 − 0,125 − 0,25 − 1,2 = 7,675"', () => {
    expect(zone.xIn).toBeCloseTo(3.875, 10);
    expect(zone.yIn).toBeCloseTo(7.675, 10);
    expect(zone.widthIn).toBeCloseTo(2, 10);
    expect(zone.heightIn).toBeCloseTo(1.2, 10);
  });

  it("la zone vit ENTIÈREMENT dans le panneau arrière — jamais sur le dos ni dans le fond perdu", () => {
    const back = wrap.panels.back;
    expect(zone.xIn).toBeGreaterThanOrEqual(back.xIn);
    expect(zone.xIn + zone.widthIn).toBeLessThanOrEqual(back.xIn + back.widthIn);
    expect(zone.yIn).toBeGreaterThanOrEqual(KDP_SPECS.bleedIn);
    expect(zone.yIn + zone.heightIn).toBeLessThanOrEqual(wrap.heightIn - KDP_SPECS.bleedIn);
  });

  it('garde sa marge de 0,25" contre la coupe basse et la coupe droite du livre FINI', () => {
    // Bord droit de la zone à 0,25" du bord droit du livre massicoté (= bleed + trim).
    expect(wrap.panels.back.xIn + wrap.panels.back.widthIn - (zone.xIn + zone.widthIn)).toBeCloseTo(
      0.25,
      10,
    );
    expect(wrap.heightIn - KDP_SPECS.bleedIn - (zone.yIn + zone.heightIn)).toBeCloseTo(0.25, 10);
  });

  it("sur un trim étroit (5×8), la zone tient toujours dans le panneau arrière", () => {
    const petit = fullWrapDimensions({
      trimWidthIn: 5,
      trimHeightIn: 8,
      pageCount: 24,
      paper: "white",
    });
    const z = barcodeZone(petit);
    expect(z.xIn).toBeGreaterThanOrEqual(petit.panels.back.xIn);
    expect(z.xIn + z.widthIn).toBeLessThanOrEqual(
      petit.panels.back.xIn + petit.panels.back.widthIn,
    );
  });
});

/* ============================================================== conversions */

describe("inchesToPixels — l'unique conversion de la chaîne", () => {
  it('1" à 300 DPI = 300 px ; 0,5" = 150 px, arrondi ENTIER', () => {
    expect(inchesToPixels(1)).toBe(300);
    expect(inchesToPixels(0.5)).toBe(150);
    expect(Number.isInteger(inchesToPixels(12.9256))).toBe(true);
  });

  it("un DPI nul ou négatif est refusé", () => {
    expect(() => inchesToPixels(1, 0)).toThrowError();
    expect(() => inchesToPixels(1, -300)).toThrowError();
  });
});

/* ==================================================== estimation de pages */

describe("estimatePageCount — jamais sous le plancher KDP, frontière du texte de dos", () => {
  it("0 mot, 0 pièce : 24 pages (le plancher), jamais moins", () => {
    expect(estimatePageCount(0, 0)).toBe(24);
  });

  it("la formule à la main (recalibrée lot 6) : corps + 2 pages par pièce + pages fixes", () => {
    expect(estimatePageCount(30_000, 15)).toBe(
      Math.ceil(30_000 / WORDS_PER_PRINT_PAGE) + 15 * PAGES_PER_PIECE_OPENING + FIXED_FRONT_PAGES,
    );
  });

  it("FRONTIÈRE ARGENT (formule recalibrée) : le passage 79/80 pages bascule le texte de dos", () => {
    // Aux pièces par défaut, l'overhead vaut DEFAULT_ASSEMBLED_PIECES × 1,2 + 4 pages
    // (imposition D-089) — FRACTIONNAIRE, arrondi au plafond par la formule : la
    // frontière du corps se calcule sur l'overhead ARRONDI, sinon on vise 80 et on
    // obtient 81.
    const overhead = Math.ceil(
      DEFAULT_ASSEMBLED_PIECES * PAGES_PER_PIECE_OPENING + FIXED_FRONT_PAGES,
    );
    const frontiere = (80 - overhead) * WORDS_PER_PRINT_PAGE;
    expect(estimatePageCount(frontiere)).toBe(80);
    expect(spineTextAllowed(estimatePageCount(frontiere))).toBe(true);
    expect(estimatePageCount(frontiere - WORDS_PER_PRINT_PAGE)).toBe(79);
    expect(spineTextAllowed(estimatePageCount(frontiere - WORDS_PER_PRINT_PAGE))).toBe(false);
  });

  it("un mot de plus ne fait JAMAIS baisser l'estimation (monotonie)", () => {
    let precedent = estimatePageCount(0);
    for (const mots of [1, 279, 280, 281, 3_360, 3_361, 18_760, 19_040, 50_000]) {
      const pages = estimatePageCount(mots);
      expect(pages, `${mots} mots`).toBeGreaterThanOrEqual(precedent);
      precedent = pages;
    }
  });

  it("mots négatifs, NaN, Infinity : refusés — pas de livre à −3 pages", () => {
    expect(() => estimatePageCount(-1)).toThrowError();
    expect(() => estimatePageCount(Number.NaN)).toThrowError();
    expect(() => estimatePageCount(Number.POSITIVE_INFINITY)).toThrowError();
  });
});
