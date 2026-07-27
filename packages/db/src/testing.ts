/**
 * Outillage des tests d'intégration (docs/16 §1 : « Vitest + Postgres/Redis de test »).
 *
 * Principe : les tests ne touchent JAMAIS la base de travail de Will. Ils utilisent
 * `TEST_DATABASE_URL` (`.env.example`), une base distincte créée à la volée, migrée puis
 * vidée entre les fichiers. Si la base de test est injoignable, les tests d'intégration
 * se déclarent explicitement ignorés — jamais silencieusement verts.
 */

import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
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
  const explicit = env.TEST_DATABASE_URL?.trim();
  if (explicit) return explicit;

  const base = env.DATABASE_URL?.trim();
  if (!base) return undefined;
  try {
    const url = new URL(base);
    const name = url.pathname.replace(/^\//, "");
    if (!name) return undefined;
    url.pathname = `/${name}_test`;
    return url.toString();
  } catch {
    return undefined;
  }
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
 * Crée la base de test si elle n'existe pas, en s'appuyant sur la base « postgres »
 * du même serveur. `CREATE DATABASE` n'accepte pas de paramètre lié : le nom est donc
 * échappé en identifiant SQL (guillemets doublés), jamais interpolé brut.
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
      await admin.$executeRawUnsafe(`CREATE DATABASE "${target.database.replace(/"/g, '""')}"`);
    }
    return true;
  } catch {
    return false;
  } finally {
    await admin.$disconnect();
  }
}

/** Applique les migrations sur la base de test. */
export function migrateTestDatabase(): void {
  const url = testDatabaseUrl();
  if (!url) throw new Error("Aucune base de test configurée (TEST_DATABASE_URL).");
  execFileSync(
    process.execPath,
    [
      join(dbPackageRoot(), "..", "..", "node_modules", "prisma", "build", "index.js"),
      "migrate",
      "deploy",
    ],
    {
      cwd: dbPackageRoot(),
      env: { ...process.env, DATABASE_URL: url },
      stdio: "ignore",
    },
  );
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
