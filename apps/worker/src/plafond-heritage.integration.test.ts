/**
 * Un nouveau run garde les plafonds de langue du précédent (3.3-b b1, D-203 §4 point 2).
 * Sans base joignable : chaque test est IGNORÉ par `ctx.skip`, jamais vert par absence.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { errorMessage } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { launchRun, markRun } from "./run";
import { launchUpdateRun } from "./editions";
import { plafondsLanguesDuRun } from "./plafond";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId = "";
let moldId = "";

function exige(ctx: TestContext): PrismaClient {
  if (prisma === undefined) {
    ctx.skip(socleErreur ?? "base indisponible");
    throw new Error("inatteignable");
  }
  return prisma;
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma);
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
    prisma = undefined;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

async function livre(db: PrismaClient): Promise<string> {
  const b = await db.book.create({
    data: {
      title: "Héritage des plafonds",
      personaId,
      moldId,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  return b.id;
}

describe("plafondsLangues hérité", () => {
  it("un run suivant (launchRun) recopie les plafonds de langue du dernier run, sans toucher `fr`", async (ctx) => {
    const db = exige(ctx);
    const bookId = await livre(db);
    const un = await launchRun(db, { bookId, kind: "full", maxCostUsd: "40.00" });
    const avant = await db.pipelineRun.findUniqueOrThrow({ where: { id: un.runId } });
    await db.pipelineRun.update({
      where: { id: un.runId },
      data: { costTokens: { ...(avant.costTokens as object), plafondsLangues: { en: 1500 } } },
    });
    await markRun(db, un.runId, "completed");
    const deux = await launchRun(db, { bookId, kind: "full" });
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: deux.runId } });
    expect(plafondsLanguesDuRun(run.costTokens)).toEqual({ en: 1500 });
    expect((run.costTokens as { modeles?: string }).modeles).toBe("nouveaux");
    expect(run.maxCostUsd?.toString()).toBe("40");
  });

  it("une mise à jour (launchUpdateRun) les recopie aussi", async (ctx) => {
    const db = exige(ctx);
    const bookId = await livre(db);
    const un = await launchRun(db, { bookId, kind: "full" });
    const avant = await db.pipelineRun.findUniqueOrThrow({ where: { id: un.runId } });
    await db.pipelineRun.update({
      where: { id: un.runId },
      data: { costTokens: { ...(avant.costTokens as object), plafondsLangues: { en: 1500 } } },
    });
    await markRun(db, un.runId, "completed");
    const maj = await launchUpdateRun(db, {
      bookId,
      kind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: maj.runId } });
    expect(plafondsLanguesDuRun(run.costTokens)).toEqual({ en: 1500 });
  });
});
