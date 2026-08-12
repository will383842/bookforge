/**
 * Outillage des tests d'intégration (docs/16 §1 : « Vitest + Postgres/Redis de test »).
 *
 * Principe : les tests ne touchent JAMAIS la base de travail de Will. Ils utilisent
 * `TEST_DATABASE_URL` (`.env.example`), une base distincte créée à la volée, migrée puis
 * vidée entre les fichiers. Si la base de test est injoignable, les tests d'intégration
 * se déclarent explicitement ignorés — jamais silencieusement verts.
 */

import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "@bookforge/shared";
import { createPrismaClient, parsePostgresUrl, type PrismaClient } from "./client";

/** Racine du paquet `@bookforge/db` (là où vit `prisma/schema.prisma`). */
export function dbPackageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

/**
 * URL de la base de test. Priorité : `TEST_DATABASE_URL`, sinon `DATABASE_URL` avec le
 * suffixe `_test` — on ne tombe JAMAIS sur la base de travail par accident.
 */
export function testDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!env.TEST_DATABASE_URL && !env.DATABASE_URL) loadDotEnv({ env });
  // `||` et non `??` : une variable DÉFINIE MAIS VIDE (`TEST_DATABASE_URL=` dans `.env`, ou
  // exportée vide par un script) court-circuitait le repli documenté et rendait la base de
  // test « introuvable ». Les 37 tests d'intégration du lot se déclaraient alors ignorés,
  // `vitest run` sortait 0 et le gate était vert sans avoir rien vérifié — la panne exacte
  // que B-001 a déjà coûtée une fois.
  const explicit = env.TEST_DATABASE_URL?.trim() || undefined;
  const working = env.DATABASE_URL?.trim() || undefined;
  const base = explicit ?? working;
  if (!base) return undefined;
  try {
    const url = new URL(base);
    const name = url.pathname.replace(/^\//, "");
    if (!name) return undefined;
    const finalName = `${explicit ? name : `${name}_test`}${suiteSuffix(env)}${workerSuffix(env)}`;

    // GARDE-FOU DE DERNIER RECOURS : `resetTestDatabase` exécute un `TRUNCATE … CASCADE` sur
    // les 26 tables. Le suffixe par travailleur ne protège que SOUS Vitest ; hors Vitest (un
    // script de fixtures, un `tsx` de dépannage du RUNBOOK) une `TEST_DATABASE_URL` pointant
    // par erreur sur la base de travail effaçait tous les livres. Deux refus explicites :
    // une base de test ne peut jamais être la base de travail, ni porter un nom sans `test`.
    if (working) {
      try {
        const workingName = new URL(working).pathname.replace(/^\//, "");
        if (finalName === workingName) return undefined;
      } catch {
        /* URL de travail illisible : le contrôle ci-dessous reste en place. */
      }
    }
    if (!finalName.includes("test")) return undefined;

    url.pathname = `/${finalName}`;
    return url.toString();
  } catch {
    return undefined;
  }
}

/**
 * Suffixe d'ISOLATION PAR TRAVAILLEUR, vide hors de Vitest.
 *
 * Les fichiers d'intégration s'exécutent en parallèle (`pool: "forks"` n'a JAMAIS voulu
 * dire « un seul fork », contrairement à ce que promettait le commentaire de
 * `vitest.config.ts`). Sur une base unique partagée, le `TRUNCATE` de la restauration
 * vidait le référentiel que le test des seeds venait d'écrire, et réciproquement : des
 * échecs dépendant de l'ordonnancement, invisibles tant que la base de test était
 * injoignable. Une base par travailleur rend l'interférence IMPOSSIBLE sans sérialiser
 * toute la suite — Vitest garantit que deux fichiers d'un même travailleur ne tournent
 * jamais en même temps.
 */
function workerSuffix(env: NodeJS.ProcessEnv): string {
  const worker = env.VITEST_POOL_ID?.trim();
  return worker ? `_w${worker.replace(/\W/g, "")}` : "";
}

/**
 * Étiquette de SUITE, en plus du numéro de travailleur.
 *
 * `VITEST_POOL_ID` ne distingue que les travailleurs d'une MÊME exécution de Vitest. Le gate
 * en lance deux — la suite unitaire/intégration, puis le Livre d'Or, avec sa propre
 * configuration — et toutes deux commencent leur numérotation à 1 : elles partagent donc la
 * même base. Tant qu'elles s'enchaînent, cela passe ; qu'un développeur en lance une pendant
 * que l'autre tourne (une relecture, une mesure de couverture) et le test de restauration
 * relève les 52 `StepState` du Livre d'Or comme un écart de restauration.
 *
 * C'est ce qui rendait le gate ROUGE une fois sur deux — et un gate non reproductible ne
 * prouve aucun des points qu'il valide (docs/17 §4). L'étiquette est posée par la
 * configuration Vitest de la suite ; sans elle, le comportement d'origine est inchangé.
 */
function suiteSuffix(env: NodeJS.ProcessEnv): string {
  const suite = env.BOOKFORGE_TEST_SUITE?.trim();
  return suite ? `_${suite.replace(/\W/g, "").toLowerCase()}` : "";
}

/** Vrai si une base de test est joignable — sinon les tests d'intégration s'ignorent. */
export async function isTestDatabaseReachable(): Promise<boolean> {
  const url = testDatabaseUrl();
  if (!url) return false;
  const client = createPrismaClient({ url });
  try {
    await client.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  } finally {
    await client.$disconnect();
  }
}

/**
 * Codes PostgreSQL signalant « la base existe déjà ». `42P04` est le cas nominal ;
 * `23505` est celui de la COURSE — deux créations concurrentes passent toutes deux le
 * `SELECT`, et le perdant se fait rejeter par l'index unique de `pg_database`.
 */
const DATABASE_ALREADY_EXISTS = ["42P04", "23505"];

function saysDatabaseAlreadyExists(error: unknown): boolean {
  const text = error instanceof Error ? `${error.message}` : String(error);
  return DATABASE_ALREADY_EXISTS.some((code) => text.includes(code));
}

/**
 * Crée la base de test si elle n'existe pas, en s'appuyant sur la base « postgres »
 * du même serveur. `CREATE DATABASE` n'accepte pas de paramètre lié : le nom est donc
 * échappé en identifiant SQL (guillemets doublés), jamais interpolé brut.
 *
 * Le `SELECT` puis le `CREATE` ne sont PAS atomiques : Vitest exécute les fichiers
 * d'intégration en parallèle, et ils appellent tous cette fonction. Sans le rattrapage
 * ci-dessous, le perdant de la course renvoyait `false` et TOUT son fichier de tests se
 * déclarait « ignoré » — des tests d'intégration verts par absence, exactement ce que
 * `isTestDatabaseReachable()` était censé rendre impossible. « La base existe déjà » est
 * le résultat recherché, pas un échec.
 */
export async function ensureTestDatabase(): Promise<boolean> {
  const url = testDatabaseUrl();
  if (!url) return false;

  const target = parsePostgresUrl(url);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const admin = createPrismaClient({ url: adminUrl.toString() });
  try {
    const existing = await admin.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*)::bigint AS count FROM pg_database WHERE datname = $1`,
      target.database,
    );
    if (Number(existing[0]?.count ?? 0) === 0) {
      try {
        await admin.$executeRawUnsafe(`CREATE DATABASE "${target.database.replace(/"/g, '""')}"`);
      } catch (error) {
        if (!saysDatabaseAlreadyExists(error)) throw error;
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    await admin.$disconnect();
  }
}

