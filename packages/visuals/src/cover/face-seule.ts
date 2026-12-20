/**
 * 7.1-A2 : jugement d'une image de FACE SEULE (une page plus le fond perdu extérieur).
 *
 * Avantage sur l'image dépliée : la taille de la face ne dépend pas du nombre de pages.
 * Le seuil de résolution est un PARAMÈTRE (D3), jamais une constante cachée. Une image
 * trop petite n'est jamais agrandie en silence : on propose deux issues.
 */

import type { CoverGeometry } from "@bookforge/shared";
import { ECART_PROPORTIONS_MAX, FORMATS_FOND_IMPORTE } from "./fond-importe.js";

const MM_PAR_POUCE = 25.4;
/** Résolution cible d'impression. */
export const DPI_CIBLE = 300;

/**
 * Cotes en pixels de la face : largeur = page + fond perdu extérieur, hauteur = document
 * entier (fond perdu en haut et en bas). Arrondi SUPÉRIEUR, après un arrondi au millième
 * qui absorbe les erreurs de flottants (209,55 mm → 2475 px, pas 2476).
 */
export function cotesFace(
  g: CoverGeometry,
  dpi: number = DPI_CIBLE,
): { largeurPx: number; hauteurPx: number } {
  const px = (mm: number): number => Math.ceil(Math.round((mm / MM_PAR_POUCE) * dpi * 1000) / 1000);
  return { largeurPx: px(g.pageWidthMm + g.bleedMm), hauteurPx: px(g.heightMm) };
}

export type IssueFace = "autre-image" | "titre-par-outil";

export interface JugementFace {
  accepte: boolean;
  /** Résolution réellement offerte par l'image sur la face imprimée (la plus faible des deux). */
  dpiEffectif: number;
  raisons: string[];
  issues: IssueFace[];
}

export function jugerFace(
  image: { largeurPx: number; hauteurPx: number; format: string },
  g: CoverGeometry,
  dpiMinimum: number,
): JugementFace {
  const attendu = cotesFace(g);
  const raisons: string[] = [];
  let seulementTaille = true;

  if (!(image.largeurPx > 0) || !(image.hauteurPx > 0)) {
    return {
      accepte: false,
      dpiEffectif: 0,
      raisons: [`Image sans dimensions exploitables (${image.largeurPx} × ${image.hauteurPx} px).`],
      issues: ["autre-image"],
    };
  }

  const largeurIn = (g.pageWidthMm + g.bleedMm) / MM_PAR_POUCE;
  const hauteurIn = g.heightMm / MM_PAR_POUCE;
  // Arrondi au millième : 1538 px / 5,125 in = 299,99999999999994 ne doit pas refuser l'image exacte.
  const dpiEffectif =
    Math.round(Math.min(image.largeurPx / largeurIn, image.hauteurPx / hauteurIn) * 1000) / 1000;

  if (!FORMATS_FOND_IMPORTE.includes(image.format as (typeof FORMATS_FOND_IMPORTE)[number])) {
    seulementTaille = false;
    raisons.push(
      `Format « ${image.format} » non pris en charge (acceptés : ${FORMATS_FOND_IMPORTE.join(", ")}).`,
    );
  }

  const rapportAttendu = attendu.largeurPx / attendu.hauteurPx;
  const rapport = image.largeurPx / image.hauteurPx;
  const ecart = Math.abs(rapport - rapportAttendu) / rapportAttendu;
  if (ecart > ECART_PROPORTIONS_MAX) {
    seulementTaille = false;
    raisons.push(
      `Proportions incompatibles : image reçue ${image.largeurPx} × ${image.hauteurPx} px ` +
        `(rapport ${rapport.toFixed(3)}), image attendue ${attendu.largeurPx} × ${attendu.hauteurPx} px ` +
        `(rapport ${rapportAttendu.toFixed(3)}, écart maximal ${ECART_PROPORTIONS_MAX * 100} %). ` +
        `L'image n'est jamais étirée.`,
    );
  }

  if (dpiEffectif < dpiMinimum) {
    raisons.push(
      `Image trop petite : reçue ${image.largeurPx} × ${image.hauteurPx} px, attendue ` +
        `${attendu.largeurPx} × ${attendu.hauteurPx} px ; résolution effective ${Math.round(dpiEffectif)} DPI ` +
        `pour un minimum de ${dpiMinimum}. L'image n'est jamais agrandie en silence.`,
    );
  }

  if (raisons.length === 0) return { accepte: true, dpiEffectif, raisons, issues: [] };
  const issues: IssueFace[] = seulementTaille
    ? ["autre-image", "titre-par-outil"]
    : ["autre-image"];
  return { accepte: false, dpiEffectif, raisons, issues };
}

export interface ConfirmationTexte {
  titre: boolean;
  sousTitre: boolean;
  auteur: boolean;
  aucunAutreNom: boolean;
}

/** Aucune lecture automatique du texte dans l'image : la confirmation humaine doit être entière. */
export function confirmationComplete(c: ConfirmationTexte | null): boolean {
  return (
    c !== null &&
    c.titre === true &&
    c.sousTitre === true &&
    c.auteur === true &&
    c.aucunAutreNom === true
  );
}
