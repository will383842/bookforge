/**
 * Les deux gestes de dossier que le kit KDP (`kdp-kit.ts`) et le paquet web
 * (`web-package.ts`) font tous les deux, et qu'aucun des deux ne doit refaire à sa façon.
 *
 * **1. Composer un chemin de sortie sans jamais sortir du dossier.** `join(dossier, nom)`
 * résout les `..` sans se plaindre : un nom de fichier venu de l'appelant (les captures du
 * kit portent le leur) suffisait à écrire À CÔTÉ du kit, et le manifeste annonçait ensuite le
 * chemin échappé comme faisant partie du kit. `assertSafeSegment` et `assertInsideRoot`
 * (packages/shared) existent exactement pour cela : le premier refuse le segment, le second
 * vérifie le résultat. Les deux, parce qu'ils ne se recouvrent pas — un segment sain composé
 * sur un dossier lui-même relatif peut encore surprendre.
 *
 * **2. Retirer les fichiers de la génération précédente avant d'écrire ceux de celle-ci.**
 * Le cycle normal réécrit DANS LE MÊME DOSSIER (docs/15 §2 : une mise à jour ne crée pas un
 * nouveau titre). Sans purge, une régénération qui ne produit plus une pièce laisse celle de
 * l'édition d'avant à côté d'un README qui affirme qu'elle n'existe pas. Deux fichiers
 * contradictoires, et c'est toujours le fichier qu'on croit — c'est un EPUB périmé qu'on
 * téléverse chez Amazon, et un `INCOMPLET.md` qui survit à la saisie de l'ASIN.
 *
 * La purge ne touche QUE les noms que le module gère et sait nommer : elle n'efface jamais un
 * dossier reçu en paramètre dans son ensemble. Un appelant qui se tromperait de répertoire
 * perdrait alors tout ce qui s'y trouve, et « effacer le dossier » n'est pas une correction
 * acceptable pour « ne pas laisser de fichier périmé ».
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { assertInsideRoot, assertSafeSegment } from "@bookforge/shared";

/**
 * Chemin d'un fichier DANS `dossier`, ou lève.
 *
 * Chaque segment est validé (ni séparateur, ni `..`, ni chemin absolu, ni octet nul), puis le
 * chemin composé est vérifié comme restant sous `dossier`.
 */
export function cheminDansDossier(dossier: string, ...segments: string[]): string {
  for (const segment of segments) {
    assertSafeSegment(segment, "Nom de fichier de sortie");
  }
  return assertInsideRoot(dossier, join(dossier, ...segments));
}

/**
 * Vrai si `nom` peut désigner un fichier de sortie sûr — sans lever. Sert aux frontières zod,
 * où une exception brute masquerait les autres erreurs de validation de la même entrée.
 */
export function estNomDeSortieSur(nom: string): boolean {
  try {
    assertSafeSegment(nom, "Nom de fichier de sortie");
    return true;
  } catch {
    return false;
  }
}

/**
 * Retire du dossier les entrées GÉRÉES par le module appelant, avant qu'il ne réécrive les
 * siennes. Les noms sont des segments simples : un fichier, ou un sous-dossier retiré en
 * entier (les captures du kit, `contenu-a-plus/`). Une entrée absente n'est pas une erreur —
 * la première génération purge un dossier vide.
 */
export function purgerFichiersGeres(dossier: string, noms: readonly string[]): void {
  for (const nom of noms) {
    rmSync(cheminDansDossier(dossier, nom), { recursive: true, force: true });
  }
}