/**
 * Chemin du CLI Prisma, RÉSOLU et non deviné.
 *
 * L'ancienne version pointait `<repo>/node_modules/prisma/build/index.js` en dur. Avec
 * l'arborescence isolée de pnpm, `prisma` est une devDependency de `packages/db` : elle
 * n'est PAS à la racine, et ce chemin n'existe tout simplement pas. `migrate deploy`
 * échouait donc sur `MODULE_NOT_FOUND`, `prepareDatabase` traduisait l'échec en « base
 * injoignable », et les 32 tests d'intégration de ce paquet se déclaraient IGNORÉS sur une
 * machine où PostgreSQL tournait parfaitement — un gate vert qui n'avait rien vérifié.
 * `createRequire` suit la vraie résolution Node depuis ce fichier : elle trouve le CLI
 * quelle que soit la disposition (pnpm isolé, hoisté, npm) et sur n'importe quelle machine.
 */
function prismaCliPath(): string {
  return createRequire(import.meta.url).resolve("prisma/build/index.js");
}

/** Applique les migrations sur la base de test. */
export function migrateTestDatabase(): void {
  const url = testDatabaseUrl();
  if (!url) throw new Error("Aucune base de test configurée (TEST_DATABASE_URL).");
  try {
    execFileSync(process.execPath, [prismaCliPath(), "migrate", "deploy"], {
      cwd: dbPackageRoot(),
      env: { ...process.env, DATABASE_URL: url },
      // `pipe` et non `ignore` : sans la sortie de Prisma, un échec de migration devient un
      // « ignoré » sans cause lisible — c'est ce qui a masqué le défaut ci-dessus.
      stdio: "pipe",
    });
  } catch (error) {
    const details =
      error && typeof error === "object" && "stderr" in error
        ? `${String((error as { stderr?: Buffer | string }).stderr ?? "")}`.trim()
        : "";
    throw new Error(
      `« prisma migrate deploy » a échoué sur la base de test${details ? ` : ${details}` : ""}`,
      { cause: error },
    );
  }
}

