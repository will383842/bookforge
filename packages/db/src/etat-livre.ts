/**
 * 3.2-a — sauvegarder et restaurer l'ÉTAT D'UN LIVRE (docs/chantiers/2026-12-19, vague 5).
 *
 * Un livre en cours d'écriture sur GitHub vit sur une machine qui peut disparaître : à
 * chaque pause, tout ce qui n'est pas reconstructible (la base, les couvertures, les
 * exports) part dans UN seul `.tar.gz` déposé dans une Release privée (`depot-sauvegardes`).
 *
 * Le gros du travail est délégué à `createBackup` / `restoreBackup` (backup.ts) : dump par
 * `docker compose exec` (aucune question de version de `pg_dump`), empreintes, chemins sûrs,
 * restauration en transaction. Ce fichier ajoute ce qui est propre au livre :
 *   - une LISTE BLANCHE de ce qui entre dans l'archive, et un refus de tout secret ;
 *   - un manifeste Zod strict (livre, commit, passage, migrations, dépense en nano-dollars) ;
 *   - une restauration prudente (même livre, base vide de livre, migrations cohérentes).
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createGunzip } from "node:zlib";
import { z } from "zod";
import { BookForgeError } from "@bookforge/shared";
import {
  backupManifestSchema,
  createBackup,
  restoreBackup,
  type BackupManifest,
  type BackupOptions,
  type RunCommand,
} from "./backup";
import { getPrisma } from "./client";

/* ------------------------------------------------------------------ constantes */

/** Les seuls membres admis dans l'archive d'un livre. Tout le reste est refusé. */
export const LISTE_BLANCHE = [
  "base.sql.gz",
  "assets.tar",
  "exports.tar",
  "manifest.json",
  "livre.json",
] as const;
const NOM_MANIFESTE_LIVRE = "livre.json";

/** Identifiant de livre : sert dans un nom de fichier et une étiquette Git. */
export const identifiantLivreSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** Dépense en nano-dollars, en TEXTE : un entier n'est pas sûr au-delà de 2^53. */
const nanoDollarsSchema = z.string().regex(/^\d{1,30}$/);

/** Manifeste de l'archive d'un livre. Strict : une propriété inconnue est un refus. */
export const manifesteLivreSchema = z
  .object({
    version: z.literal(1),
    livre: identifiantLivreSchema,
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    passage: z.number().int().nonnegative(),
    date: z.string().datetime(),
    migrations: z.array(z.string().min(1)),
    /** SHA-256 du dump (`base.sql.gz`) : l'identité du contenu sauvegardé. */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    depenseNanoUsd: nanoDollarsSchema,
  })
  .strict();
export type ManifesteLivre = z.infer<typeof manifesteLivreSchema>;

const MOTIFS_SECRETS: readonly { motif: RegExp; nom: string }[] = [
  { motif: /sk-ant-[A-Za-z0-9_-]{20,}/, nom: "clé Anthropic" },
  { motif: /gh[pousr]_[A-Za-z0-9]{36,}/, nom: "jeton GitHub" },
  { motif: /github_pat_[A-Za-z0-9_]{22,}/, nom: "jeton GitHub" },
];
/**
 * Un motif long évite de bloquer une sauvegarde saine (des octets d'image peuvent ressembler à
 * `ghp_`). Le chevauchement entre deux lectures est au moins aussi long que le plus court
 * motif complet (préfixe + longueur minimale), avec de la marge : un jeton coupé en deux
 * lectures est vu en entier.
 */
const CHEVAUCHEMENT = 128;

/* --------------------------------------------------------------------- exécution */

/** Exécuteur par défaut (le même contrat que `RunCommand` de backup.ts, sans shell). */
export const executer: RunCommand = (command, args, options) =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], { cwd: options.cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    let fichierFerme: Promise<void> = Promise.resolve();
    if (options.stdoutFile) {
      const sortie = createWriteStream(options.stdoutFile);
      fichierFerme = new Promise<void>((fini, echec) => {
        sortie.on("close", () => fini());
        sortie.on("error", echec);
      });
      child.stdout?.pipe(sortie);
    } else {
      child.stdout?.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
    }
    child.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf8")));
    // Un processus qui ferme son entrée avant d'avoir tout lu (EPIPE) ne doit pas faire
    // tomber le nôtre : l'erreur est notée, le code de sortie dira le reste.
    child.stdin?.on("error", (e) => {
      stderr += `\n${e.message}`;
    });
    if (options.input !== undefined) child.stdin?.end(options.input);
    child.on("error", (e) => resolve({ ok: false, stdout, stderr: e.message }));
    child.on("close", (code) => {
      fichierFerme.then(
        () => resolve({ ok: code === 0, stdout, stderr }),
        (e: Error) => resolve({ ok: false, stdout, stderr: `${stderr}\n${e.message}`.trim() }),
      );
    });
  });

