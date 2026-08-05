/**
 * RELECTURE ADVERSARIALE — LE TRIBUNAL D'UNE LOCALE (docs/17 §5, rôle « casseur », lot 7).
 *
 * `runLocaleTribunal` (tribunal.ts) promet : la salve COMPLÈTE des juges EN sur le
 * manuscrit traduit entier, « idempotente par verdict, comme les autres salves », un refus
 * qui gèle la branche jusqu'à l'arbitrage humain, et un manuscrit vide refusé. Ce fichier
 * éprouve chaque promesse : la composition de la salve elle-même (qui convoque-t-on, et
 * COMBIEN de fois ?), la reprise, l'override, le vide, et le quota au 8e juge sur 15.
 *
 * Toutes les fixtures de verdicts sont EN MÉMOIRE (`createMockGateway`, `loadFromDisk:
 * false`). Sans PostgreSQL joignable, chaque test s'arrête par `ctx.skip(raison)`. Les
 * défauts trouvés sont marqués `DÉFAUT TROUVÉ` — ils échouent volontairement.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  BookForgeError,
  createLogger,
  errorMessage,
  isBookForgeError,
  type RunPlanStep,
} from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockFixture, type MockScenario } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "./run";
import { buildContext, upsertPiece, type ExecutorDeps } from "./execute";
import { arbitrateVerdicts, runLocaleTribunal } from "./tribunal";

/* ============================================================== mise en place */

const log = createLogger({ name: "tribunal-locale-casseur", level: "error" });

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
    await runSeeds(prisma);
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ------------------------------------------------------------------- fixtures */

/**
 * La salve d'une locale telle que `runLocaleTribunal` la compose :
 * `[...new Set([...CHAPTER_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES])]` — les 12 juges de
 * chapitre PLUS J17/J13, J5-anti-redondance (présent dans les deux constantes) dédupliqué
 * depuis la relecture I2. Quatorze juges distincts — c'est l'objet du premier test.
 */
const JUGES_LOCALE_UNIQUES = [
  "J1-enfant",
  "J2-anti-jargon",
  "J3-exactitude",
  "J4-coherence",
  "J5-anti-redondance",
  "J6-ennui",
  "J7-originalite",
  "J8-voix-auteur",
  "J9-langue",
  "J10-structure",
  "J14-transformation",
  "J15-tension",
  "J17-fluidite",
  "J13-buzz",
] as const;

/** Le manuscrit EN jugé — les citations des fixtures DOIVENT s'y retrouver verbatim. */
const PIECES_EN = [
  {
    position: 1,
    kind: "introduction",
    title: "Introduction",
    content:
      "This book keeps your photos safe with two disks and one habit. " +
      "Every week I make a copy, and so can you.",
  },
  {
    position: 2,
    kind: "chapitre",
    title: "Chapter One — The Two Disks",
    content:
      "I keep my photos on two disks. The second disk sleeps at my mother's house. " +
      "Every week I make a copy. It takes five minutes.",
  },
] as const;

const CITATIONS_EN = ["two disks", "Every week I make a copy", "my photos"] as const;

