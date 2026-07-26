/** Localisation de la racine du dépôt (le CLI est lancé depuis n'importe où). */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Remonte les répertoires jusqu'à trouver le `package.json` racine du monorepo
 * (celui qui déclare `"name": "bookforge"`).
 */
export function findRepoRoot(startDir: string): string {
  let current = resolve(startDir);
  for (let depth = 0; depth < 12; depth += 1) {
    const candidate = join(current, "package.json");
    if (existsSync(candidate)) {
      try {
        const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { name?: string };
        if (parsed.name === "bookforge") return current;
      } catch {
        // package.json illisible : on continue de remonter.
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  // Repli : le CLI vit dans <repo>/packages/cli/src/... — 3 niveaux au-dessus de src.
  return resolve(startDir);
}

/** Racine du dépôt déduite de l'emplacement de ce module. */
export function repoRoot(): string {
  return findRepoRoot(dirname(fileURLToPath(import.meta.url)));
}
