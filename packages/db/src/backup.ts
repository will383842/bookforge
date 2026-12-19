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
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createGzip, createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { z } from "zod";
import {
  BookForgeError,
  REQUIREMENTS,
  type BookForgeConfig,
  type BookForgePaths,
} from "@bookforge/shared";
import { parsePostgresUrl } from "./client";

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

/**
 * Date d'une sauvegarde depuis son identifiant, ou `undefined` si le nom est invalide.
 *
 * L'aller-retour est vérifié : `new Date("2026-02-31T…")` ne lève pas, il DÉBORDE
 * silencieusement sur le 3 mars. Un répertoire nommé `2026-02-31T101500` se voyait alors
 * attribuer une date que son nom ne porte pas — et donc une période de rotation fausse.
 */
export function parseBackupId(id: string): Date | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(id);
  if (!match) return undefined;
  const date = new Date(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`);
  if (Number.isNaN(date.getTime())) return undefined;
  return backupId(date) === id ? date : undefined;
}

/**
 * Composants de connexion extraits d'une URL Postgres. La fonction vit dans `client.ts`
 * (elle sert aussi à l'outillage de test) ; elle est réexportée ici sous son nom
 * historique pour que la sauvegarde reste lisible de bout en bout.
 */
export const parseDatabaseUrl = parsePostgresUrl;

const defaultExec: RunCommand = (command, args, options) =>
  new Promise((resolvePromise) => {
    // PAS de `shell: true`. Il faisait passer chaque argument par `cmd.exe` sans
    // échappement : tout chemin Windows y perdait ses antislashs (`…\src` devenait `…src`,
    // le `\s` étant avalé), et `--env PGPASSWORD=<mot de passe>` se retrouvait concaténé
    // dans une ligne de commande — un mot de passe contenant `&`, `|`, `^` ou `"`, pourtant
    // légal dans une URL Postgres, y injectait une commande. `docker` et `tar` sont des
    // `.exe` : Node les résout dans le PATH sans shell.
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";

    // Vrai quand la sortie part vers un fichier : la promesse doit alors attendre la
    // FERMETURE DU FLUX, pas seulement la fin du processus. `close` de l'enfant garantit
    // que son `stdout` a fini d'émettre, PAS que le `WriteStream` a vidé ses tampons sur
    // le disque. Sans cette attente, `createBackup` compressait puis effaçait `base.sql`
    // alors qu'il pouvait être encore incomplet : une sauvegarde silencieusement tronquée,
    // découverte seulement le jour d'une restauration (docs/18 §2, « les livres sont un
    // actif »). Invisible en test, où la doublure écrit le fichier avec `await writeFile`.
    let fileClosed: Promise<void> = Promise.resolve();

    if (options.stdoutFile) {
      const out = createWriteStream(options.stdoutFile);
      fileClosed = new Promise<void>((done, fail) => {
        out.on("close", () => done());
        out.on("error", (error) => fail(error));
      });
      child.stdout?.pipe(out);
    } else {
      child.stdout?.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
    }
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    // EPIPE : le processus a fermé son entrée avant la fin ; le code de sortie le dira.
    child.stdin?.on("error", (error) => {
      stderr += `\n${error.message}`;
    });
    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    }
    child.on("error", (error) => resolvePromise({ ok: false, stdout, stderr: error.message }));
    child.on("close", (code) => {
      fileClosed.then(
        () => resolvePromise({ ok: code === 0, stdout, stderr }),
        (error: Error) =>
          resolvePromise({ ok: false, stdout, stderr: `${stderr}\n${error.message}`.trim() }),
      );
    });
  });

/* ------------------------------------------------------------------ rotation */

/** Conservation, en PÉRIODES (docs/18 §2 : « 7 quotidiennes, 4 hebdomadaires, 6 mensuelles »). */
export interface RetentionPolicy {
  daily: number;
  weekly: number;
  monthly: number;
}

/** Les valeurs du document, quand la configuration n'en dit rien. */
export const DEFAULT_RETENTION: RetentionPolicy = { daily: 7, weekly: 4, monthly: 6 };

