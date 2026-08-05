/**
 * Estimation du nombre de pages du broché (docs/13 §2 : 6×9", N&B).
 *
 * Le compte FINAL sort du PDF intérieur (lot 6) — « le `pageCount` final conditionne à la
 * fois le dos et l'autorisation du texte de dos », et « la fabrication rejette un
 * `CoverDesign` dont le `pageCount` de référence diffère de celui du PDF intérieur ».
 * Cette estimation sert au studio couverture AVANT fabrication ; elle est archivée avec la
 * composition précisément pour que ce rejet soit possible.
 */

import { z } from "zod";
import { KDP_SPECS, type PaperType } from "./kdp-specs.js";

/** Mots par page d'un 6×9 empagé selon docs/13 §2 (60-70 signes/ligne) — repère mesuré. */
export const WORDS_PER_PRINT_PAGE = 280;

/** Pages hors corps : liminaires, sommaire, pages légales, Essentiel, lexique compacts. */
export const FRONT_BACK_MATTER_PAGES = 12;

/** Le format unique du print V1 (docs/13 §2) : broché 6×9 pouces, intérieur N&B. */
export const DEFAULT_TRIM: { trimWidthIn: number; trimHeightIn: number; paper: PaperType } = {
  trimWidthIn: 6,
  trimHeightIn: 9,
  paper: "white",
};

/** Estimation, bornée par le minimum KDP — jamais moins de 24 pages. */
export function estimatePageCount(totalWords: number): number {
  const mots = z.number().finite().nonnegative().parse(totalWords);
  return Math.max(
    KDP_SPECS.minPageCount,
    Math.ceil(mots / WORDS_PER_PRINT_PAGE) + FRONT_BACK_MATTER_PAGES,
  );
}
