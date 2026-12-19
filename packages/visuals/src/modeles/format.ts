/**
 * Zone de texte d'un format de livre : la place réelle qu'un schéma peut occuper.
 *
 * Les marges viennent de `packages/fabrication/themes/print.css` : haut 0,6 po, bas 0,75 po,
 * extérieur 0,5 po, gouttière 0,55 po (palier le plus étroit, jusqu'à 150 pages). Un schéma
 * prend au plus la MOITIÉ de la zone de texte en hauteur (fabrication.md 4A), pas la moitié
 * de la page.
 */

import { gouttiereIn, type TrimFormat } from "@bookforge/fabrication";
import { z } from "zod";

const MM_PAR_PO = 25.4;
const MARGE_HAUT_PO = 0.6;
const MARGE_BAS_PO = 0.75;
const MARGE_EXTERIEURE_PO = 0.5;
const GOUTTIERE_PO = 0.55;

const formatSchema = z.object({
  largeurPo: z.number().finite().min(3).max(12),
  hauteurPo: z.number().finite().min(4).max(14),
});

export interface ZoneTexte {
  /** Largeur de la colonne de texte, en mm. */
  largeurMm: number;
  /** Hauteur maximale d'un schéma : la moitié de la zone de texte, en mm. */
  hauteurMaxMm: number;
}

export function zoneTexteMm(largeurPo: number, hauteurPo: number): ZoneTexte {
  const f = formatSchema.parse({ largeurPo, hauteurPo });
  return {
    largeurMm: (f.largeurPo - MARGE_EXTERIEURE_PO - GOUTTIERE_PO) * MM_PAR_PO,
    hauteurMaxMm: ((f.hauteurPo - MARGE_HAUT_PO - MARGE_BAS_PO) / 2) * MM_PAR_PO,
  };
}

/**
 * Zone de texte d'un format de `formats.ts`, SANS copie de marges : marges haute, basse et
 * extérieure viennent de la table, la gouttière du nombre de pages du livre (0,5 à 0,875 po).
 * `zoneTexteMm` ci-dessus reste pour les appels par dimensions brutes : elle est plus
 * prudente (marges plus larges), jamais plus généreuse que le livre réel pour les formats
 * connus, sauf un livre de plus de 150 pages.
 */
export function zoneTexteDuFormat(format: TrimFormat, pageCount: number): ZoneTexte {
  const { topIn, bottomIn, outerIn } = format.marges;
  return {
    largeurMm: (format.widthIn - outerIn - gouttiereIn(pageCount)) * MM_PAR_PO,
    hauteurMaxMm: ((format.heightIn - topIn - bottomIn) / 2) * MM_PAR_PO,
  };
}