/**
 * Conservation telle que l'utilisateur l'a réglée (`config.json`, bloc `backups`).
 *
 * `keepDaily`/`keepWeekly`/`keepMonthly` existaient dans le schéma de configuration depuis
 * le lot 0 et n'étaient LUS PAR PERSONNE : `createBackup` retombait toujours sur 7/4/6.
 * Un utilisateur qui portait `keepDaily` à 30 gardait sept jours, sans un mot — et celui
 * qui l'abaissait pour économiser du disque continuait de le remplir.
 */
export function retentionFromConfig(config?: BookForgeConfig): RetentionPolicy {
  if (!config) return { ...DEFAULT_RETENTION };
  return {
    daily: config.backups.keepDaily,
    weekly: config.backups.keepWeekly,
    monthly: config.backups.keepMonthly,
  };
}

/** Étiquette de rotation d'une date : 1er du mois → mensuelle, lundi → hebdo. */
export function rotationTier(date: Date): BackupEntry["tier"] {
  if (date.getUTCDate() === 1) return "monthly";
  if (date.getUTCDay() === 1) return "weekly";
  return "daily";
}

/** Clé de jour : `2026-07-28`. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Clé de mois : `2026-07`. */
function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** Clé de semaine ISO : `2026-W31`. Le jeudi de la semaine porte son année ISO. */
function weekKey(date: Date): string {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  // getUTCDay() : 0 = dimanche. On ramène au jeudi de la même semaine ISO.
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  const firstThursday = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() + 3 - ((firstThursday.getUTCDay() + 6) % 7));
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * Sélectionne les sauvegardes à SUPPRIMER selon la rotation 7/4/6 (docs/18 §2).
 *
 * La rétention se compte en PÉRIODES, jamais en fichiers. L'implémentation d'origine
 * faisait `.slice(7)` sur le nombre d'entrées de niveau « quotidienne » : huit
 * `bookforge backup` lancés le même jour — le réflexe exact d'un utilisateur prudent avant
 * une opération risquée, et docs/18 §2 encourage la commande manuelle — purgeaient toute la
 * semaine d'historique antérieure, ne laissant que des sauvegardes prises APRÈS la
 * corruption qu'on cherchait à annuler.
 *
 * Le niveau (`tier`) ne sert plus qu'à l'affichage. Il ne peut plus décider de la
 * rétention : il était attribué par le calendrier seul (1er du mois, lundi), si bien qu'un
 * utilisateur qui ne lance jamais l'outil un lundi n'avait JAMAIS de sauvegarde
 * hebdomadaire — et sa rétention entière se réduisait aux sept derniers fichiers.
 *
 * Règle retenue, classique et sûre :
 * - on garde TOUTES les sauvegardes des `keep.daily` derniers jours utilisés — se
 *   sauvegarder souvent ne doit jamais détruire de l'historique ;
 * - puis la plus récente de chacune des `keep.weekly` dernières semaines ISO ;
 * - puis la plus récente de chacun des `keep.monthly` derniers mois.
 */
export function backupsToPrune(
  entries: readonly BackupEntry[],
  keep: RetentionPolicy,
): BackupEntry[] {
  const sorted = [...entries].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const kept = new Set<string>();

  /** Les `limit` périodes les plus récentes, dans l'ordre décroissant. */
  const recentPeriods = (key: (date: Date) => string, limit: number): Set<string> => {
    const periods: string[] = [];
    for (const entry of sorted) {
      const period = key(entry.createdAt);
      if (!periods.includes(period)) periods.push(period);
      if (periods.length >= limit) break;
    }
    return new Set(periods);
  };

  // Quotidiennes : tout ce qui tombe dans les N derniers jours utilisés.
  const days = recentPeriods(dayKey, keep.daily);
  for (const entry of sorted) {
    if (days.has(dayKey(entry.createdAt))) kept.add(entry.id);
  }

  // Hebdomadaires et mensuelles : UNE par période (la plus récente).
  for (const [key, limit] of [
    [weekKey, keep.weekly],
    [monthKey, keep.monthly],
  ] as const) {
    const periods = recentPeriods(key, limit);
    const taken = new Set<string>();
    for (const entry of sorted) {
      const period = key(entry.createdAt);
      if (!periods.has(period) || taken.has(period)) continue;
      taken.add(period);
      kept.add(entry.id);
    }
  }

  return entries.filter((entry) => !kept.has(entry.id));
}

