/**
 * LA REPRISE DU TRIBUNAL EN « clarte-1 » (PR 64, corrections 1 à 8), contre une vraie base.
 *
 * Scénarios joués de bout en bout par `runChapterTribunal` (passerelle simulée, aucun appel
 * payant). Chaque scénario `clarte-1` a son TÉMOIN en ancienne chaîne : même histoire, douze
 * juges d'avant, comportement inchangé.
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
import { JUGES_CHAPITRE_ANCIENS, JUGES_CHAPITRE_CLARTE } from "./juges";

const log = createLogger({ name: "clarte-reprise-integration", level: "error" });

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

const BASE =
  "Je garde mes photos sur deux disques. Le premier reste dans la maison. " +
  "Le second dort chez ma mère. Chaque semaine je fais une copie. Cela prend cinq minutes.";
const CITATIONS = ["je fais une copie", "cinq minutes", "mes photos"] as const;
const texteAvec = (mot: string): string => `${BASE} La marque ${mot} est posée.`;
const ALPHA = texteAvec("alpha");
const SUITE: Record<string, string> = { alpha: "bravo", bravo: "charlie" };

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
      severity: "majeur" as const,
      quote: CITATIONS[i % CITATIONS.length] ?? CITATIONS[0],
      location: "paragraphe 1",
      explanation: "Reproche cité verbatim.",
    })),
    strengths: ["Concret."],
    summary: "Verdict de fixture.",
  };
}

/** Une passe W1 : fait avancer la marque (alpha → bravo → charlie). */
function passeW1(compiled: string): MockFixture {
  const mot = /marque (alpha|bravo)/.exec(compiled)?.[1] ?? "alpha";
  const suivant = SUITE[mot] ?? "charlie";
  return {
    content: texteAvec(suivant),
    wordCountBefore: 20,
    wordCountAfter: 20,
    tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    removed: [],
    unaddressed: [],
    factsUsed: [],
    changes: [
      {
        chargeQuote: `La marque ${mot} est posée.`,
        operation: "reformule" as const,
        excerptBefore: `La marque ${mot} est posée.`,
        excerptAfter: `La marque ${suivant} est posée.`,
        rationale: "Une marque après l'autre.",
      },
    ],
  };
}

interface Scenario {
  /** Note rendue par un juge pour le texte qu'il reçoit (`compiled`). */
  note: (cle: string, compiled: string) => number;
  /** Juges dont le premier appel épuise le quota (une fois). */
  quota?: readonly string[];
}

/** Notes par défaut : H refuse toujours ; le lecteur aime alpha seulement. */
const NOTE_PAR_DEFAUT = (cle: string, compiled: string): number => {
  if (cle === "H-harmonie") return 5;
  if (cle === "L-lecteur") return compiled.includes("marque alpha") ? 9 : 3;
  return 9;
};

