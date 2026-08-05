/**
 * RELECTURE ADVERSARIALE — LE CONTRASTE (docs/17 §5, rôle « casseur »).
 *
 * `grayscaleContrastRatio` promet de résister à ce qui rend min/max complaisants :
 * l'anticrénelage garantit presque toujours UN pixel noir et UN blanc. Les attaques :
 * images bimodales asymétriques, pixels d'anticrénelage aux extrêmes, dégradés, et la
 * frontière EXACTE du plancher de masse (1 % des pixels).
 */

import { describe, expect, it } from "vitest";
import {
  CONTRAST_THRESHOLD,
  grayscaleContrastRatio,
  hexToRgb,
  linearChannel,
  relativeLuminance,
  wcagContrastRatio,
} from "./color.js";

/** Fabrique une image plate de pixels [valeur, nombre]. */
function pixels(...paquets: [valeur: number, nombre: number][]): Uint8Array {
  const total = paquets.reduce((somme, [, n]) => somme + n, 0);
  const image = new Uint8Array(total);
  let i = 0;
  for (const [valeur, nombre] of paquets) image.fill(valeur, i, (i += nombre));
  return image;
}

/* ======================================================== wcagContrastRatio */

describe("wcagContrastRatio — bornes et symétrie", () => {
  it("l'ordre des arguments est indifférent, sur un couple asymétrique", () => {
    expect(wcagContrastRatio("#1a2b3c", "#f0e0d0")).toBeCloseTo(
      wcagContrastRatio("#f0e0d0", "#1a2b3c"),
      12,
    );
  });

  it("deux couleurs identiques : exactement 1", () => {
    expect(wcagContrastRatio("#3d6b9e", "#3d6b9e")).toBe(1);
  });

  it("les formes hexa illégitimes sont refusées : #fff, sans dièse, 8 chiffres", () => {
    for (const mauvais of ["#fff", "ffffff", "#ffffffff", "#ggg000", "blanc"]) {
      expect(() => wcagContrastRatio(mauvais, "#000000"), mauvais).toThrowError();
    }
  });

  it("hexToRgb lit les majuscules et les minuscules pareil", () => {
    expect(hexToRgb("#A1B2C3")).toEqual(hexToRgb("#a1b2c3"));
  });

  it("relativeLuminance : les coefficients WCAG (le vert pèse 71,52 %)", () => {
    expect(relativeLuminance({ r: 0, g: 255, b: 0 })).toBeCloseTo(0.7152, 4);
    expect(relativeLuminance({ r: 255, g: 0, b: 0 })).toBeCloseTo(0.2126, 4);
    expect(relativeLuminance({ r: 0, g: 0, b: 255 })).toBeCloseTo(0.0722, 4);
  });

  it("linearChannel refuse ce qui sort de 0-255", () => {
    expect(() => linearChannel(-1)).toThrowError();
    expect(() => linearChannel(256)).toThrowError();
  });
});

/* =================================================== grayscaleContrastRatio */

describe("grayscaleContrastRatio — les attaques que min/max n'auraient pas survécues", () => {
  it("image vide : une ERREUR, pas un ratio inventé", () => {
    expect(() => grayscaleContrastRatio(new Uint8Array(0))).toThrowError(/vide/i);
  });

  it("image parfaitement plate (un seul gris) : ratio 1, déclarée illisible", () => {
    expect(grayscaleContrastRatio(pixels([128, 10_000]))).toBe(1);
  });

  it("noir et blanc 50/50 : le ratio maximal 21:1", () => {
    expect(grayscaleContrastRatio(pixels([0, 5_000], [255, 5_000]))).toBeCloseTo(21, 5);
  });

  it("BIMODALE ASYMÉTRIQUE : 2 % d'encre noire sur 98 % de blanc — l'encre d'un schéma au trait est VUE", () => {
    const ratio = grayscaleContrastRatio(pixels([0, 200], [255, 9_800]));
    expect(ratio).toBeGreaterThanOrEqual(CONTRAST_THRESHOLD);
  });

  it("FRONTIÈRE DU PLANCHER : exactement 1 % d'encre est encore mesuré (pas déclaré artefact)", () => {
    const ratio = grayscaleContrastRatio(pixels([0, 100], [255, 9_900]));
    expect(ratio).toBeCloseTo(21, 5);
  });

  it("SOUS le plancher : 0,99 % de pixels sombres = artefact → ratio 1 (image plate)", () => {
    expect(grayscaleContrastRatio(pixels([0, 99], [255, 9_901]))).toBe(1);
  });

  it("ANTICRÉNELAGE : un aplat gris avec 5 pixels noirs et 5 blancs — min/max dirait 21:1, la mesure dit PLATE", () => {
    const ratio = grayscaleContrastRatio(pixels([0, 5], [200, 9_990], [255, 5]));
    expect(ratio).toBe(1);
  });

  it("deux gris trop proches (128 vs 140) : ratio SOUS le seuil — l'illisible est bien illisible", () => {
    const ratio = grayscaleContrastRatio(pixels([128, 5_000], [140, 5_000]));
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(CONTRAST_THRESHOLD);
  });

  it("encre avec bord anticrénelé (20 + 128) sur fond clair : le contraste réel reste détecté", () => {
    const ratio = grayscaleContrastRatio(pixels([20, 500], [128, 200], [250, 9_300]));
    expect(ratio).toBeGreaterThanOrEqual(CONTRAST_THRESHOLD);
  });

  it("DÉGRADÉ uniforme 0→255 : deux populations moyennes, un ratio intermédiaire — ni 1 ni 21", () => {
    const rampe = new Uint8Array(256 * 40);
    for (let v = 0; v < 256; v += 1) rampe.fill(v, v * 40, (v + 1) * 40);
    const ratio = grayscaleContrastRatio(rampe);
    expect(ratio).toBeGreaterThan(CONTRAST_THRESHOLD);
    expect(ratio).toBeLessThan(9);
  });

  it("image tout en blanc pur (255 uniquement) : plate, ratio 1 — pas de division par zéro", () => {
    expect(grayscaleContrastRatio(pixels([255, 4_000]))).toBe(1);
  });

  it("image tout en noir pur (0 uniquement) : plate, ratio 1", () => {
    expect(grayscaleContrastRatio(pixels([0, 4_000]))).toBe(1);
  });

  it("un Buffer Node est accepté comme un Uint8Array — même résultat", () => {
    const tableau = pixels([0, 500], [255, 9_500]);
    expect(grayscaleContrastRatio(Buffer.from(tableau))).toBeCloseTo(
      grayscaleContrastRatio(tableau),
      12,
    );
  });

  it("l'inversion vidéo ne change pas le ratio (98 % noir, 2 % blanc)", () => {
    const encreBlanche = grayscaleContrastRatio(pixels([255, 200], [0, 9_800]));
    const encreNoire = grayscaleContrastRatio(pixels([0, 200], [255, 9_800]));
    expect(encreBlanche).toBeCloseTo(encreNoire, 5);
  });
});
