/**
 * Exports réels de la couverture (docs/11 §3) — le gate du lot 5 exige la « couverture
 * SVG composée exportée aux 2 formats » : JPG ebook et PDF full-wrap. Le carré audio
 * (V1.1) est exporté par la même mécanique.
 */

import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { coverDirectionSchema, type CoverBlock } from "@bookforge/shared";
import { KDP_SPECS } from "@bookforge/fabrication";
import { closeRenderBrowser, getRenderBrowser } from "../browser.js";
import { composeCover } from "./compose.js";
import { exportEbookJpg, exportFullWrapPdf, exportSquareJpg, frontOnlySvg } from "./exports.js";
import { expectedCoverGeometry } from "./geometry.js";

const direction = coverDirectionSchema.parse({
  name: "Épure utile",
  concept: "Un dégradé calme, le titre en pleine page.",
  symbolique: "La sérénité d'un fichier sauvegardé.",
  palette: ["#12263a", "#3d6b9e", "#f7f5f0"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Dégradé bleu nuit vers bleu acier, aucun texte.",
  thumbnailArgument: "Un seul mot lisible à 80 px : le titre.",
  comparablesReference: ["Guides sobres du rayon informatique"],
  risk: "Trop discret face aux couvertures criardes.",
});

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 200,
  paper: "white",
});

const blocs: CoverBlock[] = [
  {
    layer: "front.title",
    panel: "front",
    kind: "text",
    content: "Guide de test",
    fontSizePt: 34,
    rect: {
      xMm: geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm + 20,
      yMm: 60,
      widthMm: 110,
      heightMm: 30,
    },
  },
  { layer: "back.barcode-safe", panel: "back", kind: "reserved", rect: geometry.barcodeZone },
];

const composed = composeCover(direction, geometry, blocs, {
  fontFamily: "Source Sans 3",
  textColor: "#f7f5f0",
});

afterAll(async () => {
  await closeRenderBrowser();
});

describe("exportEbookJpg — la vignette KDP", () => {
  it("rend un JPG portrait aux dimensions KDP exactes, sous la limite de poids", async () => {
    const jpg = await exportEbookJpg(composed);
    const meta = await sharp(jpg).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(KDP_SPECS.ebookCover.width);
    expect(meta.height).toBe(KDP_SPECS.ebookCover.height);
    expect(meta.height ?? 0).toBeGreaterThan(meta.width ?? 0); // portrait, jamais couché
    expect(jpg.byteLength).toBeLessThan(KDP_SPECS.ebookCover.maxBytes);
  }, 30_000);

  it("frontOnlySvg recadre sur la face avant sans toucher aux couches", () => {
    const front = frontOnlySvg(composed);
    expect(front).toContain(`viewBox="${composed.frontViewBox.xMm}`);
    expect(front).toContain(`id="layer:front.title"`);
  });
});

describe("exportFullWrapPdf — le print à cotes physiques exactes", () => {
  it("rend un PDF d'UNE page à la taille du full-wrap", async () => {
    const browser = await getRenderBrowser();
    const pdf = await exportFullWrapPdf(browser, composed);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const texte = pdf.toString("latin1");
    // MediaBox en points PostScript : largeur physique × 72. 12,7″ ≈ 914 pt, 9,25″ = 666 pt.
    const attenduLargeurPt = (composed.widthMm / 25.4) * 72;
    const mediaBox = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(texte);
    expect(mediaBox).not.toBeNull();
    expect(Number(mediaBox?.[1])).toBeCloseTo(attenduLargeurPt, 0);
    expect((texte.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
  }, 60_000);
});

describe("exportSquareJpg — le carré audio (V1.1)", () => {
  /**
   * 120 s : la texture de filets de la charte (compose.ts) coûte ~21 s à librsvg à cette
   * densité — mesuré le 2026-08-11 (37 s en tuiles de 3 mm, 21 s en 6 mm). Un seul carré
   * par livre : on paie la profondeur du design, pas une régression.
   *
   * La borne est passée de 60 à 120 s le même jour, après un gate rouge sur CE test seul :
   * 37,8 s en isolation, dépassement à 60 s sous la charge du gate complet (quatre
   * processus vitest et un Chromium en parallèle). Ce que la borne mesure alors, c'est le
   * débit de librsvg sur une machine chargée — pas la correction du carré, qui reste
   * vérifiée cote pour cote. Une borne calée au plus juste sur la mesure d'un jour calme
   * est un test qui rougira au hasard, et un gate qui rougit au hasard finit par ne plus
   * être lu.
   */
  it("rend un carré 3000×3000", async () => {
    const carre = await exportSquareJpg(composed);
    const meta = await sharp(carre).metadata();
    expect(meta.width).toBe(3000);
    expect(meta.height).toBe(3000);
  }, 120_000);
});
