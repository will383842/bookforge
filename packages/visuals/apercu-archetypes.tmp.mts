/** Rend les six archétypes en PNG pour jugement à l'œil. Supprimé après usage. */
import { writeFileSync } from "node:fs";
import { coverDirectionSchema, type CoverBlock } from "@bookforge/shared";
import { composeCover } from "./src/cover/compose.js";
import { ARCHETYPES, harmoniserDirection } from "./src/cover/charte.js";
import { expectedCoverGeometry } from "./src/cover/geometry.js";
import { exportFullWrapPng } from "./src/cover/exports.js";
import { closeRenderBrowser } from "./src/browser.js";

const direction = harmoniserDirection(
  coverDirectionSchema.parse({
    name: "Braise contrôlée",
    concept: "Un signal chaud sur un champ profond",
    symbolique: "La maîtrise",
    palette: ["#1c2733", "#e8e2d6", "#f0ede4"],
    titleFont: "Source Serif 4",
    bodyFont: "Source Sans 3",
    backgroundBrief: "Champ profond",
    thumbnailArgument: "Contraste lisible à 80 px",
    comparablesReference: ["Deep Work"],
    risk: "Sobre",
  }),
);

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 120,
  paper: "white",
});

const frontX = geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm;
const blocs: CoverBlock[] = [
  {
    layer: "front.title", panel: "front", kind: "text",
    content: "L'IA pour vendre et prospecter", fontSizePt: 30,
    rect: { xMm: frontX + 14, yMm: 40, widthMm: geometry.pageWidthMm - 28, heightMm: 55 },
  },
  {
    layer: "front.subtitle", panel: "front", kind: "text",
    content: "12 méthodes concrètes pour trouver des clients", fontSizePt: 13,
    rect: { xMm: frontX + 14, yMm: 100, widthMm: geometry.pageWidthMm - 28, heightMm: 22 },
  },
  {
    layer: "front.author", panel: "front", kind: "text",
    content: "Camille Farge", fontSizePt: 12,
    rect: { xMm: frontX + 14, yMm: geometry.heightMm - 40, widthMm: geometry.pageWidthMm - 28, heightMm: 12 },
  },
  {
    layer: "back.hook", panel: "back", kind: "text",
    content: "Vos clients existent déjà. Vous ne leur avez simplement jamais écrit.", fontSizePt: 15,
    rect: { xMm: geometry.bleedMm + 14, yMm: 30, widthMm: geometry.pageWidthMm - 28, heightMm: 34 },
  },
  {
    layer: "back.pitch", panel: "back", kind: "text",
    content:
      "Ce guide montre, cas réels à l'appui, comment un assistant conversationnel transforme une liste dormante en rendez-vous pris — sans compétence technique, sans abonnement, sans jargon.",
    fontSizePt: 10.5,
    rect: { xMm: geometry.bleedMm + 14, yMm: 72, widthMm: geometry.pageWidthMm - 28, heightMm: 46 },
  },
  {
    layer: "back.comparables", panel: "back", kind: "text",
    content: "Pour les lecteurs de Vendre à l'ère de l'IA", fontSizePt: 9.5,
    rect: { xMm: geometry.bleedMm + 14, yMm: 126, widthMm: geometry.pageWidthMm - 28, heightMm: 12 },
  },
  {
    layer: "spine.title", panel: "spine", kind: "text",
    content: "L'IA pour vendre et prospecter", fontSizePt: 10,
    rect: { xMm: geometry.bleedMm + geometry.pageWidthMm + 0.6, yMm: 30, widthMm: geometry.spineMm - 1.2, heightMm: 140 },
  },
  {
    layer: "back.barcode-safe", panel: "back", kind: "reserved",
    rect: geometry.barcodeZone,
  },
];

for (const archetype of ARCHETYPES) {
  const composed = composeCover(
    direction, geometry, blocs,
    { fontFamily: direction.bodyFont, textColor: "#f2efe8" },
    { archetype },
  );
  const png = await exportFullWrapPng(composed, 1000);
  const chemin = `C:/Users/simon/.claude/jobs/234f46c9/tmp/archetype-${archetype}.png`;
  writeFileSync(chemin, png);
  console.log("rendu :", archetype);
}
await closeRenderBrowser();
process.exit(0);
