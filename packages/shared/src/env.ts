/**
 * Chargement du fichier `.env` du dépôt (jamais de secrets dedans — docs/18 §1 :
 * `.env.example` documente tout, les secrets vivent dans `~/BookForge/secrets/`).
 *
 * Implémentation maison volontaire : un parseur de 20 lignes, testé, sans dépendance
 * et sans surprise de version de Node — plutôt qu'un paquet de plus dans la chaîne
 * d'approvisionnement d'un outil qui manipule des clés API.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Parse un contenu `.env`. Les valeurs existantes de l'environnement PRIMENT. */
export function parseDotEnv(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = withoutExport.indexOf("=");
    if (separator <= 0) continue;

    const key = withoutExport.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = withoutExport.slice(separator + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t");
      }
    } else {
      // Commentaire en fin de ligne, seulement hors guillemets.
      const hash = value.indexOf(" #");
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out[key] = value;
  }
  return out;
}

/**
 * Charge `<repoRoot>/.env` dans `process.env` sans jamais écraser une variable déjà
 * définie (une valeur passée en ligne de commande doit toujours gagner).
 * @returns les clés effectivement ajoutées.
 */
export function loadDotEnv(options?: { file?: string; env?: NodeJS.ProcessEnv }): string[] {
  const env = options?.env ?? process.env;
  const file = options?.file ?? findRepoEnvFile();
  /*
   * `turbopackIgnore` — le chemin est calculé à l'exécution, et Turbopack en déduit qu'il
   * doit TRACER LE PROJET ENTIER pour être sûr de rien oublier. La build du Studio
   * embarquait alors toute l'arborescence, warning à l'appui, et échouait par intermittence
   * après la compilation (mesuré deux fois le 2026-08-12, sur une machine chargée).
   * Le fichier lu est le `.env` du dépôt, jamais un fichier de l'application : rien à tracer.
   */
  if (!file || !existsSync(/* turbopackIgnore: true */ file)) return [];

  const parsed = parseDotEnv(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
  const added: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
      added.push(key);
    }
  }
  return added;
}

/** Remonte depuis `startDir` jusqu'au `.env` du dépôt (à côté de `pnpm-workspace.yaml`). */
export function findRepoEnvFile(startDir: string = process.cwd()): string | undefined {
  let current = resolve(startDir);
  for (let depth = 0; depth < 12; depth += 1) {
    if (existsSync(join(current, "pnpm-workspace.yaml"))) {
      const candidate = join(current, ".env");
      return existsSync(candidate) ? candidate : undefined;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
  return undefined;
}
