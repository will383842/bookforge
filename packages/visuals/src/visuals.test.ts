/**
 * Les briques PURES de l'atelier visuels (docs/11 §1) : couleur/contraste, garde des
 * faits, gabarit de secours, budget de poids, traduction Chart.js. Le navigateur a sa
 * propre suite (`render.integration.test.ts`) — ici, rien ne se lance, tout se calcule.
 */

import { describe, expect, it } from "vitest";
import { chartSpecSchema, type ChartSpec } from "@bookforge/shared";
import { chartConfigFromSpec } from "./chart.js";
import {
  CONTRAST_THRESHOLD,
  grayscaleContrastRatio,
  hexToRgb,
  relativeLuminance,
  wcagContrastRatio,
} from "./color.js";
import { verifyChartFacts } from "./facts.js";
import { buildFallbackSvg } from "./fallback.js";
import { mermaidThemeVariables } from "./mermaid.js";
import { applyCharteToSvg } from "./postprocess.js";
import { weightReport } from "./weight.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

/* ================================================================= couleur */

describe("wcagContrastRatio — le calcul unique du seuil 4.5:1", () => {
  it("noir sur blanc : 21:1, la borne haute WCAG", () => {
    expect(wcagContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });

  it("une couleur contre elle-même : 1:1", () => {
    expect(wcagContrastRatio("#3d6b9e", "#3d6b9e")).toBe(1);
  });

  it("est symétrique — un contraste n'a pas de sens orienté", () => {
    expect(wcagContrastRatio("#1f2430", "#f7f5f0")).toBe(wcagContrastRatio("#f7f5f0", "#1f2430"));
  });

  it("l'encre de la charte de test passe le seuil sur son fond", () => {
    expect(wcagContrastRatio("#1f2430", "#f7f5f0")).toBeGreaterThanOrEqual(CONTRAST_THRESHOLD);
  });

  it("refuse une couleur qui n'est pas un hex à six chiffres", () => {
    expect(() => wcagContrastRatio("rouge", "#ffffff")).toThrow();
  });

  it("relativeLuminance : le blanc vaut 1, le noir 0", () => {
    expect(relativeLuminance(hexToRgb("#ffffff"))).toBeCloseTo(1, 5);
    expect(relativeLuminance(hexToRgb("#000000"))).toBe(0);
  });
});

describe("grayscaleContrastRatio — deux populations séparées par Otsu, jamais min/max", () => {
  it("une image moitié encre moitié fond : ratio élevé", () => {
    const pixels = new Uint8Array(1000);
    pixels.fill(20, 0, 500);
    pixels.fill(240, 500);
    expect(grayscaleContrastRatio(pixels)).toBeGreaterThan(CONTRAST_THRESHOLD);
  });

  it("IGNORE les pixels extrêmes isolés — l'anticrénelage ne fabrique pas du contraste", () => {
    // 99,5 % de gris moyen homogène, 0,5 % de noir pur : min/max diraient « contraste
    // maximal », l'œil voit une image plate. Une population sous 1 % des pixels n'est pas
    // de l'encre.
    const pixels = new Uint8Array(1000).fill(128);
    pixels.fill(0, 0, 5);
    expect(grayscaleContrastRatio(pixels)).toBeCloseTo(1, 2);
  });

  it("une image UNIFORME est plate par définition", () => {
    expect(grayscaleContrastRatio(new Uint8Array(500).fill(200))).toBe(1);
  });

  it("détecte l'encre RARE d'un schéma au trait (≈ 2,5 % des pixels)", () => {
    // Le profil mesuré sur un rendu mermaid réel : encre à ~36, fond à ~245.
    const pixels = new Uint8Array(10_000).fill(245);
    pixels.fill(36, 0, 250);
    expect(grayscaleContrastRatio(pixels)).toBeGreaterThan(CONTRAST_THRESHOLD);
  });

  it("refuse une image vide", () => {
    expect(() => grayscaleContrastRatio(new Uint8Array(0))).toThrow(/vide/i);
  });
});

/* ============================================================ garde des faits */

const specGraphique = (): ChartSpec =>
  chartSpecSchema.parse({
    figKey: "graphique-causes-de-perte",
    chartType: "bar",
    beginAtZero: true,
    datasets: [
      {
        label: "Causes de perte de données",
        unit: "%",
        points: [
          { label: "Panne matérielle", value: 42, factId: "f04" },
          { label: "Erreur humaine", value: 31, factId: "f05" },
          { label: "Logiciel malveillant", value: 13, factId: "f08" },
        ],
      },
    ],
    axes: { xLabel: "Cause", yLabel: "Part des incidents (%)" },
    message: "La panne matérielle domine les pertes de données.",
    altText: "Diagramme en barres des causes de perte de données.",
    caption: "Causes de perte de données.",
    sourceNote: "FactBase du livre, faits f04, f05, f08.",
    factIds: ["f04", "f05", "f08"],
    rationale: "Des parts d'un même tout comparées : des barres.",
  });

describe("verifyChartFacts — les chiffres viennent EXCLUSIVEMENT de Fact (docs/11 §1.3)", () => {
  it("une spec entièrement sourcée : zéro violation", () => {
    expect(verifyChartFacts(specGraphique(), new Set(["f04", "f05", "f08"]))).toEqual([]);
  });

  it("un point citant un fait absent de la FactBase est une violation NOMMÉE", () => {
    const violations = verifyChartFacts(specGraphique(), new Set(["f04", "f05"]));
    expect(violations).toHaveLength(2); // le point ET le récapitulatif factIds
    expect(violations[0]).toContain("f08");
    expect(violations[0]).toContain("Logiciel malveillant");
  });

  it("une FactBase vide rejette tous les points — jamais un laissez-passer", () => {
    expect(verifyChartFacts(specGraphique(), new Set()).length).toBeGreaterThanOrEqual(3);
  });
});

/* ========================================================== gabarit de secours */

describe("buildFallbackSvg — jamais de trou dans le livre (docs/11 §1.4)", () => {
  const entree = {
    title: "La règle 3-2-1",
    message: "Trois copies, deux supports, une copie hors site.",
    labels: ["3 copies", "2 supports", "1 hors site"],
  };

  it("rend un SVG contenant titre, message et chaque libellé", () => {
    const svg = buildFallbackSvg(entree, charte);
    expect(svg).toContain("<svg");
    expect(svg).toContain("La règle 3-2-1");
    expect(svg).toContain("Trois copies, deux supports, une copie hors site.");
    for (const label of entree.labels) expect(svg).toContain(label);
  });

  it("est DÉTERMINISTE — même entrée, même SVG au caractère près (golden files)", () => {
    expect(buildFallbackSvg(entree, charte)).toBe(buildFallbackSvg(entree, charte));
  });

  it("échappe le XML — un libellé avec <, & ou guillemets ne casse pas le document", () => {
    const svg = buildFallbackSvg({ ...entree, labels: ['Copie "locale" <rapide> & sûre'] }, charte);
    expect(svg).toContain("&quot;locale&quot; &lt;rapide&gt; &amp; sûre");
    expect(svg).not.toContain("<rapide>");
  });

  it("REFUSE plus de sept éléments — la borne de l'annexe 99 F.2, pas une troncature", () => {
    expect(() =>
      buildFallbackSvg({ ...entree, labels: ["a", "b", "c", "d", "e", "f", "g", "h"] }, charte),
    ).toThrow();
  });

  it("utilise l'encre et le fond de la charte", () => {
    const svg = buildFallbackSvg(entree, charte);
    expect(svg).toContain("#1f2430");
    expect(svg).toContain("#f7f5f0");
  });
});

/* ================================================================== poids */

describe("weightReport — le budget < 5 Mo par EPUB (annexe 99 K.3)", () => {
  it("total sous le budget : conforme, images triées du plus lourd au plus léger", () => {
    const rapport = weightReport([
      { figKey: "a", bytes: 1_000_000 },
      { figKey: "b", bytes: 2_000_000 },
    ]);
    expect(rapport.withinBudget).toBe(true);
    expect(rapport.images.map((image) => image.figKey)).toEqual(["b", "a"]);
  });

  it("le budget est STRICT : 5 Mo tout rond n'est pas « sous » 5 Mo", () => {
    expect(weightReport([{ figKey: "a", bytes: 5 * 1024 * 1024 }]).withinBudget).toBe(false);
  });

  it("refuse un poids négatif ou non entier — un octet ne se fractionne pas", () => {
    expect(() => weightReport([{ figKey: "a", bytes: -1 }])).toThrow();
    expect(() => weightReport([{ figKey: "a", bytes: 1.5 }])).toThrow();
  });
});

/* ======================================================= traduction Chart.js */

describe("chartConfigFromSpec — la spec I3 traduite, jamais réinterprétée", () => {
  it("reprend valeurs et libellés tels quels", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      type: string;
      data: { labels: string[]; datasets: { data: number[] }[] };
    };
    expect(config.type).toBe("bar");
    expect(config.data.labels).toEqual([
      "Panne matérielle",
      "Erreur humaine",
      "Logiciel malveillant",
    ]);
    expect(config.data.datasets[0]?.data).toEqual([42, 31, 13]);
  });

  it("porte beginAtZero jusque dans l'axe — le mensonge graphique refusé (I3)", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      options: { scales: { y: { beginAtZero: boolean } } };
    };
    expect(config.options.scales.y.beginAtZero).toBe(true);
  });

  it("désactive animation et réactivité — un rendu s'exécute une fois", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      options: { animation: boolean; responsive: boolean };
    };
    expect(config.options.animation).toBe(false);
    expect(config.options.responsive).toBe(false);
  });

  it("affiche l'unité dans la légende de série — un chiffre sans unité ne veut rien dire", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      data: { datasets: { label: string }[] };
    };
    expect(config.data.datasets[0]?.label).toContain("%");
  });
});

