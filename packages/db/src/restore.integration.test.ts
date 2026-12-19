/**
 * TEST D'INTÉGRATION — LA RESTAURATION (docs/18 §2 : « `bookforge backup` (manuel) et
 * `bookforge restore <date>` — restore TESTÉ en CI (doc 16) : c'est le test qui compte » ;
 * docs/04 « Points de conception » §4 ; docs/16 §1, « commande restore depuis sauvegarde »).
 *
 * Une sauvegarde qu'on n'a jamais restaurée n'est pas une sauvegarde. Ce fichier joue donc
 * le scénario complet, sans raccourci :
 *   a. seeds + insertion de données REPÉRABLES (un livre au titre unique, une édition avec
 *      son `campaignCode`, un chapitre) ;
 *   b. `createBackup(...)` ;
 *   c. DESTRUCTION réelle par `resetTestDatabase(...)` — et VÉRIFICATION que les données
 *      ont bien disparu : sans cette étape, la restauration ne prouverait rien ;
 *   d. `restoreBackup(...)` ;
 *   e. COMPARAISON : comptes de TOUTES les tables de `TRUNCATION_ORDER`, puis contenu
 *      champ à champ des lignes repérables.
 * Plus : le `manifest.json` liste les migrations appliquées (une restauration croisée doit
 * se voir), et restaurer un identifiant inconnu lève une erreur explicite.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : `createBackup`/`restoreBackup` passent
 * par `docker compose exec` (backup.ts). Sans PostgreSQL NI Docker, la suite principale
 * s'arrête par `ctx.skip(raison)` et apparaît IGNORÉE — jamais verte à tort. La seconde
 * suite (garde-fous) ne dépend ni de la base ni de Docker : elle s'exécute réellement,
 * partout.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { BookForgeError, createPaths, errorMessage, type BookForgePaths } from "@bookforge/shared";
import { parsePostgresUrl, type PrismaClient } from "./client";
import { createBackup, restoreBackup, type BackupManifest, type RunCommand } from "./backup";
import { expectedPromptTemplateCount, runSeeds } from "./seed";
import {
  createTestClient,
  dbPackageRoot,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
  TRUNCATION_ORDER,
} from "./testing";

/** Racine du dépôt : c'est là que vit `docker-compose.yml` (backup.ts l'exige). */
const REPO_ROOT = resolve(dbPackageRoot(), "..", "..");

/* ------------------------------------------------------- socle et honnêteté du rapport */

let client: PrismaClient | undefined;
let unavailable: string | undefined;
let paths: BookForgePaths | undefined;
let tempRoot: string | undefined;

/** `docker compose` est-il réellement utilisable ? backup.ts en dépend entièrement. */
function dockerComposeAvailable(): boolean {
  try {
    const probe = spawnSync("docker", ["compose", "version"], {
      shell: process.platform === "win32",
      windowsHide: true,
      stdio: "ignore",
    });
    return probe.status === 0;
  } catch {
    return false;
  }
}

/** Monte le socle. Ne JETTE JAMAIS : un socle absent → tests IGNORÉS, pas rouges. */
async function prepareDatabase(): Promise<void> {
  const url = testDatabaseUrl();
  if (!url) {
    unavailable =
      "aucune base de test configurée : définir TEST_DATABASE_URL (ou DATABASE_URL) dans `.env`.";
    return;
  }
  if (!(await ensureTestDatabase())) {
    unavailable =
      `serveur PostgreSQL injoignable pour la base de test — ` +
      `lancer « docker compose up -d » (docs/03 §3).`;
    return;
  }
  try {
    migrateTestDatabase();
  } catch (error) {
    unavailable = `« prisma migrate deploy » a échoué sur la base de test : ${errorMessage(error)}`;
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    unavailable = "la base de test existe mais ne répond pas à « SELECT 1 ».";
    return;
  }
  if (!dockerComposeAvailable()) {
    unavailable =
      "« docker compose » indisponible : createBackup/restoreBackup exécutent pg_dump et " +
      "psql DANS le conteneur Postgres (backup.ts).";
    return;
  }
  client = createTestClient();
}

/**
 * Erreur levée par le `beforeAll` du scénario. Elle ne doit JAMAIS se lire comme une
 * absence de socle : quand un `beforeAll` lève, Vitest compte ses tests comme IGNORÉS, pas
 * comme échoués, et la ligne de synthèse affiche « 7 ignorés » — exactement ce qu'un
 * relecteur du gate interprète comme « pas de base de données ». Le test maître du lot
 * (« restore TESTÉ en CI : c'est le test qui compte », docs/18 §2) pouvait ainsi ne jamais
 * s'exécuter sans que rien ne le signale. On distingue donc les deux régimes : socle absent
 * → ignoré ; socle présent mais scénario en échec → ROUGE.
 */
