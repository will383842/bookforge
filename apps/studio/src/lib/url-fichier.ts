/**
 * L'URL par laquelle un fichier produit devient visible dans le navigateur.
 *
 * Les livrables vivent sous `~/BookForge/`, hors du dossier public : un navigateur ne peut
 * PAS ouvrir `C:\Users\…\assets\couverture-ebook.jpg`, ce chemin n'est pas une URL. Ils
 * passent tous par la route `/fichier`, dont `lib/fichier-servi` dit ce qu'elle accepte.
 *
 * Cette fonction existe parce que la construction de l'URL était recopiée dans quatre
 * écrans — et OUBLIÉE dans le cinquième. `VignetteCouverture` posait le chemin brut dans
 * `src`, sous un commentaire qui affirmait pourtant que le fichier « est servi par la route
 * `/fichier` ». La grille de la bibliothèque — le premier écran du produit — montrait donc
 * une image cassée pour chaque livre AYANT une couverture, et sa jolie maquette de repli
 * pour chaque livre n'en ayant pas : l'échec avait l'air d'un succès, et le succès d'un
 * échec.
 *
 * Aucun import de `node:` ici, volontairement : `feuilleter` est un composant client, et
 * `fichier-servi` (qui résout des chemins) ne peut pas y être importé.
 */
export function urlDuFichier(chemin: string): string {
  return `/fichier?chemin=${encodeURIComponent(chemin)}`;
}