function refus(message: string, details: Record<string, unknown> = {}): never {
  throw new BookForgeError("CONFIG_INVALID", message, details);
}

/* --------------------------------------------------------------------- secrets */

/** Cherche un secret dans un flux, par fenêtres qui se chevauchent. */
async function secretDansFlux(flux: AsyncIterable<Buffer | string>): Promise<string | undefined> {
  let queue = "";
  for await (const morceau of flux) {
    const texte = queue + (typeof morceau === "string" ? morceau : morceau.toString("latin1"));
    for (const { motif, nom } of MOTIFS_SECRETS) if (motif.test(texte)) return nom;
    queue = texte.slice(-CHEVAUCHEMENT);
  }
  return undefined;
}

async function secretDansFichier(
  chemin: string,
  decompresser = false,
): Promise<string | undefined> {
  const lecture = createReadStream(chemin);
  return secretDansFlux(decompresser ? lecture.pipe(createGunzip()) : lecture);
}

/** Parcourt une arborescence ; refuse les noms interdits et les secrets dans le contenu. */
async function verifierSource(racine: string, relatif = ""): Promise<void> {
  if (!existsSync(racine)) return;
  for (const entree of await readdir(join(racine, relatif), { withFileTypes: true })) {
    const rel = join(relatif, entree.name);
    if (/^\.env(\.|$)/i.test(entree.name)) {
      refus(`Sauvegarde refusée : le fichier ${rel} ressemble à un .env (secret).`, {
        fichier: rel,
      });
    }
    if (entree.name.toLowerCase() === "secrets") {
      refus(
        `Sauvegarde refusée : le dossier ${rel} (secrets/) ne part jamais dans une sauvegarde.`,
        {
          fichier: rel,
        },
      );
    }
    if (entree.isDirectory()) await verifierSource(racine, rel);
    else if (entree.isFile()) {
      const trouve = await secretDansFichier(join(racine, rel));
      if (trouve) {
        refus(`Sauvegarde refusée : ${rel} contient un secret (${trouve}).`, { fichier: rel });
      }
    }
  }
}

/** `pg_dump` termine toujours par cette ligne : son absence = dump tronqué. */
const FIN_DE_DUMP = "-- PostgreSQL database dump complete";

async function dumpComplet(dumpGz: string): Promise<boolean> {
  let queue = "";
  for await (const morceau of createReadStream(dumpGz).pipe(createGunzip())) {
    queue = (queue + (morceau as Buffer).toString("utf8")).slice(-1024);
  }
  return queue.includes(FIN_DE_DUMP);
}

/** Lit les livres de la base (Prisma). Remplaçable dans les tests. */
async function livresParDefaut(): Promise<string[]> {
  return (await getPrisma().book.findMany({ select: { id: true } })).map((l) => l.id);
}