/* ========================================================== thème et post-SVG */

describe("mermaidThemeVariables — la charte injectée au rendu", () => {
  it("fond, encre et police viennent de la charte", () => {
    const theme = mermaidThemeVariables(charte);
    expect(theme.background).toBe("#f7f5f0");
    expect(theme.primaryTextColor).toBe("#1f2430");
    expect(theme.lineColor).toBe("#1f2430");
    expect(theme.fontFamily).toBe("Source Sans 3");
  });
});

describe("applyCharteToSvg — marges et police", () => {
  it("élargit le viewBox pour ménager des marges", () => {
    const sortie = applyCharteToSvg(`<svg viewBox="0 0 100 50"><g/></svg>`, charte);
    expect(sortie).toContain(`viewBox="-24 -24 148 98"`);
  });

  it("impose la police de la charte quand le SVG n'en porte pas", () => {
    const sortie = applyCharteToSvg(`<svg viewBox="0 0 10 10"/>`, charte);
    expect(sortie).toContain(`font-family="Source Sans 3"`);
  });

  it("laisse intact un SVG sans viewBox plutôt que d'inventer une géométrie", () => {
    const svg = `<svg width="10" height="10" font-family="X"/>`;
    expect(applyCharteToSvg(svg, charte)).toBe(svg);
  });
});