/* ------------------------------------------------------------------ contenu */

/**
 * Empreinte d'un fichier de la sauvegarde. docs/18 §4 exige que toute écriture disque soit
 * « suivie d'une vérification de taille/checksum ENREGISTRÉE » : sans elle, un dump vide ou
 * tronqué se restaure « avec succès » et l'utilisateur croit sa base revenue.
 */
export interface BackupFileDigest {
  name: string;
  sizeBytes: number;
  sha256: string;
}

/** Manifeste écrit dans chaque sauvegarde : ce qu'elle contient et d'où elle vient. */
export interface BackupManifest {
  id: string;
  createdAt: string;
  database: string;
  tier: BackupEntry["tier"];
  files: { dump: string; assets?: string; exports?: string };
  /** Empreintes des fichiers ci-dessus, par clé (`dump`, `assets`, `exports`). */
  digests: Record<string, BackupFileDigest>;
  /** Version du schéma au moment du dump : une restauration croisée se voit. */
  migrations: string[];
}

/** Schéma zod du manifeste — « zod aux frontières » (CLAUDE.md), et le disque en est une. */
const backupFileDigestSchema = z.object({
  name: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * Un `JSON.parse(...) as BackupManifest` est un mensonge de typage : le manifeste vient du
 * disque, il peut être corrompu, tronqué, ou pointer ailleurs. Sans ce schéma, un fichier
 * illisible produisait une `SyntaxError` brute et un manifeste amputé un
 * `TypeError: Cannot read properties of undefined (reading 'dump')` — au pire moment
 * possible pour l'utilisateur, celui où sa sauvegarde est déjà abîmée.
 */
export const backupManifestSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  database: z.string().min(1),
  tier: z.enum(["daily", "weekly", "monthly"]),
  files: z.object({
    dump: z.string().min(1),
    assets: z.string().min(1).optional(),
    exports: z.string().min(1).optional(),
  }),
  // PAS de `.default({})` : un manifeste sans bloc d'empreintes désactivait toute
  // vérification en silence — perdre ce bloc (édition, copie partielle) suffisait à faire
  // appliquer un dump corrompu à la base, avec `--clean` en tête. L'absence
  // d'enregistrement ne doit jamais valoir laissez-passer (docs/18 §4).
  digests: z
    .record(backupFileDigestSchema)
    .refine(
      (digests) => digests.dump !== undefined,
      "empreinte du dump absente : la sauvegarde ne peut pas être vérifiée.",
    ),
  migrations: z.array(z.string()).default([]),
});

/**
 * Un nom de fichier du manifeste ne doit JAMAIS faire sortir du répertoire de sauvegarde :
 * `"../../../ailleurs.sql.gz"` faisait lire un fichier arbitraire de la machine.
 */
