/**
 * Rendu d'un graphique témoin sur le disque, pour REGARDER le résultat.
 *
 * Même raison d'être que `apercu-schema.manual.test.ts` : ce fichier n'assure aucune
 * garantie — les contrôles vivent dans `render.integration.test.ts` et `visuals.test.ts`.
 * Il existe parce qu'une figure se juge à l'œil autant qu'à l'assertion. Le graphique de ce
 * produit est resté dix lots durant un Chart.js par défaut, sans titre ni valeur écrite,
 * parce que personne n'avait ouvert l'image.
 *
 * Il ne s'exécute QUE sur demande (`BOOKFORGE_APERCU=1`).
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { chartSpecSchema } from "@bookforge/shared";
import { charteDeTest } from "./__fixtures__/charte.js";
import { closeRenderBrowser, getRenderBrowser } from "./browser.js";
import { renderChartPng } from "./chart.js";
import { toEinkVariant } from "./postprocess.js";

const DEMANDE = process.env.BOOKFORGE_APERCU === "1";

afterAll(async () => {
  if (DEMANDE) await closeRenderBrowser();
});

describe.skipIf(!DEMANDE)("aperçu manuel des graphiques", () => {
  it("écrit un PNG par type de graphique, et la variante e-ink de chacun", async () => {
    const specs = {
      barres: {
        chartType: "bar",
        indexAxis: "x",
        datasets: [
          {
            label: "Causes de perte",
            unit: "%",
            points: [
              { label: "Panne matérielle", value: 42, factId: "f04" },
              { label: "Erreur humaine", value: 31, factId: "f05" },
              { label: "Logiciel malveillant", value: 13, factId: "f08" },
              { label: "Vol ou perte", value: 9, factId: "f09" },
            ],
          },
        ],
        factIds: ["f04", "f05", "f08", "f09"],
      },
      "barres-horizontales": {
        chartType: "bar",
        indexAxis: "y",
        datasets: [
          {
            label: "Temps de restauration",
            unit: "min",
            points: [
              { label: "Disque externe", value: 24, factId: "f04" },
              { label: "Sauvegarde en ligne", value: 186, factId: "f05" },
              { label: "Image système", value: 51, factId: "f08" },
            ],
          },
        ],
        factIds: ["f04", "f05", "f08"],
      },
      anneau: {
        chartType: "doughnut",
        indexAxis: "x",
        datasets: [
          {
            label: "Répartition des supports",
            unit: "%",
            points: [
              { label: "Disque local", value: 54, factId: "f04" },
              { label: "Cloud", value: 31, factId: "f05" },
              { label: "Aucun", value: 15, factId: "f08" },
            ],
          },
        ],
        factIds: ["f04", "f05", "f08"],
      },
      courbes: {
        chartType: "line",
        indexAxis: "x",
        datasets: [
          {
            label: "Foyers sauvegardés",
            unit: "%",
            points: [
              { label: "2022", value: 31, factId: "f04" },
              { label: "2023", value: 38, factId: "f05" },
              { label: "2024", value: 44, factId: "f08" },
            ],
          },
          {
            label: "Foyers ayant testé une restauration",
            unit: "%",
            points: [
              { label: "2022", value: 8, factId: "f04" },
              { label: "2023", value: 11, factId: "f05" },
              { label: "2024", value: 12, factId: "f08" },
            ],
          },
        ],
        factIds: ["f04", "f05", "f08"],
      },
    } as const;

    const navigateur = await getRenderBrowser();
    const dossier = mkdtempSync(join(tmpdir(), "bookforge-apercu-graphique-"));
    for (const [nom, brut] of Object.entries(specs)) {
      const spec = chartSpecSchema.parse({
        figKey: `graphique-${nom}`,
        beginAtZero: true,
        axes: { xLabel: "Catégorie", yLabel: "Part des foyers (%)" },
        message: "La panne matérielle reste la première cause de perte de fichiers.",
        altText: "Graphique de comparaison des causes de perte de données.",
        caption: "Causes de perte.",
        sourceNote: "FactBase du livre, faits f04, f05, f08.",
        rationale: "Comparaison de parts d'un même tout.",
        ...brut,
      });
      const png = await renderChartPng(navigateur, spec, charteDeTest());
      writeFileSync(join(dossier, `${nom}.png`), png);
      writeFileSync(join(dossier, `${nom}.eink.png`), (await toEinkVariant(png)).png);
      expect(png.byteLength).toBeGreaterThan(0);
    }
    process.stdout.write(`\n  aperçu écrit dans ${dossier}\n`);
  }, 180_000);
});
