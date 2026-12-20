/**
 * LE TRIBUNAL DE CHAPITRE EN « clarte-1 » (5.2-B, D-196), contre une vraie base.
 *
 * Ce que le test prouve : chaque verdict porte l'empreinte du texte jugé ; une reprise sur le
 * MÊME texte ne repaie aucun juge ; une reprise sur un texte CORRIGÉ les fait tous repasser,
 * sans remettre le compteur de boucles à zéro ; l'ancienne chaîne garde ses douze juges et sa
 * reprise d'avant. Passerelle simulée : aucun appel payant.
 *
 * Sans base joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ ; la porte
 * `gate.yml` exige qu'il ne le soit pas.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockFixture } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { buildContext, upsertPiece, type ExecutorDeps } from "../execute";
import { launchRun } from "../run";
import { arbitrateVerdicts, runChapterTribunal } from "../tribunal";
import { JUGES_CHAPITRE_ANCIENS, JUGES_CHAPITRE_CLARTE, empreinteTexte } from "./juges";

const log = createLogger({ name: "clarte-tribunal-integration", level: "error" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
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
    await runSeeds(prisma, { onWarning: () => {} });
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ------------------------------------------------------------------- fixtures */

const TEXTE_A =
  "Je garde mes photos sur deux disques. Le premier reste dans la maison. " +
  "Le second dort chez ma mère. Chaque semaine je fais une copie. Cela prend cinq minutes. " +
  "Si mon ordinateur tombe en panne je ne perds rien. Ma famille fait pareil depuis deux ans.";
const TEXTE_B = `${TEXTE_A} Personne ne pleure ses fichiers perdus.`;
const CITATIONS = ["je fais une copie", "cinq minutes", "mes photos"] as const;

