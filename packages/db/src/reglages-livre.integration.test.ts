/**
 * Tâche 2.1 : la migration unique des réglages du livre.
 *
 * Quatre preuves : elle s'applique sur une base VIDE ; un livre créé avec l'ancien schéma
 * garde ses langues ; un livre neuf est en français seul ; l'argent est relu à l'unité près.
 */

import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { Prisma, createPrismaClient, type PrismaClient } from "./client";
import {
  createTestClient,
  dbPackageRoot,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "./testing";
import { runSeeds } from "./seed";
import { purgerLaCorbeille, archiverLivre } from "./corbeille";
import { createPaths } from "@bookforge/shared";

const MIGRATION = "20261219220000_reglages_du_livre";

let client: PrismaClient | undefined;
let socleErreur: string | undefined;
let baseAncienne: string | undefined;
let ancien: { locales: string[]; langueEdition: string } | undefined;

function db(ctx: TestContext): PrismaClient {
  if (client === undefined) {
    ctx.skip(socleErreur ?? "base de test indisponible");
    throw new Error("inatteignable");
  }
  return client;
}

function deployer(url: string, schema: string): void {
  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [cli, "migrate", "deploy", "--schema", schema], {
    cwd: dbPackageRoot(),
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}

/** Une base à part : migrations SANS la nouvelle, un livre, puis la nouvelle migration. */
async function preparerAncien(baseUrl: string): Promise<void> {
  const url = new URL(baseUrl);
  const nom = `${url.pathname.slice(1)}_ancien`;
  const admin = new URL(baseUrl);
  admin.pathname = "/postgres";
  const a = createPrismaClient({ url: admin.toString() });
  try {
    await a.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nom}" WITH (FORCE)`);
    await a.$executeRawUnsafe(`CREATE DATABASE "${nom}"`);
  } finally {
    await a.$disconnect();
  }
  url.pathname = `/${nom}`;
  const cible = url.toString();
  baseAncienne = nom;

  const tmp = mkdtempSync(join(tmpdir(), "bf-ancien-"));
  try {
    const src = join(dbPackageRoot(), "prisma");
    cpSync(src, join(tmp, "prisma"), { recursive: true });
    rmSync(join(tmp, "prisma", "migrations", MIGRATION), { recursive: true });
    deployer(cible, join(tmp, "prisma", "schema.prisma"));

    const c = createPrismaClient({ url: cible });
    try {
      await c.$executeRawUnsafe(
        `INSERT INTO "AuthorPersona" (id,"penName",bio,"styleGuide","sampleTexts","updatedAt") VALUES ('p1','Plume','b','{}','{}',now())`,
      );
      await c.$executeRawUnsafe(
        `INSERT INTO "Mold" (id,key,name,config,"updatedAt") VALUES ('m1','essai','Essai','{}',now())`,
      );
      await c.$executeRawUnsafe(
        `INSERT INTO "Book" (id,title,"personaId","moldId",audience,sliders,status,"updatedAt") VALUES ('b1','Vieux livre','p1','m1','tous','{}','ready',now())`,
      );
      await c.$executeRawUnsafe(
        `INSERT INTO "Edition" (id,"bookId",language,"versionLabel",status,"updatedAt") VALUES ('e1','b1','en','1.0','ready',now())`,
      );
      // Le livre d'AVANT porte bien l'ancien défaut : c'est la prémisse du test.
      const avant = await c.$queryRawUnsafe<{ locales: string[] }[]>(
        `SELECT locales FROM "Book" WHERE id='b1'`,
      );
      expect(avant[0]?.locales).toEqual(["fr", "en"]);
    } finally {
      await c.$disconnect();
    }

    // La nouvelle migration, appliquée par-dessus.
    cpSync(join(src, "migrations", MIGRATION), join(tmp, "prisma", "migrations", MIGRATION), {
      recursive: true,
    });
    deployer(cible, join(tmp, "prisma", "schema.prisma"));

    const apres = createPrismaClient({ url: cible });
    try {
      const livre = await apres.$queryRawUnsafe<{ locales: string[] }[]>(
        `SELECT locales FROM "Book" WHERE id='b1'`,
      );
      const edition = await apres.$queryRawUnsafe<
        { language: string; sourceEditionId: string | null }[]
      >(`SELECT language, "sourceEditionId" FROM "Edition" WHERE id='e1'`);
      ancien = {
        locales: livre[0]?.locales ?? [],
        langueEdition: `${edition[0]?.language}:${String(edition[0]?.sourceEditionId)}`,
      };
    } finally {
      await apres.$disconnect();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    client = createTestClient();
    await resetTestDatabase(client);
    await runSeeds(client);
    await preparerAncien(testDatabaseUrl()!);
  } catch (error) {
    socleErreur = `socle de test indisponible : ${String(error)}`;
    client = undefined;
  }
}, 300_000);

/** Supprime la base `_ancien` créée par le test : elle ne doit jamais rester derrière. */
async function supprimerBaseAncienne(): Promise<void> {
  const base = testDatabaseUrl();
  if (baseAncienne === undefined || base === undefined) return;
  const admin = new URL(base);
  admin.pathname = "/postgres";
  const a = createPrismaClient({ url: admin.toString() });
  try {
    await a.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${baseAncienne}" WITH (FORCE)`);
  } finally {
    await a.$disconnect();
  }
}

afterAll(async () => {
  await client?.$disconnect();
  await supprimerBaseAncienne();
});

async function nouveauLivre(prisma: PrismaClient, extra: Record<string, unknown> = {}) {
  return prisma.book.create({
    data: {
      title: "Livre neuf",
      personaId: (await prisma.authorPersona.findFirstOrThrow()).id,
      moldId: (await prisma.mold.findFirstOrThrow()).id,
      audience: "tous",
      sliders: { technicite: 50, ton: 50, densite: 50, humour: 50 },
      status: "draft",
      ...extra,
    },
  });
}

describe("migration des réglages du livre (tâche 2.1)", () => {
  it("s'applique sur une base vide : les nouvelles colonnes existent", async (ctx) => {
    const prisma = db(ctx);
    const colonnes = await prisma.$queryRawUnsafe<{ table_name: string; column_name: string }[]>(
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE (table_name='Book' AND column_name IN ('launchBrief','checkpointTrial','trimFormat','bookType'))
          OR (table_name='LlmCall' AND column_name IN ('mode','compte','language','inputTokens','outputTokens','cacheWriteTokens','cacheReadTokens','costUsd','reservedUsd'))
          OR (table_name='PipelineRun' AND column_name='maxCostUsd')
          OR (table_name='Asset' AND column_name='language')
          OR (table_name='Edition' AND column_name IN ('sourceEditionId','sourceFingerprint'))`,
    );
    expect(colonnes).toHaveLength(4 + 9 + 1 + 1 + 2);
  });

  it("un livre créé par l'ancien schéma garde ses langues, son édition reste intacte", () => {
    if (ancien === undefined) return void expect.soft(socleErreur).toBeUndefined();
    expect(ancien.locales).toEqual(["fr", "en"]);
    expect(ancien.langueEdition).toBe("en:null");
  });

  it("un livre neuf est en français seul, sans essai ni bref", async (ctx) => {
    const livre = await nouveauLivre(db(ctx));
    expect(livre.locales).toEqual(["fr"]);
    expect(livre.checkpointTrial).toBe(false);
    expect(livre.launchBrief).toBeNull();
    expect(livre.trimFormat).toBeNull();
    expect(livre.bookType).toBeNull();
  });

  it("l'argent est relu exactement : 0.000123 dans le journal, 12.50 pour le plafond", async (ctx) => {
    const prisma = db(ctx);
    const appel = await prisma.llmCall.create({
      data: {
        promptKey: "E3",
        model: "opus",
        request: "r",
        response: "x",
        durationMs: 1,
        outcome: "ok",
        costUsd: "0.000123",
      },
    });
    const relu = await prisma.llmCall.findUniqueOrThrow({ where: { id: appel.id } });
    expect(relu.costUsd).toBeInstanceOf(Prisma.Decimal);
    expect(relu.costUsd?.toString()).toBe("0.000123");
    // 9 décimales relues à l'unité près, et la réserve est une colonne distincte.
    const fin = await prisma.llmCall.create({
      data: {
        promptKey: "E3",
        model: "opus",
        request: "r",
        response: "x",
        durationMs: 1,
        outcome: "ok",
        costUsd: "123456789.123456789",
        reservedUsd: "0.000000001",
        cacheWriteTokens: 5,
        cacheReadTokens: 6,
      },
    });
    const finRelu = await prisma.llmCall.findUniqueOrThrow({ where: { id: fin.id } });
    expect(finRelu.costUsd?.toString()).toBe("123456789.123456789");
    expect(finRelu.reservedUsd?.toFixed()).toBe("0.000000001");
    expect([finRelu.cacheWriteTokens, finRelu.cacheReadTokens]).toEqual([5, 6]);
    // « Non mesuré » reste nul, jamais 0.
    expect(relu.reservedUsd).toBeNull();
    expect(relu.inputTokens).toBeNull();
    expect(relu.mode).toBeNull();

    const livre = await nouveauLivre(prisma);
    const run = await prisma.pipelineRun.create({
      data: { bookId: livre.id, kind: "full", status: "running", maxCostUsd: "12.50" },
    });
    expect(
      (
        await prisma.pipelineRun.findUniqueOrThrow({ where: { id: run.id } })
      ).maxCostUsd?.toString(),
    ).toBe("12.5");
  });

  it("une édition traduite est reliée à sa source, qui ne part pas en cascade", async (ctx) => {
    const prisma = db(ctx);
    const livre = await nouveauLivre(prisma);
    const fr = await prisma.edition.create({
      data: { bookId: livre.id, language: "fr", versionLabel: "1.0", status: "ready" },
    });
    const en = await prisma.edition.create({
      data: {
        bookId: livre.id,
        language: "en",
        versionLabel: "1.0",
        status: "building",
        sourceEditionId: fr.id,
      },
    });
    const relue = await prisma.edition.findUniqueOrThrow({
      where: { id: en.id },
      include: { sourceEdition: true },
    });
    expect(relue.sourceEdition?.id).toBe(fr.id);
    // Supprimer la source est REFUSÉ tant qu'une traduction en dépend : pas de cascade.
    await expect(prisma.edition.delete({ where: { id: fr.id } })).rejects.toThrow();
    expect(await prisma.edition.count({ where: { id: en.id } })).toBe(1);
  });

  it("un bien de langue nulle reste commun à toutes les langues", async (ctx) => {
    const prisma = db(ctx);
    const livre = await nouveauLivre(prisma);
    const a = await prisma.asset.create({
      data: { bookId: livre.id, type: "cover_bg", source: "upload", filePath: "/x.png" },
    });
    expect(a.language).toBeNull();
  });

  it("supprimer un livre dont une édition traduite dépend de sa source réussit", async (ctx) => {
    const prisma = db(ctx);
    const livre = await nouveauLivre(prisma, { title: "À purger avec traduction" });
    const fr = await prisma.edition.create({
      data: { bookId: livre.id, language: "fr", versionLabel: "1.0", status: "ready" },
    });
    await prisma.edition.create({
      data: {
        bookId: livre.id,
        language: "en",
        versionLabel: "1.0",
        status: "ready",
        sourceEditionId: fr.id,
        sourceFingerprint: "abc123",
      },
    });
    await archiverLivre(prisma, livre.id, new Date());

    const racine = mkdtempSync(join(tmpdir(), "bf-purge-"));
    try {
      const paths = createPaths(join(racine, "data"));
      paths.ensureBaseDirs();
      const rapport = await purgerLaCorbeille({
        prisma,
        paths,
        sauvegarde: () => Promise.resolve({ id: "test" }),
        confirme: true,
      });
      expect(rapport.livres.map((l) => l.id)).toContain(livre.id);
    } finally {
      rmSync(racine, { recursive: true, force: true });
    }
    expect(await prisma.book.count({ where: { id: livre.id } })).toBe(0);
    expect(await prisma.edition.count({ where: { bookId: livre.id } })).toBe(0);
  });
});
