/**
 * Rendu d'un graphique Chart.js en PNG (docs/11 §1.3) : « I3 → spec Chart.js JSON
 * (validée zod) → rendu Chromium headless (Playwright) 2x → PNG. »
 *
 * La spec I3 (`chartSpecSchema`) est traduite ici en configuration Chart.js — la
 * traduction est une fonction PURE et testée séparément du navigateur : c'est elle qui
 * porte les décisions (axe à zéro, séries en niveaux de gris distincts, libellés).
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Browser } from "playwright";
import type { ArtDirection, ChartSpec } from "@bookforge/shared";

const require = createRequire(import.meta.url);
// La carte `exports` de chart.js ne publie pas ses fichiers `dist/` : on résout le point
// d'entrée officiel, puis le bundle UMD est son voisin de répertoire.
const CHART_DIST = join(dirname(require.resolve("chart.js")), "chart.umd.js");

/** Rendu logique 900×600, capturé à 2x (docs/11 §1.3) → 1800×1200 pixels. */
export const CHART_VIEWPORT = { width: 900, height: 600 } as const;

function paletteSeries(charte: ArtDirection): string[] {
  // L'ordre privilégie les rôles porteurs d'information ; le fond n'est jamais une série.
  const roles = ["encre", "accent", "accent-secondaire", "trame"];
  const hex = roles
    .map((role) => charte.palette.find((entry) => entry.role === role)?.hex)
    .filter((valeur): valeur is string => valeur !== undefined);
  return hex.length > 0 ? hex : ["#1a1a1a"];
}

/**
 * La configuration Chart.js dérivée de la spec I3 et de la charte. Types stricts inutiles
 * ici : l'objet part au navigateur en JSON — c'est le schéma zod d'I3 qui a validé la
 * frontière, la traduction n'invente aucune donnée.
 */
export function chartConfigFromSpec(spec: ChartSpec, charte: ArtDirection): object {
  const couleurs = paletteSeries(charte);
  const encre = charte.palette.find((entry) => entry.role === "encre")?.hex ?? "#1a1a1a";
  const fond = charte.palette.find((entry) => entry.role === "fond")?.hex ?? "#ffffff";
  const premier = spec.datasets[0];
  const labels = premier ? premier.points.map((point) => point.label) : [];

  const datasets = spec.datasets.map((dataset, index) => {
    const couleur = couleurs[index % couleurs.length] ?? "#1a1a1a";
    return {
      label: `${dataset.label} (${dataset.unit})`,
      data:
        spec.chartType === "scatter"
          ? dataset.points.map((point, i) => ({ x: i, y: point.value }))
          : dataset.points.map((point) => point.value),
      backgroundColor:
        spec.chartType === "doughnut"
          ? dataset.points.map((_, i) => couleurs[i % couleurs.length] ?? "#1a1a1a")
          : couleur,
      borderColor: spec.chartType === "doughnut" ? fond : couleur,
      borderWidth: 2,
      fill: false,
    };
  });

  const axes =
    spec.chartType === "doughnut"
      ? {}
      : {
          scales: {
            x: {
              title: { display: true, text: spec.axes.xLabel, color: encre },
              ticks: { color: encre },
              grid: { color: `${encre}22` },
            },
            y: {
              title: { display: true, text: spec.axes.yLabel, color: encre },
              ticks: { color: encre },
              grid: { color: `${encre}22` },
              beginAtZero: spec.beginAtZero,
            },
          },
        };

  return {
    type: spec.chartType,
    data: { labels, datasets },
    options: {
      // Ni animation ni réactivité : un rendu s'exécute une fois, à taille fixe, et la
      // capture n'attend pas une interpolation.
      animation: false,
      responsive: false,
      indexAxis: spec.indexAxis,
      plugins: {
        legend: {
          display: spec.datasets.length > 1 || spec.chartType === "doughnut",
          labels: { color: encre },
        },
      },
      ...axes,
    },
  };
}

/** Rend la spec en PNG (2x). Une spec que Chart.js refuse LÈVE — jamais un canvas vide. */
export async function renderChartPng(
  browser: Browser,
  spec: ChartSpec,
  charte: ArtDirection,
): Promise<Buffer> {
  const fond = charte.palette.find((entry) => entry.role === "fond")?.hex ?? "#ffffff";
  const page = await browser.newPage({ viewport: CHART_VIEWPORT, deviceScaleFactor: 2 });
  try {
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:${fond}">` +
        `<canvas id="chart" width="${CHART_VIEWPORT.width}" height="${CHART_VIEWPORT.height}"></canvas>` +
        `</body></html>`,
    );
    await page.addScriptTag({ path: CHART_DIST });
    await page.evaluate(
      ({ config, family }) => {
        // `globalThis` est la fenêtre du navigateur dans `page.evaluate` (tsconfig Node,
        // sans lib DOM).
        const fenetre = globalThis as unknown as {
          Chart: (new (canvas: unknown, config: unknown) => unknown) & {
            defaults: { font: { family: string; size: number } };
          };
          document: { querySelector(selector: string): unknown };
        };
        fenetre.Chart.defaults.font = { family, size: 16 };
        new fenetre.Chart(fenetre.document.querySelector("#chart"), config);
      },
      { config: chartConfigFromSpec(spec, charte), family: charte.typography.schemaFamily },
    );
    const canvas = page.locator("#chart");
    return await canvas.screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}
