/**
 * LES FORMATS DE PAPIER du studio : UNE seule liste, lue par la page Réglages et par
 * l'assistant « Nouveau livre ». Module PUR (le navigateur l'importe).
 *
 * Les clés sont gardées par `papiers.test.ts` contre `TRIM_FORMAT_IDS` du moteur : le studio
 * n'affiche que des formats que le moteur connaît.
 */
export interface FormatPapier {
  readonly cle: string;
  readonly libelle: string;
}

export const FORMATS_PAPIER = [
  { cle: "4.33x7.09", libelle: "4,33 × 7,09 pouces (11 × 18 cm), format poche" },
  { cle: "5x8", libelle: "5 × 8 pouces (12,7 × 20,3 cm), petit livre" },
  { cle: "5.5x8.5", libelle: "5,5 × 8,5 pouces (14 × 21,6 cm), le plus courant" },
  { cle: "6x9", libelle: "6 × 9 pouces (15,2 × 22,9 cm), grand format" },
] as const satisfies readonly FormatPapier[];

export type ClePapier = (typeof FORMATS_PAPIER)[number]["cle"];
export const FORMAT_PAPIER_DEFAUT: ClePapier = "5.5x8.5";
export const CLES_PAPIER = FORMATS_PAPIER.map((f) => f.cle) as [ClePapier, ...ClePapier[]];
