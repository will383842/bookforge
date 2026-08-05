/**
 * Rendu d'un schéma Mermaid en SVG (docs/11 §1.2).
 *
 * docs/11 nomme `mmdc` ; `mmdc` n'est qu'un emballage CLI de Puppeteer autour du MÊME
 * moteur `mermaid`. La chaîne utilise ici ce moteur dans le Chromium Playwright déjà requis
 * pour Chart.js : un seul navigateur, un rendu identique (décision D-028). La charte est
 * injectée au rendu via les `themeVariables` de mermaid — c'est le « post-traitement
 * palette » fait à la source, là où mermaid sait repeindre chaque forme.
 */

import { createRequire } from "node:module";
import type { Browser } from "playwright";
import type { ArtDirection, DiagramSpec } from "@bookforge/shared";

const require = createRequire(import.meta.url);
const MERMAID_DIST = require.resolve("mermaid/dist/mermaid.min.js");

function roleHex(charte: ArtDirection, role: string, defaut: string): string {
  return charte.palette.find((entry) => entry.role === role)?.hex ?? defaut;
}

/** Les variables de thème mermaid dérivées de la charte I1 — exportées pour être testées. */
export function mermaidThemeVariables(charte: ArtDirection): Record<string, string> {
  const fond = roleHex(charte, "fond", "#ffffff");
  const encre = roleHex(charte, "encre", "#1a1a1a");
  const accent = roleHex(charte, "accent", encre);
  return {
    background: fond,
    primaryColor: fond,
    primaryTextColor: encre,
    primaryBorderColor: encre,
    secondaryColor: fond,
    tertiaryColor: fond,
    lineColor: encre,
    textColor: encre,
    noteBkgColor: fond,
    noteTextColor: encre,
    actorBorder: encre,
    actorTextColor: encre,
    signalColor: encre,
    signalTextColor: encre,
    nodeBorder: encre,
    clusterBorder: accent,
    titleColor: encre,
    edgeLabelBackground: fond,
    fontFamily: charte.typography.schemaFamily,
  };
}

/**
 * Rend le code Mermaid TEL QUEL — « une virgule de trop et le livre a un trou »
 * (`diagramSpecSchema`) : un code invalide LÈVE, avec le message du parseur mermaid.
 * C'est le déclencheur du circuit de secours (3 essais puis gabarit, docs/11 §1.4).
 */
export async function renderMermaidSvg(
  browser: Browser,
  spec: Pick<DiagramSpec, "mermaid">,
  charte: ArtDirection,
): Promise<string> {
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><html><body></body></html>`);
    await page.addScriptTag({ path: MERMAID_DIST });
    return await page.evaluate(
      async ({ code, themeVariables }) => {
        // `globalThis` est la fenêtre du navigateur DANS `page.evaluate` — le tsconfig du
        // monorepo est Node, sans lib DOM, et n'a pas à la connaître.
        const mermaid = (
          globalThis as unknown as {
            mermaid: {
              initialize(config: unknown): void;
              render(id: string, code: string): Promise<{ svg: string }>;
            };
          }
        ).mermaid;
        mermaid.initialize({
          startOnLoad: false,
          // `strict` neutralise scripts et liens dans les libellés : le code vient d'un
          // modèle, il se rend, il ne s'exécute pas.
          securityLevel: "strict",
          theme: "base",
          themeVariables,
        });
        const { svg } = await mermaid.render("bookforge-schema", code);
        return svg;
      },
      { code: spec.mermaid, themeVariables: mermaidThemeVariables(charte) },
    );
  } finally {
    await page.close();
  }
}
