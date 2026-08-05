/**
 * RELECTURE ADVERSARIALE — LES EXPORTS DE COUVERTURE (docs/17 §5, rôle « casseur »).
 *
 * Cible principale : la REGEX de `frontOnlySvg`, qui recadre l'ebook sur la face avant en
 * remplaçant `viewBox="…" width="…" height="…"` — trois attributs DANS CET ORDRE. Un SVG
 * équivalent dont l'ordre d'attributs diffère est du XML parfaitement valide ; si la
 * regex le rate, l'export « face avant » livre le full-wrap ENTIER en couverture ebook.
 * Chromium n'est pas lancé ici (règle 3) : sharp seulement.
 */

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { coverDirectionSchema, type CoverBlock } from "@bookforge/shared";
import { composeCover, type ComposedCover } from "./compose.js";
import { expectedCoverGeometry } from "./geometry.js";
import { exportEbookJpg, exportFullWrapPng, frontOnlySvg } from "./exports.js";

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 300,
  paper: "white",
});

const direction = coverDirectionSchema.parse({
  name: "Sobre",
  concept: "Un aplat calme.",
  symbolique: "La méthode avant le bruit.",
  palette: ["#10243e", "#f2ede4"],
  titleFont: "Serif",
  bodyFont: "Sans",
  backgroundBrief: "Dégradé sombre, aucune lettre.",
  thumbnailArgument: "Un seul contraste fort.",
  comparablesReference: ["Deep Work"],
  risk: "Austère.",
});

const blocs: CoverBlock[] = [
  {
    layer: "front.title",
    panel: "front",
    kind: "text",
    content: "Titre",
    rect: { xMm: 180, yMm: 40, widthMm: 120, heightMm: 30 },
  } as CoverBlock,
];

const composed = composeCover(direction, geometry, blocs, {
  fontFamily: "Sans",
  textColor: "#f2ede4",
});

describe("frontOnlySvg — le recadrage sur la face avant", () => {
  it("sur la sortie de composeCover : le viewBox devient exactement la face avant hors fond perdu", () => {
    const front = frontOnlySvg(composed);
    const { xMm, yMm, widthMm, heightMm } = composed.frontViewBox;
    expect(front).toContain(`viewBox="${xMm} ${yMm} ${widthMm} ${heightMm}"`);
    expect(front).toContain(`width="${widthMm}mm" height="${heightMm}mm"`);
    // L'ancien viewBox plein format a bien disparu.
    expect(front).not.toContain(`viewBox="0 0 ${composed.widthMm}`);
  });

  it("ne remplace que le viewBox RACINE — un seul remplacement, pas un massacre global", () => {
    const front = frontOnlySvg(composed);
    expect(front.match(/viewBox=/g)).toHaveLength(1);
  });

  it("DÉFAUT TROUVÉ — un SVG équivalent dont les attributs sont ordonnés width/height/viewBox est rendu INCHANGÉ : l'ebook partirait avec le full-wrap entier (exports.ts:15-18, regex dépendante de l'ordre des attributs)", () => {
    // Même document, ordre d'attributs permuté — du XML strictement équivalent, la forme
    // que peut produire n'importe quelle édition du studio (lot 8) ou re-sérialisation.
    const permute: ComposedCover = {
      ...composed,
      svg: composed.svg.replace(
        /viewBox="([^"]+)" width="([^"]+)" height="([^"]+)"/,
        `width="$2" height="$3" viewBox="$1"`,
      ),
    };
    // Précondition : la permutation a bien eu lieu (sinon le test ne prouve rien).
    expect(permute.svg).not.toBe(composed.svg);
    const front = frontOnlySvg(permute);
    const { xMm, yMm, widthMm, heightMm } = permute.frontViewBox;
    expect(front).toContain(`viewBox="${xMm} ${yMm} ${widthMm} ${heightMm}"`);
  });
});

describe("exportEbookJpg / exportFullWrapPng — formats KDP, sans navigateur", () => {
  it("l'ebook sort en JPG PORTRAIT 1600×2560 — une vignette couchée serait rejetée", async () => {
    const jpg = await exportEbookJpg(composed);
    const meta = await sharp(jpg).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(2560);
    expect(meta.height).toBeGreaterThan(meta.width ?? 0);
  }, 30_000);

  it("le PNG du full-wrap (la pièce de J11) respecte le RATIO physique du document", async () => {
    const png = await exportFullWrapPng(composed, 800);
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(800);
    const ratioAttendu = composed.heightMm / composed.widthMm;
    expect((meta.height ?? 0) / (meta.width ?? 1)).toBeCloseTo(ratioAttendu, 1);
  }, 30_000);
});