function safeMemberPath(directory: string, name: string): string {
  const resolved = resolve(directory, name);
  const root = resolve(directory);
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le manifeste désigne un fichier hors de la sauvegarde : ${name}.`,
      { name, directory },
    );
  }
  return resolved;
}

/** Empreinte SHA-256 et taille d'un fichier, en flux (un dump peut peser des Go). */
async function digestFile(path: string): Promise<{ sizeBytes: number; sha256: string }> {
  const hash = createHash("sha256");
  let sizeBytes = 0;
  for await (const chunk of createReadStream(path)) {
    const buffer = chunk as Buffer;
    sizeBytes += buffer.length;
    hash.update(buffer);
  }
  return { sizeBytes, sha256: hash.digest("hex") };
}

/** Lit et VALIDE le manifeste. Une sauvegarde abîmée doit se dire, pas planter en `TypeError`. */
async function readManifest(manifestPath: string, id: string): Promise<BackupManifest> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch (error) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le manifeste de la sauvegarde « ${id} » est illisible : ${errorText(error)}`,
      { id, manifestPath },
    );
  }
  const parsed = backupManifestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le manifeste de la sauvegarde « ${id} » est invalide : ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(racine)"} — ${issue.message}`)
        .join(" ; ")}`,
      { id, manifestPath },
    );
  }
  return parsed.data;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Vérifie taille et empreinte avant toute opération destructrice (docs/18 §4).
 * Un manifeste d'avant l'introduction des empreintes n'en porte pas : on refuse de faire
 * SEMBLANT de vérifier, mais on ne bloque pas une sauvegarde légitimement ancienne.
 */
async function verifyDigest(
  path: string,
  expected: BackupFileDigest | undefined,
  key: string,
  id: string,
): Promise<void> {
  if (!existsSync(path)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La sauvegarde « ${id} » annonce ${key} mais le fichier est absent : ${basename(path)}.`,
      { id, key, path },
    );
  }
  if (!expected) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `La sauvegarde « ${id} » ne porte aucune empreinte pour ${key} : impossible de vérifier son intégrité, restauration refusée.`,
      { id, key },
    );
  }
  const actual = await digestFile(path);
  if (actual.sizeBytes !== expected.sizeBytes || actual.sha256 !== expected.sha256) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le fichier ${key} de la sauvegarde « ${id} » ne correspond pas à son empreinte : la sauvegarde est corrompue, restauration refusée.`,
      { id, key, expected, actual },
    );
  }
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
    // Un répertoire sans manifeste n'est PAS une sauvegarde : c'est un reliquat (création
    // interrompue, copie partielle). L'inscrire ici le faisait afficher par
    // `bookforge backup --list` comme exploitable, et surtout LA ROTATION LE COMPTAIT —
    // deux répertoires parasites pouvaient expulser deux vraies sauvegardes du quota.
    if (!existsSync(join(directory, "manifest.json"))) continue;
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
  options: BackupOptions & { keep?: RetentionPolicy },
): Promise<BackupResult> {
  const exec = options.exec ?? defaultExec;
  const now = options.now ?? new Date();
  const id = backupId(now);
  const directory = join(options.paths.backups, id);

  // `existsSync` puis `mkdir({recursive:true})` était un TOCTOU : deux `createBackup`
  // simultanés passaient tous deux le test, créaient tous deux le répertoire (recursive
  // n'échoue pas s'il existe) et écrivaient leurs deux dumps AU MÊME ENDROIT — deux flux
  // concurrents sur le même `.gz`, donc une archive entrelacée illisible, annoncée
  // « réussie » deux fois. `mkdir` SANS `recursive` est atomique : le perdant reçoit
  // EEXIST, et c'est exactement le refus que le contrat annonce.
  await mkdir(options.paths.backups, { recursive: true });
  try {
    await mkdir(directory);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EEXIST") throw error;
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Une sauvegarde porte déjà l'identifiant ${id} : refus d'écraser ${directory}.`,
      { id, directory },
    );
  }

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
    digests: { dump: { name: basename(dumpPath), ...(await digestFile(dumpPath)) } },
    migrations: await listMigrations(options.repoRoot),
  };

  // Assets et exports : une archive tar COMPLÈTE par répertoire et par sauvegarde.
  // docs/18 §2 dit « archive incrémentale » : l'écart est assumé et consigné en D-020
  // (le `tar` de Windows n'a pas `--listed-incremental`). Le commentaire d'origine
  // annonçait « copie incrémentale » et décrivait donc l'inverse du code.
  for (const [key, source] of [
    ["assets", options.paths.assets],
    ["exports", options.paths.exports],
  ] as const) {
    if (!existsSync(source)) continue;
    const archive = join(directory, `${key}.tar`);
    // Le nom de l'archive est RELATIF et `tar` tourne dans le répertoire de sauvegarde.
    // Ce n'est pas un détail de style : GNU tar (celui de Git, souvent premier dans le PATH
    // sous Windows) lit `-f C:\…\assets.tar` comme une spécification « hôte:chemin » et
    // tente une connexion réseau — « tar: Cannot connect to C: resolve failed ». L'option
    // `--force-local` corrigerait GNU tar mais est INCONNUE de bsdtar, celui que Windows
    // fournit dans System32 : la passer casserait l'autre moitié des machines. Un argument
    // sans deux-points fonctionne avec les deux.
    const result = await exec("tar", ["-cf", `${key}.tar`, "-C", source, "."], {
      cwd: directory,
    });
    // Un `tar` en échec était SILENCIEUX : le fichier n'était pas inscrit au manifeste, rien
    // n'était levé, `createBackup` renvoyait un succès. Les couvertures et les EPUB livrés ne
    // sont pas reconstructibles (docs/18 §2) ; leur perte ne doit jamais être annoncée comme
    // une réussite. Cas réel rencontré sur cette machine : le `tar` de Git lit `C:\…` comme
    // « hôte:chemin » et échoue systématiquement dès qu'il précède System32 dans le PATH.
    if (!result.ok) {
      await rm(directory, { recursive: true, force: true });
      throw new BookForgeError(
        "CONFIG_INVALID",
        `L'archivage de ${key} a échoué, la sauvegarde est incomplète et a été annulée : ${result.stderr.trim().slice(-400)}`,
        { key, source, archive },
      );
    }
    manifest.files[key] = basename(archive);
    manifest.digests[key] = { name: basename(archive), ...(await digestFile(archive)) };
  }

  await writeFile(
    join(directory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  // Rotation (docs/18 §2).
  const keep = options.keep ?? DEFAULT_RETENTION;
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
  options: BackupOptions & {
    id: string;
    restoreFiles?: boolean;
    /** Autorise explicitement une restauration croisée (schéma différent du dépôt). */
    allowSchemaMismatch?: boolean;
    /** Vide le schéma `public` au début de la MÊME transaction que la restauration. */
    reinitialiserSchema?: boolean;
  },
): Promise<RestoreResult> {
  const exec = options.exec ?? defaultExec;

  // L'identifiant vient de l'appelant : `@bookforge/db/backup` est une frontière publique du
  // paquet, et les lots suivants l'appelleront sans passer par le garde-fou du CLI. Sans ce
  // contrôle, `id: "../../ailleurs"` sortait du dossier `backups/` et y lisait un manifeste
  // arbitraire. Un identifiant mal formé est traité comme un identifiant inconnu : c'est la
  // même chose pour l'utilisateur, et la liste des sauvegardes disponibles est ce qui l'aide.
  const wellFormed = parseBackupId(options.id) !== undefined;
  const directory = wellFormed ? join(options.paths.backups, options.id) : "";
  const manifestPath = wellFormed ? join(directory, "manifest.json") : "";

  if (!wellFormed || !existsSync(manifestPath)) {
    const available = (await listBackups(options.paths)).map((entry) => entry.id);
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Aucune sauvegarde « ${options.id} ». Disponibles : ${available.join(", ") || "aucune"}.`,
      { id: options.id, available },
    );
  }

  const manifest = await readManifest(manifestPath, options.id);

  // Restauration CROISÉE : le manifeste porte les migrations du dump depuis l'origine, mais
  // personne ne les lisait — le commentaire promettait pourtant qu'« une restauration croisée
  // se voit ». Remettre un schéma antérieur sous du code courant (`--clean --if-exists`)
  // donne des tables aux mauvaises colonnes, et l'échec survient bien plus tard, ailleurs.
  const current = await listMigrations(options.repoRoot);
  const missing = manifest.migrations.filter((name) => !current.includes(name));
  const ahead = current.filter((name) => !manifest.migrations.includes(name));
  if (!options.allowSchemaMismatch && (missing.length > 0 || ahead.length > 0)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Restauration croisée refusée : le dump ne vient pas du schéma courant (migrations absentes du dépôt : ${missing.join(", ") || "aucune"} ; migrations appliquées depuis : ${ahead.join(", ") || "aucune"}).`,
      { id: options.id, missing, ahead },
    );
  }

  const db = parseDatabaseUrl(options.databaseUrl);
  const dumpGz = safeMemberPath(directory, manifest.files.dump);
  await verifyDigest(dumpGz, manifest.digests.dump, "dump", options.id);

  // Le SQL décompressé est un dump COMPLET EN CLAIR : il n'a rien à faire dans
  // `~/BookForge/backups/`, où il restait en cas d'échec de décompression (le `rm` d'origine
  // n'était jamais atteint) et faussait au passage la taille affichée de la sauvegarde.
  const scratch = await mkdtemp(join(tmpdir(), "bookforge-restore-"));
  const dumpSql = join(scratch, "restore.sql");
  let result: { ok: boolean; stdout: string; stderr: string };
  try {
    await pipeline(createReadStream(dumpGz), createGunzip(), createWriteStream(dumpSql));
    const brut = await readFile(dumpSql, "utf8");
    const sql = options.reinitialiserSchema
      ? `DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n${brut}`
      : brut;
    if (brut.trim().length === 0) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Le dump de la sauvegarde « ${options.id} » est vide : restauration refusée.`,
        { id: options.id },
      );
    }
    result = await exec(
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
        // `--single-transaction` est la différence entre « la restauration a échoué » et
        // « la base est détruite ». Le dump commence par des `DROP TABLE` (`--clean
        // --if-exists`) : sans transaction, un dump tronqué ou corrompu au milieu supprimait
        // les tables puis s'arrêtait, et l'état d'avant restauration n'existait plus nulle
        // part. Avec, soit tout est restauré, soit la base est INCHANGÉE.
        "--single-transaction",
        "--set",
        "ON_ERROR_STOP=on",
      ],
      { cwd: options.repoRoot, input: sql },
    );
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }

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
      const archive = safeMemberPath(directory, archiveName);
      await verifyDigest(archive, manifest.digests[key], key, options.id);
      await mkdir(target, { recursive: true });
      // Nom relatif + `cwd` dans la sauvegarde, pour la même raison qu'à l'archivage.
      const extracted = await exec("tar", ["-xf", basename(archive), "-C", target], {
        cwd: directory,
      });
      // Une extraction en échec laissait `restored*: false` sans un mot, et le CLI affichait
      // alors « non inclus dans la sauvegarde » puis « Restauration terminée » : archive
      // ABSENTE et archive NON RESTAURÉE donnaient le même message rassurant.
      if (!extracted.ok) {
        throw new BookForgeError(
          "CONFIG_INVALID",
          `La base a été restaurée, mais l'extraction de ${key} a échoué : ${extracted.stderr.trim().slice(-400)}`,
          { id: options.id, key, archive },
        );
      }
      if (key === "assets") restoredAssets = true;
      else restoredExports = true;
    }
  }

  return { id: options.id, manifest, restoredAssets, restoredExports };
}

