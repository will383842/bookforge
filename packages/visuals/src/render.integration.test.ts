/**
 * Rendus RÉELS dans Chromium (docs/11 §1.2-§1.3) : mermaid → SVG, Chart.js → PNG,
 * post-traitement sharp → PNG 300 DPI + variante e-ink. C'est la partie de la chaîne que
 * le gate exige « rendue », pas simulée — un mock de navigateur prouverait seulement que
 * le mock rend des images.
 */

import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { chartSpecSchema, diagramSpecSchema } from "@bookforge/shared";
import { closeRenderBrowser, getRenderBrowser } from "./browser.js";
import { renderChartPng } from "./chart.js";
import { renderMermaidSvg } from "./mermaid.js";
import { applyCharteToSvg, svgToPng, toEinkVariant } from "./postprocess.js";
import { compressPng } from "./weight.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

const schema = diagramSpecSchema.parse({
  figKey: "schema-regle-3-2-1",
  diagramType: "flowchart",
  mermaid: `flowchart TD\n  A["3 copies"] --> B["2 supports"]\n  B --> C["1 hors site"]`,
  elementCount: 3,
  labels: ["3 copies", "2 supports", "1 hors site"],
  message: "La règle 3-2-1 en un coup d'œil.",
  altText: "Schéma en trois étapes de la règle 3-2-1 de sauvegarde.",
  caption: "La règle 3-2-1.",
});

const graphique = chartSpecSchema.parse({
  figKey: "graphique-causes-de-perte",
  chartType: "bar",
  beginAtZero: true,
  datasets: [
    {
      label: "Causes",
      unit: "%",
      points: [
        { label: "Panne", value: 42, factId: "f04" },
        { label: "Erreur", value: 31, factId: "f05" },
        { label: "Malveillance", value: 13, factId: "f08" },
      ],
    },
  ],
  axes: { xLabel: "Cause", yLabel: "Part (%)" },
  message: "La panne matérielle domine.",
  altText: "Barres comparant les causes de perte de données.",
  caption: "Causes de perte.",
  sourceNote: "Faits f04, f05, f08.",
  factIds: ["f04", "f05", "f08"],
  rationale: "Comparaison de parts : des barres.",
});

afterAll(async () => {
  await closeRenderBrowser();
});

describe("renderMermaidSvg — le schéma I2 rendu tel quel", () => {
  it("rend un SVG portant les trois libellés et les couleurs de la charte", async () => {
    const browser = await getRenderBrowser();
    const svg = await renderMermaidSvg(browser, schema, charte);
    expect(svg).toContain("<svg");
    expect(svg).toContain("3 copies");
    expect(svg).toContain("2 supports");
    expect(svg).toContain("1 hors site");
    // L'encre de la charte apparaît dans le rendu : le thème a bien été injecté.
    expect(svg.toLowerCase()).toContain("#1f2430");
  }, 60_000);

  it("LÈVE sur un code mermaid invalide — le circuit de secours prend le relais", async () => {
    const browser = await getRenderBrowser();
    await expect(
      renderMermaidSvg(browser, { mermaid: "flowchart TD\n  A --> ] oops [" }, charte),
    ).rejects.toThrow();
  }, 60_000);
});

describe("renderChartPng — le graphique I3 rendu en 2x", () => {
  it("rend un PNG aux dimensions 2x du viewport", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(1800);
    expect(meta.height).toBe(1200);
  }, 60_000);

  it("le rendu n'est pas un canvas vide : l'image porte de l'encre", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const stats = await sharp(png).grayscale().stats();
    const canal = stats.channels[0];
    expect(canal).toBeDefined();
    // Un canvas uniforme aurait un écart-type nul.
    expect(canal?.stdev ?? 0).toBeGreaterThan(5);
  }, 60_000);
});

describe("post-traitement — PNG 300 DPI et variante e-ink (docs/11 §1.2)", () => {
  it("svgToPng produit un PNG dont la densité déclarée est 300 DPI", async () => {
    const browser = await getRenderBrowser();
    const svg = applyCharteToSvg(await renderMermaidSvg(browser, schema, charte), charte);
    const png = await svgToPng(svg);
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect(meta.density).toBeGreaterThanOrEqual(300);
    expect(meta.width ?? 0).toBeGreaterThan(0);
  }, 60_000);

  it("la variante e-ink est en niveaux de gris et son contraste passe 4.5:1", async () => {
    const browser = await getRenderBrowser();
    const png = await svgToPng(
      applyCharteToSvg(await renderMermaidSvg(browser, schema, charte), charte),
    );
    const eink = await toEinkVariant(png);
    expect(eink.readable).toBe(true);
    expect(eink.contrastRatio).toBeGreaterThanOrEqual(4.5);
    const meta = await sharp(eink.png).stats();
    // Niveaux de gris : les trois canaux d'un PNG gris re-décodé sont identiques.
    const [r, g, b] = meta.channels;
    if (r && g && b) {
      expect(r.mean).toBeCloseTo(g.mean, 1);
      expect(g.mean).toBeCloseTo(b.mean, 1);
    }
  }, 60_000);

  it("une image plate (fond uni) est déclarée ILLISIBLE en e-ink", async () => {
    const uni = await sharp({
      create: { width: 200, height: 200, channels: 3, background: "#888888" },
    })
      .png()
      .toBuffer();
    const eink = await toEinkVariant(uni);
    expect(eink.readable).toBe(false);
  });

  it("compressPng ne rend jamais un fichier plus lourd que l'original", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const resultat = await compressPng(png);
    expect(resultat.afterBytes).toBeLessThanOrEqual(resultat.beforeBytes);
    expect(resultat.resized).toBe(true); // 1800 px > 1600 px de largeur utile EPUB
    const meta = await sharp(resultat.png).metadata();
    expect(meta.width).toBe(1600);
  }, 60_000);
});