/** Migrations réellement appliquées dans la base (et non celles du dossier du code). */
async function migrationsParDefaut(): Promise<string[]> {
  const lignes = await getPrisma().$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
    ORDER BY migration_name`;
  return lignes.map((l) => l.migration_name);
}

function exigerSeulLivre(livres: string[], attendu: string, moment: string): void {
  if (livres.length !== 1 || livres[0] !== attendu) {
    refus(
      `La base doit contenir uniquement le livre annoncé (${attendu}) ${moment} : ${livres.length === 0 ? "aucun livre trouvé" : `trouvé : ${livres.join(", ")}`}.`,
      { attendu, trouves: livres },
    );
  }
}

/* -------------------------------------------------------------------- utilitaires */

async function sha256Fichier(chemin: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const morceau of createReadStream(chemin)) hash.update(morceau as Buffer);
  return hash.digest("hex");
}

async function migrationsDuCode(repoRoot: string): Promise<string[]> {
  const dossier = join(repoRoot, "packages", "db", "prisma", "migrations");
  if (!existsSync(dossier)) return [];
  return (await readdir(dossier, { withFileTypes: true }))
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

function nomArchive(manifeste: ManifesteLivre, idSauvegarde: string, finale: boolean): string {
  return `${finale ? "finale" : "sauvegarde"}-${manifeste.livre}-${idSauvegarde}-p${manifeste.passage}.tar.gz`;
}

/* -------------------------------------------------------------------- sauvegarde */

export interface SauvegarderLivreParams {
  livre: string;
  commit: string;
  passage: number;
  finale: boolean;
  /** Total dépensé par le livre, en nano-dollars, en texte. */
  depenseNanoUsd: string;
  options: BackupOptions;
  /** Ids des livres présents dans la base (défaut : Prisma). Il ne doit y avoir que `livre`. */
  livresDansBase?: () => Promise<string[]>;
  /** Migrations appliquées dans la base (défaut : `_prisma_migrations`). */
  migrationsAppliquees?: () => Promise<string[]>;
  /** Où poser l'archive (défaut : `<racine>/sauvegardes-livre`, PAS le dossier des sauvegardes de l'utilisateur). */
  dossierSortie?: string;
}

export async function sauvegarderLivre(
  params: SauvegarderLivreParams,
): Promise<{ fichier: string; manifeste: ManifesteLivre }> {
  const { options } = params;
  const exec = options.exec ?? executer;
  const identifiant = identifiantLivreSchema.safeParse(params.livre);
  if (!identifiant.success) refus(`Identifiant de livre invalide : « ${params.livre} ».`);

  // 0. La base ne contient que CE livre : sinon l'archive en emporterait d'autres.
  exigerSeulLivre(
    await (params.livresDansBase ?? livresParDefaut)(),
    params.livre,
    "avant la sauvegarde",
  );

  // 1. Les sources d'abord : on ne fabrique rien tant qu'un secret y traîne.
  await verifierSource(options.paths.assets);
  await verifierSource(options.paths.exports);

  const scratch = await mkdtemp(join(tmpdir(), "bookforge-livre-"));
  try {
    // 2. `createBackup` dans un dossier jetable : sa rotation ne touche pas aux sauvegardes
    // ordinaires de l'utilisateur, et rien n'y reste.
    const racineSauvegardes = join(scratch, "b");
    const resultat = await createBackup({
      ...options,
      exec,
      paths: { ...options.paths, backups: racineSauvegardes },
    });
    const dossier = resultat.directory;

    // 3. Les fichiers produits sont fouillés à leur tour (le dump peut contenir un secret).
    const dump = join(dossier, "base.sql.gz");
    const trouveDump = await secretDansFichier(dump, true);
    if (trouveDump) refus(`Sauvegarde refusée : la base contient un secret (${trouveDump}).`);
    for (const cle of ["assets", "exports"] as const) {
      const nom = resultat.manifest.files[cle];
      if (!nom) continue;
      const trouve = await secretDansFichier(join(dossier, nom));
      if (trouve) refus(`Sauvegarde refusée : ${cle} contient un secret (${trouve}).`);
    }

    // 3 bis. Un dump tronqué est refusé tout de suite, pas le jour de la restauration.
    if (!(await dumpComplet(dump))) {
      refus("Sauvegarde refusée : le dump de la base est tronqué (fin de dump absente).");
    }

    // 4. Manifeste du livre.
    const manifeste = manifesteLivreSchema.parse({
      version: 1,
      livre: params.livre,
      commit: params.commit,
      passage: params.passage,
      date: (options.now ?? new Date()).toISOString(),
      migrations: await (params.migrationsAppliquees ?? migrationsParDefaut)(),
      sha256: await sha256Fichier(dump),
      depenseNanoUsd: params.depenseNanoUsd,
    });
    await writeFile(join(dossier, NOM_MANIFESTE_LIVRE), `${JSON.stringify(manifeste, null, 2)}\n`);

    // 5. Un seul `.tar.gz`, membres de la liste blanche uniquement.
    const membres = LISTE_BLANCHE.filter((m) => existsSync(join(dossier, m)));
    const sortie = params.dossierSortie ?? options.paths.under("sauvegardes-livre");
    await mkdir(sortie, { recursive: true });
    const fichier = join(sortie, nomArchive(manifeste, resultat.id, params.finale));
    const tmpArchive = `${fichier}.partiel`;
    const tar = await exec("tar", ["-czf", basename(tmpArchive), "-C", dossier, ...membres], {
      cwd: sortie,
    });
    if (!tar.ok) {
      await rm(tmpArchive, { force: true });
      refus(`L'archive du livre n'a pas pu être créée : ${tar.stderr.trim().slice(-300)}`);
    }
    await rename(tmpArchive, fichier);
    return { fichier, manifeste };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ vérification */

interface Extraction {
  dossier: string;
  manifeste: ManifesteLivre;
  sauvegarde: BackupManifest;
}

function normaliser(membre: string): string {
  return membre.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
}

/** Extrait dans `destination` après avoir contrôlé la liste des membres, puis les empreintes. */
async function extraireEtVerifier(
  fichier: string,
  exec: RunCommand,
  destination: string,
): Promise<Extraction> {
  if (!existsSync(fichier)) refus(`Archive introuvable : ${basename(fichier)}.`);
  // Nom relatif + dossier de travail : une lettre de lecteur (`C:\…`) ferait lire à tar
  // « C » comme un nom de machine distante.
  const cwd = dirname(fichier);
  const nomFichier = basename(fichier);
  const liste = await exec("tar", ["-tzf", nomFichier], { cwd });
  if (!liste.ok)
    refus(`Archive illisible (${basename(fichier)}) : ${liste.stderr.trim().slice(-300)}`);
  const membres = liste.stdout
    .split(/\r?\n/)
    .map(normaliser)
    .filter((m) => m !== "" && m !== ".");
  const admis = new Set<string>(LISTE_BLANCHE);
  for (const membre of membres) {
    if (!admis.has(membre)) {
      refus(`Archive refusée : le membre « ${membre} » est hors de la liste blanche.`, { membre });
    }
  }
  if (
    !membres.includes("base.sql.gz") ||
    !membres.includes(NOM_MANIFESTE_LIVRE) ||
    !membres.includes("manifest.json")
  ) {
    refus("Archive refusée : dump ou manifeste absent.");
  }

  await mkdir(destination, { recursive: true });
  const extraction = await exec("tar", ["-xzf", nomFichier, "-C", destination], { cwd });
  if (!extraction.ok) refus(`Extraction impossible : ${extraction.stderr.trim().slice(-300)}`);
  for (const membre of membres) {
    const stat = await lstat(join(destination, membre));
    if (!stat.isFile()) refus(`Archive refusée : « ${membre} » n'est pas un fichier ordinaire.`);
  }

  let manifeste: ManifesteLivre;
  let sauvegarde: BackupManifest;
  try {
    manifeste = manifesteLivreSchema.parse(
      JSON.parse(await readFile(join(destination, NOM_MANIFESTE_LIVRE), "utf8")),
    );
    sauvegarde = backupManifestSchema.parse(
      JSON.parse(await readFile(join(destination, "manifest.json"), "utf8")),
    );
  } catch (erreur) {
    return refus(
      `Manifeste de l'archive invalide : ${erreur instanceof Error ? erreur.message.slice(0, 300) : String(erreur)}`,
    );
  }

  for (const [cle, empreinte] of Object.entries(sauvegarde.digests)) {
    const nom = sauvegarde.files[cle as "dump" | "assets" | "exports"];
    if (!nom || !admis.has(nom)) refus(`Archive refusée : fichier « ${cle} » inattendu.`);
    const chemin = join(destination, nom);
    if (!existsSync(chemin) || (await sha256Fichier(chemin)) !== empreinte.sha256) {
      refus(`Archive corrompue : l'empreinte de ${cle} ne correspond pas.`);
    }
  }
  if ((await sha256Fichier(join(destination, "base.sql.gz"))) !== manifeste.sha256) {
    refus("Archive corrompue : l'empreinte du dump ne correspond pas au manifeste du livre.");
  }
  if (!(await dumpComplet(join(destination, "base.sql.gz")))) {
    refus("Archive refusée : le dump de la base est tronqué (fin de dump absente).");
  }
  return { dossier: destination, manifeste, sauvegarde };
}