/* -------------------------------------------------- sauvegarde quotidienne auto */

/**
 * LE DÉCLENCHEUR de docs/18 §2 : « quotidien automatique, au premier démarrage du jour ».
 *
 * Tout le reste existait depuis le lot 1 — dump, archives, empreintes, rotation — et
 * personne ne l'appelait jamais tout seul. `config.backups.autoDaily` valait `true` par
 * défaut et n'était lu nulle part : l'outil annonçait une sauvegarde quotidienne
 * automatique et n'en faisait aucune. Un utilisateur qui ne tape jamais `bookforge backup`
 * n'avait donc, littéralement, aucune sauvegarde — pour un produit dont docs/18 §2
 * commence par « vos livres sont un actif ».
 *
 * La fonction est PURE au sens utile : tout ce qui touche le monde extérieur (horloge,
 * exécution de commandes, chemins) est injecté, et elle NE LÈVE JAMAIS. C'est délibéré :
 * son appelant est un démarrage (`bookforge up`) ou un battement de worker, et une
 * sauvegarde en échec ne doit pas empêcher l'outil de démarrer. Elle rend un rapport, et
 * c'est à l'appelant d'en faire une alerte (docs/18 §3 range « sauvegarde en échec » parmi
 * les alertes).
 */
export type DailyBackupStatus =
  /** `config.backups.autoDaily` est à `false` : rien n'a été tenté. */
  | "desactivee"
  /** Une sauvegarde existe déjà pour ce jour (automatique ou manuelle). */
  | "deja-faite"
  /** Sauvegarde créée à l'instant. */
  | "creee"
  /** Tentée, et échouée — le rapport porte la raison. */
  | "echec";