/** Verdict conforme à la grille EN SEEDÉE du juge : chaque critère noté `score`. */
function verdictEn(judgeKey: string, score: number): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === judgeKey && s.language === "en");
  if (seed === undefined) throw new Error(`seed EN absent : ${judgeKey}`);
  return {
    criterionScores: seed.rubric.criteria.map((criterion) => ({
      criterion: criterion.key,
      score,
      reason: `Anchored on the rubric (${criterion.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, (_, index) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "mineur" as const,
      quote: CITATIONS_EN[index % CITATIONS_EN.length] ?? CITATIONS_EN[0],
      location: "chapter one, paragraph 1",
      explanation: "Casseur charge, quoted verbatim from the target text.",
    })),
    strengths: ["Concrete."],
    summary: "Fixture verdict, controlled score.",
  };
}

function fixturesEn(surcharges: Record<string, number> = {}): Record<string, MockFixture> {
  const fixtures: Record<string, MockFixture> = {};
  for (const key of JUGES_LOCALE_UNIQUES) {
    fixtures[key] = verdictEn(key, surcharges[key] ?? 9);
  }
  return fixtures;
}

function executeur(
  client: PrismaClient,
  options: { fixtures?: Record<string, MockFixture>; scenarios?: Record<string, MockScenario> },
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  return {
    prisma: client,
    gateway: createMockGateway({
      fixtures: options.fixtures ?? {},
      scenarios: options.scenarios,
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

const ETAPE_TRIBUNAL_EN: RunPlanStep = {
  key: "TRIBUNAL:en",
  dependsOn: [],
  cost: 2,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  locale: "en",
} as RunPlanStep;

/** Livre + run + manuscrit EN écrit : le décor d'un Tribunal de locale. */
async function decorLocale(
  client: PrismaClient,
  titre: string,
  options: { manuscritVide?: boolean } = {},
): Promise<{ bookId: string; runId: string }> {
  const book = await client.book.create({
    data: {
      title: titre,
      personaId: personaId ?? "",
      moldId: moldId ?? "",
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr", "en"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  const { runId } = await launchRun(client, { bookId: book.id, until: ["S1"] });
  if (options.manuscritVide !== true) {
    for (const piece of PIECES_EN) {
      await upsertPiece(
        { prisma: client },
        {
          bookId: book.id,
          locale: "en",
          position: piece.position,
          kind: piece.kind,
          title: piece.title,
          content: piece.content,
          producedBy: "T2-traducteur-chapitre",
          summary: null,
        },
      );
    }
  }
  return { bookId: book.id, runId };
}

/* ================== la composition de la salve : qui, et COMBIEN de fois ? */

describe("composition de la salve EN — [...CHAPTER_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES]", () => {
  it("DÉFAUT CORRIGÉ pendant la relecture : J5-anti-redondance ne siège qu'UNE fois — un appel, un verdict", async (ctx) => {
    // Au commit 909685f, `loadJudges(prisma, [...CHAPTER_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES],
    // …)` concaténait deux listes qui contiennent TOUTES DEUX J5-anti-redondance
    // (tribunal.ts:62 et :78), et `loadJudges` ne déduplique pas : la salve convoquait J5
    // deux fois. La boucle relit les verdicts d'AVANT la salve sans mettre sa carte à jour
    // en route — le second J5 ne voyait pas le verdict que le premier venait d'écrire :
    // DEUX appels opus payés pour le même juge sur le même texte, DEUX lignes Verdict
    // identiques (même targetId, même loop), un rapport qualité au juge compté double.
    // Ce test a été écrit pour l'attraper et a trouvé le correctif I2 déjà posé dans
    // l'arbre de travail (`new Set` — tribunal.ts:1317-1325). Il reste comme GARDE.
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Salve EN nominale");
    const deps = executeur(client, { fixtures: fixturesEn() });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    const resultat = await runLocaleTribunal(deps, runId, runCtx, "en");
    expect(resultat.converged).toBe(true);

    expect(
      deps.gateway.transport.callCount("J5-anti-redondance"),
      "J5 a été payé deux fois dans la même salve",
    ).toBe(1);
    expect(await client.verdict.count({ where: { runId, judgeKey: "J5-anti-redondance" } })).toBe(
      1,
    );
    // La salve complète : 14 juges distincts, 14 verdicts — pas 15.
    expect(await client.verdict.count({ where: { runId } })).toBe(JUGES_LOCALE_UNIQUES.length);
  }, 60_000);
});

/* ============================== reprise : idempotente par verdict (docs/06 §5) */

describe("reprise après convergence — zéro verdict repayé", () => {
  it("relit les verdicts existants et ne rappelle AUCUN juge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Reprise EN convergée");
    const deps = executeur(client, { fixtures: fixturesEn() });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    const premier = await runLocaleTribunal(deps, runId, runCtx, "en");
    expect(premier.converged).toBe(true);
    const appelsApresPremier = Object.fromEntries(
      JUGES_LOCALE_UNIQUES.map((key) => [key, deps.gateway.transport.callCount(key)]),
    );

    const reprise = await runLocaleTribunal(deps, runId, runCtx, "en");
    expect(reprise.converged).toBe(true);
    expect(reprise.verdictsRendered).toBe(0);
    for (const key of JUGES_LOCALE_UNIQUES) {
      expect(deps.gateway.transport.callCount(key), key).toBe(appelsApresPremier[key]);
    }
  }, 60_000);
});

/* ==================== juge bloquant refusé PUIS arbitré (docs/08 §2.3, D-031) */