let scenarioFailure: Error | undefined;

function skipWithoutDatabase(ctx: TestContext): void {
  if (unavailable !== undefined) ctx.skip(unavailable);
  if (scenarioFailure) {
    throw new Error(
      `Le montage du scénario de restauration a échoué alors que la base était disponible : ${scenarioFailure.message}`,
      { cause: scenarioFailure },
    );
  }
}

function captured<T>(ctx: TestContext, value: T | undefined, what: string): T {
  skipWithoutDatabase(ctx);
  if (value === undefined) throw new Error(`${what} : non capturé par beforeAll.`);
  return value;
}

/* ---------------------------------------------------------------- données repérables */

const TITRE_REPERABLE = "Le Livre Témoin de la Restauration — 7f3a9c";
const CODE_CAMPAGNE = "restore-7f3a9c";
const TITRE_CHAPITRE = "Chapitre témoin : ce qui doit revenir intact";

type BookRow = Awaited<ReturnType<PrismaClient["book"]["findUniqueOrThrow"]>>;
type EditionRow = Awaited<ReturnType<PrismaClient["edition"]["findUniqueOrThrow"]>>;
type ChapterRow = Awaited<ReturnType<PrismaClient["chapter"]["findUniqueOrThrow"]>>;

/** Comptes de TOUTES les tables vidées par `resetTestDatabase` — la comparaison de fond. */
async function tableCounts(prisma: PrismaClient): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of TRUNCATION_ORDER) {
    // `table` vient d'un tuple `as const` : aucune donnée externe n'entre dans ce SQL.
    const rows = await prisma.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*)::bigint AS count FROM "${table}"`,
    );
    counts[table] = Number(rows[0]?.count ?? 0);
  }
  return counts;
}

/* ------------------------------------------------------------------ scénario complet */

let countsBefore: Record<string, number> | undefined;
let countsAfterReset: Record<string, number> | undefined;
let countsAfterRestore: Record<string, number> | undefined;
let bookBefore: BookRow | undefined;
let bookAfter: BookRow | null | undefined;
let editionBefore: EditionRow | undefined;
let editionAfter: EditionRow | null | undefined;
let chapterBefore: ChapterRow | undefined;
let chapterAfter: ChapterRow | null | undefined;
let manifest: BackupManifest | undefined;
let manifestOnDisk: BackupManifest | undefined;
let backupDirectory: string | undefined;

beforeAll(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "bookforge-restore-"));
  paths = createPaths(tempRoot);
  paths.ensureBaseDirs();
  await prepareDatabase();
});

afterAll(async () => {
  await client?.$disconnect();
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

describe("sauvegarde → destruction → restauration (docs/18 §2, docs/16 §1)", () => {
  beforeAll(async () => {
    try {
      await monterLeScenario();
    } catch (error) {
      // On CAPTURE au lieu de laisser remonter : une exception ici transformerait les sept
      // tests du scénario en « ignorés ». `skipWithoutDatabase` la refera surface en rouge.
      scenarioFailure = error instanceof Error ? error : new Error(String(error));
    }
  });

  async function monterLeScenario(): Promise<void> {
    if (!client || !paths) return;
    const databaseUrl = testDatabaseUrl();
    if (!databaseUrl) return;

    // --- a. état d'origine : référentiel seedé + données repérables -------------------
    await resetTestDatabase(client);
    await runSeeds(client);

    const persona = await client.authorPersona.findFirstOrThrow();
    const mold = await client.mold.findUniqueOrThrow({ where: { key: "essai" } });
    const book = await client.book.create({
      data: {
        title: TITRE_REPERABLE,
        subtitle: "Sous-titre témoin",
        personaId: persona.id,
        moldId: mold.id,
        audience: "tous",
        sliders: { technicite: 40, ton: 60, densite: 50, humour: 20 },
        status: "draft",
        targetWords: 12_345,
      },
    });
    const edition = await client.edition.create({
      data: {
        bookId: book.id,
        language: "fr",
        versionLabel: "1.0",
        status: "building",
        // D-014 / D-015 §2 : un `campaignCode` par édition, unique, immuable une fois
        // imprimé. Le perdre à la restauration rendrait des QR papier irrésolubles.
        campaignCode: CODE_CAMPAGNE,
      },
    });
    const chapter = await client.chapter.create({
      data: {
        bookId: book.id,
        language: "fr",
        position: 2,
        kind: "chapitre",
        title: TITRE_CHAPITRE,
      },
    });

    bookBefore = await client.book.findUniqueOrThrow({ where: { id: book.id } });
    editionBefore = await client.edition.findUniqueOrThrow({ where: { id: edition.id } });
    chapterBefore = await client.chapter.findUniqueOrThrow({ where: { id: chapter.id } });
    countsBefore = await tableCounts(client);

    // --- b. sauvegarde ---------------------------------------------------------------
    const backup = await createBackup({ paths, databaseUrl, repoRoot: REPO_ROOT });
    manifest = backup.manifest;
    backupDirectory = backup.directory;
    manifestOnDisk = JSON.parse(
      await readFile(join(backup.directory, "manifest.json"), "utf8"),
    ) as BackupManifest;

    // --- c. DESTRUCTION --------------------------------------------------------------
    await resetTestDatabase(client);
    countsAfterReset = await tableCounts(client);

    // --- d. restauration -------------------------------------------------------------
    // `restoreFiles: false` : ce test porte sur la BASE. Les archives d'assets/exports
    // sont un autre chantier ; les mêler ici rendrait l'échec ambigu.
    await restoreBackup({
      paths,
      databaseUrl,
      repoRoot: REPO_ROOT,
      id: backup.id,
      restoreFiles: false,
    });

    // --- e. relevé après restauration ------------------------------------------------
    countsAfterRestore = await tableCounts(client);
    bookAfter = await client.book.findUnique({ where: { id: book.id } });
    editionAfter = await client.edition.findUnique({ where: { id: edition.id } });
    chapterAfter = await client.chapter.findUnique({ where: { id: chapter.id } });
  }

  it("détruit RÉELLEMENT les données avant de restaurer (sinon le test ne prouve rien)", (ctx) => {
    const before = captured(ctx, countsBefore, "comptes avant sauvegarde");
    const afterReset = captured(ctx, countsAfterReset, "comptes après destruction");

    // Garde-fou : l'état d'origine doit être NON VIDE, sinon « tout est revenu » est trivial.
    expect(before.Book).toBeGreaterThan(0);
    expect(before.Edition).toBeGreaterThan(0);
    expect(before.Chapter).toBeGreaterThan(0);
    expect(before.Mold).toBe(9);

    for (const table of TRUNCATION_ORDER) {
      expect(afterReset[table], `${table} : la destruction n'a rien vidé`).toBe(0);
    }
  });

  it("rend à CHAQUE table de TRUNCATION_ORDER son compte d'origine", (ctx) => {
    const before = captured(ctx, countsBefore, "comptes avant sauvegarde");
    const afterRestore = captured(ctx, countsAfterRestore, "comptes après restauration");
    expect(afterRestore).toEqual(before);
  });

  it("rend le référentiel seedé intégralement (9 / 56 / 4 / 1 / gabarits)", (ctx) => {
    const afterRestore = captured(ctx, countsAfterRestore, "comptes après restauration");
    expect(afterRestore.Mold).toBe(9);
    expect(afterRestore.JudgeDefinition).toBe(56);
    expect(afterRestore.NarrationProfile).toBe(4);
    expect(afterRestore.AuthorPersona).toBe(1);
    // Pas `57` en dur : le seed écrit « 57 + somme des gabarits déclarés par les moules
    // seedés » (docs/10 §4). Un nombre figé ici casserait au premier moule ajouté, et
    // quelqu'un le remettrait à jour à la main — ce qui est très exactement le « code
    // nouveau » que le critère d'acceptation de docs/10 §4 interdit.
    expect(afterRestore.PromptTemplate).toBe(expectedPromptTemplateCount());
  });

  it("rend le livre repéré à l'identique, champ à champ", (ctx) => {
    const before = captured(ctx, bookBefore, "livre avant sauvegarde");
    const after = captured(ctx, bookAfter ?? undefined, "livre après restauration");
    expect(after.title).toBe(TITRE_REPERABLE);
    expect(after).toEqual(before);
  });

  it("rend l'édition et son campaignCode à l'identique (D-014, docs/15 §2 bis)", (ctx) => {
    const before = captured(ctx, editionBefore, "édition avant sauvegarde");
    const after = captured(ctx, editionAfter ?? undefined, "édition après restauration");
    expect(after.campaignCode).toBe(CODE_CAMPAGNE);
    expect(after).toEqual(before);
  });

  it("rend le chapitre repéré à l'identique", (ctx) => {
    const before = captured(ctx, chapterBefore, "chapitre avant sauvegarde");
    const after = captured(ctx, chapterAfter ?? undefined, "chapitre après restauration");
    expect(after.title).toBe(TITRE_CHAPITRE);
    expect(after).toEqual(before);
  });

  it("écrit un manifest.json qui liste les migrations appliquées (docs/18 §2)", (ctx) => {
    const rendered = captured(ctx, manifest, "manifeste rendu par createBackup");
    const onDisk = captured(ctx, manifestOnDisk, "manifest.json relu sur disque");
    const directory = captured(ctx, backupDirectory, "répertoire de la sauvegarde");

    expect(onDisk).toEqual(rendered);
    expect(existsSync(join(directory, rendered.files.dump))).toBe(true);

    // Le manifeste sert à repérer une restauration CROISÉE : sans la liste des
    // migrations, on ne saurait pas qu'un dump vient d'un schéma antérieur.
    expect(rendered.migrations.length).toBeGreaterThan(0);
    expect(rendered.migrations).toContain("20260726231000_run_actif_unique_par_livre");
    expect(rendered.migrations).toEqual([...rendered.migrations].sort());
    // Le nom est DÉRIVÉ de l'URL de test, jamais écrit en dur : chaque travailleur Vitest
    // a sa propre base (`…_test_w<N>`, voir `testing.ts`). Un littéral ici ne testerait
    // plus le manifeste mais la disposition du parc de bases de test.
    expect(rendered.database).toBe(
      parsePostgresUrl(captured(ctx, testDatabaseUrl(), "URL de la base de test")).database,
    );
  });
});