function executeur(
  cles: readonly string[],
  scenario: Scenario,
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  const fixtures: Record<string, MockFixture> = {};
  for (const cle of cles) {
    fixtures[cle] = (request: { compiled: string }) =>
      verdictPour(cle, scenario.note(cle, request.compiled));
  }
  for (const w of ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"]) {
    fixtures[w] = (request: { compiled: string }) => passeW1(request.compiled);
  }
  return {
    prisma: prisma as PrismaClient,
    gateway: createMockGateway({
      fixtures,
      scenarios: Object.fromEntries((scenario.quota ?? []).map((c) => [c, { quotaOnce: true }])),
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

async function decor(client: PrismaClient, clarte: boolean, texte: string): Promise<string> {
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
  // Les sorties dont les passes de réécriture ont besoin pour se compiler.
  for (const [stepKey, output] of [
    ["S1", { title: "Sauvegarder", promise: "Ne plus rien perdre.", audience: "grand-public" }],
    ["S2", { positioning: "Le guide qui tient en trois gestes." }],
    ["S5", { readingContract: "Le lecteur repart avec une sauvegarde qui tourne seule." }],
    ["R2", { forbidden: ["révolutionnaire"] }],
    ["R3", { angles: [] }],
    ["R5", { analogies: [] }],
    ["A3", { pillars: ["la règle des trois copies"], vocabulary: [], invariants: [] }],
    ["E1", { styleGuide: "Phrases courtes. Verbes concrets. Aucun jargon." }],
  ] as const) {
    await client.stepState.upsert({
      where: { runId_stepKey: { runId, stepKey } },
      update: { status: "done", output: output as never },
      create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
    });
  }
  await ecrire(client, livre.id, texte);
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

async function livreDuRun(client: PrismaClient, runId: string): Promise<string> {
  return (await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).bookId;
}

async function texteEnBase(client: PrismaClient, runId: string): Promise<string> {
  const chapitre = await client.chapter.findFirstOrThrow({
    where: { bookId: await livreDuRun(client, runId), position: 2, language: "fr" },
    include: { versions: { orderBy: { number: "desc" }, take: 1 } },
  });
  return chapitre.versions[0]?.content ?? "";
}

async function jouer(
  client: PrismaClient,
  runId: string,
  cles: readonly string[],
  scenario: Scenario = { note: NOTE_PAR_DEFAUT },
): Promise<{
  deps: ReturnType<typeof executeur>;
  resultat: Awaited<ReturnType<typeof runChapterTribunal>>;
}> {
  const deps = executeur(cles, scenario);
  // Une reprise remet d'abord le run en marche (`arbitrate-verdict` fait de même).
  await client.pipelineRun.updateMany({
    where: { id: runId, status: "paused_user" },
    data: { status: "running", pausedReason: null },
  });
  const { ctx } = await buildContext(deps, runId, ETAPE);
  const resultat = await runChapterTribunal(deps, runId, ctx, 1);
  return { deps, resultat };
}

function appels(deps: ReturnType<typeof executeur>, cles: readonly string[]): number {
  return cles.reduce((somme, cle) => somme + deps.gateway.transport.callCount(cle), 0);
}

const TOUS_LES_JUGES = [...JUGES_CHAPITRE_CLARTE, ...JUGES_CHAPITRE_ANCIENS];
const TARGET = "chapitre:1";

/* ------------------------------------------------- 1. l'accord de Will débloque */

describe("1. l'accord de Will débloque vraiment le chapitre", () => {
  it("accord APRÈS restauration de la meilleure version : la reprise converge, sans repayer", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(premier.resultat.converged).toBe(false);
    expect(premier.resultat.loops).toBe(3);
    // La meilleure version (la première) a été restaurée avant l'arbitrage.
    expect(await texteEnBase(client, runId)).toBe(ALPHA);

    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const avant = await client.verdict.count({ where: { runId } });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.arbitrated).toBe(true);
    expect(reprise.resultat.verdictsRendered).toBe(0);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
    expect(await client.verdict.count({ where: { runId } })).toBe(avant);
  }, 120_000);

  it("accord SANS restauration : la reprise converge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    // Un texte qui ne change jamais : la meilleure version est la version courante.
    const fixe: Scenario = {
      note: (cle, compiled) => (cle === "H-harmonie" ? 5 : NOTE_PAR_DEFAUT(cle, compiled)),
    };
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, fixe);
    expect(premier.resultat.converged).toBe(false);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(reprise.resultat.converged).toBe(true);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
  }, 120_000);

  it("texte retouché AVANT l'accord : l'accord vaut pour le texte présenté", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    const retouche = `${ALPHA} Une phrase de Will.`;
    await ecrire(client, await livreDuRun(client, runId), retouche);

    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.arbitrated).toBe(true);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
  }, 120_000);

  it("texte retouché APRÈS l'accord : l'accord ne vaut plus, le chapitre redemande l'arbitrage", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA} Une phrase après coup.`);

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    // « Aucun refus » n'est pas « accepté » : le texte a changé, l'accord est tombé.
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.arbitrated).toBe(false);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : même histoire, l'accord débloque comme avant", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const refus = (cle: string, compiled: string): number =>
      cle === "J4-coherence" ? 5 : NOTE_PAR_DEFAUT(cle, compiled);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, { note: refus });
    expect(premier.resultat.converged).toBe(false);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["J4-coherence"],
      accept: true,
    });
    // L'ancienne chaîne ne pose AUCUNE empreinte à l'accord : le verdict garde la sienne.
    const arbitre = await client.verdict.findFirstOrThrow({
      where: { runId, judgeKey: "J4-coherence", humanOverride: true },
    });
    expect(arbitre.loop).toBe(3);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, { note: refus });
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.verdictsRendered).toBe(0);
  }, 180_000);
});
