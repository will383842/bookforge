/**
 * Les deux modules de `packages/shared` dont l'onglet a besoin dans le NAVIGATEUR.
 *
 * L'entrée `@bookforge/shared` tire `node:fs` (chemins, journal) : la mettre dans un composant
 * client casse la compilation. `langues.ts` et `console/commandes.ts` sont purs (ni fichier ni
 * réseau). `packages/shared` n'expose pas de sous-chemin pour eux et n'est pas dans mes
 * fichiers : l'import relatif est le repli, à remplacer par un sous-chemin le jour où il existe
 * (voir D-186, partie Langues).
 */
export { LANGUES, chercherLangue } from "../../../../../packages/shared/src/langues";
export { commandeSchema } from "../../../../../packages/shared/src/console/commandes";
