/**
 * Zone de texte d'un format de livre : la place réelle qu'un schéma peut occuper.
 *
 * Les marges viennent de `packages/fabrication/src/formats.ts` (aucune n'est copiée ici).
 * Un schéma prend au plus la MOITIÉ de la zone de texte en hauteur (fabrication.md 4A), pas la moitié
 * de la page.
 */

import { gouttiereIn, type TrimFormat } from "@bookforge/fabrication";

const MM_PAR_PO = 25.4;

export interface ZoneTexte {
  /** Largeur de la colonne de texte, en mm. */
  largeurMm: number;
  /** Hauteur maximale d'un schéma : la moitié de la zone de texte, en mm. */
  hauteurMaxMm: number;
}

/**
 * Zone de texte d'un format de `formats.ts`, SANS copie de marges : marges haute, basse et
 * extérieure viennent de la table, la gouttière du nombre de pages du livre (0,5 à 0,875 po).
 * Un format dont la zone n'a ni largeur ni hauteur positives est refusé (levée d'erreur).
 */
export function zoneTexteDuFormat(format: TrimFormat, pageCount: number): ZoneTexte {
  const { topIn, bottomIn, outerIn } = format.marges;
  const largeurMm = (format.widthIn - outerIn - gouttiereIn(pageCount)) * MM_PAR_PO;
  const hauteurMaxMm = ((format.heightIn - topIn - bottomIn) / 2) * MM_PAR_PO;
  if (
    !Number.isFinite(largeurMm) ||
    !Number.isFinite(hauteurMaxMm) ||
    largeurMm < 30 ||
    hauteurMaxMm < 20
  ) {
    throw new Error(`Zone de texte du format ${format.id} inutilisable pour un schéma.`);
  }
  return { largeurMm, hauteurMaxMm };
}
