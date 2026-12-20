/**
 * Contrôles MÉCANIQUES de l'essai. Trois états seulement : « réussi », « échec », « non
 * fait ». Un contrôle qui n'a pas tourné (arrêt au plafond, passage non réécrit) vaut
 * « non fait » — jamais « réussi ».
 */

import { contientMotsEntiers, controleInspiration, normaliser } from "@bookforge/shared";
import type { Controle, EtatControle } from "@bookforge/shared";

/** La règle d'inspiration vit dans `@bookforge/shared` : ici, seulement ré-exportée. */
export { contientMotsEntiers, controleInspiration, normaliser };
export type { Controle, EtatControle };

/** Première ligne titre (`# …`) d'un texte, sans le dièse ; `undefined` s'il n'y en a pas. */
export function titreDuTexte(texte: string): string | undefined {
  const ligne = texte.split(/\r?\n/).find((l) => l.trim() !== "");
  const m = ligne === undefined ? null : /^#{1,6}\s+(.*\S)\s*$/.exec(ligne);
  return m?.[1];
}

/** Titre jamais changé : le titre du passage ET (s'il y figure) celui du livre. */
export function controleTitre(
  nom: string,
  original: string,
  reecrit: string | undefined,
  titreLivre: string,
): Controle {
  if (reecrit === undefined) {
    return { nom, etat: "non fait", detail: "Passage non réécrit : titre non vérifié." };
  }
  const avant = titreDuTexte(original);
  const apres = titreDuTexte(reecrit);
  if (avant !== apres) {
    return {
      nom,
      etat: "echec",
      detail: `Titre changé : « ${avant ?? "(aucun)"} » devient « ${apres ?? "(aucun)"} ».`,
    };
  }
  if (original.includes(titreLivre) && !reecrit.includes(titreLivre)) {
    return { nom, etat: "echec", detail: `Le titre du livre « ${titreLivre} » a disparu.` };
  }
  return { nom, etat: "reussi", detail: "Titre identique à l'original." };
}
