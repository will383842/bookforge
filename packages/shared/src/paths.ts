/**
 * Chemins du système de fichiers `~/BookForge/` (docs/02 §4).
 *
 * Règle absolue de docs/02 §4 : « Les chemins absolus ne sont JAMAIS en dur dans le
 * code : tout passe par packages/shared/paths.ts qui lit config.json. » Ce module est
 * donc le SEUL endroit autorisé à composer des chemins de données utilisateur.
 */

import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { DATA_ROOT_NAME } from "./constants";
import { loadConfigFile, type BookForgeConfig } from "./config";
import { BookForgeError } from "./errors";

/** Variable d'environnement de surcharge (tests, disque externe). */
export const DATA_ROOT_ENV = "BOOKFORGE_HOME";

/**
 * Résout la racine des données, par ordre de priorité :
 * 1. `BOOKFORGE_HOME` (surcharge d'environnement — indispensable pour les tests),
 * 2. `config.dataRoot` s'il est renseigné,
 * 3. `<home de l'OS>/BookForge` (défaut de docs/02 §4).
 */
export function resolveDataRoot(options?: {
  env?: NodeJS.ProcessEnv;
  configDataRoot?: string | undefined;
  home?: string;
}): string {
  const env = options?.env ?? process.env;
  const fromEnv = env[DATA_ROOT_ENV]?.trim();
  if (fromEnv) return resolve(fromEnv);
  const fromConfig = options?.configDataRoot?.trim();
  if (fromConfig) return resolve(fromConfig);
  return resolve(join(options?.home ?? homedir(), DATA_ROOT_NAME));
}

/**
 * Segment de chemin sûr : un identifiant venant de la base ou de l'UI ne doit jamais
 * pouvoir sortir de la racine de données (docs/18 §4 — intégrité).
 */
export function assertSafeSegment(segment: string, label = "segment"): string {
  const trimmed = segment.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "..") {
    throw new BookForgeError("PATH_ESCAPE", `${label} de chemin vide ou relatif interdit.`, {
      segment,
    });
  }
  if (/[\\/]/.test(trimmed) || trimmed.includes("\0") || isAbsolute(trimmed)) {
    throw new BookForgeError(
      "PATH_ESCAPE",
      `${label} de chemin invalide : « ${segment} » ne doit contenir ni séparateur ni chemin absolu.`,
      { segment },
    );
  }
  return trimmed;
}

/** Vérifie qu'un chemin résolu reste sous la racine ; sinon `PATH_ESCAPE`. */
export function assertInsideRoot(root: string, candidate: string): string {
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolve(candidate);
  const rel = relative(resolvedRoot, resolvedCandidate);
  if (rel !== "" && (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))) {
    throw new BookForgeError(
      "PATH_ESCAPE",
      `Chemin hors de la racine de données : ${resolvedCandidate}`,
      { root: resolvedRoot, candidate: resolvedCandidate },
    );
  }
  return resolvedCandidate;
}

export interface BookForgePaths {
  /** Racine `~/BookForge/`. */
  readonly root: string;
  /** `~/BookForge/config.json`. */
  readonly configFile: string;
  /** `~/BookForge/secrets/` — chmod 600 (docs/18 §1). */
  readonly secrets: string;
  /** `~/BookForge/assets/`. */
  readonly assets: string;
  /** `~/BookForge/exports/`. */
  readonly exports: string;
  /** `~/BookForge/backups/`. */
  readonly backups: string;
  /** `~/BookForge/logs/`. */
  readonly logs: string;
  /** `~/BookForge/assets/<bookId>/`. */
  bookAssets(bookId: string): string;
  /** `~/BookForge/exports/<bookId>/<edition>/`. */
  bookExports(bookId: string, edition: string): string;
  /** `~/BookForge/exports/<bookId>/<edition>/kit-kdp/` (docs/02 §4, docs/13). */
  kdpKit(bookId: string, edition: string): string;
  /** Compose un chemin sous la racine en refusant toute évasion. */
  under(...segments: string[]): string;
  /** Crée les répertoires de premier niveau. Idempotent. */
  ensureBaseDirs(): void;
}

/** Construit l'objet de chemins pour une racine donnée (injectable en test). */
export function createPaths(root: string): BookForgePaths {
  const rootResolved = resolve(root);
  const dir = (name: string): string => join(rootResolved, name);

  const paths: BookForgePaths = {
    root: rootResolved,
    configFile: dir("config.json"),
    secrets: dir("secrets"),
    assets: dir("assets"),
    exports: dir("exports"),
    backups: dir("backups"),
    logs: dir("logs"),

    bookAssets(bookId) {
      return join(paths.assets, assertSafeSegment(bookId, "Identifiant de livre"));
    },
    bookExports(bookId, edition) {
      return join(
        paths.exports,
        assertSafeSegment(bookId, "Identifiant de livre"),
        assertSafeSegment(edition, "Édition"),
      );
    },
    kdpKit(bookId, edition) {
      return join(paths.bookExports(bookId, edition), "kit-kdp");
    },
    under(...segments) {
      return assertInsideRoot(rootResolved, join(rootResolved, ...segments));
    },
    ensureBaseDirs() {
      for (const target of [
        rootResolved,
        paths.secrets,
        paths.assets,
        paths.exports,
        paths.backups,
        paths.logs,
      ]) {
        mkdirSync(target, { recursive: true });
      }
    },
  };

  return paths;
}

let cached: { paths: BookForgePaths; config: BookForgeConfig } | undefined;

/**
 * Chemins + configuration résolus pour le process courant (singleton paresseux).
 * `reload: true` force une relecture — utilisé par les tests et par `bookforge doctor`.
 */
export function getRuntime(options?: { reload?: boolean }): {
  paths: BookForgePaths;
  config: BookForgeConfig;
} {
  if (cached && !options?.reload) return cached;

  // La racine peut être fixée par l'environnement sans qu'aucun config.json n'existe :
  // on résout d'abord une racine provisoire pour y trouver le fichier, puis on
  // laisse `config.dataRoot` la redéfinir s'il est renseigné.
  const provisionalRoot = resolveDataRoot();
  const provisionalConfigFile = join(provisionalRoot, "config.json");
  const config = loadConfigFile(provisionalConfigFile);
  const finalRoot = process.env[DATA_ROOT_ENV]?.trim()
    ? provisionalRoot
    : resolveDataRoot({ configDataRoot: config.dataRoot });

  cached = { paths: createPaths(finalRoot), config };
  return cached;
}

/** Réinitialise le singleton (tests). */
export function resetRuntimeCache(): void {
  cached = undefined;
}

/** Raccourci : les chemins seuls. */
export function getPaths(): BookForgePaths {
  return getRuntime().paths;
}

/** Vrai si la racine de données existe déjà sur le disque. */
export function dataRootExists(root?: string): boolean {
  return existsSync(root ?? getPaths().root);
}
