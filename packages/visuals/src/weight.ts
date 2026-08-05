/**
 * Le budget de poids des images (docs/11 §1.5, annexe 99 K.3) : « budget < 5 Mo par
 * EPUB — compression et redimensionnement automatiques, rapport de poids dans les checks
 * de fabrication. »
 *
 * La mécanique vit ici ; la fabrication (lot 6) l'appelle et joint le rapport à ses
 * checks. Rien n'est silencieux : chaque compression est listée dans le rapport.
 */

import sharp from "sharp";
import { z } from "zod";

/** Le budget K.3 :5 Mo pour TOUTES les images d'un EPUB, pas par image. */
export const EPUB_IMAGE_BUDGET_BYTES = 5 * 1024 * 1024;

/** Largeur maximale utile dans un EPUB : au-delà, du poids sans lisibilité. */
export const EPUB_MAX_IMAGE_WIDTH = 1600;

const imageEntrySchema = z
  .object({
    figKey: z.string().min(1),
    bytes: z.number().int().finite().nonnegative(),
  })
  .strict();

export interface WeightReport {
  totalBytes: number;
  budgetBytes: number;
  withinBudget: boolean;
  /** Du plus lourd au plus léger — l'ordre dans lequel on compresse. */
  images: { figKey: string; bytes: number; shareOfBudget: number }[];
}

/** Le rapport de poids — l'état, jamais une action. */
export function weightReport(
  images: z.input<typeof imageEntrySchema>[],
  budgetBytes: number = EPUB_IMAGE_BUDGET_BYTES,
): WeightReport {
  const entrees = images.map((image) => imageEntrySchema.parse(image));
  const totalBytes = entrees.reduce((somme, image) => somme + image.bytes, 0);
  return {
    totalBytes,
    budgetBytes,
    withinBudget: totalBytes < budgetBytes,
    images: entrees
      .map((image) => ({
        figKey: image.figKey,
        bytes: image.bytes,
        shareOfBudget: image.bytes / budgetBytes,
      }))
      .sort((a, b) => b.bytes - a.bytes),
  };
}

export interface CompressionResult {
  png: Buffer;
  beforeBytes: number;
  afterBytes: number;
  resized: boolean;
}

/**
 * Compression automatique d'un PNG : palette (le format d'un schéma à cinq couleurs) et
 * redimensionnement si l'image dépasse la largeur utile. Ne renvoie JAMAIS un résultat
 * plus lourd que l'original — si la compression grossit le fichier, l'original gagne.
 */
export async function compressPng(
  png: Buffer,
  maxWidth: number = EPUB_MAX_IMAGE_WIDTH,
): Promise<CompressionResult> {
  const beforeBytes = png.byteLength;
  const metadata = await sharp(png).metadata();
  const resized = (metadata.width ?? 0) > maxWidth;

  let chaine = sharp(png);
  if (resized) {
    chaine = chaine.resize({ width: maxWidth, withoutEnlargement: true });
  }
  const candidat = await chaine.png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer();

  if (candidat.byteLength >= beforeBytes) {
    // La promesse vaut AUSSI pour le chemin redimensionné (casseur lot 5, B1) : un rendu
    // pathologique (rayures de 1 px) peut peser MOINS large que rétréci-ré-encodé. La
    // compression est au service du budget K.3 — des octets, pas des pixels : si
    // l'original est plus léger, l'original gagne, largeur comprise.
    return { png, beforeBytes, afterBytes: beforeBytes, resized: false };
  }
  return { png: candidat, beforeBytes, afterBytes: candidat.byteLength, resized };
}