export interface DailyBackupOptions extends BackupOptions {
  config?: BookForgeConfig;
  /**
   * Espace libre du volume des sauvegardes, en gigaoctets. Injectable (tests) ;
   * `undefined` = non mesurable, et on ne bloque JAMAIS sur une mesure absente.
   */
  freeDiskGb?: (path: string) => Promise<number | undefined>;
}

export interface DailyBackupReport {
  status: DailyBackupStatus;
  /** Jour UTC concerné : `2026-08-06`. Les identifiants de sauvegarde sont en UTC. */
  day: string;
  /** Identifiant créé, ou celui de la sauvegarde du jour déjà présente. */
  id?: string;
  pruned: string[];
  error?: string;
}

/**
 * Jeton de journée. Deux processus démarrent souvent ENSEMBLE (`bookforge up` lance le
 * worker et le studio) et regarderaient tous deux un dossier `backups/` encore vide : sans
 * ce jeton, la machine partait pour deux dumps complets et deux archives intégrales des
 * assets simultanés — sur un disque dont docs/18 §3 surveille les 5 derniers gigaoctets.
 *
 * `writeFile` en `wx` est atomique (`O_EXCL`) : le perdant reçoit `EEXIST` et se retire.
 * C'est le même choix que le `mkdir` sans `recursive` de `createBackup`, pour la même
 * raison — un test d'existence suivi d'une écriture est un TOCTOU, pas un verrou.
 */
