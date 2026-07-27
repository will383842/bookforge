/**
 * Sauvegardes et restauration (docs/18 §2) — « vos livres sont un actif ».
 *
 * - Quotidien automatique au premier démarrage du jour : dump PostgreSQL compressé +
 *   archive de `assets/` et `exports/` → `~/BookForge/backups/`.
 * - Rotation : 7 quotidiennes, 4 hebdomadaires, 6 mensuelles.
 * - `bookforge backup` (manuel) et `bookforge restore <date>`.
 * - « restore TESTÉ en CI (doc 16) : c'est le test qui compte. »
 *
 * Le dump passe par `pg_dump`/`pg_restore` exécutés DANS le conteneur Postgres
 * (`docker compose exec`) : aucun client Postgres n'est exigé sur la machine hôte, et la
 * version des outils correspond toujours exactement à celle du serveur.
 */

import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { createGzip, createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { BookForgeError, type BookForgePaths } from "@bookforge/shared";

/** Nom du service Postgres dans `docker-compose.yml`. */
export const POSTGRES_SERVICE = "postgres";

export interface BackupEntry {
  /** Identifiant de la sauvegarde : `2026-07-27T101500` (triable, sans caractère interdit). */
  id: string;
  directory: string;
  createdAt: Date;
  sizeBytes: number;
  /** Étiquette de rotation (docs/18 §2). */
  tier: "daily" | "weekly" | "monthly";
}

export interface BackupOptions {
  paths: BookForgePaths;
  /** URL de la base à sauvegarder. */
  databaseUrl: string;
  /** Racine du dépôt, pour trouver `docker-compose.yml`. */
  repoRoot: string;
  /** Horodatage injectable (tests). */
  now?: Date;
  /** Exécuteur de commande injectable (tests). */
  exec?: RunCommand;
}

export type RunCommand = (
  command: string,
  args: readonly string[],
  options: { cwd?: string; input?: string; stdoutFile?: string },
) => Promise<{ ok: boolean; stdout: string; stderr: string }>;

/* -------------------------------------------------------------- utilitaires */

/** `2026-07-27T10:15:00.000Z` → `2026-07-27T101500` (valide sur tous les systèmes). */
export function backupId(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)}T${iso.slice(11, 19).replace(/:/g, "")}`;
}

/** Date d'une sauvegarde depuis son identifiant, ou `undefined` si le nom est invalide. */
export function parseBackupId(id: string): Date | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(id);
  if (!match) return undefined;
  const date = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Composants de connexion extraits d'une URL Postgres. */
export function parseDatabaseUrl(url: string): {
  user: string;
  password: string;
  database: string;
  host: string;
  port: number;
} {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (cause) {
    throw new BookForgeError("CONFIG_INVALID", `DATABASE_URL illisible : ${url}`, {}, { cause });
  }
  const database = parsed.pathname.replace(/^\//, "");
  if (!database) {
    throw new BookForgeError("CONFIG_INVALID", "DATABASE_URL ne désigne aucune base de données.");
  }
  return {
    user: decodeURIComponent(parsed.username || "postgres"),
    password: decodeURIComponent(parsed.password || ""),
    database,
    host: parsed.hostname || "localhost",
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 5432,
  };
}

const defaultExec: RunCommand = (command, args, options) =>
  new Promise((resolvePromise) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      shell: process.platform === "win32",
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";

    if (options.stdoutFile) {
      const out = createWriteStream(options.stdoutFile);
      child.stdout?.pipe(out);
    } else {
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
    }
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    }
    child.on("error", (error) => resolvePromise({ ok: false, stdout, stderr: error.message }));
    child.on("close", (code) => resolvePromise({ ok: code === 0, stdout, stderr }));
  });

/* ------------------------------------------------------------------ rotation */

/** Étiquette de rotation d'une date : 1er du mois → mensuelle, lundi → hebdo. */
export function rotationTier(date: Date): BackupEntry["tier"] {
  if (date.getUTCDate() === 1) return "monthly";
  if (date.getUTCDay() === 1) return "weekly";
  return "daily";
}

/**
 * Sélectionne les sauvegardes à SUPPRIMER selon la rotation 7/4/6 (docs/18 §2).
 * Les plus récentes de chaque niveau sont conservées ; le reste est purgé.
 */
export function backupsToPrune(
  entries: readonly BackupEntry[],
  keep: { daily: number; weekly: number; monthly: number },
): BackupEntry[] {
  const byTier = (tier: BackupEntry["tier"], limit: number): BackupEntry[] =>
    entries
      .filter((entry) => entry.tier === tier)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(limit);

  return [
    ...byTier("daily", keep.daily),
    ...byTier("weekly", keep.weekly),
    ...byTier("monthly", keep.monthly),
  ];
}

/* ------------------------------------------------------------------ contenu */

/** Manifeste écrit dans chaque sauvegarde : ce qu'elle contient et d'où elle vient. */
export interface BackupManifest {
  id: string;
  createdAt: string;
  database: string;
  tier: BackupEntry["tier"];
  files: { dump: string; assets?: string; exports?: string };
  /** Version du schéma au moment du dump : une restauration croisée se voit. */
  migrations: string[];
}

/** Liste les sauvegardes présentes, la plus récente en premier. */
export async function listBackups(paths: BookForgePaths): Promise<BackupEntry[]> {
  if (!existsSync(paths.backups)) return [];
  const names = await readdir(paths.backups, { withFileTypes: true });
  const entries: BackupEntry[] = [];

  for (const dirent of names) {
    if (!dirent.isDirectory()) continue;
    const createdAt = parseBackupId(dirent.name);
    if (!createdAt) continue;
    const directory = join(paths.backups, dirent.name);
    entries.push({
      id: dirent.name,
      directory,
      createdAt,
      sizeBytes: await directorySize(directory),
      tier: rotationTier(createdAt),
    });
  }
  return entries.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

async function directorySize(directory: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) total += await directorySize(full);
    else total += (await stat(full)).size;
  }
  return total;
}

/* ------------------------------------------------------------------- backup */

export interface BackupResult {
  id: string;
  directory: string;
  manifest: BackupManifest;
  pruned: string[];
}

/**
 * Crée une sauvegarde complète : dump SQL compressé + archives des assets et exports.
 * Idempotente au sens utile : deux appels dans la même seconde écriraient au même
 * endroit, on refuse donc explicitement plutôt que d'écraser une sauvegarde existante.
 */
export async function createBackup(
  options: BackupOptions & { keep?: { daily: number; weekly: number; monthly: number } },
): Promise<BackupResult> {
  const exec = options.exec ?? defaultExec;
  const now = options.now ?? new Date();
  const id = backupId(now);
  const directory = join(options.paths.backups, id);

  if (existsSync(directory)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Une sauvegarde porte déjà l'identifiant ${id} : refus d'écraser ${directory}.`,
      { id, directory },
    );
  }
  await mkdir(directory, { recursive: true });

  const db = parseDatabaseUrl(options.databaseUrl);
  const dumpPath = join(directory, "base.sql.gz");
  const rawDumpPath = join(directory, "base.sql");

  // `pg_dump` dans le conteneur : aucun client Postgres requis sur l'hôte.
  const dump = await exec(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "--env",
      `PGPASSWORD=${db.password}`,
      POSTGRES_SERVICE,
      "pg_dump",
      "--username",
      db.user,
      "--dbname",
      db.database,
      "--clean",
      "--if-exists",
      "--no-owner",
      "--no-privileges",
    ],
    { cwd: options.repoRoot, stdoutFile: rawDumpPath },
  );

  if (!dump.ok) {
    await rm(directory, { recursive: true, force: true });
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le dump PostgreSQL a échoué : ${dump.stderr.trim().slice(-400)}`,
      { database: db.database },
    );
  }

  await pipeline(createReadStream(rawDumpPath), createGzip(), createWriteStream(dumpPath));
  await rm(rawDumpPath, { force: true });

  const manifest: BackupManifest = {
    id,
    createdAt: now.toISOString(),
    database: db.database,
    tier: rotationTier(now),
    files: { dump: basename(dumpPath) },
    migrations: await listMigrations(options.repoRoot),
  };

  // Assets et exports : copie incrémentale sous forme d'archive tar par répertoire.
  for (const [key, source] of [
    ["assets", options.paths.assets],
    ["exports", options.paths.exports],
  ] as const) {
    if (!existsSync(source)) continue;
    const archive = join(directory, `${key}.tar`);
    const result = await exec("tar", ["-cf", archive, "-C", source, "."], {
      cwd: options.repoRoot,
    });
    if (result.ok) manifest.files[key] = basename(archive);
  }

  await writeFile(
    join(directory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  // Rotation (docs/18 §2).
  const keep = options.keep ?? { daily: 7, weekly: 4, monthly: 6 };
  const pruned: string[] = [];
  for (const entry of backupsToPrune(await listBackups(options.paths), keep)) {
    await rm(entry.directory, { recursive: true, force: true });
    pruned.push(entry.id);
  }

  return { id, directory, manifest, pruned };
}

async function listMigrations(repoRoot: string): Promise<string[]> {
  const dir = join(repoRoot, "packages", "db", "prisma", "migrations");
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/* ------------------------------------------------------------------ restore */

export interface RestoreResult {
  id: string;
  manifest: BackupManifest;
  restoredAssets: boolean;
  restoredExports: boolean;
}

/**
 * Restaure une sauvegarde. Opération DESTRUCTRICE pour la base courante (le dump est
 * pris avec `--clean --if-exists`) : l'appelant doit avoir obtenu une confirmation.
 */
export async function restoreBackup(
  options: BackupOptions & { id: string; restoreFiles?: boolean },
): Promise<RestoreResult> {
  const exec = options.exec ?? defaultExec;
  const directory = join(options.paths.backups, options.id);
  const manifestPath = join(directory, "manifest.json");

  if (!existsSync(manifestPath)) {
    const available = (await listBackups(options.paths)).map((entry) => entry.id);
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Aucune sauvegarde « ${options.id} ». Disponibles : ${available.join(", ") || "aucune"}.`,
      { id: options.id, available },
    );
  }

  const manifest = JSON.parse(
    await import("node:fs/promises").then((fs) => fs.readFile(manifestPath, "utf8")),
  ) as BackupManifest;

  const db = parseDatabaseUrl(options.databaseUrl);
  const dumpGz = join(directory, manifest.files.dump);
  const dumpSql = join(directory, "restore.sql");

  await pipeline(createReadStream(dumpGz), createGunzip(), createWriteStream(dumpSql));
  const sql = await import("node:fs/promises").then((fs) => fs.readFile(dumpSql, "utf8"));

  const result = await exec(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "--env",
      `PGPASSWORD=${db.password}`,
      POSTGRES_SERVICE,
      "psql",
      "--username",
      db.user,
      "--dbname",
      db.database,
      "--set",
      "ON_ERROR_STOP=on",
    ],
    { cwd: options.repoRoot, input: sql },
  );
  await rm(dumpSql, { force: true });

  if (!result.ok) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La restauration a échoué : ${result.stderr.trim().slice(-400)}`,
      { id: options.id },
    );
  }

  let restoredAssets = false;
  let restoredExports = false;
  if (options.restoreFiles !== false) {
    for (const [key, target] of [
      ["assets", options.paths.assets],
      ["exports", options.paths.exports],
    ] as const) {
      const archiveName = manifest.files[key];
      if (!archiveName) continue;
      await mkdir(target, { recursive: true });
      const extracted = await exec("tar", ["-xf", join(directory, archiveName), "-C", target], {
        cwd: options.repoRoot,
      });
      if (extracted.ok) {
        if (key === "assets") restoredAssets = true;
        else restoredExports = true;
      }
    }
  }

  return { id: options.id, manifest, restoredAssets, restoredExports };
}
