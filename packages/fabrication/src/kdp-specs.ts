/**
 * La table KDP unique et versionnée (docs/11 §4.1) — JAMAIS de valeur en dur dans le code
 * de rendu. Toute cote physique du full-wrap (fond perdu, marges, épaisseur papier,
 * code-barres, seuil du texte de dos) vit ici, avec la date à laquelle elle a été
 * revérifiée contre la documentation KDP en vigueur — la même règle d'honnêteté que
 * l'annexe 99 applique à Virtual Voice.
 *
 * Zone ARGENT (CLAUDE.md) : un dos mal calculé, c'est un fichier rejeté par KDP ou un
 * texte coupé à la pliure sur un produit vendu. Les tests ont été écrits AVANT ce code.
 */

import { z } from "zod";

/**
 * Vérifiée le 2026-08-05 contre « Paperback cover creation guidelines »
 * (kdp.amazon.com, topic G201953020). Repères de docs/11 §4.1 confirmés, avec un
 * ajustement : KDP autorise le texte à 0,125 pouce de la coupe, mais ses gabarits
 * officiels réservent 0,25 — on applique la valeur des gabarits, plus stricte, jamais
 * moins que le minimum.
 */
export const KDP_SPECS = {
  verifiedAt: "2026-08-05",
  source: "https://kdp.amazon.com/en_US/help/topic/G201953020",
  /** Fond perdu sur les quatre bords extérieurs du full-wrap. */
  bleedIn: 0.125,
  /** Marge de sécurité du texte depuis toute coupe ou pliure (invariant §4.4 n° 2). */
  safetyMarginIn: 0.25,
  /** Dégagement du texte de dos de part et d'autre des pliures. */
  spineTextClearanceIn: 0.0625,
  /** « We only print spine text on books with MORE than 79 pages » ⇒ autorisé dès 80. */
  spineTextMinPageCount: 80,
  /** Un broché KDP fait au moins 24 pages — en dessous, rien à relier. */
  minPageCount: 24,
  /** Corps minimal de tout texte de couverture (points). */
  minCoverFontPt: 7,
  /** Épaisseur d'UNE page, par grammage — le dos est `pageCount × épaisseur`. */
  paperThicknessIn: {
    white: 0.002252,
    cream: 0.0025,
    "premium-color": 0.002347,
    "standard-color": 0.002252,
  },
  /** Gabarit du code-barres KDP, bas-droite du panneau arrière (docs/11 §4.4 n° 1). */
  barcode: { widthIn: 2, heightIn: 1.2, marginIn: 0.25 },
  /**
   * Couverture ebook : JPG RGB, < 50 Mo (docs/11 §3). PORTRAIT — docs/11 écrit
   * « 2560×1600 » dans l'ordre (grand côté, petit côté) ; la recommandation KDP est
   * 2 560 pixels de HAUT sur 1 600 de large, et une vignette couchée serait rejetée.
   */
  ebookCover: { width: 1600, height: 2560, maxBytes: 50 * 1024 * 1024 },
  /** Résolution du print — l'unique DPI de la chaîne de rendu. */
  printDpi: 300,
} as const;

export type PaperType = keyof typeof KDP_SPECS.paperThicknessIn;

const paperTypeSchema = z.enum(
  Object.keys(KDP_SPECS.paperThicknessIn) as [PaperType, ...PaperType[]],
);

const pageCountSchema = z
  .number()
  .int()
  .finite()
  .min(KDP_SPECS.minPageCount, `un broché KDP fait au moins ${KDP_SPECS.minPageCount} pages`);

/** Largeur du dos en pouces — `pageCount × épaisseur papier`, rien d'autre. */
export function spineWidthIn(pageCount: number, paper: PaperType): number {
  return (
    pageCountSchema.parse(pageCount) * KDP_SPECS.paperThicknessIn[paperTypeSchema.parse(paper)]
  );
}

/** Le texte de dos est-il autorisé pour ce nombre de pages ? Seuil KDP, jamais abaissé. */
export function spineTextAllowed(pageCount: number): boolean {
  return pageCount >= KDP_SPECS.spineTextMinPageCount;
}

const fullWrapInputSchema = z
  .object({
    trimWidthIn: z.number().finite().positive(),
    trimHeightIn: z.number().finite().positive(),
    pageCount: pageCountSchema,
    paper: paperTypeSchema,
  })
  .strict();

export interface PanelGeometry {
  /** Abscisse du bord gauche du panneau, depuis le bord gauche du full-wrap (pouces). */
  xIn: number;
  widthIn: number;
}

export interface FullWrapDimensions {
  widthIn: number;
  heightIn: number;
  spineIn: number;
  /** De gauche à droite : panneau ARRIÈRE, dos, face AVANT (docs/11 §4.1). */
  panels: { back: PanelGeometry; spine: PanelGeometry; front: PanelGeometry };
  spineTextAllowed: boolean;
  trimWidthIn: number;
  trimHeightIn: number;
}

/**
 * La géométrie du full-wrap : `largeur = 2 × page + dos + 2 × fond perdu`,
 * `hauteur = page + 2 × fond perdu`. L'origine est le coin HAUT-GAUCHE du document,
 * fonds perdus compris — la convention SVG, celle du rendu.
 */
export function fullWrapDimensions(input: z.input<typeof fullWrapInputSchema>): FullWrapDimensions {
  const { trimWidthIn, trimHeightIn, pageCount, paper } = fullWrapInputSchema.parse(input);
  const spineIn = spineWidthIn(pageCount, paper);
  const { bleedIn } = KDP_SPECS;
  return {
    widthIn: 2 * trimWidthIn + spineIn + 2 * bleedIn,
    heightIn: trimHeightIn + 2 * bleedIn,
    spineIn,
    panels: {
      back: { xIn: bleedIn, widthIn: trimWidthIn },
      spine: { xIn: bleedIn + trimWidthIn, widthIn: spineIn },
      front: { xIn: bleedIn + trimWidthIn + spineIn, widthIn: trimWidthIn },
    },
    spineTextAllowed: spineTextAllowed(pageCount),
    trimWidthIn,
    trimHeightIn,
  };
}

export interface BarcodeZone {
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
}

/**
 * La zone réservée au code-barres KDP : bas-droite du panneau ARRIÈRE, en retrait de la
 * marge du gabarit. C'est CETTE zone que l'invariant n° 1 de docs/11 §4.4 protège — aucune
 * couche visible ne doit l'intersecter.
 */
export function barcodeZone(wrap: FullWrapDimensions): BarcodeZone {
  const { widthIn, heightIn, marginIn } = KDP_SPECS.barcode;
  const back = wrap.panels.back;
  return {
    xIn: back.xIn + back.widthIn - marginIn - widthIn,
    yIn: wrap.heightIn - KDP_SPECS.bleedIn - marginIn - heightIn,
    widthIn,
    heightIn,
  };
}

/** L'unique conversion pouces → pixels de la chaîne de rendu, arrondie au pixel entier. */
export function inchesToPixels(inches: number, dpi: number = KDP_SPECS.printDpi): number {
  return Math.round(z.number().finite().parse(inches) * z.number().finite().positive().parse(dpi));
}