/** Client connecté à la base de test. L'appelant est responsable du `$disconnect`. */
export function createTestClient(): PrismaClient {
  const url = testDatabaseUrl();
  if (!url) throw new Error("Aucune base de test configurée (TEST_DATABASE_URL).");
  return createPrismaClient({ url });
}

/**
 * Ordre de suppression : les enfants avant les parents. `TRUNCATE ... CASCADE` suffirait,
 * mais l'ordre explicite documente les dépendances et évite de masquer une contrainte
 * oubliée. Les référentiels (moules, juges, gabarits) sont vidés aussi : chaque test
 * qui en a besoin rejoue les seeds, ce qui vérifie leur idempotence au passage.
 */
export const TRUNCATION_ORDER = [
  "ArtifactTest",
  "BookArtifact",
  "Export",
  "CoverDesign",
  "Asset",
  "Verdict",
  "PromptSnapshot",
  "StepState",
  "PipelineRun",
  "CompiledPrompt",
  "GlossaryEntry",
  "ChapterVersion",
  "Chapter",
  "Fact",
  "Edition",
  "Book",
  "Series",
  "AuthorPersona",
  "NarrationProfile",
  "Mold",
  "PromptTemplate",
  "JudgeDefinition",
  "TemplateSuggestion",
  "CommandQueue",
  "AppEvent",
  "LlmCall",
] as const;

/** Vide toutes les tables de la base de test. */
export async function resetTestDatabase(client: PrismaClient): Promise<void> {
  const tables = TRUNCATION_ORDER.map((table) => `"${table}"`).join(", ");
  await client.$executeRawUnsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
}

/** Ce qu'une purge a fait, pour que l'appelant puisse le DIRE plutôt que le supposer. */
export interface PurgeResult {
  /** Bases effectivement vidées. */
  purgees: string[];
  /** Bases trouvées puis écartées (pas de tables, inaccessibles) — jamais un échec. */
  ignorees: string[];
  /** Pourquoi rien n'a été fait, quand rien n'a été fait. */
  motif?: string;
}

