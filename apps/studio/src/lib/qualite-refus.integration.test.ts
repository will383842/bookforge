/**
 * PR 47, second passage, point 3 — l'onglet Qualité après un refus.
 * Contre une vraie base ; sans base joignable, le test s'arrête par `ctx.skip` (docs/16 §1).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";

vi.mock("server-only", () => ({}));
let client: PrismaClient | undefined;
vi.mock("@bookforge/db", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getPrisma: () => client,
}));

import { empreinteTexte } from "@bookforge/shared";
import { chargerQualite } from "./donnees";

let socleErreur: string | undefined;

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  migrateTestDatabase();
  client = createTestClient();
  await resetTestDatabase(client);
  await runSeeds(client, { onWarning: () => {} });
}, 240_000);

afterAll(async () => {
  await client?.$disconnect();
});

describe("chargerQualite", () => {
  it("un run dont les SEULS verdicts sont des cibles « :refus: » ne masque pas le run précédent", async (ctx) => {
    if (socleErreur !== undefined || client === undefined) ctx.skip(socleErreur ?? "base");
    const db = client as PrismaClient;
    const persona = await db.authorPersona.findFirstOrThrow({ select: { id: true } });
    const mold = await db.mold.findFirstOrThrow({ where: { key: "guide" }, select: { id: true } });
    const livre = await db.book.create({
      data: {
        title: "Livre qualité",
        personaId: persona.id,
        moldId: mold.id,
        audience: "grand-public",
        sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
        brand: "aucune",
        targetWords: 6_000,
        forcedChapters: 3,
        locales: ["fr"],
        formats: ["ebook"],
        status: "draft",
      },
      select: { id: true },
    });
    const chapitre = await db.chapter.create({
      data: { bookId: livre.id, language: "fr", kind: "chapitre", position: 1, title: "C1" },
      select: { id: true },
    });
    const base = {
      judgeKey: "juge-test",
      language: "fr",
      targetType: "chapter_version",
      loop: 1,
      score: 80,
      charges: [],
      passed: true,
    };
    const ancien = await db.pipelineRun.create({
      data: { bookId: livre.id, kind: "full", status: "done", plan: {} as never },
      select: { id: true },
    });
    await db.verdict.create({ data: { ...base, runId: ancien.id, targetId: chapitre.id } });
    const recent = await db.pipelineRun.create({
      data: {
        bookId: livre.id,
        kind: "full",
        status: "paused_user",
        plan: {} as never,
        createdAt: new Date(Date.now() + 60_000),
      },
      select: { id: true },
    });
    await db.verdict.create({
      data: { ...base, runId: recent.id, targetId: `${chapitre.id}:refus:1` },
    });

    const cibles = await chargerQualite(livre.id);
    expect(cibles.length).toBeGreaterThan(0);
  });
});

describe("chargerQualite : un verdict d'un ancien texte n'est pas actuel (PR 64, point 8)", () => {
  async function livreAvecVerdict(clarte: boolean, hashDuVerdict: string | null) {
    const db = client as PrismaClient;
    const persona = await db.authorPersona.findFirstOrThrow({ select: { id: true } });
    const mold = await db.mold.findFirstOrThrow({ where: { key: "guide" }, select: { id: true } });
    const livre = await db.book.create({
      data: {
        title: clarte ? "Livre clarté périmé" : "Livre ancien périmé",
        personaId: persona.id,
        moldId: mold.id,
        audience: "grand-public",
        sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
        brand: "aucune",
        targetWords: 6_000,
        forcedChapters: 3,
        locales: ["fr"],
        formats: ["ebook"],
        status: "draft",
        ...(clarte ? { launchBrief: { chaine: "clarte-1" } as never } : {}),
      },
      select: { id: true },
    });
    const chapitre = await db.chapter.create({
      data: { bookId: livre.id, language: "fr", kind: "chapitre", position: 2, title: "C1" },
      select: { id: true },
    });
    const version = await db.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 1,
        content: "Le texte actuel du chapitre.",
        wordCount: 5,
        producedBy: "E3-redacteur-chapitre",
      },
      select: { id: true },
    });
    await db.chapter.update({ where: { id: chapitre.id }, data: { currentVersionId: version.id } });
    const run = await db.pipelineRun.create({
      data: { bookId: livre.id, kind: "full", status: "done", plan: {} as never },
      select: { id: true },
    });
    await db.verdict.create({
      data: {
        runId: run.id,
        judgeKey: "juge-test",
        language: "fr",
        targetType: "chapter_version",
        targetId: "chapitre:1",
        loop: 1,
        score: 9,
        charges: [],
        passed: true,
        textHash: hashDuVerdict,
      },
    });
    return livre.id;
  }

  it("clarte-1 : le verdict d'un autre texte laisse la cible « à rejuger »", async (ctx) => {
    if (socleErreur !== undefined || client === undefined) ctx.skip(socleErreur ?? "base");
    const cibles = await chargerQualite(
      await livreAvecVerdict(true, empreinteTexte("autre texte")),
    );
    expect(cibles).toHaveLength(1);
    expect(cibles[0]?.aRejuger).toBe(true);
    expect(cibles[0]?.passed).toBe(false);
  });

  it("clarte-1 : le verdict du texte actuel, ou sans empreinte, reste actuel", async (ctx) => {
    if (socleErreur !== undefined || client === undefined) ctx.skip(socleErreur ?? "base");
    const actuel = await chargerQualite(
      await livreAvecVerdict(true, empreinteTexte("Le texte actuel du chapitre.")),
    );
    expect(actuel[0]?.passed).toBe(true);
    const sans = await chargerQualite(await livreAvecVerdict(true, null));
    expect(sans[0]?.passed).toBe(true);
  });

  it("TÉMOIN ancienne chaîne : la même empreinte différente n'y change rien", async (ctx) => {
    if (socleErreur !== undefined || client === undefined) ctx.skip(socleErreur ?? "base");
    const cibles = await chargerQualite(
      await livreAvecVerdict(false, empreinteTexte("autre texte")),
    );
    expect(cibles[0]?.passed).toBe(true);
    expect(cibles[0]?.aRejuger).toBe(false);
  });
});