describe("refus d'un juge bloquant, puis humanOverride — le gel se lève sans repayer", () => {
  it("refuse d'abord (failedJudges le nomme), converge après l'override, sans nouvel appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Refus EN puis arbitrage");
    // J1-enfant (bloquant dans les seeds) note 5 : refus net, sous tout seuil.
    const deps = executeur(client, { fixtures: fixturesEn({ "J1-enfant": 5 }) });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    const refus = await runLocaleTribunal(deps, runId, runCtx, "en");
    expect(refus.converged).toBe(false);
    expect(refus.failedJudges).toContain("J1-enfant");

    // L'humain tranche POUR le texte (ADR-9) — sur la cible du Tribunal de locale.
    const arbitrage = await arbitrateVerdicts(client, {
      runId,
      targetId: "manuscrit:en",
      judgeKeys: ["J1-enfant"],
      accept: true,
    });
    expect(arbitrage.overridden).toBe(1);

    const reprise = await runLocaleTribunal(deps, runId, runCtx, "en");
    expect(reprise.converged).toBe(true);
    expect(reprise.verdictsRendered).toBe(0);
    // Le juge arbitré n'a jamais été rappelé : son verdict porte l'override, il n'est
    // pas rejoué — AUCUN abaissement de seuil, jamais (docs/08 §2.3).
    expect(deps.gateway.transport.callCount("J1-enfant")).toBe(1);
  }, 60_000);
});

/* ======================================================== le manuscrit vide */

describe("manuscrit EN vide — rien à juger n'est pas un succès", () => {
  it("lève ILLEGAL_TRANSITION avant tout appel de juge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Tribunal EN sans manuscrit", {
      manuscritVide: true,
    });
    const deps = executeur(client, { fixtures: fixturesEn() });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    let erreur: unknown;
    try {
      await runLocaleTribunal(deps, runId, runCtx, "en");
    } catch (error) {
      erreur = error;
    }
    expect(isBookForgeError(erreur)).toBe(true);
    expect(erreur instanceof BookForgeError ? erreur.code : "").toBe("ILLEGAL_TRANSITION");
    // Aucun juge payé, aucun verdict archivé : l'échec précède la salve.
    for (const key of JUGES_LOCALE_UNIQUES) {
      expect(deps.gateway.transport.callCount(key), key).toBe(0);
    }
    expect(await client.verdict.count({ where: { runId } })).toBe(0);
  }, 60_000);
});

/* ================== le quota au 8e juge : pause typée, reprise au juge près */

describe("quota épuisé au 8e juge de la salve (docs/06 §5, docs/05 §3)", () => {
  it("interrompt en LLM_QUOTA_REACHED avec les 7 premiers verdicts archivés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Quota EN mi-salve");
    // L'ordre de salve est celui de CHAPTER_JUDGES : le 8e juge est J8-voix-auteur.
    const deps = executeur(client, {
      fixtures: fixturesEn(),
      scenarios: { "J8-voix-auteur": { quotaOnce: true } },
    });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    let erreur: unknown;
    try {
      await runLocaleTribunal(deps, runId, runCtx, "en");
    } catch (error) {
      erreur = error;
    }
    expect(isBookForgeError(erreur)).toBe(true);
    expect(erreur instanceof BookForgeError ? erreur.code : "").toBe("LLM_QUOTA_REACHED");

    const rendus = await client.verdict.findMany({ where: { runId } });
    expect(rendus).toHaveLength(7);
    expect(rendus.map((verdict) => verdict.judgeKey).sort()).toEqual(
      [
        "J1-enfant",
        "J2-anti-jargon",
        "J3-exactitude",
        "J4-coherence",
        "J5-anti-redondance",
        "J6-ennui",
        "J7-originalite",
      ].sort(),
    );
  }, 60_000);

  it("à la reprise, complète la salve SANS repayer les 7 premiers juges", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decorLocale(client, "Quota EN puis reprise");
    const deps = executeur(client, {
      fixtures: fixturesEn(),
      scenarios: { "J8-voix-auteur": { quotaOnce: true } },
    });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL_EN);

    await runLocaleTribunal(deps, runId, runCtx, "en").catch(() => undefined);
    const reprise = await runLocaleTribunal(deps, runId, runCtx, "en");

    expect(reprise.converged).toBe(true);
    const rendus = await client.verdict.findMany({ where: { runId } });
    const vus = new Set(rendus.map((verdict) => verdict.judgeKey));
    expect([...vus].sort()).toEqual([...JUGES_LOCALE_UNIQUES].sort());
    for (const dejaPaye of ["J1-enfant", "J5-anti-redondance", "J7-originalite"]) {
      // Un appel chacun : les juges d'avant la coupure sont relus depuis l'archive,
      // jamais repayés — l'idempotence par verdict promise par l'en-tête du module.
      expect(deps.gateway.transport.callCount(dejaPaye), dejaPaye).toBe(1);
    }
  }, 60_000);
});
