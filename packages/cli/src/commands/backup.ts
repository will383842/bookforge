/**
 * `bookforge backup` et `bookforge restore <date>` — « vos livres sont un actif »
 * (docs/18 §2, docs/02 §5).
 *
 * Toute la mécanique (dump `pg_dump` dans le conteneur, compression, archives des
 * assets/exports, rotation 7/4/6, restauration) vit dans `@bookforge/db/backup`. Ce
 * module n'est QUE la couche CLI :
 *
 * - il résout la date demandée en identifiant de sauvegarde ;
 * - il tient le GARDE-FOU : `restore` est destructeur, il exige une confirmation
 *   explicite (`--yes` / `--oui`) et, sans elle, n'exécute strictement rien ;
 * - il renvoie un rapport structuré, mis en forme par `lib/render.ts`.
 *
 * Comme le doctor, tout passe par des dépendances injectables (`RunCommand`) : la suite
 * de tests couvre le chemin complet sans docker, sans PostgreSQL, sans conteneur.
 */

import {
  createBackup,
  listBackups,
  parseDatabaseUrl,
  restoreBackup,
  retentionFromConfig,
  runDailyBackup,
  type BackupEntry,
  type BackupManifest,
  type DailyBackupReport,
  type RunCommand,
} from "@bookforge/db/backup";
import { errorMessage, type BookForgeConfig, type BookForgePaths } from "@bookforge/shared";

export interface BackupDeps {
  paths: BookForgePaths;
  /** URL de la base à sauvegarder ou à restaurer. Jamais affichée (docs/18 §1). */
  databaseUrl: string;
  /** Racine du dépôt : `docker compose` y est lancé. */
  repoRoot: string;
  /**
   * Configuration de l'utilisateur — c'est elle qui porte `backups.autoDaily` et la
   * conservation `keepDaily`/`keepWeekly`/`keepMonthly` (docs/18 §2). Absente, on retombe
   * sur le 7/4/6 du document.
   */
  config?: BookForgeConfig;
  /** Exécuteur injectable — les tests simulent docker/pg_dump/tar sans conteneur. */
  exec?: RunCommand;
  /** Horloge injectable : l'identifiant de la sauvegarde en dépend. */
  now?: () => Date;
}

/** Une sauvegarde telle que le CLI l'affiche. */
export interface BackupSummary {
  id: string;
  directory: string;
  createdAt: Date;
  sizeBytes: number;
  tier: BackupEntry["tier"];
}

export interface BackupCreateReport {
  ok: boolean;
  backup?: BackupSummary;
  /** Identifiants supprimés par la rotation 7/4/6 (docs/18 §2). */
  pruned: string[];
  /** Message d'échec en français, prêt à afficher. */
  error?: string;
}

export interface BackupListReport {
  /** `~/BookForge/backups/`. */
  root: string;
  /** La plus récente en premier. */
  entries: BackupSummary[];
}

export interface RestoreOptions {
  /** Identifiant complet ou date seule, tel que saisi. */
  id: string;
  /** Confirmation explicite (`--yes` / `--oui`). SANS elle, rien n'est touché. */
  confirmed: boolean;
  /** Restaurer aussi `assets/` et `exports/` (défaut : oui). */
  restoreFiles?: boolean;
}

export interface RestoreReport {
  ok: boolean;
  /** Ce que l'utilisateur a tapé. */
  requested: string;
  /** Sauvegarde réellement visée — une date seule désigne la plus récente du jour. */
  resolved?: string;
  /** Vrai UNIQUEMENT si la restauration a eu lieu. */
  applied: boolean;
  /** Ce qui serait écrasé — affiché quand la confirmation manque. */
  wouldOverwrite: string[];
  manifest?: BackupManifest;
  restoredAssets: boolean;
  restoredExports: boolean;
  error?: string;
}

/* ------------------------------------------------------------------- utilitaires */

function toSummary(entry: BackupEntry): BackupSummary {
  return {
    id: entry.id,
    directory: entry.directory,
    createdAt: entry.createdAt,
    sizeBytes: entry.sizeBytes,
    tier: entry.tier,
  };
}

/**
 * Nom de la base, JAMAIS l'URL : celle-ci porte le mot de passe et n'a rien à faire
 * dans une sortie terminal ni dans un rapport (docs/18 §1).
 */
function databaseLabel(url: string): string {
  try {
    return parseDatabaseUrl(url).database;
  } catch {
    return "inconnue";
  }
}

function formatAvailable(entries: readonly BackupEntry[]): string {
  return entries.map((entry) => entry.id).join(", ") || "aucune";
}

/**
 * `restore <date>` accepte l'identifiant complet (`2026-07-27T101500`) ou la date seule
 * (`2026-07-27`) — docs/18 §2 nomme la commande `bookforge restore <date>`. Dans le
 * second cas, c'est la sauvegarde LA PLUS RÉCENTE du jour qui est visée.
 */
