/**
 * Estimation du nombre de pages du broché (docs/13 §2 : 6×9", N&B).
 *
 * Le compte FINAL sort du PDF intérieur — « le `pageCount` final conditionne à la fois
 * le dos et l'autorisation du texte de dos », et « la fabrication rejette un
 * `CoverDesign` dont le `pageCount` de référence diffère de celui du PDF intérieur ».
 * Cette estimation sert au studio couverture AVANT fabrication ; elle est archivée avec
 * la composition précisément pour que ce rejet soit possible.
 *
 * RECALIBRÉE sur la pagination RÉELLE (Paged.js, thème print.css, lot 6) : le premier
 * modèle « mots ÷ 280 + 12 » ignorait ce qui domine un livre court — chaque pièce ouvre
 * sur un RECTO (page de titre de pièce + blanche éventuelle, docs/09 §3), et le corps
 * réel tient ~300 mots/page en 10,5 pt interligné 18 pt. Le Livre d'Or assemblé
 * (5 263 mots, 12 pièces + titre + copyright) pagine 46 pages ; l'ancien modèle disait
 * 31 — et le rejet du full-wrap s'est déclenché, à raison.
 */

import { z } from "zod";
import { KDP_SPECS, type PaperType } from "./kdp-specs.js";

/** Mots de texte courant par page d'un 6×9 au thème print (mesuré, pas supposé). */
export const WORDS_PER_PRINT_PAGE = 300;

/** Coût moyen d'UNE ouverture de pièce : page d'ouverture + demi-blanche recto (mesuré). */
export const PAGES_PER_PIECE_OPENING = 2;

/** Pages fixes hors pièces : faux-titre/titre, copyright, garde de fin. */
export const FIXED_FRONT_PAGES = 4;

/** Nombre de pièces TYPIQUE d'un livre assemblé quand l'appelant ne le connaît pas. */
export const DEFAULT_ASSEMBLED_PIECES = 13;

/** Le format unique du print V1 (docs/13 §2) : broché 6×9 pouces, intérieur N&B. */
export const DEFAULT_TRIM: { trimWidthIn: number; trimHeightIn: number; paper: PaperType } = {
  trimWidthIn: 6,
  trimHeightIn: 9,
  paper: "white",
};

/**
 * Estimation, bornée par le minimum KDP. `assembledPieceCount` est le nombre de pièces
 * du livre ASSEMBLÉ (liminaires comprises — docs/09 §1) : chacune ouvre sur un recto et
 * pèse bien plus qu'une simple page de texte.
 */
export function estimatePageCount(
  totalWords: number,
  assembledPieceCount: number = DEFAULT_ASSEMBLED_PIECES,
): number {
  const mots = z.number().finite().nonnegative().parse(totalWords);
  const pieces = z.number().int().finite().nonnegative().parse(assembledPieceCount);
  return Math.max(
    KDP_SPECS.minPageCount,
    Math.ceil(mots / WORDS_PER_PRINT_PAGE) + pieces * PAGES_PER_PIECE_OPENING + FIXED_FRONT_PAGES,
  );
}
