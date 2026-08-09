/**
 * Rendu d'une couverture témoin sur le disque, pour REGARDER le résultat.
 *
 * Même raison d'être que `apercu-schema.manual.test.ts` : ce fichier n'assure aucune
 * garantie — les contrôles vivent dans `cover.test.ts` et `compose.casseur.test.ts`. Il
 * existe parce qu'une couverture ne se juge qu'à l'œil, et sous DEUX cadrages : le full-wrap
 * déplié que l'imprimeur reçoit, et la face avant seule, qui est le seul format sous lequel
 * un lecteur la verra jamais sur une page de résultats.
 *
 * Il ne s'exécute QUE sur demande (`BOOKFORGE_APERCU=1`).
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  backCoverCopySchema,
  coverDirectionSchema,
  type CoverBlock,
  type CoverGeometry,
} from "@bookforge/shared";
import { composeCover } from "./compose.js";
import { exportEbookJpg, exportFullWrapPng } from "./exports.js";
import { expectedCoverGeometry } from "./geometry.js";

const DEMANDE = process.env.BOOKFORGE_APERCU === "1";

const direction = coverDirectionSchema.parse({
  name: "Épure utile",
  concept: "Un champ calme, le titre en pleine page.",
  symbolique: "La sérénité d'un fichier sauvegardé.",
  palette: ["#12263a", "#3d6b9e", "#f7f5f0"],
  titleFont: "Georgia",
  bodyFont: "Helvetica",
  backgroundBrief: "Champ bleu nuit vers bleu acier, aucun texte.",
  thumbnailArgument: "Un seul mot lisible à 80 px : le titre.",
  comparablesReference: ["Guides pratiques sobres du rayon informatique"],
  risk: "Trop discret face aux couvertures criardes de la niche.",
});

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 220,
  paper: "white",
});

function blocsTemoins(geo: CoverGeometry): CoverBlock[] {
  const foldBack = geo.bleedMm + geo.pageWidthMm;
  const foldFront = foldBack + geo.spineMm;
  const avant = foldFront + geo.safetyMm + 4;
  const largeurAvant = geo.pageWidthMm - 2 * (geo.safetyMm + 4);
  return [
    {
      layer: "front.title",
      panel: "front",
      kind: "text",
      content: "Sauvegarder ses fichiers, et le prouver",
      fontSizePt: 34,
      rect: { xMm: avant, yMm: 42, widthMm: largeurAvant, heightMm: 52 },
    },
    {
      layer: "front.subtitle",
      panel: "front",
      kind: "text",
      content: "La règle 3-2-1 mise en place en une soirée",
      fontSizePt: 13,
      rect: { xMm: avant, yMm: 100, widthMm: largeurAvant, heightMm: 14 },
    },
    {
      layer: "front.author",
      panel: "front",
      kind: "text",
      content: "Camille Verne",
      fontSizePt: 12,
      rect: { xMm: avant, yMm: 200, widthMm: largeurAvant, heightMm: 10 },
    },
    {
      layer: "spine.title",
      panel: "spine",
      kind: "text",
      content: "Sauvegarder ses fichiers — Camille Verne",
      fontSizePt: 10,
      rect: {
        xMm: foldBack + geo.spineSafetyMm,
        yMm: 60,
        widthMm: geo.spineMm - 2 * geo.spineSafetyMm,
        heightMm: 110,
      },
    },
    {
      layer: "back.category",
      panel: "back",
      kind: "text",
      content: "Informatique pratique",
      fontSizePt: 9,
      rect: { xMm: geo.safeArea.xMm, yMm: 18, widthMm: 110, heightMm: 8 },
    },
    {
      layer: "back.hook",
      panel: "back",
      kind: "text",
      content: "Et si la prochaine panne ne vous coûtait plus une seule photo ?",
      fontSizePt: 16,
      rect: { xMm: geo.safeArea.xMm, yMm: 32, widthMm: 120, heightMm: 24 },
    },
    {
      layer: "back.bullets",
      panel: "back",
      kind: "text",
      content:
        "• Montez la règle 3-2-1 en une soirée\n• Restaurez un fichier sans sueur froide\n• Vérifiez vos copies sans y penser",
      fontSizePt: 11,
      rect: { xMm: geo.safeArea.xMm, yMm: 66, widthMm: 120, heightMm: 26 },
    },
    {
      layer: "back.proof",
      panel: "back",
      kind: "text",
      content: "« La règle 3-2-1 tient en une soirée. » — Chapitre 2",
      fontSizePt: 10,
      rect: { xMm: geo.safeArea.xMm, yMm: 100, widthMm: 120, heightMm: 14 },
    },
    {
      layer: "back.bio",
      panel: "back",
      kind: "text",
      content: "Camille Verne accompagne des indépendants dans leur informatique quotidienne.",
      fontSizePt: 10,
      rect: { xMm: geo.safeArea.xMm, yMm: 124, widthMm: 120, heightMm: 16 },
    },
    {
      layer: "back.footer",
      panel: "back",
      kind: "text",
      content: "Bee Éditions",
      fontSizePt: 9,
      rect: { xMm: geo.safeArea.xMm, yMm: 176, widthMm: 60, heightMm: 8 },
    },
    { layer: "back.barcode-safe", panel: "back", kind: "reserved", rect: geometry.barcodeZone },
  ];
}

describe.skipIf(!DEMANDE)("aperçu manuel de la couverture", () => {
  it("écrit le full-wrap déplié et la face avant seule dans un dossier temporaire", async () => {
    // Parsé pour rien d'autre que la garantie de forme : le témoin doit rester valide.
    backCoverCopySchema.parse({
      category: "Informatique pratique",
      hook: "Et si la prochaine panne ne vous coûtait plus une seule photo ?",
      bullets: ["Montez la règle 3-2-1", "Restaurez sans sueur froide"],
      pitch: "Pour celles et ceux qui remettent la sauvegarde à demain.",
      proof: { quote: "La règle 3-2-1 tient en une soirée.", attribution: "Chapitre 2" },
      bio: "Camille Verne accompagne des indépendants.",
      footer: "Bee Éditions",
      wordCount: 40,
    });

    const composed = composeCover(direction, geometry, blocsTemoins(geometry), {
      fontFamily: direction.bodyFont,
      textColor: "#f7f5f0",
    });
    const dossier = mkdtempSync(join(tmpdir(), "bookforge-apercu-couverture-"));
    writeFileSync(join(dossier, "full-wrap.svg"), composed.svg, "utf8");
    writeFileSync(join(dossier, "full-wrap.png"), await exportFullWrapPng(composed));
    const jpg = await exportEbookJpg(composed);
    writeFileSync(join(dossier, "face-avant.jpg"), jpg);
    // La vignette de 80 px : le format sous lequel la couverture se joue vraiment.
    writeFileSync(
      join(dossier, "vignette-80.png"),
      await sharp(jpg).resize({ width: 80 }).png().toBuffer(),
    );
    process.stdout.write(`\n  aperçu écrit dans ${dossier}\n`);
    expect(jpg.byteLength).toBeGreaterThan(0);
  }, 120_000);
});
