/**
 * RELECTURE ADVERSARIALE — LE PONT POUCES → MILLIMÈTRES (docs/17 §5, rôle « casseur »).
 *
 * `compareCoverGeometry` est LA garde qui vérifie qu'I6 a composé dans le bon gabarit :
 * « une composition juste dans un mauvais gabarit est aussi inutilisable qu'une
 * composition fausse ». Attaques : la tolérance à sa frontière exacte, et les champs que
 * la comparaison OUBLIE — un écart qui passe sous le radar est un radar troué.
 */

import { describe, expect, it } from "vitest";
import { coverGeometrySchema, type CoverGeometry } from "@bookforge/shared";
import { compareCoverGeometry, expectedCoverGeometry, GEOMETRY_TOLERANCE_MM } from "./geometry.js";

const { geometry, wrap } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 300,
  paper: "white",
});

function echo(surcharges: Partial<CoverGeometry> = {}): CoverGeometry {
  return {
    ...geometry,
    safeArea: { ...geometry.safeArea },
    barcodeZone: { ...geometry.barcodeZone },
    ...surcharges,
  };
}

/* ======================================================= expectedCoverGeometry */

describe("expectedCoverGeometry — les cotes recalculées à la main (6×9, 300 p., blanc)", () => {
  it("les millimètres du full-wrap : 328,31 × 234,95, dos 17,16", () => {
    expect(geometry.widthMm).toBeCloseTo(328.31, 2);
    expect(geometry.heightMm).toBeCloseTo(234.95, 2);
    expect(geometry.pageWidthMm).toBeCloseTo(152.4, 2);
    expect(geometry.spineMm).toBeCloseTo(17.16, 2);
    expect(geometry.bleedMm).toBeCloseTo(3.18, 2);
    expect(geometry.safetyMm).toBeCloseTo(6.35, 2);
    expect(geometry.spineSafetyMm).toBeCloseTo(1.59, 2);
  });

  it("la zone code-barres en millimètres : 50,8 × 30,48 posée à (98,43 ; 194,95)", () => {
    expect(geometry.barcodeZone.xMm).toBeCloseTo(98.43, 2);
    expect(geometry.barcodeZone.yMm).toBeCloseTo(194.95, 2);
    expect(geometry.barcodeZone.widthMm).toBeCloseTo(50.8, 2);
    expect(geometry.barcodeZone.heightMm).toBeCloseTo(30.48, 2);
  });

  it("la surface sûre est symétrique : fond perdu + marge retirés des quatre bords", () => {
    expect(geometry.safeArea.xMm).toBeCloseTo(geometry.bleedMm + geometry.safetyMm, 2);
    expect(geometry.safeArea.widthMm).toBeCloseTo(
      geometry.widthMm - 2 * (geometry.bleedMm + geometry.safetyMm),
      2,
    );
    expect(geometry.safeArea.heightMm).toBeCloseTo(
      geometry.heightMm - 2 * (geometry.bleedMm + geometry.safetyMm),
      2,
    );
  });

  it("l'écho attendu par I6 passe le schéma STRICT de coverGeometrySchema — aucune clé de trop", () => {
    expect(() => coverGeometrySchema.parse(geometry)).not.toThrowError();
  });

  it("la géométrie mm et le wrap pouces décrivent le MÊME objet (conversion, pas recalcul)", () => {
    expect(geometry.widthMm).toBeCloseTo(wrap.widthIn * 25.4, 1);
    expect(geometry.spineMm).toBeCloseTo(wrap.spineIn * 25.4, 1);
    expect(geometry.spineTextAllowed).toBe(wrap.spineTextAllowed);
  });
});

/* ======================================================== compareCoverGeometry */

describe("compareCoverGeometry — la tolérance à sa frontière", () => {
  it("écho identique : conforme, zéro écart", () => {
    expect(compareCoverGeometry(echo(), geometry)).toEqual([]);
  });

  it("écart d'EXACTEMENT la tolérance (0,5 mm) : toléré ; 0,51 mm : nommé", () => {
    expect(
      compareCoverGeometry(echo({ widthMm: geometry.widthMm + GEOMETRY_TOLERANCE_MM }), geometry),
    ).toEqual([]);
    const ecarts = compareCoverGeometry(
      echo({ widthMm: geometry.widthMm + GEOMETRY_TOLERANCE_MM + 0.01 }),
      geometry,
    );
    expect(ecarts).toHaveLength(1);
    expect(ecarts[0]).toContain("widthMm");
  });

  it("un DOS écho-é 0,51 mm trop large (≈ 9 pages d'écart) : nommé", () => {
    const ecarts = compareCoverGeometry(echo({ spineMm: geometry.spineMm + 0.51 }), geometry);
    expect(ecarts.some((e) => e.includes("spineMm"))).toBe(true);
  });

  it("une zone code-barres décalée — Y COMPRIS sa hauteur — est nommée", () => {
    const ecarts = compareCoverGeometry(
      echo({
        barcodeZone: { ...geometry.barcodeZone, heightMm: geometry.barcodeZone.heightMm - 1 },
      }),
      geometry,
    );
    expect(ecarts).toHaveLength(1);
    expect(ecarts[0]).toContain("code-barres");
  });

  it("spineTextAllowed contradictoire : nommé — un dos muet/parlant n'est pas un détail", () => {
    const ecarts = compareCoverGeometry(echo({ spineTextAllowed: false }), geometry);
    expect(ecarts.some((e) => e.includes("spineTextAllowed"))).toBe(true);
  });

  it("DÉFAUT TROUVÉ — une safeArea écho-ée ABERRANTE (couvrant tout le document, marges ignorées) passe « conforme » : le champ n'est jamais comparé (geometry.ts:87-94)", () => {
    const truquee = echo({
      safeArea: { xMm: 0, yMm: 0, widthMm: geometry.widthMm, heightMm: geometry.heightMm },
    });
    // I6 a validé le placement de ses blocs contre CETTE safeArea (le superRefine du schéma
    // l'utilise telle quelle) : la laisser passer « conforme », c'est laisser l'amont
    // valider des blocs dans le fond perdu et ne le découvrir qu'à l'échec dur des
    // invariants de fabrication — ou pas du tout, pour un chemin qui n'y repasse pas.
    expect(compareCoverGeometry(truquee, geometry)).not.toEqual([]);
  });

  it("DÉFAUT TROUVÉ — un spineSafetyMm écho-é à ZÉRO (dégagement de dos aboli) passe « conforme » : le champ n'est pas dans la liste comparée (geometry.ts:87-94)", () => {
    expect(compareCoverGeometry(echo({ spineSafetyMm: 0 }), geometry)).not.toEqual([]);
  });

  it("tolérance personnalisée : 0 mm exige l'égalité stricte", () => {
    const ecarts = compareCoverGeometry(echo({ heightMm: geometry.heightMm + 0.01 }), geometry, 0);
    expect(ecarts.some((e) => e.includes("heightMm"))).toBe(true);
  });
});
