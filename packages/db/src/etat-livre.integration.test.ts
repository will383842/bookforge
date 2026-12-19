/**
 * 3.2-a — restauration d'un livre sur un VRAI PostgreSQL (contrôle complet).
 *
 * Cas visé : le code a une migration de plus que l'archive, et cette migration a créé une table
 * LIÉE à une ancienne (clé étrangère vers `Book`). Le dump (`--clean --if-exists`) ne connaît pas
 * cette table : sans repartir d'un schéma vide dans la même transaction, `DROP TABLE "Book"`
 * échoue et la restauration est refusée. La « migration » est ici une table factice créée à la
 * main APRÈS la sauvegarde ; `migrer` la recrée, comme le ferait `migrate deploy`.
 *
 * Sans base ni `docker compose`, la suite est IGNORÉE avec sa raison (jamais verte à tort).
 */

import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createPaths, errorMessage, type BookForgePaths } from "@bookforge/shared";
import type { PrismaClient } from "./client";
import { restaurerLivre, sauvegarderLivre } from "./etat-livre";
import { runSeeds } from "./seed";
import {
  createTestClient,
  dbPackageRoot,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "./testing";

const REPO_ROOT = resolve(dbPackageRoot(), "..", "..");
const COMMIT = "c".repeat(40);

let client: PrismaClient | undefined;
let paths: BookForgePaths | undefined;
let tempRoot: string | undefined;
let indisponible: string | undefined;

function dockerComposeDisponible(): boolean {
  try {
    return (
      spawnSync("docker", ["compose", "version"], {
        shell: process.platform === "win32",
        windowsHide: true,
        stdio: "ignore",
      }).status === 0
    );
  } catch {
    return false;
  }
}

beforeAll(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "bookforge-etat-livre-pg-"));
  paths = createPaths(tempRoot);
  paths.ensureBaseDirs();
  if (!testDatabaseUrl()) {
    indisponible = "aucune base de test configurée (TEST_DATABASE_URL / DATABASE_URL).";
  } else if (!(await ensureTestDatabase())) {
    indisponible = "serveur PostgreSQL injoignable pour la base de test.";
  } else {
    try {
      migrateTestDatabase();
    } catch (erreur) {
      indisponible = `« prisma migrate deploy » a échoué : ${errorMessage(erreur)}`;
    }
    if (!indisponible && !(await isTestDatabaseReachable())) indisponible = "base muette.";
    if (!indisponible && !dockerComposeDisponible()) indisponible = "« docker compose » absent.";
    if (!indisponible) client = createTestClient();
  }
});

afterAll(async () => {
  await client?.$disconnect();
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
});

function pret(ctx: TestContext): { c: PrismaClient; p: BookForgePaths; url: string } {
  if (indisponible !== undefined) ctx.skip(indisponible);
  const url = testDatabaseUrl();
  if (!client || !paths || !url) throw new Error("socle non monté");
  return { c: client, p: paths, url };
}

describe("restaurerLivre sur un vrai PostgreSQL", () => {
  it("code avec une migration de plus (table liée à une ancienne) : la restauration réussit", async (ctx) => {
    const { c, p, url } = pret(ctx);
    await c.$executeRawUnsafe('DROP TABLE IF EXISTS "ZzMigrationFactice"');
    await resetTestDatabase(c);
    await runSeeds(c);
    const persona = await c.authorPersona.findFirstOrThrow();
    const mold = await c.mold.findUniqueOrThrow({ where: { key: "essai" } });
    const livre = await c.book.create({
      data: {
        title: "Livre témoin de la migration en plus",
        personaId: persona.id,
        moldId: mold.id,
        audience: "tous",
        sliders: { technicite: 40, ton: 60, densite: 50, humour: 20 },
        status: "draft",
        targetWords: 1000,
      },
    });

    const appliquees = (
      await c.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`
    ).map((l) => l.migration_name);
    const options = { paths: p, databaseUrl: url, repoRoot: REPO_ROOT };
    const { fichier } = await sauvegarderLivre({
      livre: livre.id,
      commit: COMMIT,
      passage: 1,
      finale: false,
      depenseNanoUsd: "0",
      options,
      livresDansBase: async () =>
        (await c.book.findMany({ select: { id: true } })).map((l) => l.id),
      // L'archive « date d'avant » la dernière migration du code.
      migrationsAppliquees: async () => appliquees.slice(0, -1),
    });

    // La « migration neuve » : une table liée à `Book`, inconnue du dump.
    const creerFactice = () =>
      c.$executeRawUnsafe(
        'CREATE TABLE IF NOT EXISTS "ZzMigrationFactice" (id serial PRIMARY KEY, "bookId" text REFERENCES "Book"(id))',
      );
    await creerFactice();
    await c.$executeRawUnsafe('TRUNCATE "Book" CASCADE');

    let migre = false;
    await restaurerLivre({
      fichier,
      livre: livre.id,
      options,
      livresPresents: async () => c.book.count(),
      livresApres: async () => (await c.book.findMany({ select: { id: true } })).map((l) => l.id),
      migrer: async () => {
        migre = true;
        await creerFactice();
      },
    });

    expect(migre).toBe(true);
    expect(await c.book.count()).toBe(1);
    expect((await c.book.findUniqueOrThrow({ where: { id: livre.id } })).title).toBe(
      "Livre témoin de la migration en plus",
    );
    await c.$executeRawUnsafe('DROP TABLE IF EXISTS "ZzMigrationFactice"');
  });
});
