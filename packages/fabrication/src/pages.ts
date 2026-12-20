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
import { FormatInconnuError, type TrimFormatId } from "./formats.js";
import { KDP_SPECS, type PaperType } from "./kdp-specs.js";

/**
 * Mots de texte courant par page d'un 6×9 au thème print — MESURÉ SUR DEUX LIVRES (D-157).
 *
 * Valait 300, calibré sur le seul Livre d'Or : 5 263 mots, 12 pièces, 38 pages réelles. À
 * cette taille le modèle colle à une page près — mais le terme « par mot » n'y pèse presque
 * rien, l'essentiel du compte venant des ouvertures de pièces. Le premier VRAI livre l'a pris
 * en défaut : « Le Second », 19 405 mots et 19 pièces, pagine **121 pages** quand l'estimation
 * en annonçait **92**. Vingt-neuf pages d'écart, très au-delà de la tolérance de dos (±8), et
 * la fabrication print a rejeté le full-wrap — à raison : le dos aurait été faux à
 * l'impression.
 *
 * 215 est la valeur qui satisfait les DEUX mesures : « Le Second » à −3 pages, le Livre d'Or
 * à +6, l'un et l'autre dans la tolérance. Ce n'est pas une moyenne de confort — c'est la
 * plage où les deux points tiennent ensemble.
 *
 * Ce que cette constante reste : une estimation calibrée sur deux livres. Un troisième, d'une
 * densité différente, peut la prendre en défaut à son tour. La vraie robustesse serait que la
 * couverture apprenne le compte RÉEL mesuré par le PDF intérieur au lieu de le deviner — voir
 * D-157 pour pourquoi le dépôt ne sait pas encore le faire.
 */
export const WORDS_PER_PRINT_PAGE = 215;

/**
 * Coût moyen d'UNE ouverture de pièce. RECALIBRÉ pour l'imposition D-089 (option B,
 * arbitrage de Will) : seules les pièces de STRUCTURE ouvrent en belle page, les
 * liminaires coulent recto ou verso — le coût moyen tombe de 2 (ouverture + demi-blanche
 * systématique) à ~1,2 (l'ouverture, plus la blanche occasionnelle des chapitres). Mesuré
 * sur le Livre d'Or : 38 pages réelles là où l'ancienne imposition en donnait 46.
 */
export const PAGES_PER_PIECE_OPENING = 1.2;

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
 * Estimation PAR FORMAT (tâche 6.10, D-188), étalonnée sur 60 rendus réels (`pages.mesures.ts`).
 *
 * Ce que les rendus ont montré : un chapitre s'ouvre sur un recto, donc il occupe un nombre
 * PAIR de pages. Le modèle « mots ÷ mots par page + pièces × coût moyen » (celui d'avant)
 * ne tient pas : à mots égaux, le nombre de pages saute de 40 selon la longueur des
 * chapitres. Le modèle retenu compte, pour des chapitres de taille égale,
 * `2 × ⌈mots du chapitre ÷ (2 × mots par page)⌉` pages par chapitre, plus un forfait de pages
 * fixes (liminaires et fin). Sur les 15 rendus de chaque format, l'écart maximal est de 3
 * pages (5×8 et 6×9), 7 (poche) et 8 (5,5×8,5).
 *
 * `motsParPage` : mots de texte courant d'une page pleine du format. `pagesFixes` : pages
 * hors chapitres (faux-titre, copyright, avertissement, message, fin).
 */
export interface ParametresPages {
  motsParPage: number;
  pagesFixes: number;
}

export const PARAMETRES_PAGES: Readonly<Record<TrimFormatId, ParametresPages>> = {
  "5x8": { motsParPage: 225, pagesFixes: 9 },
  "5.5x8.5": { motsParPage: 248, pagesFixes: 4 },
  "6x9": { motsParPage: 263, pagesFixes: 9 },
  "4.33x7.09": { motsParPage: 225, pagesFixes: 13 },
};

/**
 * Pièces qui ne sont pas des chapitres dans le compte `assembledPieceCount` : faux-titre,
 * copyright, avertissement, message aux lecteurs (les quatre du livre de test).
 */
export const PIECES_HORS_CHAPITRES = 4;
/** Mots des pièces hors chapitres (avertissement et message du livre de test). */
const MOTS_HORS_CHAPITRES = 300;

/**
 * Estimation, bornée par le minimum KDP. `assembledPieceCount` est le nombre de pièces
 * du livre ASSEMBLÉ (liminaires comprises — docs/09 §1) : chacune ouvre sur un recto et
 * pèse bien plus qu'une simple page de texte.
 *
 * `trimFormat` absent = livre d'avant le choix du format : le calcul historique (6×9, D-157),
 * inchangé. Un format inconnu est refusé, jamais ramené au 6×9.
 */
export function estimatePageCount(
  totalWords: number,
  assembledPieceCount: number = DEFAULT_ASSEMBLED_PIECES,
  trimFormat?: TrimFormatId,
): number {
  const mots = z.number().finite().nonnegative().parse(totalWords);
  const pieces = z.number().int().finite().nonnegative().parse(assembledPieceCount);
  if (trimFormat !== undefined) return estimerParFormat(mots, pieces, trimFormat);
  // `ceil` sur la SOMME : le coût d'ouverture est fractionnaire depuis D-089 (1,2 page
  // par pièce en moyenne), et un compte de pages n'est jamais une fraction.
  return Math.max(
    KDP_SPECS.minPageCount,
    Math.ceil(
      Math.ceil(mots / WORDS_PER_PRINT_PAGE) + pieces * PAGES_PER_PIECE_OPENING + FIXED_FRONT_PAGES,
    ),
  );
}

function estimerParFormat(mots: number, pieces: number, trimFormat: TrimFormatId): number {
  if (!Object.hasOwn(PARAMETRES_PAGES, trimFormat)) throw new FormatInconnuError(trimFormat);
  const { motsParPage, pagesFixes } = PARAMETRES_PAGES[trimFormat];
  const chapitres = Math.max(1, pieces - PIECES_HORS_CHAPITRES);
  const motsParChapitre = Math.max(0, mots - MOTS_HORS_CHAPITRES) / chapitres;
  const pagesParChapitre = 2 * Math.ceil(motsParChapitre / (2 * motsParPage));
  return Math.max(KDP_SPECS.minPageCount, pagesFixes + chapitres * pagesParChapitre);
}
