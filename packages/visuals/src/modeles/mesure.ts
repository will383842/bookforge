/**
 * Mesure et coupure du texte sur la largeur RÉELLE d'IBM Plex Sans embarquée.
 *
 * Les avances viennent de `largeurs-police.ts`, mesurées dans Chromium sur les mêmes fichiers
 * woff2 que ceux qui sont embarqués dans le SVG. Le crénage n'est pas modélisé : une marge de
 * 2 % le couvre, du bon côté (on surestime).
 */

import { LARGEURS_PLEX } from "./largeurs-police.js";

export type Graisse = 400 | 600 | 700;
const MARGE_CRENAGE = 1.02;

/** Le texte ne tient pas, et ne sera ni tronqué ni rétréci : on dit combien en retirer. */
export class TexteTropLongError extends Error {
  constructor(
    readonly idTexte: string,
    readonly caracteres: number,
    readonly caracteresARetirer: number,
    raison: string,
  ) {
    super(
      `Le texte « ${idTexte} » (${caracteres} caractères) ne tient pas : ${raison} ` +
        `Retire ${caracteresARetirer} caractère${caracteresARetirer > 1 ? "s" : ""} au moins.`,
    );
    this.name = "TexteTropLongError";
  }
}

/**
 * NFC (un accent = un seul signe), puis les espaces insécables fines, absentes de la police,
 * sont ramenées à l'insécable.
 */
export function normaliser(texte: string): string {
  return texte.normalize("NFC").replace(/[\u202f\u2009]/g, "\u00a0");
}

function avance(code: number, graisse: Graisse, idTexte: string): number {
  const v = LARGEURS_PLEX[graisse][code];
  if (v === undefined) {
    throw new Error(
      `Le texte « ${idTexte} » contient un caractère que la police des schémas ne sait pas ` +
        `dessiner : « ${String.fromCodePoint(code)} » (U+${code.toString(16).toUpperCase().padStart(4, "0")}). ` +
        `Remplace-le par des mots.`,
    );
  }
  return v;
}

/** Largeur d'une chaîne, dans l'unité de `taille`. */
export function largeurTexte(
  texte: string,
  graisse: Graisse,
  taille: number,
  idTexte = "?",
): number {
  let somme = 0;
  for (const c of normaliser(texte)) somme += avance(c.codePointAt(0) ?? 0, graisse, idTexte);
  return (somme / 1000) * taille * MARGE_CRENAGE;
}

/**
 * Coupe en lignes de largeur ≤ `largeur`. Coupe aux espaces ordinaires seulement (jamais à
 * l'insécable). Un mot seul plus large que la ligne n'est pas coupé : erreur nommée.
 */
export function couper(
  texte: string,
  idTexte: string,
  largeur: number,
  graisse: Graisse,
  taille: number,
): string[] {
  const mots = normaliser(texte)
    .split(/ +/)
    .filter((m) => m !== "");
  const lignes: string[] = [];
  let courante = "";
  for (const mot of mots) {
    const lm = largeurTexte(mot, graisse, taille, idTexte);
    if (lm > largeur) {
      const moyenne = lm / [...mot].length;
      const exces = Math.ceil((lm - largeur) / moyenne);
      throw new TexteTropLongError(
        idTexte,
        [...texte].length,
        exces,
        `le mot « ${mot} » est plus large que la ligne et n'est pas coupé.`,
      );
    }
    const essai = courante === "" ? mot : `${courante} ${mot}`;
    if (courante === "" || largeurTexte(essai, graisse, taille, idTexte) <= largeur)
      courante = essai;
    else {
      lignes.push(courante);
      courante = mot;
    }
  }
  if (courante !== "") lignes.push(courante);
  return lignes;
}