/**
 * Vide TOUTES les bases de test de la suite courante, AVANT qu'elle ne commence.
 *
 * Chaque fichier d'intégration vide déjà la sienne dans son `beforeAll` : l'état ne fuit pas
 * d'un fichier à l'autre. Il fuit d'une EXÉCUTION à l'autre. Une base laissée dans un état
 * particulier par un run précédent est encore là au suivant, et tout test qui interroge la
 * base autrement que par une clé de son propre run devient dépendant de l'histoire de la
 * machine. Trois défaillances intermittentes ont été observées sur cette cause le
 * 2026-08-12 — dont une qui m'a fait accuser à tort un correctif sans rapport, parce que
 * comparer deux exécutions consécutives sur une base persistante ne prouve rien.
 *
 * **Portée : la suite courante, jamais le serveur entier.** Le suffixe de suite
 * (`BOOKFORGE_TEST_SUITE`) existe pour qu'on puisse lancer le Livre d'Or pendant que la
 * suite principale tourne ; une purge qui ratisserait tout détruirait cette isolation au
 * milieu d'une exécution voisine. Le motif s'arrête donc aux travailleurs de CETTE suite.
 *
 * **Trois refus, dans cet ordre.** `testDatabaseUrl` refuse déjà une URL qui désigne la base
 * de travail ou un nom sans « test » ; on ne fait rien de plus dans ce cas. Puis chaque nom
 * candidat est revérifié un par un — le motif SQL est bâti depuis un nom validé, mais une
 * base peut porter un nom voisin par accident, et `TRUNCATE` ne se rattrape pas.
 */
export async function purgeTestDatabases(
  env: NodeJS.ProcessEnv = process.env,
): Promise<PurgeResult> {
  // Sans le suffixe de travailleur : on veut la RACINE, pour couvrir `_w1`, `_w2`, …
  const url = testDatabaseUrl({ ...env, VITEST_POOL_ID: "" });
  if (!url) {
    return { purgees: [], ignorees: [], motif: "aucune base de test configurée, ou refusée" };
  }
  const racine = parsePostgresUrl(url).database;
  const baseDeTravail = (() => {
    try {
      return env.DATABASE_URL ? new URL(env.DATABASE_URL).pathname.replace(/^\//, "") : undefined;
    } catch {
      return undefined;
    }
  })();

  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const admin = createPrismaClient({ url: adminUrl.toString() });

  const purgees: string[] = [];
  const ignorees: string[] = [];
  try {
    // Motif EXACT : la racine, ou la racine suivie de `_w` et de CHIFFRES. Un `LIKE
    // '<racine>_w%'` acceptait n'importe quelle suite dont le nom passe par là — mesuré :
    // il ramenait `bookforge_test_w1_livredor_w1`, c'est-à-dire la base d'une exécution
    // voisine. Le suffixe de travailleur est numérique par construction (`VITEST_POOL_ID`),
    // et rien d'autre ne doit entrer dans le filet.
    const echappee = racine.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trouvees = await admin.$queryRawUnsafe<{ datname: string }[]>(
      `SELECT datname FROM pg_database WHERE datname ~ $1 ORDER BY datname`,
      `^${echappee}(_w[0-9]+)?$`,
    );
    for (const { datname } of trouvees) {
      // Revérification NOM PAR NOM, et non confiance au motif : `TRUNCATE` est définitif.
      if (!datname.includes("test") || datname === baseDeTravail) {
        ignorees.push(datname);
        continue;
      }
      const cible = new URL(url);
      cible.pathname = `/${datname}`;
      const client = createPrismaClient({ url: cible.toString() });
      try {
        await resetTestDatabase(client);
        purgees.push(datname);
      } catch {
        // Base existante mais jamais migrée : elle n'a pas les tables. L'ignorer, jamais
        // faire échouer la purge des autres — un vestige rendrait chaque exécution rouge.
        ignorees.push(datname);
      } finally {
        await client.$disconnect();
      }
    }
    return { purgees, ignorees };
  } catch (error) {
    return { purgees, ignorees, motif: `serveur de test injoignable : ${String(error)}` };
  } finally {
    await admin.$disconnect();
  }
}