export function resolveBackupId(
  requested: string,
  entries: readonly BackupEntry[],
): BackupEntry | undefined {
  const wanted = requested.trim();
  const exact = entries.find((entry) => entry.id === wanted);
  if (exact) return exact;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wanted)) return undefined;
  return entries
    .filter((entry) => entry.id.startsWith(`${wanted}T`))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
}

/* ------------------------------------------------------------------------ backup */

/** `bookforge backup --list` : ce qui existe, la plus récente en premier. */
export async function runBackupList(deps: BackupDeps): Promise<BackupListReport> {
  const entries = await listBackups(deps.paths);
  return { root: deps.paths.backups, entries: entries.map(toSummary) };
}

/** `bookforge backup` : sauvegarde complète, puis rotation 7/4/6 (docs/18 §2). */
export async function runBackupCreate(deps: BackupDeps): Promise<BackupCreateReport> {
  try {
    const result = await createBackup({
      paths: deps.paths,
      databaseUrl: deps.databaseUrl,
      repoRoot: deps.repoRoot,
      now: deps.now?.(),
      exec: deps.exec,
      // La conservation vient de `config.json` : elle était réglable et jamais lue.
      keep: retentionFromConfig(deps.config),
    });

    // La taille est relue sur le disque : on affiche ce qui EXISTE, pas ce qu'on croit
    // avoir écrit (même exigence d'honnêteté que le doctor).
    const written = (await listBackups(deps.paths)).find((entry) => entry.id === result.id);
    return {
      ok: true,
      backup: written
        ? toSummary(written)
        : {
            id: result.id,
            directory: result.directory,
            createdAt: new Date(result.manifest.createdAt),
            sizeBytes: 0,
            tier: result.manifest.tier,
          },
      pruned: result.pruned,
    };
  } catch (error) {
    return { ok: false, pruned: [], error: errorMessage(error) };
  }
}

/**
 * `bookforge backup --auto` : la sauvegarde QUOTIDIENNE (docs/18 §2), celle qui n'a
 * besoin de personne.
 *
 * C'est le même point d'entrée que celui appelé au démarrage (`bookforge up`) : l'exposer
 * en commande n'est pas un confort, c'est ce qui rend le déclencheur observable et
 * réparable à la main quand une machine est restée allumée trois jours.
 */
export async function runBackupAuto(deps: BackupDeps): Promise<DailyBackupReport> {
  return runDailyBackup({
    paths: deps.paths,
    databaseUrl: deps.databaseUrl,
    repoRoot: deps.repoRoot,
    now: deps.now?.(),
    exec: deps.exec,
    config: deps.config,
  });
}

/* ----------------------------------------------------------------------- restore */

/**
 * `bookforge restore <date>` — opération DESTRUCTRICE (le dump est appliqué avec
 * `--clean --if-exists` et les archives écrasent `assets/`/`exports/`).
 *
 * Sans `confirmed`, la fonction se contente de dire ce qui serait écrasé et rend la
 * main : aucune commande n'est lancée, aucun fichier n'est touché.
 */
export async function runRestore(
  deps: BackupDeps,
  options: RestoreOptions,
): Promise<RestoreReport> {
  const requested = options.id.trim();
  const refused = (extra: Partial<RestoreReport>): RestoreReport => ({
    ok: false,
    requested,
    applied: false,
    wouldOverwrite: [],
    restoredAssets: false,
    restoredExports: false,
    ...extra,
  });

  const entries = await listBackups(deps.paths);

  if (requested === "") {
    return refused({
      error:
        "Aucune date fournie. Usage : bookforge restore <date> --yes. " +
        `Sauvegardes disponibles : ${formatAvailable(entries)}.`,
    });
  }

  const target = resolveBackupId(requested, entries);
  if (!target) {
    return refused({
      error: `Aucune sauvegarde « ${requested} ». Disponibles : ${formatAvailable(entries)}.`,
    });
  }

  const wouldOverwrite = [
    `la base de données « ${databaseLabel(deps.databaseUrl)} » (le dump est appliqué avec --clean)`,
    ...(options.restoreFiles === false
      ? []
      : [`les fichiers de ${deps.paths.assets}`, `les fichiers de ${deps.paths.exports}`]),
  ];

  if (!options.confirmed) {
    return refused({
      resolved: target.id,
      wouldOverwrite,
      error:
        "Opération destructrice : rien n'a été modifié. " +
        `Relancer avec --yes (ou --oui) pour confirmer : bookforge restore ${target.id} --yes`,
    });
  }

  try {
    const result = await restoreBackup({
      paths: deps.paths,
      databaseUrl: deps.databaseUrl,
      repoRoot: deps.repoRoot,
      exec: deps.exec,
      id: target.id,
      restoreFiles: options.restoreFiles,
    });
    return {
      ok: true,
      requested,
      resolved: target.id,
      applied: true,
      wouldOverwrite,
      manifest: result.manifest,
      restoredAssets: result.restoredAssets,
      restoredExports: result.restoredExports,
    };
  } catch (error) {
    // La restauration a été TENTÉE : on ne prétend pas que la base est intacte.
    return refused({ resolved: target.id, wouldOverwrite, error: errorMessage(error) });
  }
}