const DAILY_MARKER_PREFIX = ".quotidienne-";

function dailyMarkerPath(paths: BookForgePaths, day: string): string {
  return join(paths.backups, `${DAILY_MARKER_PREFIX}${day}`);
}

/**
 * Au-delà de ce délai, un jeton sans sauvegarde derrière lui n'appartient plus à personne.
 *
 * Le seuil doit tenir les deux bouts : assez LONG pour qu'un dump complet suivi d'une
 * archive intégrale des `assets/` d'une bibliothèque réelle ne se fasse jamais doubler par
 * un battement voisin, assez COURT pour que la journée soit rattrapée le jour même. Six
 * heures laissent une marge considérable à la plus lente des sauvegardes, et permettent
 * encore trois rattrapages avant minuit.
 */
const DAILY_MARKER_STALE_MS = 6 * 60 * 60 * 1000;

/**
 * Vrai si le jeton a été posé par une tentative qui n'est jamais revenue.
 *
 * Un jeton illisible, vide ou horodaté n'importe comment vaut ABANDONNÉ : sans date
 * exploitable, le seul choix sûr est de reprendre la journée. L'inverse — « dans le doute,
 * s'abstenir » — laisserait deux octets corrompus interdire toute sauvegarde jusqu'à
 * minuit, et c'est précisément l'absence silencieuse qu'on cherche à empêcher. Le risque
 * symétrique (un dump en double) coûte du disque et du temps ; celui-ci coûte la journée.
 */
async function jetonAbandonne(marker: string, now: Date): Promise<boolean> {
  let pose: number;
  try {
    pose = Date.parse((await readFile(marker, "utf8")).trim());
  } catch {
    return true;
  }
  if (Number.isNaN(pose)) return true;
  return now.getTime() - pose > DAILY_MARKER_STALE_MS;
}

/** Efface les jetons des jours passés : le dossier de sauvegardes n'est pas une décharge. */
async function pruneDailyMarkers(paths: BookForgePaths, keepDay: string): Promise<void> {
  let names: string[];
  try {
    names = await readdir(paths.backups);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(DAILY_MARKER_PREFIX)) continue;
    if (name === `${DAILY_MARKER_PREFIX}${keepDay}`) continue;
    await rm(join(paths.backups, name), { force: true });
  }
}

/**
 * Espace libre du volume qui héberge `path`, en gigaoctets. Le répertoire peut ne pas
 * encore exister : on remonte au premier ancêtre présent plutôt que de renvoyer
 * « non mesurable », ce qui masquerait un disque réellement plein.
 */
