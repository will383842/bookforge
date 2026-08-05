/**
 * RELECTURE ADVERSARIALE — LE GABARIT DE SECOURS (docs/17 §5, rôle « casseur »).
 *
 * Le gabarit est le filet « jamais de trou dans le livre » : sa seule qualité exigée est
 * de ne JAMAIS échouer. Attaques : injection XML par les libellés, bornes de l'annexe 99
 * F.2 (7 éléments), déterminisme au caractère près, et rasterisation réelle (sharp) pour
 * prouver que le document produit est du XML bien formé — pas juste une chaîne plausible.
 */

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildFallbackSvg } from "./fallback.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

const ENTREE_SAINE = {
  title: "Sauvegarde 3-2-1",
  message: "Trois copies, deux supports, une hors site.",
  labels: ["Copier", "Vérifier", "Externaliser"],
};

describe("buildFallbackSvg — déterminisme et bornes", () => {
  it("même entrée, même SVG au CARACTÈRE près (golden file du Livre d'Or)", () => {
    expect(buildFallbackSvg(ENTREE_SAINE, charte)).toBe(buildFallbackSvg(ENTREE_SAINE, charte));
  });

  it("sept libellés : accepté (la borne F.2) ; huit : refusé ; zéro : refusé", () => {
    const sept = Array.from({ length: 7 }, (_, i) => `Étape ${i + 1}`);
    expect(() => buildFallbackSvg({ ...ENTREE_SAINE, labels: sept }, charte)).not.toThrowError();
    expect(() =>
      buildFallbackSvg({ ...ENTREE_SAINE, labels: [...sept, "De trop"] }, charte),
    ).toThrowError();
    expect(() => buildFallbackSvg({ ...ENTREE_SAINE, labels: [] }, charte)).toThrowError();
  });

  it("titre vide, message vide, libellé vide : refusés — un gabarit muet est un trou déguisé", () => {
    expect(() => buildFallbackSvg({ ...ENTREE_SAINE, title: "" }, charte)).toThrowError();
    expect(() => buildFallbackSvg({ ...ENTREE_SAINE, message: "" }, charte)).toThrowError();
    expect(() => buildFallbackSvg({ ...ENTREE_SAINE, labels: ["ok", ""] }, charte)).toThrowError();
  });

  it("un libellé par boîte : 3 libellés → 3 <rect> de boîte + 1 fond, 2 flèches", () => {
    const svg = buildFallbackSvg(ENTREE_SAINE, charte);
    expect(svg.match(/<rect /g)).toHaveLength(4);
    expect(svg.match(/<line /g)).toHaveLength(2);
  });
});

describe("buildFallbackSvg — injection XML par le contenu", () => {
  const HOSTILE = {
    title: `Compa<raison> & "choix"`,
    message: `L'apostrophe & le <script>alert(1)</script>`,
    labels: [`A > B & B < C`, `</text><rect x="0" y="0" width="800" height="800"/>`],
  };

  it("aucun chevron brut du contenu ne survit — la tentative de fermer <text> est neutralisée", () => {
    const svg = buildFallbackSvg(HOSTILE, charte);
    // Le nombre de <rect réels n'a pas bougé : 2 libellés → 2 boîtes + 1 fond.
    expect(svg.match(/<rect /g)).toHaveLength(3);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
  });

  it("le document hostile reste du XML bien formé : sharp le rasterise sans erreur", async () => {
    const svg = buildFallbackSvg(HOSTILE, charte);
    const png = await sharp(Buffer.from(svg, "utf8")).png().toBuffer();
    const meta = await sharp(png).metadata();
    expect(meta.width).toBe(800);
  });

  it("une police de charte avec guillemets ne casse pas l'attribut font-family", async () => {
    const charteHostile = charteDeTest({
      typography: {
        ...charte.typography,
        schemaFamily: `Comic "Sans" <MS>`,
      },
    });
    const svg = buildFallbackSvg(ENTREE_SAINE, charteHostile);
    expect(svg).toContain(`font-family="Comic &quot;Sans&quot; &lt;MS&gt;"`);
    await expect(sharp(Buffer.from(svg, "utf8")).png().toBuffer()).resolves.toBeInstanceOf(Buffer);
  });

  it("la hauteur du document suit le nombre de boîtes — 7 libellés ne débordent pas du viewBox", () => {
    const sept = Array.from({ length: 7 }, (_, i) => `Étape ${i + 1}`);
    const svg = buildFallbackSvg({ ...ENTREE_SAINE, labels: sept }, charte);
    const hauteur = Number(/viewBox="0 0 800 (\d+)"/.exec(svg)?.[1]);
    // en-tête 110 + 7×64 boîtes + 6×36 écarts + 40 de pied = 814.
    expect(hauteur).toBe(110 + 7 * 64 + 6 * 36 + 40);
  });
});
