/**
 * Rendu d'un schéma témoin sur le disque, pour REGARDER le résultat.
 *
 * Ce fichier n'assure aucune garantie : les contrôles vivent dans
 * `render.integration.test.ts`. Il existe parce qu'un schéma se juge à l'œil autant qu'à
 * l'assertion — le défaut du `foreignObject` était invisible à toute assertion de chaîne et
 * évident à la première image regardée.
 *
 * Il ne s'exécute QUE sur demande (`BOOKFORGE_APERCU=1`) : le gate n'a pas à écrire des
 * images dans un dossier temporaire à chaque passage.
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { diagramSpecSchema } from "@bookforge/shared";
import { charteDeTest } from "./__fixtures__/charte.js";
import { closeRenderBrowser, getRenderBrowser } from "./browser.js";
import { renderMermaidSvg } from "./mermaid.js";
import { svgToPngViaNavigateur, toEinkVariant } from "./postprocess.js";

const DEMANDE = process.env.BOOKFORGE_APERCU === "1";

afterAll(async () => {
  if (DEMANDE) await closeRenderBrowser();
});

describe.skipIf(!DEMANDE)("aperçu manuel d'un schéma", () => {
  it("écrit le PNG et sa variante e-ink dans un dossier temporaire", async () => {
    const spec = diagramSpecSchema.parse({
      figKey: "schema-regle-3-2-1",
      diagramType: "flowchart",
      mermaid: `flowchart TD\n  A["Trois copies au total"] --> B["Deux supports différents"]\n  B --> C["Une copie hors site"]`,
      elementCount: 3,
      labels: ["Trois copies au total", "Deux supports différents", "Une copie hors site"],
      message: "La règle 3-2-1 en un coup d'œil.",
      altText: "Schéma en trois étapes de la règle 3-2-1 de sauvegarde.",
      caption: "La règle 3-2-1.",
    });

    const navigateur = await getRenderBrowser();
    const svg = await renderMermaidSvg(navigateur, spec, charteDeTest());
    const png = await svgToPngViaNavigateur(navigateur, svg);
    const dossier = mkdtempSync(join(tmpdir(), "bookforge-apercu-"));
    writeFileSync(join(dossier, "schema.png"), png);
    // `toEinkVariant` rend un objet (image + mesure de contraste), pas un tampon nu.
    writeFileSync(join(dossier, "schema.eink.png"), (await toEinkVariant(png)).png);
    process.stdout.write(`\n  aperçu écrit dans ${dossier}\n`);
    expect(png.byteLength).toBeGreaterThan(0);
  }, 120_000);
});
