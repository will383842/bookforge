import { describe, expect, it } from "vitest";
import { KDP_SPECS, FormatInconnuError } from "@bookforge/fabrication";
import type { CoverDirection } from "@bookforge/shared";
import { coverDirectionSchema } from "@bookforge/shared";
import { ARCHETYPES } from "./charte.js";
import { composeCover } from "./compose.js";
import { checkBarcodeZone, checkSafetyMargins } from "./invariants.js";
import { disposerBlocs, type ContenusCouverture } from "./mise-en-page.js";
import { expectedCoverGeometry, expectedCoverGeometryForFormat } from "./geometry.js";

const MM = 25.4;

describe("géométrie de couverture selon le format du livre", () => {
  it.each([
    ["5x8", 5, 8],
    ["5.5x8.5", 5.5, 8.5],
    ["6x9", 6, 9],
    ["4.33x7.09", 4.33, 7.09],
  ])("%s : page, hauteur et largeur totale déduites de la table", (id, l, h) => {
    const { geometry, wrap } = expectedCoverGeometryForFormat({
      trimFormat: id,
      pageCount: 200,
      paper: "white",
    });
    const dos = 200 * KDP_SPECS.paperThicknessIn.white;
    expect(wrap.spineIn).toBeCloseTo(dos, 6);
    expect(geometry.pageWidthMm).toBeCloseTo(l * MM, 1);
    expect(geometry.heightMm).toBeCloseTo((h + 2 * KDP_SPECS.bleedIn) * MM, 1);
    expect(geometry.widthMm).toBeCloseTo((2 * l + dos + 2 * KDP_SPECS.bleedIn) * MM, 1);
  });

  it("le dos grandit avec le nombre de pages, pareil pour les trois formats", () => {
    for (const id of ["5x8", "5.5x8.5", "6x9"]) {
      const a = expectedCoverGeometryForFormat({ trimFormat: id, pageCount: 100, paper: "white" });
      const b = expectedCoverGeometryForFormat({ trimFormat: id, pageCount: 300, paper: "white" });
      expect(b.geometry.spineMm - a.geometry.spineMm).toBeCloseTo(200 * 0.002252 * MM, 1);
    }
  });

  it("poche : dos mince (24 pages) et dos épais, trois zones côte à côte sans trou", () => {
    for (const pageCount of [24, 100, 500]) {
      const { geometry, wrap } = expectedCoverGeometryForFormat({
        trimFormat: "4.33x7.09",
        pageCount,
        paper: "white",
      });
      const { back, spine, front } = wrap.panels;
      expect(wrap.spineIn).toBeCloseTo(pageCount * KDP_SPECS.paperThicknessIn.white, 6);
      expect(back.xIn + back.widthIn).toBeCloseTo(spine.xIn, 6);
      expect(spine.xIn + spine.widthIn).toBeCloseTo(front.xIn, 6);
      expect(front.xIn + front.widthIn + KDP_SPECS.bleedIn).toBeCloseTo(wrap.widthIn, 6);
      expect(geometry.widthMm).toBeCloseTo(wrap.widthIn * MM, 1);
      // le code-barres tient dans la quatrième de couverture, fond perdu exclu
      const z = geometry.barcodeZone;
      expect(z.xMm).toBeGreaterThanOrEqual(back.xIn * MM);
      expect(z.xMm + z.widthMm).toBeLessThanOrEqual((back.xIn + back.widthIn) * MM + 0.01);
      expect(z.yMm).toBeGreaterThanOrEqual(KDP_SPECS.bleedIn * MM);
      // le texte de dos reste interdit quand le dos est trop mince
      expect(wrap.spineTextAllowed).toBe(pageCount >= KDP_SPECS.spineTextMinPageCount);
    }
  });

  it("format absent : le 6×9 d'avant, identique à l'appel historique", () => {
    const ancien = expectedCoverGeometry({
      trimWidthIn: 6,
      trimHeightIn: 9,
      pageCount: 150,
      paper: "white",
    });
    expect(
      expectedCoverGeometryForFormat({ trimFormat: null, pageCount: 150, paper: "white" }),
    ).toEqual(ancien);
    expect(
      expectedCoverGeometryForFormat({ trimFormat: undefined, pageCount: 150, paper: "white" }),
    ).toEqual(ancien);
  });

  it("format inconnu : refus clair", () => {
    expect(() =>
      expectedCoverGeometryForFormat({ trimFormat: "7x10", pageCount: 150, paper: "white" }),
    ).toThrow(FormatInconnuError);
  });
});

const direction: CoverDirection = coverDirectionSchema.parse({
  name: "Épure utile",
  concept: "Un dégradé calme, le titre en pleine page.",
  symbolique: "La sérénité d'un fichier sauvegardé.",
  palette: ["#12263a", "#3d6b9e", "#f7f5f0"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Dégradé bleu nuit vers bleu acier, aucun texte.",
  thumbnailArgument: "Un seul mot lisible à 80 px : le titre.",
  comparablesReference: ["Guides pratiques sobres du rayon informatique"],
  risk: "Trop discret face aux couvertures criardes de la niche.",
});

/** De VRAIS textes de quatrième : accroche, puces, argumentaire, preuve, biographie, pied. */
const CONTENUS: ContenusCouverture = {
  title: "Sauvegarder ses fichiers sans y penser",
  subtitle: "La règle 3-2-1 en une soirée",
  authorName: "Camille Verne",
  banner: "Guide pratique",
  spineText: "Sauvegarder ses fichiers",
  publisher: "Bee Éditions",
  back: {
    category: "Informatique pratique",
    hook: "Et si la prochaine panne ne vous coûtait rien ?",
    pitch: "Pour celles et ceux qui remettent la sauvegarde à demain depuis des années.",
    bullets: ["Sauvegardez en 10 minutes", "Restaurez sans sueur froide", "Vérifiez sans y penser"],
    proof: "« La règle 3-2-1 tient en une soirée. » Chapitre 2",
    bio: "L'auteur accompagne des indépendants dans leur informatique quotidienne.",
    footer: "Bee Éditions",
  },
};

describe("poche : la quatrième composée avec de vrais textes", () => {
  it.each([24, 120, 300, 500])(
    "%i pages : tout texte dans la surface de sécurité, rien sur le code-barres",
    (pageCount) => {
      const { geometry } = expectedCoverGeometryForFormat({
        trimFormat: "4.33x7.09",
        pageCount,
        paper: "white",
      });
      for (const archetype of ARCHETYPES) {
        const blocs = disposerBlocs(geometry, archetype, CONTENUS);
        expect(blocs.some((b) => b.panel === "back" && b.kind === "text")).toBe(true);
        expect(checkSafetyMargins(blocs, geometry), `${archetype}`).toEqual([]);
        expect(checkBarcodeZone(blocs, geometry), `${archetype}`).toEqual([]);
        const { svg } = composeCover(direction, geometry, blocs, {
          fontFamily: "Source Sans 3",
          textColor: "#f7f5f0",
        });
        expect(svg).toContain("layer:back.");
      }
    },
  );
});