function verdictPour(cle: string, score: number): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === cle && s.language === "fr");
  if (seed === undefined) throw new Error(`seed absent : ${cle}`);
  return {
    criterionScores: seed.rubric.criteria.map((c) => ({
      criterion: c.key,
      score,
      reason: `Ancré sur la grille (${c.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, (_, i) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "mineur" as const,
      quote: CITATIONS[i % CITATIONS.length] ?? CITATIONS[0],
      location: "paragraphe 1",
      explanation: "Reproche mineur, cité verbatim.",
    })),
    strengths: ["Concret."],
    summary: "Verdict de fixture.",
  };
}

function fixtures(
  cles: readonly string[],
  refuses: readonly string[] = [],
): Record<string, MockFixture> {
  return Object.fromEntries(cles.map((c) => [c, verdictPour(c, refuses.includes(c) ? 4 : 9)]));
}

function executeur(
  cles: readonly string[],
  refuses: readonly string[] = [],
): ExecutorDeps & {
  gateway: ReturnType<typeof createMockGateway>;
} {
  return {
    prisma: prisma as PrismaClient,
    gateway: createMockGateway({
      fixtures: fixtures(cles, refuses),
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    }),
    templates: new Map(loadTemplates().map((t) => [t.key, t])),
    log,
  };
}

const ETAPE: RunPlanStep = {
  key: "TRIBUNAL:chapitre:1",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  chapterIndex: 1,
};

async function decor(client: PrismaClient, clarte: boolean): Promise<string> {
  const livre = await client.book.create({
    data: {
      title: clarte ? "Livre clarté" : "Livre ancien",
      personaId: personaId ?? "",
      moldId: moldId ?? "",
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
      ...(clarte
        ? {
            launchBrief: {
              version: 1,
              sujet: "Sauvegarder ses photos",
              lecteur: "Quelqu'un qui n'a jamais sauvegardé",
              promesse: "Ne plus rien perdre",
              style: { cle: "direct" },
              histoires: [],
              faits: [],
              mode: "api",
              nomAuteur: "Plume",
              biographie: { texte: "Une biographie.", versionFiche: "v1" },
              chaine: "clarte-1",
            },
          }
        : {}),
    },
  });
  const { runId } = await launchRun(client, { bookId: livre.id, until: ["S1"] });
  await ecrire(client, livre.id, TEXTE_A);
  return runId;
}

async function ecrire(client: PrismaClient, bookId: string, content: string): Promise<void> {
  await upsertPiece(
    { prisma: client },
    {
      bookId,
      locale: "fr",
      position: 2,
      kind: "chapitre",
      title: "Chapitre 1 — Les deux disques",
      content,
      producedBy: "E3-redacteur-chapitre",
      summary: "Deux copies, une vérification.",
    },
  );
}

async function bookIdDuRun(client: PrismaClient, runId: string): Promise<string> {
  return (await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).bookId;
}

/* ---------------------------------------------------------------------- tests */

describe("tribunal de chapitre, clarte-1", () => {
  it("cinq juges, chaque verdict porte l'empreinte du texte jugé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true);
    const deps = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);

    const r = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(r.converged).toBe(true);
    expect(r.verdictsRendered).toBe(5);

    const verdicts = await client.verdict.findMany({ where: { runId } });
    expect(verdicts.map((v) => v.judgeKey).sort()).toEqual([...JUGES_CHAPITRE_CLARTE].sort());
    for (const v of verdicts) expect(v.textHash).toBe(empreinteTexte(TEXTE_A));
  });

  it("reprise sur le MÊME texte : aucun juge n'est repayé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true);
    const deps = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    await runChapterTribunal(deps, runId, runCtx, 1);
    const avant = await client.verdict.count({ where: { runId } });

    const reprise = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: ctx2 } = await buildContext(reprise, runId, ETAPE);
    const r = await runChapterTribunal(reprise, runId, ctx2, 1);
    expect(r.converged).toBe(true);
    expect(r.verdictsRendered).toBe(0);
    expect(await client.verdict.count({ where: { runId } })).toBe(avant);
  });

  it("reprise sur un texte MODIFIÉ : tous les juges repassent, le compteur de boucles continue", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true);
    const deps = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    await runChapterTribunal(deps, runId, runCtx, 1);

    await ecrire(client, await bookIdDuRun(client, runId), TEXTE_B);
    const reprise = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: ctx2 } = await buildContext(reprise, runId, ETAPE);
    const r = await runChapterTribunal(reprise, runId, ctx2, 1);

    expect(r.converged).toBe(true);
    expect(r.verdictsRendered).toBe(5);
    // Les verdicts de la boucle 1 jugeaient l'ancien texte : ils ne remettent pas le compteur
    // à zéro, la salve sur le texte corrigé est la boucle 2.
    expect(r.loops).toBe(2);
    const neufs = await client.verdict.findMany({ where: { runId, loop: 2 } });
    expect(neufs).toHaveLength(5);
    for (const v of neufs) expect(v.textHash).toBe(empreinteTexte(TEXTE_B));
  });

  it("un verdict sans empreinte (ancien) ne compte pas en clarte-1", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true);
    const deps = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    await runChapterTribunal(deps, runId, runCtx, 1);
    await client.verdict.updateMany({ where: { runId }, data: { textHash: null } });

    const reprise = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: ctx2 } = await buildContext(reprise, runId, ETAPE);
    const r = await runChapterTribunal(reprise, runId, ctx2, 1);
    expect(r.verdictsRendered).toBe(5);
  });
});

describe("tribunal de chapitre, limite de boucles", () => {
  /** Trois boucles de verdicts PÉRIMÉS (autre empreinte), la dernière avec un refus de V. */
  async function troisBouclesSurUnAutreTexte(client: PrismaClient): Promise<string> {
    const runId = await decor(client, true);
    for (let boucle = 1; boucle <= 3; boucle += 1) {
      for (const cle of JUGES_CHAPITRE_CLARTE) {
        await client.verdict.create({
          data: {
            runId,
            judgeKey: cle,
            language: "fr",
            targetType: "chapter_version",
            targetId: "chapitre:1",
            loop: boucle,
            score: 5,
            charges: [],
            passed: !(boucle === 3 && cle === "V-voix"),
            textHash: empreinteTexte("un tout autre texte"),
          },
        });
      }
    }
    return runId;
  }

  it("trois boucles consommées sur un autre texte : UNE relecture du texte courant, sans correction (3e passage, D1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await troisBouclesSurUnAutreTexte(client);
    const deps = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    const r = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(r.converged).toBe(true);
    expect(r.loops).toBe(4);
    expect(r.verdictsRendered).toBe(5);
    expect(await client.verdict.count({ where: { runId } })).toBe(20);
    expect(deps.gateway.transport.callCount("W1-chirurgien-du-fond")).toBe(0);

    // Une relecture par empreinte : rejouer ne paie plus rien.
    const encore = executeur(JUGES_CHAPITRE_CLARTE);
    const { ctx: ctxEncore } = await buildContext(encore, runId, ETAPE);
    const fin = await runChapterTribunal(encore, runId, ctxEncore, 1);
    expect(fin.converged).toBe(true);
    expect(fin.verdictsRendered).toBe(0);
  });

  it("la relecture refuse : arbitrage des refus de CE texte, puis l'accord de Will joué JUSQU'AU BOUT", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await troisBouclesSurUnAutreTexte(client);
    const deps = executeur(JUGES_CHAPITRE_CLARTE, ["V-voix"]);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    const r = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(r.converged).toBe(false);
    expect(r.verdictsRendered).toBe(5);
    expect(r.failedJudges).toEqual(["V-voix"]);
    expect(await client.verdict.count({ where: { runId } })).toBe(20);

    // L'accord vaut pour le texte présenté ; la reprise converge sans repayer un seul juge.
    await arbitrateVerdicts(client, {
      runId,
      targetId: "chapitre:1",
      judgeKeys: ["V-voix"],
      accept: true,
    });
    await client.pipelineRun.update({
      where: { id: runId },
      data: { status: "running", pausedReason: null },
    });
    const reprise = executeur(JUGES_CHAPITRE_CLARTE, ["V-voix"]);
    const { ctx: ctxReprise } = await buildContext(reprise, runId, ETAPE);
    const fin = await runChapterTribunal(reprise, runId, ctxReprise, 1);
    expect(fin.converged).toBe(true);
    expect(fin.arbitrated).toBe(true);
    expect(fin.verdictsRendered).toBe(0);
    expect(await client.verdict.count({ where: { runId } })).toBe(20);
  });
});

describe("tribunal de chapitre, ancienne chaîne", () => {
  it("douze juges ; la reprise d'avant ne change pas, même sur texte modifié", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false);
    const deps = executeur(JUGES_CHAPITRE_ANCIENS);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    const r = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(r.verdictsRendered).toBe(12);

    await ecrire(client, await bookIdDuRun(client, runId), TEXTE_B);
    const reprise = executeur(JUGES_CHAPITRE_ANCIENS);
    const { ctx: ctx2 } = await buildContext(reprise, runId, ETAPE);
    const suite = await runChapterTribunal(reprise, runId, ctx2, 1);
    expect(suite.verdictsRendered).toBe(0);
    expect(suite.loops).toBe(1);
  });
});
