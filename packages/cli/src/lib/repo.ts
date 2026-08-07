/** Localisation de la racine du dépôt (le CLI est lancé depuis n'importe où). */

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findRepoRoot } from "@bookforge/shared";

/**
 * La recherche elle-même vit dans `@bookforge/shared` : le worker en a besoin pour la même
 * raison (trouver `docker-compose.yml` au moment de sauvegarder), et deux heuristiques de
 * localisation qui divergent donnent une sauvegarde qui cherche son compose ailleurs.
 */
export { findRepoRoot };

/** Racine du dépôt déduite de l'emplacement de ce module. */
export function repoRoot(): string {
  return findRepoRoot(dirname(fileURLToPath(import.meta.url)));
}
