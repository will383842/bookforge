/**
 * Les types de livre proposés à l'auteur (tâche 4a.1) : une clé stable, un libellé pour
 * l'écran, le moule éditorial qui structure le livre.
 *
 * AUCUN moule nouveau : quatre types partagent `essai` et se distinguent par la recette de
 * style (tâche 4a.3). La fiction n'est volontairement pas listée.
 */

import type { MOLD_KEYS } from "../schemas/common";

type MoldKey = (typeof MOLD_KEYS)[number];

export const TYPES_DE_LIVRE = [
  { cle: "guide-pratique", libelle: "Guide pratique", moule: "guide" },
  { cle: "business-direct", libelle: "Business direct", moule: "guide" },
  { cle: "histoires-et-lecons", libelle: "Histoires et leçons", moule: "essai" },
  { cle: "principes-de-vie", libelle: "Principes de vie", moule: "essai" },
  { cle: "changer-sa-facon-de-voir", libelle: "Changer sa façon de voir", moule: "essai" },
  { cle: "histoire-vraie", libelle: "Histoire vraie", moule: "essai" },
] as const satisfies readonly { cle: string; libelle: string; moule: MoldKey }[];

export type TypeDeLivre = (typeof TYPES_DE_LIVRE)[number];
export type TypeDeLivreCle = TypeDeLivre["cle"];

export const TYPE_DE_LIVRE_CLES = TYPES_DE_LIVRE.map((t) => t.cle) as [
  TypeDeLivreCle,
  ...TypeDeLivreCle[],
];

export function typeDeLivre(cle: TypeDeLivreCle): TypeDeLivre {
  return TYPES_DE_LIVRE.find((t) => t.cle === cle)!;
}