async function realFreeDiskGb(path: string): Promise<number | undefined> {
  let current = resolve(path);
  for (let depth = 0; depth < 32; depth += 1) {
    try {
      const info = await statfs(current);
      return (Number(info.bavail) * Number(info.bsize)) / 1024 ** 3;
    } catch {
      const parent = dirname(current);
      if (parent === current) return undefined;
      current = parent;
    }
  }
  return undefined;
}

export async function runDailyBackup(options: DailyBackupOptions): Promise<DailyBackupReport> {
  const now = options.now ?? new Date();
  const day = dayKey(now);
  const report: DailyBackupReport = { status: "deja-faite", day, pruned: [] };

  if (options.config && !options.config.backups.autoDaily) {
    return { ...report, status: "desactivee" };
  }

  try {
    // Une sauvegarde MANUELLE du jour compte : docs/18 §2 veut une sauvegarde par jour,
    // pas une sauvegarde automatique par jour en plus de celles de l'utilisateur.
    const existing = (await listBackups(options.paths)).find(
      (entry) => dayKey(entry.createdAt) === day,
    );
    if (existing) return { ...report, id: existing.id };

    await mkdir(options.paths.backups, { recursive: true });

    /**
     * GARDE-FOU DE DISQUE — il n'existait pas, et il ne pouvait pas manquer tant que la
     * sauvegarde était manuelle : c'est l'automatisation qui le rend indispensable.
     *
     * Une sauvegarde, ce sont un dump complet PLUS une archive intégrale des `assets/` et
     * des `exports/` (l'archive n'est pas incrémentale, écart assumé en D-020 §2), et il
     * s'en crée désormais une par jour, sans que personne l'ait demandée. Sur un disque
     * déjà à bout, cela remplit les derniers gigaoctets pendant la nuit et rend la machine
     * inutilisable — pour PROTÉGER des données. docs/18 §3 place justement l'alerte
     * « disque < 5 Go » au même rang que « sauvegarde en échec » : on refuse, on le dit,
     * et on ne touche à rien.
     */
    const libre = await (options.freeDiskGb ?? realFreeDiskGb)(options.paths.backups);
    if (libre !== undefined && libre < REQUIREMENTS.freeDiskGbWarn) {
      return {
        ...report,
        status: "echec",
        error:
          `Sauvegarde quotidienne annulée : il ne reste que ${libre.toFixed(1)} Go sur le ` +
          `volume de ${options.paths.backups} (seuil ${REQUIREMENTS.freeDiskGbWarn} Go, ` +
          `docs/18 §3). Libérer de l'espace, ou abaisser backups.keepDaily dans config.json.`,
      };
    }

    const marker = dailyMarkerPath(options.paths, day);
    try {
      await writeFile(marker, `${now.toISOString()}\n`, { flag: "wx", encoding: "utf8" });
    } catch (error) {
      // EEXIST : un autre processus a pris la journée il y a un instant. Ce n'est pas une
      // anomalie, c'est exactement ce que le jeton sert à dire — SAUF s'il est orphelin.
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        if (!(await jetonAbandonne(marker, now))) return report;
        // Le jeton a survécu à une coupure : la journée n'a AUCUNE sauvegarde et toutes les
        // tentatives suivantes se retiraient poliment en annonçant « déjà faite ». Le jeton
        // protège d'un dump en double ; il ne doit pas condamner la journée.
        await writeFile(marker, `${now.toISOString()}\n`, { encoding: "utf8" });
      } else throw error;
    }
    await pruneDailyMarkers(options.paths, day);

    try {
      const result = await createBackup({
        paths: options.paths,
        databaseUrl: options.databaseUrl,
        repoRoot: options.repoRoot,
        now,
        exec: options.exec,
        keep: retentionFromConfig(options.config),
      });
      return { status: "creee", day, id: result.id, pruned: result.pruned };
    } catch (error) {
      // Le jeton tombe avec la sauvegarde : une tentative ratée ne doit pas consommer la
      // journée. Sinon un `pg_dump` en échec à 8 h interdisait toute sauvegarde jusqu'au
      // lendemain — l'échec se transformait en absence silencieuse de sauvegarde.
      await unlink(marker).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    return { ...report, status: "echec", error: errorText(error) };
  }
}
