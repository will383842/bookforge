/**
 * L'estimation des pages face au RENDU RÉEL des quatre formats (tâche 6.10, D-188) :
 * 5 000, 25 000 et 50 000 mots, chapitres d'environ 1 500 mots, chaîne complète
 * (HTML → Paged.js → Chromium → PDF) avec la gouttière stabilisée comme en fabrication.
 * La tolérance est celle du dos : 8 pages, jamais relâchée.
 */

import { afterAll, describe, expect, it } from "vitest";
import { closeRenderBrowser, getRenderBrowser } from "@bookforge/visuals";
import { TRIM_FORMATS, TRIM_FORMAT_IDS, stabiliserGouttiere } from "../formats.js";
import { estimatePageCount } from "../pages.js";
import { livreEtalon } from "./etalonnage-pages.js";
import { buildPrintHtml, renderPrintPdf } from "./pdf.js";

afterAll(async () => {
  await closeRenderBrowser();
});

const MOTS = [5_000, 25_000, 50_000] as const;

describe.each(TRIM_FORMAT_IDS)("estimation des pages, format %s (rendu réel)", (id) => {
  it.each(MOTS)(
    "%i mots : l'estimation tient à ±8 pages du PDF réel",
    async (mots) => {
      const format = TRIM_FORMATS[id];
      const livre = livreEtalon(mots, 1_500);
      const pieces = livre.pieces.length + 2;
      const motsReels = livre.pieces.reduce((t, p) => t + p.content.split(/\s+/).length, 0);
      const estime = estimatePageCount(motsReels, pieces, id);

      const browser = await getRenderBrowser();
      const { resultat } = await stabiliserGouttiere(estime, (pagesSuppose) =>
        renderPrintPdf(
          browser,
          buildPrintHtml(livre, new Map(), { format, pageCountOverride: pagesSuppose }),
        ),
      );
      expect(
        Math.abs(estime - resultat.pageCount),
        `${id}, ${String(motsReels)} mots : estimé ${String(estime)}, réel ${String(resultat.pageCount)}`,
      ).toBeLessThanOrEqual(8);
    },
    600_000,
  );
});
