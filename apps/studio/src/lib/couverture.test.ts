import { describe, expect, it } from "vitest";
import { lireCouverture } from "./couverture";

/**
 * LA COUVERTURE COMPOSÉE, telle que la fabrication l'écrit. Ce lecteur existe parce que
 * `CoverDesign.layers` porte deux formes (voir l'avertissement de `coverLayersSchema`) :
 * il reconnaît celle de la fabrication et REFUSE de deviner le reste.
 */

const COMPOSEE = {
  svg: "<svg/>",
  geometry: {
    widthMm: 322.62,
    heightMm: 235.98,
    pageWidthMm: 152.4,
    spineMm: 9.4,
    bleedMm: 3.175,
    safetyMm: 6.35,
    spineSafetyMm: 1.6,
    safeArea: { xMm: 6.35, yMm: 6.35, widthMm: 140, heightMm: 220 },
    barcodeZone: { xMm: 12, yMm: 180, widthMm: 50.8, heightMm: 30.48 },
    spineTextAllowed: true,
  },
  blocks: [{ name: "front.title" }],
  direction: "typographique",
  pageCountReference: 148,
  exports: { svg: "a.svg", ebookJpg: "b.jpg", fullWrapPdf: "c.pdf" },
};

describe("lireCouverture — la composition RÉELLE, ou rien", () => {
  it("lit la composition écrite par la fabrication", () => {
    const lue = lireCouverture(COMPOSEE);
    expect(lue).not.toBeNull();
    expect(lue?.geometrie.widthMm).toBeCloseTo(322.62, 2);
    expect(lue?.geometrie.spineTextAllowed).toBe(true);
    expect(lue?.pagesDeReference).toBe(148);
    expect(lue?.direction).toBe("typographique");
    expect(lue?.zoneCodeBarres?.widthMm).toBeCloseTo(50.8, 2);
    expect(lue?.fichiers).toEqual({ svg: "a.svg", ebookJpg: "b.jpg", fullWrapPdf: "c.pdf" });
  });

  it("refuse une géométrie dont une cote est `null` au lieu de planter la page", () => {
    // Le cast direct déclarait `number | undefined` ; une colonne `Json` peut contenir
    // `null`, et `null.toFixed()` faisait tomber l'onglet Couverture ET le point de
    // contrôle en erreur serveur — une page 500 sur l'écran qui décide de publier.
    expect(
      lireCouverture({ ...COMPOSEE, geometry: { ...COMPOSEE.geometry, widthMm: null } }),
    ).toBeNull();
    expect(lireCouverture({ ...COMPOSEE, geometry: null })).toBeNull();
    expect(
      lireCouverture({ ...COMPOSEE, geometry: { ...COMPOSEE.geometry, spineMm: "9.4" } }),
    ).toBeNull();
  });

  it("refuse ce qui n'est pas une composition", () => {
    expect(lireCouverture(null)).toBeNull();
    expect(lireCouverture([])).toBeNull();
    expect(lireCouverture("svg")).toBeNull();
    expect(lireCouverture(42)).toBeNull();
    // La forme de l'ÉDITEUR (docs/11 §3) n'est pas une composition : la reconnaître à
    // moitié afficherait une couverture sans dos ni compte de pages.
    expect(
      lireCouverture({ canvas: { width: 1600, height: 2560 }, layers: [], palette: [] }),
    ).toBeNull();
  });

  it("tolère l'absence des cotes facultatives, jamais celle du dos", () => {
    const minimal = {
      svg: "<svg/>",
      geometry: { widthMm: 300, heightMm: 230, spineMm: 8, spineTextAllowed: false },
      direction: "sobre",
      pageCountReference: 100,
    };
    const lue = lireCouverture(minimal);
    expect(lue?.geometrie.spineMm).toBe(8);
    expect(lue?.zoneCodeBarres).toBeNull();
    expect(lue?.fichiers).toEqual({});
    // Sans dos, la couverture n'est pas imprimable : la refuser vaut mieux que l'afficher.
    const sansDos = {
      ...minimal,
      geometry: { widthMm: 300, heightMm: 230, spineTextAllowed: false },
    };
    expect(lireCouverture(sansDos)).toBeNull();
  });
});
