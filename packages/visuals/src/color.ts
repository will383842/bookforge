/**
 * Couleur et contraste — les mathématiques WCAG, une seule fois pour toute la chaîne
 * visuelle. Le seuil 4.5:1 apparaît trois fois dans docs/11 (variante e-ink §1, charte §1.2,
 * invariant n° 6 de la quatrième §4.4) : trois vérifications, UN calcul.
 */

import { z } from "zod";

const hexSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  const propre = hexSchema.parse(hex);
  return {
    r: Number.parseInt(propre.slice(1, 3), 16),
    g: Number.parseInt(propre.slice(3, 5), 16),
    b: Number.parseInt(propre.slice(5, 7), 16),
  };
}

/** Linéarisation sRGB d'un canal 0-255 (la formule WCAG 2.x, au seuil 0.03928 près). */
export function linearChannel(value: number): number {
  const c = z.number().min(0).max(255).parse(value) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Luminance relative WCAG d'une couleur, de 0 (noir) à 1 (blanc). */
export function relativeLuminance(rgb: Rgb): number {
  return (
    0.2126 * linearChannel(rgb.r) + 0.7152 * linearChannel(rgb.g) + 0.0722 * linearChannel(rgb.b)
  );
}

/**
 * Ratio de contraste WCAG entre deux couleurs, de 1 (identiques) à 21 (noir sur blanc).
 * L'ordre des arguments est indifférent — un ratio n'a pas de sens orienté.
 */
export function wcagContrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexToRgb(hexA));
  const lb = relativeLuminance(hexToRgb(hexB));
  const [sombre, clair] = la < lb ? [la, lb] : [lb, la];
  return (clair + 0.05) / (sombre + 0.05);
}

/**
 * Mélange sRGB de deux couleurs, `part` étant la fraction de la première. Déterministe au
 * canal près : les golden files du studio couverture et la traduction Chart.js en dépendent.
 *
 * Le mélange se fait dans l'espace sRGB, pas en linéaire. C'est le choix VOULU : un dégradé
 * SVG interpole lui aussi en sRGB, et une couleur calculée ici doit tomber sur la même teinte
 * que celle qu'un `<stop>` produirait au même endroit du dégradé.
 */
export function melangeHex(a: string, b: string, part: number): string {
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  const canal = (ca: number, cb: number): string =>
    Math.round(ca * part + cb * (1 - part))
      .toString(16)
      .padStart(2, "0");
  return `#${canal(ra.r, rb.r)}${canal(ra.g, rb.g)}${canal(ra.b, rb.b)}`;
}

/** Le seuil unique de la chaîne visuelle (docs/11 : « contraste vérifié ≥ 4.5:1 »). */
export const CONTRAST_THRESHOLD = 4.5;

/**
 * Ratio de contraste d'une image en NIVEAUX DE GRIS, mesuré sur ses pixels réels.
 *
 * Min/max seraient complaisants : l'anticrénelage garantit presque toujours UN pixel très
 * sombre et UN très clair, donc un ratio maximal — le contrôle ne détecterait jamais rien.
 * Des percentiles fixes seraient fragiles : l'encre d'un schéma au trait pèse 2-5 % des
 * pixels (mesuré sur des rendus mermaid réels), celle d'un aplat la moitié — aucune borne
 * unique ne couvre les deux. La mesure sépare donc l'image en DEUX populations (seuil
 * d'Otsu : la coupure qui maximise la variance inter-classes) et compare leurs luminances
 * moyennes. Garde-fou : une population sous 1 % des pixels n'est pas de l'encre, c'est un
 * artefact — l'image est alors déclarée plate (ratio 1), donc illisible.
 */
export function grayscaleContrastRatio(pixels: Uint8Array | Buffer): number {
  const total = pixels.length;
  if (total === 0) {
    throw new Error("Image vide : aucun pixel à mesurer.");
  }
  const histogramme = new Array<number>(256).fill(0);
  for (const valeur of pixels) {
    histogramme[valeur] = (histogramme[valeur] ?? 0) + 1;
  }
  let sommeTotale = 0;
  for (let v = 0; v < 256; v += 1) sommeTotale += v * (histogramme[v] ?? 0);

  // Seuil d'Otsu : on balaie les 256 coupures possibles, on garde celle qui sépare le
  // mieux les deux populations.
  let meilleureVariance = -1;
  let seuil = 0;
  let poidsBas = 0;
  let sommeBas = 0;
  for (let v = 0; v < 255; v += 1) {
    poidsBas += histogramme[v] ?? 0;
    if (poidsBas === 0) continue;
    const poidsHaut = total - poidsBas;
    if (poidsHaut === 0) break;
    sommeBas += v * (histogramme[v] ?? 0);
    const moyenneBas = sommeBas / poidsBas;
    const moyenneHaut = (sommeTotale - sommeBas) / poidsHaut;
    const variance = poidsBas * poidsHaut * (moyenneBas - moyenneHaut) ** 2;
    if (variance > meilleureVariance) {
      meilleureVariance = variance;
      seuil = v;
    }
  }

  let poids0 = 0;
  let somme0 = 0;
  for (let v = 0; v <= seuil; v += 1) {
    poids0 += histogramme[v] ?? 0;
    somme0 += v * (histogramme[v] ?? 0);
  }
  const poids1 = total - poids0;
  const MASSE_MINIMALE = 0.01;
  if (poids0 < total * MASSE_MINIMALE || poids1 < total * MASSE_MINIMALE) {
    return 1;
  }
  const l0 = linearChannel(somme0 / poids0);
  const l1 = linearChannel((sommeTotale - somme0) / poids1);
  const [lMin, lMax] = l0 < l1 ? [l0, l1] : [l1, l0];
  return (lMax + 0.05) / (lMin + 0.05);
}
