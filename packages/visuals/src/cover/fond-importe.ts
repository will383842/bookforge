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
 *
 * Le mode COUVERTURE COMPLÈTE (bas de ce fichier, D-098) est l'exception ASSUMÉE à la
 * règle 2 : l'utilisateur fournit une maquette finie et accepte ce que la règle protège —
 * en échange, ses proportions sont exigées au gabarit près, car la règle 1 (recadrage
 * `slice`) devient destructrice sur une image dont le texte est placé.
 */

import type { CoverGeometry } from "@bookforge/shared";
import type { ComposedCover } from "./compose.js";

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

/* ------------------------------------------------------- couverture complète */

/**
 * Écart de proportions toléré entre une COUVERTURE COMPLÈTE et le gabarit full-wrap.
 *
 * 2 %, et le chiffre se déduit de ce que le recadrage détruit. Un FOND se recadre sans
 * dommage — c'est de la matière. Une couverture complète, elle, porte du texte PLACÉ :
 * son dos doit tomber sur la pliure, son titre dans la surface de sécurité. `slice`
 * recadre par le centre : à 2 % d'écart, la perte est d'environ 3 mm par bord — l'ordre
 * du fond perdu, invisible. Au-delà, le recadrage mange la marge de sécurité et le texte
 * du bord ; l'image est refusée AVEC les cotes exactes à fournir, pas au jugé.
 */
export const ECART_PROPORTIONS_MAX = 0.02;

/** Cotes d'export d'un gabarit, en pixels à 300 DPI — celles à donner au graphiste. */
export function cotesEnPixels(geometry: Pick<CoverGeometry, "widthMm" | "heightMm">): {
  largeurPx: number;
  hauteurPx: number;
} {
  return {
    largeurPx: Math.round((geometry.widthMm / 25.4) * 300),
    hauteurPx: Math.round((geometry.heightMm / 25.4) * 300),
  };
}

/**
 * Juge une COUVERTURE COMPLÈTE — une image qui porte déjà titre, dos et 4e, et que rien
 * ne sera composé par-dessus.
 *
 * Elle passe d'abord le juge du fond (`jugerFondImporte` : format, résolution), puis la
 * seule contrainte qui lui soit propre : ses PROPORTIONS. Le refus donne les cotes cibles
 * en millimètres ET en pixels : celui qui doit refaire l'image a besoin d'un nombre à
 * mettre dans son logiciel, pas d'un adjectif.
 */
export function jugerCouvertureComplete(input: {
  mimeType: string;
  largeurPx: number;
  hauteurPx: number;
  geometry: Pick<CoverGeometry, "widthMm" | "heightMm">;
}): VerdictFondImporte {
  const base = jugerFondImporte(input);
  if (!base.accepte) return base;

  const attendu = input.geometry.widthMm / input.geometry.heightMm;
  const reel = input.largeurPx / input.hauteurPx;
  const ecart = Math.abs(reel - attendu) / attendu;
  if (ecart > ECART_PROPORTIONS_MAX) {
    const cibles = cotesEnPixels(input.geometry);
    return {
      accepte: false,
      refus:
        `Proportions incompatibles avec le gabarit : votre image fait ` +
        `${input.largeurPx} × ${input.hauteurPx} px (rapport ${reel.toFixed(3)}), le ` +
        `full-wrap attend un rapport de ${attendu.toFixed(3)} — soit ` +
        `${input.geometry.widthMm} × ${input.geometry.heightMm} mm, ou ` +
        `${cibles.largeurPx} × ${cibles.hauteurPx} px à 300 DPI. Une couverture complète ` +
        `porte du texte placé : la recadrer déplacerait le dos hors de la pliure. ` +
        `Exportez l'image exactement à ces cotes, puis réimportez-la.`,
    };
  }
  return base;
}

/**
 * Compose le full-wrap d'une COUVERTURE COMPLÈTE : l'image, le cartouche du code-barres,
 * rien d'autre.
 *
 * Aucune couche de texte — c'est la définition du mode. Le cartouche blanc, lui, RESTE :
 * KDP imprime son code-barres par-dessus la 4e quoi qu'il arrive, et des barres posées
 * sur une illustration sombre ne se scannent pas. Le rectangle dit à l'imprimé ce que KDP
 * lui fera de toute façon ; le retirer ne rendrait pas la zone à l'illustration, il
 * cacherait seulement ce qui va s'y poser.
 */
export function composeCouvertureComplete(dataUri: string, geometry: CoverGeometry): ComposedCover {
  const arrondi = (valeur: number): number => Math.round(valeur * 100) / 100;
  const zone = geometry.barcodeZone;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${geometry.widthMm} ${geometry.heightMm}" ` +
    `width="${geometry.widthMm}mm" height="${geometry.heightMm}mm">` +
    `<g id="layer:background" data-panel="full-wrap" data-mode="couverture-complete">` +
    fondImporteEnSvg(dataUri, geometry) +
    `</g>` +
    `<g id="layer:barcode-cartouche" data-panel="back">` +
    `<rect x="${arrondi(zone.xMm)}" y="${arrondi(zone.yMm)}" ` +
    `width="${arrondi(zone.widthMm)}" height="${arrondi(zone.heightMm)}" fill="#ffffff"/></g>` +
    `<g id="layer:back.barcode-safe" data-panel="back"></g>` +
    `</svg>`;

  // La face avant hors fond perdu — le MÊME découpage que `composeCover` : c'est lui que
  // l'export ebook recadre, et deux définitions de la face divergeraient un jour.
  const frontX = geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm;
  return {
    svg,
    widthMm: geometry.widthMm,
    heightMm: geometry.heightMm,
    frontViewBox: {
      xMm: frontX,
      yMm: geometry.bleedMm,
      widthMm: geometry.pageWidthMm,
      heightMm: geometry.heightMm - 2 * geometry.bleedMm,
    },
  };
}
