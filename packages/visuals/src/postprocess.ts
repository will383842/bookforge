/**
 * Post-traitement des visuels (docs/11 §1.2) : marges et police sur le SVG, puis
 * « PNG 300 DPI via sharp + variante e-ink (niveaux de gris, contraste vérifié ≥ 4.5:1) ».
 */

import sharp from "sharp";
import type { ArtDirection } from "@bookforge/shared";
import { CONTRAST_THRESHOLD, grayscaleContrastRatio } from "./color.js";

/** Marge ajoutée autour du schéma, en unités du viewBox (docs/11 §1.2 « marges »). */
const SVG_MARGIN = 24;

/**
 * Applique marges et police de la charte à un SVG rendu. La palette, elle, est injectée
 * AU RENDU (thème mermaid, config Chart.js) — repeindre après coup un SVG arbitraire
 * reviendrait à deviner quelle forme porte quel rôle.
 */
export function applyCharteToSvg(svg: string, charte: ArtDirection): string {
  const motifViewBox = /viewBox="([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)"/;
  const correspondance = motifViewBox.exec(svg);
  let resultat = svg;
  if (correspondance) {
    const [, x, y, largeur, hauteur] = correspondance;
    const nx = Number(x) - SVG_MARGIN;
    const ny = Number(y) - SVG_MARGIN;
    const nl = Number(largeur) + 2 * SVG_MARGIN;
    const nh = Number(hauteur) + 2 * SVG_MARGIN;
    resultat = resultat.replace(motifViewBox, `viewBox="${nx} ${ny} ${nl} ${nh}"`);
  }
  // La police de la charte s'impose à la racine : les styles internes de mermaid la
  // reprennent par héritage quand le thème l'a reçue, ceci couvre le reste.
  if (!/<svg[^>]*font-family=/.test(resultat)) {
    resultat = resultat.replace(/<svg /, `<svg font-family="${charte.typography.schemaFamily}" `);
  }
  return resultat;
}

/** Rastérise un SVG en PNG 300 DPI (métadonnée de densité comprise — le print la lit). */
export async function svgToPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg, "utf8"), { density: 300 })
    .flatten({ background: "#ffffff" })
    .png()
    .withMetadata({ density: 300 })
    .toBuffer();
}

/**
 * Rastérise un SVG **par le NAVIGATEUR**, puis repose la densité 300 DPI.
 *
 * POURQUOI DEUX RASTERISEURS. `svgToPng` (sharp/resvg) suffit pour un SVG dont chaque glyphe
 * porte sa position — c'est le cas des tracés et des schémas simples. Il ne suffit PAS pour
 * du TEXTE MIS EN PAGE : mermaid, en SVG natif, découpe un libellé en un `<tspan>` par mot
 * et laisse le moteur de rendu calculer où chacun se pose. resvg ne fait pas cette mise en
 * page — il colle les mots les uns aux autres, et « Trois copies au total » devient
 * « Troiscopiesautotal ». Mesuré le 2026-08-09, sur le premier livre du produit.
 *
 * Chromium, lui, a déjà fait ce calcul pour produire le SVG : c'est donc le seul moteur qui
 * garantit que l'image montre exactement ce que le schéma disait. On l'utilise là où il y a
 * du texte à composer, et `sharp` reste pour tout le reste — deux outils, deux emplois, et
 * la raison de chacun écrite ici.
 *
 * `deviceScaleFactor: 3` : ~288 px/pouce sur un SVG dimensionné en points, l'ordre de
 * grandeur que docs/11 §1.2 demande pour l'impression.
 */
export async function svgToPngViaNavigateur(
  browser: {
    newPage(options?: { deviceScaleFactor?: number }): Promise<{
      setContent(html: string): Promise<void>;
      locator(selector: string): { screenshot(options: { type: "png" }): Promise<Buffer> };
      close(): Promise<void>;
    }>;
  },
  svg: string,
): Promise<Buffer> {
  const page = await browser.newPage({ deviceScaleFactor: 3 });
  try {
    await page.setContent(
      `<!doctype html><html><body style="margin:0;background:#ffffff;display:inline-block">` +
        `<div id="cible" style="display:inline-block">${svg}</div></body></html>`,
    );
    const png = await page.locator("#cible").screenshot({ type: "png" });
    // La densité est une MÉTADONNÉE : la capture ne la porte pas, et le PDF print la lit
    // pour dimensionner l'image. La reposer ici évite une figure au format d'un timbre.
    return await sharp(png).withMetadata({ density: 300 }).png().toBuffer();
  } finally {
    await page.close();
  }
}

export interface EinkVariant {
  png: Buffer;
  contrastRatio: number;
  readable: boolean;
}

/**
 * La variante e-ink : niveaux de gris, contraste MESURÉ sur les pixels réels du rendu
 * (séparation d'Otsu — voir `grayscaleContrastRatio`), verdict contre le seuil 4.5:1.
 * Le verdict est rendu, pas décidé : c'est l'appelant qui déclenche la régénération.
 */
export async function toEinkVariant(png: Buffer): Promise<EinkVariant> {
  const gris = await sharp(png).grayscale().png().toBuffer();
  const { data } = await sharp(gris).grayscale().raw().toBuffer({ resolveWithObject: true });
  const ratio = grayscaleContrastRatio(data);
  return { png: gris, contrastRatio: ratio, readable: ratio >= CONTRAST_THRESHOLD };
}
