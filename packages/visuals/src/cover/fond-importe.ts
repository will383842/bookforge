/**
 * LE FOND IMPORTÉ (docs/11 §3 : « galerie de fonds SVG génératifs locaux … + import manuel
 * drag & drop »).
 *
 * `coverMode: "import"` était proposé dans le wizard, stocké en base et passé aux prompts
 * depuis le lot 5 — et implémenté NULLE PART. Une option qui ne fait rien est un mensonge
 * de plus ; celui-ci s'est vu le jour où l'utilisateur a demandé à remplacer une couverture
 * qui ne lui plaisait pas (2026-08-09).
 *
 * Deux règles du document, et elles ne sont pas décoratives :
 *
 * 1. **Le fond est CONTINU sur les trois panneaux** — il traverse le dos. Une image conçue
 *    pour la seule face avant est « étirée ou recadrée, JAMAIS DUPLIQUÉE » : un fond répété
 *    trois fois donne une couture visible au pli, qui est précisément l'endroit où l'œil
 *    d'un lecteur se pose quand il retourne le livre.
 * 2. **Le texte reste posé en SVG par-dessus**, jamais aplati dans l'image (annexe 99). Une
 *    couverture dont le titre est un tas de pixels s'imprime flou et ne se corrige plus.
 */

import type { CoverGeometry } from "@bookforge/shared";

/** Formats acceptés à l'import — ceux que Chromium sait poser dans un SVG sans conversion. */
export const FORMATS_FOND_IMPORTE = ["image/jpeg", "image/png", "image/webp"] as const;
export type FormatFondImporte = (typeof FORMATS_FOND_IMPORTE)[number];

/**
 * Résolution minimale acceptée, en pixels sur la LARGEUR du full-wrap.
 *
 * 300 DPI est l'exigence d'impression de docs/13 ; un full-wrap de 6×9 pouces avec dos et
 * fond perdu approche 13 pouces de large, d'où ~3 900 px. On accepte à partir de 2 400 px
 * (≈185 DPI) en AVERTISSANT plutôt qu'en refusant : c'est l'utilisateur qui sait si son
 * image est destinée au papier ou seulement à l'ebook, et lui interdire l'ebook parce que
 * le print serait moyen serait décider à sa place. En dessous, on refuse : une couverture à
 * 100 DPI est illisible dans les deux usages.
 */
export const LARGEUR_MINIMALE_PX = 1_200;
export const LARGEUR_RECOMMANDEE_PX = 2_400;

export interface VerdictFondImporte {
  accepte: boolean;
  /** Vrai quand l'image passe mais mérite un mot — trop petite pour un beau print. */
  avertissement?: string;
  refus?: string;
}

/**
 * Juge une image importée AVANT de l'écrire. Le refus dit la mesure et le seuil : « trop
 * petite » sans chiffre n'apprend rien à qui doit fournir une autre image.
 */
export function jugerFondImporte(input: {
  mimeType: string;
  largeurPx: number;
  hauteurPx: number;
}): VerdictFondImporte {
  if (!FORMATS_FOND_IMPORTE.includes(input.mimeType as FormatFondImporte)) {
    return {
      accepte: false,
      refus:
        `Format « ${input.mimeType} » non pris en charge. ` +
        `Formats acceptés : ${FORMATS_FOND_IMPORTE.join(", ")}.`,
    };
  }
  if (input.largeurPx < LARGEUR_MINIMALE_PX) {
    return {
      accepte: false,
      refus:
        `Image trop petite : ${input.largeurPx} px de large, minimum ${LARGEUR_MINIMALE_PX} px. ` +
        `À cette taille, la couverture serait floue sur une vignette Amazon.`,
    };
  }
  if (input.largeurPx < LARGEUR_RECOMMANDEE_PX) {
    return {
      accepte: true,
      avertissement:
        `Image de ${input.largeurPx} px de large : suffisant pour l'ebook, un peu juste pour ` +
        `l'impression (${LARGEUR_RECOMMANDEE_PX} px recommandés). Le PDF print restera lisible ` +
        `mais perdra du piqué.`,
    };
  }
  return { accepte: true };
}

/**
 * Le fragment SVG d'un fond importé, couvrant le full-wrap ENTIER.
 *
 * `preserveAspectRatio="xMidYMid slice"` est le cœur de la règle : `slice` recadre pour
 * remplir sans jamais déformer ni répéter, `xMidYMid` centre le recadrage. C'est la
 * traduction exacte de « étirée ou recadrée, jamais dupliquée ».
 */
export function fondImporteEnSvg(dataUri: string, geometry: CoverGeometry): string {
  return (
    `<image href="${dataUri}" x="0" y="0" ` +
    `width="${geometry.widthMm}" height="${geometry.heightMm}" ` +
    `preserveAspectRatio="xMidYMid slice"/>`
  );
}

/** Construit l'URI de données d'une image, pour l'embarquer dans le SVG de composition. */
export function uriDeDonnees(mimeType: string, contenu: Buffer): string {
  return `data:${mimeType};base64,${contenu.toString("base64")}`;
}
