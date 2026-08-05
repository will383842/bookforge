/**
 * RELECTURE ADVERSARIALE — LE BUDGET DE POIDS (docs/17 §5, rôle « casseur »).
 *
 * La promesse écrite dans `compressPng` : « Ne renvoie JAMAIS un résultat plus lourd que
 * l'original — si la compression grossit le fichier, l'original gagne. » L'attaque : un
 * PNG déjà minuscule mais PLUS LARGE que la borne, où le redimensionnement force le
 * ré-encodage — la garde `!resized` du code court-circuite alors la comparaison de poids.
 */

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  compressPng,
  EPUB_IMAGE_BUDGET_BYTES,
  EPUB_MAX_IMAGE_WIDTH,
  weightReport,
} from "./weight.js";

/** Un PNG d'aplat uni — le format le plus compressible qui existe. */
async function pngUni(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: { r: 250, g: 250, b: 250 } },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/* ============================================================== weightReport */

describe("weightReport — l'état, jamais une action", () => {
  it("budget K.3 : EXACTEMENT 5 Mo n'est PAS dans le budget (« < 5 Mo », strict)", () => {
    const rapport = weightReport([{ figKey: "fig-a", bytes: EPUB_IMAGE_BUDGET_BYTES }]);
    expect(rapport.withinBudget).toBe(false);
    expect(
      weightReport([{ figKey: "fig-a", bytes: EPUB_IMAGE_BUDGET_BYTES - 1 }]).withinBudget,
    ).toBe(true);
  });

  it("le total est la somme, et l'ordre rendu va du plus lourd au plus léger", () => {
    const rapport = weightReport([
      { figKey: "petite", bytes: 10 },
      { figKey: "grosse", bytes: 3_000_000 },
      { figKey: "moyenne", bytes: 200_000 },
    ]);
    expect(rapport.totalBytes).toBe(3_200_010);
    expect(rapport.images.map((image) => image.figKey)).toEqual(["grosse", "moyenne", "petite"]);
  });

  it("shareOfBudget dit la part RÉELLE : 2,5 Mo = 0,5 du budget", () => {
    const rapport = weightReport([{ figKey: "fig-a", bytes: EPUB_IMAGE_BUDGET_BYTES / 2 }]);
    expect(rapport.images[0]?.shareOfBudget).toBeCloseTo(0.5, 10);
  });

  it("des octets négatifs ou non entiers sont refusés — un poids ne se devine pas", () => {
    expect(() => weightReport([{ figKey: "fig-a", bytes: -1 }])).toThrowError();
    expect(() => weightReport([{ figKey: "fig-a", bytes: 1.5 }])).toThrowError();
  });

  it("aucune image : rapport vide, dans le budget, total zéro", () => {
    const rapport = weightReport([]);
    expect(rapport.totalBytes).toBe(0);
    expect(rapport.withinBudget).toBe(true);
    expect(rapport.images).toEqual([]);
  });
});

/* =============================================================== compressPng */

describe("compressPng — « ne renvoie JAMAIS un résultat plus lourd que l'original »", () => {
  it("une image sous la borne de largeur n'est pas redimensionnée", async () => {
    const original = await pngUni(800, 400);
    const resultat = await compressPng(original);
    expect(resultat.resized).toBe(false);
    expect(resultat.afterBytes).toBeLessThanOrEqual(resultat.beforeBytes);
    expect((await sharp(resultat.png).metadata()).width).toBe(800);
  });

  it("une image trop large est ramenée à la borne", async () => {
    const original = await pngUni(EPUB_MAX_IMAGE_WIDTH + 400, 300);
    const resultat = await compressPng(original);
    expect(resultat.resized).toBe(true);
    expect((await sharp(resultat.png).metadata()).width).toBe(EPUB_MAX_IMAGE_WIDTH);
  });

  it("ATTAQUE : un PNG minuscule d'à peine plus large que la borne — le redimensionnement ne doit PAS le rendre plus lourd", async () => {
    // Un aplat uni de 1601 px compresse en une poignée d'octets. Le redimensionner en
    // 1600 px force un ré-encodage (palette) qui peut coûter plus cher que l'original.
    // La promesse du contrat est absolue : jamais plus lourd, redimensionné ou non.
    const original = await pngUni(EPUB_MAX_IMAGE_WIDTH + 1, 40);
    const resultat = await compressPng(original);
    expect(resultat.afterBytes).toBeLessThanOrEqual(resultat.beforeBytes);
    expect(resultat.png.byteLength).toBeLessThanOrEqual(original.byteLength);
  });

  it("DÉFAUT TROUVÉ — rayures 1 px de 1601 px de large : le résultat redimensionné est PLUS LOURD que l'original (weight.ts:81, la garde « && !resized » court-circuite la promesse)", async () => {
    // Un motif de rayures verticales de 1 px en 2 couleurs compresse en ~170 octets.
    // Le redimensionnement 1601→1600 fond les rayures en gris intermédiaires : le
    // ré-encodage palette pèse ~860 octets, et la branche `candidat >= before && !resized`
    // renvoie quand même le candidat. Mesuré : 171 octets avant, 863 après.
    const largeur = EPUB_MAX_IMAGE_WIDTH + 1;
    const hauteur = 60;
    const brut = Buffer.alloc(largeur * hauteur * 3);
    for (let y = 0; y < hauteur; y += 1) {
      for (let x = 0; x < largeur; x += 1) {
        const v = x % 2 === 0 ? 0 : 255;
        const i = (y * largeur + x) * 3;
        brut[i] = brut[i + 1] = brut[i + 2] = v;
      }
    }
    const original = await sharp(brut, { raw: { width: largeur, height: hauteur, channels: 3 } })
      .png({ palette: true, colours: 2, compressionLevel: 9 })
      .toBuffer();
    const resultat = await compressPng(original);
    expect(resultat.afterBytes).toBeLessThanOrEqual(resultat.beforeBytes);
  });

  it("le résultat rendu et les compteurs disent la même chose (afterBytes = png.byteLength)", async () => {
    const original = await pngUni(2_000, 500);
    const resultat = await compressPng(original);
    expect(resultat.afterBytes).toBe(resultat.png.byteLength);
    expect(resultat.beforeBytes).toBe(original.byteLength);
  });

  it("idempotence de poids : recompresser le résultat ne le fait pas regrossir", async () => {
    const original = await pngUni(2_400, 600);
    const premiere = await compressPng(original);
    const seconde = await compressPng(premiere.png);
    expect(seconde.afterBytes).toBeLessThanOrEqual(premiere.afterBytes);
  });
});