/** Vérifie une archive sans rien restaurer. Lève si elle n'est pas saine. */
export async function verifierArchiveLivre(
  fichier: string,
  options: { exec?: RunCommand } = {},
): Promise<ManifesteLivre> {
  const scratch = await mkdtemp(join(tmpdir(), "bookforge-verif-"));
  try {
    return (await extraireEtVerifier(fichier, options.exec ?? executer, join(scratch, "x")))
      .manifeste;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------- restauration */

export interface RestaurerLivreParams {
  fichier: string;
  /** Le livre qu'on s'attend à retrouver : une autre archive est refusée. */
  livre: string;
  options: BackupOptions;
  /** Nombre de livres déjà présents dans la base (défaut : Prisma). */
  livresPresents?: () => Promise<number>;
  /** Ids des livres présents APRÈS la restauration (défaut : Prisma) : seulement `livre`. */
  livresApres?: () => Promise<string[]>;
  /** Applique les migrations plus récentes que l'archive (défaut : `migrate deploy`). */
  migrer?: () => Promise<void>;
}

export async function restaurerLivre(params: RestaurerLivreParams): Promise<ManifesteLivre> {
  const { options } = params;
  const exec = options.exec ?? executer;
  const scratch = await mkdtemp(join(tmpdir(), "bookforge-restaure-"));
  try {
    const x = join(scratch, "x");
    const { manifeste, sauvegarde } = await extraireEtVerifier(params.fichier, exec, x);

    if (manifeste.livre !== params.livre) {
      refus(
        `Restauration refusée : l'archive est celle du livre ${manifeste.livre}, pas de ${params.livre}.`,
      );
    }
    const code = await migrationsDuCode(options.repoRoot);
    const inconnues = manifeste.migrations.filter((m) => !code.includes(m));
    if (inconnues.length > 0) {
      refus(
        `Restauration refusée : migration inconnue du code (${inconnues.join(", ")}). Le code est plus ancien que l'archive.`,
        { inconnues },
      );
    }
    const nouvelles = code.filter((m) => !manifeste.migrations.includes(m));

    const present = await (params.livresPresents ?? (async () => getPrisma().book.count()))();
    if (present > 0) {
      refus("Restauration refusée : la base contient déjà un livre. Elle doit être vide de livre.");
    }

    // `restoreBackup` lit un dossier `<racine>/<id>/` : on y range l'extraction.
    const racine = join(scratch, "b");
    await mkdir(racine, { recursive: true });
    await rename(x, join(racine, sauvegarde.id));
    await restoreBackupEnPlace({
      ...params,
      exec,
      racine,
      id: sauvegarde.id,
      ecartSchema: nouvelles.length > 0,
    });

    if (nouvelles.length > 0) {
      await (params.migrer ?? (() => migrerParDefaut(options.repoRoot, exec)))();
    }
    exigerSeulLivre(
      await (params.livresApres ?? livresParDefaut)(),
      params.livre,
      "après la restauration",
    );
    return manifeste;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function restoreBackupEnPlace(p: {
  options: BackupOptions;
  exec: RunCommand;
  racine: string;
  id: string;
  ecartSchema: boolean;
}): Promise<void> {
  await restoreBackup({
    ...p.options,
    exec: p.exec,
    paths: { ...p.options.paths, backups: p.racine },
    id: p.id,
    // Le contrôle des migrations est fait ici, à partir de celles lues dans la base.
    allowSchemaMismatch: true,
    // Code plus récent que l'archive : on repart d'un schéma vide, dans la même transaction,
    // sinon une table de la migration neuve, liée à une ancienne, bloque les `DROP TABLE`.
    reinitialiserSchema: p.ecartSchema,
  });
}

async function migrerParDefaut(repoRoot: string, exec: RunCommand): Promise<void> {
  const r = await exec("pnpm", ["--filter", "@bookforge/db", "migrate:deploy"], { cwd: repoRoot });
  if (!r.ok) refus(`Les migrations n'ont pas pu être appliquées : ${r.stderr.trim().slice(-300)}`);
}
