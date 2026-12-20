/**
 * Transmission de la recette de style (4a.3-B, D-195). Module pur.
 *
 * La recette est une MANIÈRE d'écrire (ouverture, moteur, nombre d'histoires, place du principe,
 * fin). Elle ne porte jamais un titre ni un nom d'auteur : ceux-ci vivent dans
 * `analysisSources` du profil, qui ne traverse pas la frontière du prompt.
 */
import type { RecetteStyle } from "@bookforge/shared";

/**
 * `{{`, `}}` et caractères de contrôle hors du texte, répété jusqu'à stabilité (`{{{{` donnait
 * `{ {{ {`). Le texte d'un profil ne doit rien injecter dans un gabarit.
 */
export function neutraliser(texte: string): string {
  let courant = texte.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  for (;;) {
    const suivant = courant.replace(/\{\{/g, "{ {").replace(/\}\}/g, "} }");
    if (suivant === courant) return courant;
    courant = suivant;
  }
}

const pluriel = (n: number): string => `${n} histoire${n > 1 ? "s" : ""}`;

function texteHistoires(plage: RecetteStyle["histoiresParChapitre"]): string {
  if (plage.max === 0) return "aucune histoire racontée dans un chapitre";
  if (plage.min === plage.max) return `exactement ${pluriel(plage.max)} par chapitre`;
  return `de ${plage.min} à ${pluriel(plage.max)} par chapitre`;
}

/**
 * La recette en texte français, sans aucun nom. Déterministe. `sansOuverture` : E3 ne reçoit pas
 * le champ « Ouverture », l'ouverture étant déjà écrite et recopiée (PR 62, point 5).
 */
export function recettePourPrompt(
  recette: RecetteStyle,
  options: { sansOuverture?: boolean } = {},
): string {
  return neutraliser(
    [
      "RECETTE DE STYLE DE CE LIVRE (une manière d'écrire, pas un texte à recopier) :",
      ...(options.sansOuverture === true ? [] : [`- Ouverture : ${recette.ouverture}`]),
      `- Moteur : ${recette.moteur}`,
      `- Histoires : ${texteHistoires(recette.histoiresParChapitre)}`,
      `- Place du principe : ${recette.placeDuPrincipe}`,
      `- Fin : ${recette.fin}`,
    ].join("\n"),
  );
}

/**
 * La plage d'histoires RÉSERVABLES par chapitre : une histoire ne sert qu'à un chapitre, donc le
 * minimum de la recette ne peut pas dépasser ce que R4 a fourni, réparti sur les chapitres. Le
 * maximum ne baisse jamais.
 */
export function plageHistoires(
  plage: RecetteStyle["histoiresParChapitre"],
  histoiresConnues: number,
  chapitres: number,
): { min: number; max: number } {
  const possible = chapitres > 0 ? Math.floor(histoiresConnues / chapitres) : 0;
  return { min: Math.min(plage.min, possible), max: plage.max };
}