/* ----------------------------------------------- garde-fous, sans base ni Docker requis */

describe("garde-fous de la restauration (aucune base, aucun conteneur nécessaires)", () => {
  let guardPaths: BookForgePaths | undefined;
  let guardRoot: string | undefined;

  /** Une commande qui échoue si elle est appelée : rien ne doit être exécuté ici. */
  const execInterdit: RunCommand = (command) =>
    Promise.reject(new Error(`aucune commande ne devait être lancée (« ${command} »).`));

  beforeAll(async () => {
    guardRoot = await mkdtemp(join(tmpdir(), "bookforge-restore-guard-"));
    guardPaths = createPaths(guardRoot);
    guardPaths.ensureBaseDirs();
    // Une sauvegarde au nom valide, pour que le message d'erreur ait quelque chose à citer.
    // Elle doit porter un MANIFESTE : un répertoire sans manifeste n'est plus considéré
    // comme une sauvegarde (sinon la rotation comptait des reliquats et pouvait expulser
    // de vraies sauvegardes du quota).
    const existante = join(guardPaths.backups, "2026-01-02T030405");
    await mkdir(existante, { recursive: true });
    await writeFile(
      join(existante, "manifest.json"),
      JSON.stringify({
        id: "2026-01-02T030405",
        createdAt: "2026-01-02T03:04:05.000Z",
        database: "bookforge_test",
        tier: "daily",
        files: { dump: "base.sql.gz" },
        digests: {},
        migrations: [],
      }),
      "utf8",
    );
  });

  afterAll(async () => {
    if (guardRoot) await rm(guardRoot, { recursive: true, force: true });
  });

  it("refuse un identifiant inconnu par une BookForgeError explicite", async () => {
    expect(guardPaths).toBeDefined();
    if (!guardPaths) return;

    const failure = await restoreBackup({
      paths: guardPaths,
      databaseUrl: "postgresql://bookforge:bookforge@localhost:5433/bookforge_test",
      repoRoot: REPO_ROOT,
      id: "sauvegarde-qui-nexiste-pas",
      exec: execInterdit,
    }).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure, "restaurer un identifiant inconnu aurait dû échouer").toBeInstanceOf(
      BookForgeError,
    );
    if (!(failure instanceof BookForgeError)) return;
    expect(failure.code).toBe("CONFIG_INVALID");
    expect(failure.message).toContain("sauvegarde-qui-nexiste-pas");
    // Le message doit ÊTRE UTILE : il énumère ce qui est réellement disponible.
    expect(failure.message).toContain("2026-01-02T030405");
    expect(failure.details.id).toBe("sauvegarde-qui-nexiste-pas");
  });
});
