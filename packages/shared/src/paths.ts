/**
 * Chemins du système de fichiers `~/BookForge/` (docs/02 §4).
 *
 * Règle absolue de docs/02 §4 : « Les chemins absolus ne sont JAMAIS en dur dans le
 * code : tout passe par packages/shared/paths.ts qui lit config.json. » Ce module est
 * donc le SEUL endroit autorisé à composer des chemins de données utilisateur.
 */

import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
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
 * Racine du DÉPÔT — à ne pas confondre avec la racine des données ci-dessus.
 *
 * Deux consommateurs en ont besoin pour des raisons différentes : la sauvegarde y trouve
 * `docker-compose.yml` (elle lance `pg_dump` dans le conteneur) et y lit la liste des
 * migrations appliquées, et le CLI s'exécute depuis n'importe quel répertoire. La recherche
 * remonte jusqu'au `package.json` qui déclare `"name": "bookforge"` — le nom, et non la
 * simple présence d'un `package.json`, sinon le premier paquet rencontré gagnerait.
 *
 * Cette fonction vivait en double dans `packages/cli` ; deux heuristiques de localisation
 * qui divergent produisent des sauvegardes cherchant leur compose au mauvais endroit, sans
 * message clair. Une seule définition, ici, avec les chemins.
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
  // Repli : mieux vaut un chemin plausible qu'une exception — l'appelant qui en a besoin
  // (la sauvegarde) échouera avec un message qui NOMME le compose introuvable.
  return resolve(startDir);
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

/**
 * Segment de RÉPERTOIRE de données (livre, édition) : en plus des règles de
 * `assertSafeSegment`, il ne doit contenir aucune majuscule.
 *
 * Pourquoi : NTFS (Windows) et APFS (macOS, par défaut) sont insensibles à la casse.
 * `assets/LIVRE1` et `assets/livre1` sont deux chemins logiques différents mais UN SEUL
 * répertoire réel : deux livres distincts écriraient leurs artefacts au même endroit, et
 * l'un écraserait l'autre en silence. Aucune comparaison de chaînes ne peut détecter ça
 * après coup ; on interdit donc la situation à la source.
 *
 * Ce n'est pas une contrainte gênante : les identifiants viennent de `cuid()` (minuscules
 * et chiffres) et les libellés d'édition sont des numéros de version (« 1.0 »).
 */
export function assertCaseSafeSegment(segment: string, label = "segment"): string {
  const safe = assertSafeSegment(segment, label);
  if (safe !== safe.toLowerCase()) {
    throw new BookForgeError(
      "PATH_ESCAPE",
      `${label} « ${segment} » contient des majuscules : les systèmes de fichiers Windows et macOS ` +
        `étant insensibles à la casse, deux identifiants ne différant que par la casse ` +
        `partageraient le même répertoire. Utiliser un identifiant en minuscules.`,
      { segment },
    );
  }
  return safe;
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
      return join(paths.assets, assertCaseSafeSegment(bookId, "Identifiant de livre"));
    },
    bookExports(bookId, edition) {
      return join(
        paths.exports,
        assertCaseSafeSegment(bookId, "Identifiant de livre"),
        assertCaseSafeSegment(edition, "Édition"),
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
        try {
          mkdirSync(target, { recursive: true });
        } catch (cause) {
          // Cas réel : `BOOKFORGE_HOME` pointe vers un FICHIER, ou un disque externe
          // absent, ou un dossier en lecture seule. Node lève un ENOTDIR/EACCES brut,
          // illisible pour Will. On le traduit en erreur de configuration explicite.
          const code = (cause as NodeJS.ErrnoException).code;
          throw new BookForgeError(
            "CONFIG_INVALID",
            `Impossible de créer le répertoire de données « ${target} » (${code ?? "erreur système"}). ` +
              `Vérifier ${DATA_ROOT_ENV} ou « dataRoot » dans config.json : la racine doit être ` +
              `un répertoire accessible en écriture.`,
            { target, root: rootResolved, code },
            { cause },
          );
        }
      }
      // Le dossier des secrets doit être fermé DÈS SA CRÉATION (docs/02 §4, docs/18 §1).
      // `mode` passé à mkdirSync ne suffit pas : il est filtré par l'umask du système,
      // qui laisserait typiquement 0755. On force donc les permissions après coup.
      if (process.platform !== "win32") {
        chmodSync(paths.secrets, 0o700);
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

  // Amorçage en deux temps. Le premier `config.json` lu ne sert qu'à répondre à UNE
  // question : « où est la racine des données ? » (champ `dataRoot`). Si la réponse
  // désigne une autre racine, c'est le `config.json` de CETTE racine qui gouverne tout
  // le reste — sinon `paths.configFile` et la configuration effective désigneraient deux
  // fichiers différents, et Will modifierait un fichier sans effet.
  //
  // La redirection n'est suivie QU'UNE FOIS : un `dataRoot` dans le second fichier est
  // ignoré (aucune chaîne de renvois, donc aucune boucle possible).
  const bootstrapRoot = resolveDataRoot();
  const bootstrapConfig = loadConfigFile(join(bootstrapRoot, "config.json"));

  const envForces = Boolean(process.env[DATA_ROOT_ENV]?.trim());
  const finalRoot = envForces
    ? bootstrapRoot
    : resolveDataRoot({ configDataRoot: bootstrapConfig.dataRoot });

  const config =
    finalRoot === bootstrapRoot ? bootstrapConfig : loadConfigFile(join(finalRoot, "config.json"));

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

/**
 * Le fichier de la dernière mesure d'étalonnage, PAR LANGUE (docs/08 §2.2 et §4).
 *
 * Ici et nulle part ailleurs : `bookforge calibrate` l'écrit, le worker le relit pour
 * joindre les « comparaisons d'étalonnage » au rapport qualité. Deux constructions du même
 * chemin dans deux paquets, c'est la règle dupliquée de D-048 — celle qui avait déjà
 * divergé pour `java`. À utiliser avec `paths.under(...)`.
 */
export function calibrationFileSegments(locale: "fr" | "en"): [string, string] {
  return ["calibration", `dernier-etalonnage-${locale}.json`];
}
