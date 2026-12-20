/**
 * LE LANCEMENT est-il branché ? (tâche 3.8d, point 9)
 *
 * L'envoi d'une commande passe par `lib/source/actions.ts` (tâche 3.8b) et par le workflow
 * `livre.yml` (tâche 3.3). Ni l'un ni l'autre n'existe sur cette branche. Tant que c'est
 * vrai, l'écran n'affiche AUCUN bouton « Lancer le livre » : un bouton sans effet serait
 * factice. Quand 3.8b est fusionnée, ce drapeau passe à `true` dans le commit qui branche
 * `envoyerCommande` ; `lancement.test.ts` est alors à adapter, en le disant.
 */
export const MESSAGE_LANCEMENT_ABSENT =
  "Ton livre est prêt. Le lancement n'est pas encore branché.";

export function lancementBranche(): boolean {
  return false;
}
