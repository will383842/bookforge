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
