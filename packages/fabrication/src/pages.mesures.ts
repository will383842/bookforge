/**
 * Mesures du rendu RÉEL qui étalonnent l'estimation des pages (tâche 6.10, D-188).
 *
 * Chaque ligne : un livre de test rendu par la chaîne réelle (HTML → Paged.js → Chromium →
 * PDF, thème print, gouttière stabilisée par `stabiliserGouttiere`) et son nombre de pages.
 * Cinq tailles (≈ 5 000, 12 000, 25 000, 38 000 et 50 000 mots) × trois structures
 * (chapitres d'environ 800, 1 500 et 3 000 mots) × les quatre formats = 60 rendus.
 *
 * Le texte est SYNTHÉTIQUE (mots français courts et longs tirés au hasard, mot moyen de
 * 5 lettres, paragraphes de 40 à 90 mots, un intertitre tous les sept paragraphes) : voir
 * D-188 pour ce que cela ne prouve pas. Le générateur est dans
 * `print/etalonnage-pages.ts`, la même fonction que celle du test d'intégration.
 *
 * Forme : [format, mots réels, pièces (liminaires comprises, faux-titre et copyright
 * inclus), pages du PDF intérieur].
 */

import type { TrimFormatId } from "./formats.js";

export interface MesureRendu {
  format: TrimFormatId;
  mots: number;
  pieces: number;
  pages: number;
}

const LIGNES: readonly (readonly [TrimFormatId, number, number, number])[] = [
  ["5x8", 5342, 6, 31],
  ["5x8", 5343, 7, 32],
  ["5x8", 5340, 10, 32],
  ["5x8", 12390, 8, 63],
  ["5x8", 12402, 12, 71],
  ["5x8", 12396, 19, 70],
  ["5x8", 25480, 12, 120],
  ["5x8", 25511, 21, 145],
  ["5x8", 25478, 35, 134],
  ["5x8", 38578, 17, 191],
  ["5x8", 38606, 29, 209],
  ["5x8", 38613, 52, 204],
  ["5x8", 50660, 21, 247],
  ["5x8", 50697, 37, 273],
  ["5x8", 50709, 67, 264],
  ["5.5x8.5", 5342, 6, 28],
  ["5.5x8.5", 5343, 7, 31],
  ["5.5x8.5", 5340, 10, 32],
  ["5.5x8.5", 12390, 8, 56],
  ["5.5x8.5", 12402, 12, 60],
  ["5.5x8.5", 12396, 19, 68],
  ["5.5x8.5", 25480, 12, 108],
  ["5.5x8.5", 25511, 21, 112],
  ["5.5x8.5", 25478, 35, 134],
  ["5.5x8.5", 38578, 17, 164],
  ["5.5x8.5", 38606, 29, 204],
  ["5.5x8.5", 38613, 52, 202],
  ["5.5x8.5", 50660, 21, 212],
  ["5.5x8.5", 50697, 37, 267],
  ["5.5x8.5", 50709, 67, 264],
  ["6x9", 5342, 6, 28],
  ["6x9", 5343, 7, 30],
  ["6x9", 5340, 10, 32],
  ["6x9", 12390, 8, 55],
  ["6x9", 12402, 12, 56],
  ["6x9", 12396, 19, 67],
  ["6x9", 25480, 12, 104],
  ["6x9", 25511, 21, 110],
  ["6x9", 25478, 35, 134],
  ["6x9", 38578, 17, 163],
  ["6x9", 38606, 29, 158],
  ["6x9", 38613, 52, 202],
  ["6x9", 50660, 21, 211],
  ["6x9", 50697, 37, 208],
  ["6x9", 50709, 67, 264],
  ["4.33x7.09", 5342, 6, 32],
  ["4.33x7.09", 5343, 7, 32],
  ["4.33x7.09", 5340, 10, 32],
  ["4.33x7.09", 12390, 8, 64],
  ["4.33x7.09", 12402, 12, 71],
  ["4.33x7.09", 12396, 19, 70],
  ["4.33x7.09", 25480, 12, 121],
  ["4.33x7.09", 25511, 21, 145],
  ["4.33x7.09", 25478, 35, 134],
  ["4.33x7.09", 38578, 17, 192],
  ["4.33x7.09", 38606, 29, 209],
  ["4.33x7.09", 38613, 52, 208],
  ["4.33x7.09", 50660, 21, 248],
  ["4.33x7.09", 50697, 37, 274],
  ["4.33x7.09", 50709, 67, 272],
];

export const MESURES_RENDU_REEL: readonly MesureRendu[] = LIGNES.map(
  ([format, mots, pieces, pages]) => ({ format, mots, pieces, pages }),
);
