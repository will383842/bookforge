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
import { BookForgeError, createLogger, errorMessage, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, createPrismaJournal, type MockFixture } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { buildContext, upsertPiece, type ExecutorDeps } from "../execute";
import { launchRun } from "../run";
import {
  arbitrateVerdicts,
  ecrireRapportQualite,
  runChapterTribunal,
  runRejudgeDiff,
} from "../tribunal";
import { etatsDesJuges, verdictsArbitrables } from "@bookforge/shared";
import { JUGES_CHAPITRE_ANCIENS, JUGES_CHAPITRE_CLARTE, empreinteTexte } from "./juges";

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
const SUITE: Record<string, string> = {
  alpha: "bravo",
  bravo: "charlie",
  charlie: "delta",
  delta: "echo",
  echo: "foxtrot",
};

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

/** Une passe de réécriture : fait avancer la marque (alpha → bravo → charlie). */
function passe(pass: "W1" | "W2" | "W3", compiled: string): MockFixture {
  const mot = /marque (alpha|bravo|charlie|delta|echo) est posée/.exec(compiled)?.[1] ?? "alpha";
  const suivant = SUITE[mot] ?? "charlie";
  const avant = `La marque ${mot} est posée.`;
  // Le texte écrit par la passe porte ce que la typographie réécrit à l'enregistrement :
  // apostrophe droite, points de suspension, espace avant les deux-points.
  const apres =
    suivant === "bravo"
      ? "La marque bravo est posée. L'ordinateur tombe... Pourquoi : parce que."
      : `La marque ${suivant} est posée.`;
  const socle = {
    content: texteAvec(suivant),
    wordCountBefore: 20,
    wordCountAfter: 20,
    tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    removed: [],
    unaddressed: [],
  };
  if (pass === "W1") {
    return {
      ...socle,
      factsUsed: [],
      changes: [
        {
          chargeQuote: avant,
          operation: "reformule" as const,
          excerptBefore: avant,
          excerptAfter: apres,
          rationale: "Une marque après l'autre.",
        },
      ],
    };
  }
  if (pass === "W2") {
    return {
      ...socle,
      changes: [{ before: avant, after: apres, tic: "autre" as const, rationale: "Une marque." }],
      meaningDrifts: [],
    };
  }
  return {
    ...socle,
    rewrittenSentences: [{ before: avant, after: apres, obstacle: "phrase longue" }],
    addedAnalogies: [],
    glossarySuggestions: [],
    ideasDropped: [],
    averageSentenceWordsAfter: 8,
  };
}

/** Une passe qui rend le texte tel quel et motive son refus (`unaddressed`, D-142). */
function passeAbstenue(pass: "W1" | "W2" | "W3", compiled: string): MockFixture {
  const mot = /marque ([a-z]+) est posée/.exec(compiled)?.[1] ?? "alpha";
  const fixture = passe(pass, compiled) as Record<string, unknown>;
  return {
    ...fixture,
    content: texteAvec(mot),
    changes: [],
    rewrittenSentences: [],
    unaddressed: [{ chargeQuote: "mes photos", reason: "Rien à corriger sans inventer." }],
  } as MockFixture;
}

interface Scenario {
  /** Note rendue par un juge pour le texte qu'il reçoit (`compiled`). */
  note: (cle: string, compiled: string) => number;
  /** Juges dont le premier appel épuise le quota (une fois). */
  quota?: readonly string[];
  /** Quota épuisé (une fois) au premier appel de ce juge dont le prompt satisfait la condition. */
  quotaSi?: (cle: string, compiled: string) => boolean;
  /** Ce que chaque juge a reçu, dans l'ordre. */
  espion?: { cle: string; compiled: string }[];
  /** Posé par le test lui-même quand le quota a été tiré : il ne l'est qu'une fois. */
  quotaTire?: boolean;
  /** Quota épuisé (une fois) à cet appel d'une passe (1 = premier appel de la passe dans la gateway). */
  quotaPasse?: { cle: string; appel: number };
  quotaPasseTire?: boolean;
  /** Les passes s'abstiennent : texte rendu à l'identique, `unaddressed` motivé (D-142). */
  abstention?: boolean;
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
    fixtures[cle] = (request: { compiled: string }) => {
      if (scenario.quotaTire !== true && scenario.quotaSi?.(cle, request.compiled) === true) {
        scenario.quotaTire = true;
        throw new Error("Claude AI usage limit reached (simulé)");
      }
      scenario.espion?.push({ cle, compiled: request.compiled });
      return verdictPour(cle, scenario.note(cle, request.compiled));
    };
  }
  const passes = {
    "W1-chirurgien-du-fond": "W1",
    "W2-styliste": "W2",
    "W3-simplificateur-radical": "W3",
  } as const;
  const comptes = new Map<string, number>();
  for (const [cle, pass] of Object.entries(passes)) {
    fixtures[cle] = (request: { compiled: string }) => {
      const n = (comptes.get(cle) ?? 0) + 1;
      comptes.set(cle, n);
      if (
        scenario.quotaPasseTire !== true &&
        scenario.quotaPasse?.cle === cle &&
        scenario.quotaPasse.appel === n
      ) {
        scenario.quotaPasseTire = true;
        throw new Error("Claude AI usage limit reached (simulé)");
      }
      if (scenario.abstention === true) return passeAbstenue(pass, request.compiled);
      return passe(pass, request.compiled);
    };
  }
  return {
    prisma: prisma as PrismaClient,
    gateway: createMockGateway({
      journal: createPrismaJournal(prisma as PrismaClient, () => {}),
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

async function decor(
  client: PrismaClient,
  clarte: boolean,
  texte: string,
  moule?: string,
): Promise<string> {
  const livre = await client.book.create({
    data: {
      title: clarte ? "Livre clarté" : "Livre ancien",
      personaId: personaId ?? "",
      moldId:
        moule === undefined
          ? (moldId ?? "")
          : (await client.mold.findFirstOrThrow({ where: { key: moule } })).id,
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
    // 3e passage, D1 : les juges sans verdict sur CE texte le relisent (H a l'accord de Will).
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(4);
    expect(appels(reprise.deps, ["H-harmonie"])).toBe(0);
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
    // « Aucun refus » n'est pas « accepté » : le texte a changé, l'accord est tombé, le nouveau
    // texte est relu (3e passage, D1) et H le refuse : arbitrage, avec son bouton.
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.arbitrated).toBe(false);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(5);
    expect(reprise.resultat.failedJudges).toEqual(["H-harmonie"]);
    expect(await arbitrables(client, runId)).toEqual(["H-harmonie"]);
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

/* --------------------------------- 2. l'empreinte est celle du texte enregistré */

describe("2. l'empreinte est celle du texte en base", () => {
  /** H refuse alpha (une passe suit), puis tout passe ; le quota tombe au 3e juge de la boucle 2. */
  const scenario = (cleQuota: string): Scenario => ({
    note: (cle, compiled) => (cle === "H-harmonie" && compiled.includes("marque alpha") ? 5 : 9),
    quotaSi: (cle, compiled) => cle === cleQuota && compiled.includes("marque bravo"),
    espion: [],
  });

  it("clarte-1 : apostrophe droite, points de suspension, deux-points, quota en boucle 2 : seuls les juges manquants sont payés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const jeu = scenario("X-exactitude");
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);

    // Le texte enregistré est la forme typographique ; les verdicts de la boucle 2 en portent l'empreinte.
    const stocke = await texteEnBase(client, runId);
    expect(stocke).toContain("L’ordinateur");
    expect(stocke).not.toContain("L'ordinateur");
    const boucle2 = await client.verdict.findMany({ where: { runId, loop: 2 } });
    expect(boucle2.map((v) => v.judgeKey).sort()).toEqual(["H-harmonie", "L12-clarte"]);
    for (const v of boucle2) expect(v.textHash).toBe(empreinteTexte(stocke));

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(2);
    expect(reprise.resultat.verdictsRendered).toBe(3);
    expect(appels(reprise.deps, ["L12-clarte", "H-harmonie"])).toBe(0);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : le texte jugé reste celui de la passe, octet pour octet", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const jeu: Scenario = {
      note: (cle, compiled) =>
        cle === "J4-coherence" && compiled.includes("marque alpha") ? 5 : 9,
      quotaSi: (cle, compiled) => cle === "J7-originalite" && compiled.includes("marque bravo"),
      espion: [],
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu)).rejects.toThrow(/quota/i);
    // Ancienne chaîne : le juge de la boucle 2 reçoit la sortie BRUTE de la passe.
    const vu = jeu.espion?.find((e) => e.cle === "J1-enfant" && e.compiled.includes("bravo"));
    expect(vu?.compiled).toContain("L'ordinateur tombe...");
    const boucle2 = await client.verdict.findMany({ where: { runId, loop: 2 } });
    const brut = texteAvec("bravo").replace(
      "La marque bravo est posée.",
      "La marque bravo est posée. L'ordinateur tombe... Pourquoi : parce que.",
    );
    for (const v of boucle2) expect(v.textHash).toBe(empreinteTexte(brut));

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.verdictsRendered).toBe(6);
  }, 180_000);
});

/* ----------------------------------------------------- 3. pause entre deux passes */

describe("3. pause quota entre deux passes d'une même boucle", () => {
  async function scenarioPause(
    client: PrismaClient,
    clarte: boolean,
    refusants: readonly [string, string],
  ): Promise<void> {
    const cles = clarte ? JUGES_CHAPITRE_CLARTE : JUGES_CHAPITRE_ANCIENS;
    const runId = await decor(client, clarte, ALPHA);
    const jeu: Scenario = {
      // Deux juges refusent alpha : W1 et W2 sont dues dans la boucle 1 ; tout passe ensuite.
      note: (cle, compiled) =>
        refusants.includes(cle) && compiled.includes("marque alpha") ? 5 : 9,
      quota: ["W2-styliste"],
    };
    // Quota au premier appel de W2 : W1 a déjà réécrit le texte.
    await expect(jouer(client, runId, cles, jeu)).rejects.toThrow(/quota/i);
    expect(await texteEnBase(client, runId)).toContain("marque bravo");

    const reprise = await jouer(client, runId, cles, { ...jeu, quota: [] });
    // La passe due (W2) est rejouée AVANT de juger ; W1 n'est pas repayée.
    expect(reprise.deps.gateway.transport.callCount("W2-styliste")).toBe(1);
    expect(reprise.deps.gateway.transport.callCount("W1-chirurgien-du-fond")).toBe(0);
    expect(await texteEnBase(client, runId)).toContain("marque charlie");
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(2);
  }

  it("clarte-1 : la passe perdue est rejouée avant de juger", async (ctx) => {
    await scenarioPause(exige(ctx, prisma, "base"), true, ["H-harmonie", "V-voix"]);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : même scénario, même comportement", async (ctx) => {
    await scenarioPause(exige(ctx, prisma, "base"), false, ["J4-coherence", "J8-voix-auteur"]);
  }, 120_000);
});

/* ------------------------------------------------------------ 4. W3 à l'entrée */

describe("4. W3 à l'entrée ne repart pas sur un texte déjà traité", () => {
  const PHRASE =
    "Quand je garde mes photos de famille sur deux disques durs séparés, que je range l'un dans la maison et l'autre chez ma mère, je sais que chaque semaine une copie complète les protège contre une panne.";
  const LONG = `${BASE} ${PHRASE} ${PHRASE} ${PHRASE} ${PHRASE} La marque alpha est posée.`;
  const sansRefus: Scenario = { note: () => 9 };

  it("clarte-1 : une pause avant tout verdict ne repaie pas W3, et ne change pas le texte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, LONG);
    const jeu: Scenario = { ...sansRefus, quotaSi: (cle) => cle === "L12-clarte" };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    const apresW3 = await texteEnBase(client, runId);
    expect(apresW3).toContain("marque bravo");

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(0);
    expect(await texteEnBase(client, runId)).toBe(apresW3);
    expect(reprise.resultat.converged).toBe(true);
  }, 120_000);

  it("clarte-1 : une pause en pleine salve ne périme pas les verdicts déjà rendus", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, LONG);
    const jeu: Scenario = { ...sansRefus, quotaSi: (cle) => cle === "H-harmonie" };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    expect(await client.verdict.count({ where: { runId } })).toBe(1);

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(0);
    expect(reprise.resultat.verdictsRendered).toBe(4);
    expect(reprise.resultat.loops).toBe(1);
  }, 120_000);

  it("clarte-1 : un texte accepté par Will n'est pas retouché par W3", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, LONG);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const accepte = await texteEnBase(client, runId);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(0);
    expect(await texteEnBase(client, runId)).toBe(accepte);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : W3 d'entrée repart comme avant", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, LONG);
    const jeu: Scenario = { ...sansRefus, quotaSi: (cle) => cle === "J1-enfant" };
    await expect(jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu)).rejects.toThrow(/quota/i);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu);
    // Comportement d'avant, inchangé : la reprise rejoue W3 tant que le texte est hors bornes.
    expect(reprise.deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(1);
  }, 120_000);
});

/* --------------------------------------------------------------- 5. re-jugement sur diff */

describe("5. le re-jugement sur diff ne consomme pas de boucle du chapitre", () => {
  async function scenario(clarte: boolean): Promise<{
    rejuge: Awaited<ReturnType<typeof runRejudgeDiff>>;
    suite: Awaited<ReturnType<typeof jouer>>;
  }> {
    const client = prisma as PrismaClient;
    const cles = clarte ? JUGES_CHAPITRE_CLARTE : JUGES_CHAPITRE_ANCIENS;
    const runId = await decor(client, clarte, ALPHA);
    const jeu: Scenario = { note: () => 9 };
    const premier = await jouer(client, runId, cles, jeu);
    expect(premier.resultat.converged).toBe(true);

    // Une passe globale (W4) réécrit le chapitre, puis le re-jugement repasse sur le diff.
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA} Une phrase d'harmonie.`);
    await client.chapterVersion.updateMany({
      where: { content: { contains: "harmonie" } },
      data: { producedBy: "W4-harmonisateur" },
    });
    const deps = executeur(TOUS_LES_JUGES, jeu);
    const { ctx } = await buildContext(deps, runId, ETAPE);
    const rejuge = await runRejudgeDiff(deps, runId, ctx);
    const suite = await jouer(client, runId, cles, jeu);
    return { rejuge, suite };
  }

  it("clarte-1 : le chapitre rejugé est jugé en boucle 2, sans arbitrage", async (ctx) => {
    exige(ctx, prisma, "base");
    const { rejuge, suite } = await scenario(true);
    expect(rejuge.rejudged).toEqual([1]);
    expect(suite.resultat.converged).toBe(true);
    expect(suite.resultat.loops).toBe(2);
    expect(suite.resultat.verdictsRendered).toBe(5);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : le re-jugement compte comme avant, aucun juge repayé", async (ctx) => {
    exige(ctx, prisma, "base");
    const { rejuge, suite } = await scenario(false);
    expect(rejuge.rejudged).toEqual([1]);
    expect(suite.resultat.converged).toBe(true);
    expect(suite.resultat.verdictsRendered).toBe(0);
    expect(suite.resultat.loops).toBe(4);
  }, 120_000);
});

/* --------------------------------------------------------------- 7. rapport qualité */

describe("7. le rapport qualité lit les juges de la chaîne dans le registre", () => {
  async function rapport(clarte: boolean, refus: readonly string[], consultatif: string) {
    const client = prisma as PrismaClient;
    const runId = await decor(client, clarte, ALPHA);
    const cles = clarte ? JUGES_CHAPITRE_CLARTE : JUGES_CHAPITRE_ANCIENS;
    for (const cle of cles) {
      await client.verdict.create({
        data: {
          runId,
          judgeKey: cle,
          language: "fr",
          targetType: "chapter_version",
          targetId: TARGET,
          loop: 1,
          score: refus.includes(cle) || cle === consultatif ? 4 : 9,
          charges: [],
          passed: !(refus.includes(cle) || cle === consultatif),
          textHash: empreinteTexte(ALPHA),
        },
      });
    }
    const deps = executeur(cles, { note: () => 9 });
    const { ctx } = await buildContext(deps, runId, ETAPE);
    await ecrireRapportQualite(deps, runId, ctx, { run: false, judgeKeys: [], passed: false });
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    const edition = await client.edition.findUniqueOrThrow({ where: { id: run.editionId ?? "" } });
    return {
      report: edition.qualityReport as {
        scores: { judgeKey: string; threshold: number }[];
        totals: { blockingFailures: number };
      },
    };
  }

  it("clarte-1 : seuils du registre, refus bloquants comptés, lecteur consultatif non compté", async (ctx) => {
    exige(ctx, prisma, "base");
    const { report } = await rapport(true, ["V-voix"], "L-lecteur");
    // Un refus bloquant (V-voix) ; le refus du lecteur, non bloquant, ne compte pas.
    expect(report.totals.blockingFailures).toBe(1);
    for (const cle of JUGES_CHAPITRE_CLARTE) {
      const seuil = JUDGE_SEEDS.find((s) => s.key === cle && s.language === "fr")?.rubric.threshold;
      const score = report.scores.find((s) => s.judgeKey === cle);
      expect(seuil, cle).toBeDefined();
      expect(score?.threshold, cle).toBe(seuil);
    }
  }, 120_000);

  it("TÉMOIN ancienne chaîne : même rapport qu'avant (un refus bloquant, seuils du registre)", async (ctx) => {
    exige(ctx, prisma, "base");
    const { report } = await rapport(false, ["J4-coherence"], "J15-tension");
    expect(report.totals.blockingFailures).toBeGreaterThanOrEqual(1);
    const seuil = JUDGE_SEEDS.find((s) => s.key === "J4-coherence" && s.language === "fr")?.rubric
      .threshold;
    expect(report.scores.find((s) => s.judgeKey === "J4-coherence")?.threshold).toBe(seuil);
  }, 120_000);
});

/* ------------------------------------------------- 9. la chaîne est vraiment branchée */

describe("9. runChapterTribunal branche les juges, les contextes et les passes de la chaîne", () => {
  it("L-lecteur ne bloque pas, prouvé par le seed : son refus ne déclenche aucune passe", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const seeds = JUDGE_SEEDS.filter((s) => s.language === "fr");
    expect(seeds.find((s) => s.key === "L-lecteur")?.blocking).toBe(false);
    for (const cle of ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix"]) {
      expect(seeds.find((s) => s.key === cle)?.blocking, cle).toBe(true);
    }
    const definition = await client.judgeDefinition.findFirstOrThrow({
      where: { key: "L-lecteur", language: "fr" },
    });
    expect(definition.blocking).toBe(false);

    const runId = await decor(client, true, ALPHA);
    const jeu: Scenario = { note: (cle) => (cle === "L-lecteur" ? 2 : 9) };
    const { deps, resultat } = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(resultat.converged).toBe(true);
    expect(resultat.loops).toBe(1);
    expect(
      appels(deps, ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"]),
    ).toBe(0);
    const lecteur = await client.verdict.findFirstOrThrow({
      where: { runId, judgeKey: "L-lecteur" },
    });
    expect(lecteur.passed).toBe(false);
  }, 120_000);

  it("chaque juge bloquant refusé fait jouer SA passe (decideLoopClarte), le texte change, la boucle 2 converge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const attendu: Record<string, string> = {
      "L12-clarte": "W3-simplificateur-radical",
      "H-harmonie": "W1-chirurgien-du-fond",
      "X-exactitude": "W1-chirurgien-du-fond",
      "V-voix": "W2-styliste",
    };
    for (const [refusant, passe] of Object.entries(attendu)) {
      const runId = await decor(client, true, ALPHA);
      const jeu: Scenario = {
        note: (cle, compiled) => (cle === refusant && compiled.includes("marque alpha") ? 5 : 9),
      };
      const { deps, resultat } = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
      expect(resultat.converged, refusant).toBe(true);
      expect(resultat.loops, refusant).toBe(2);
      expect(appels(deps, [passe]), refusant).toBe(1);
      expect(await texteEnBase(client, runId), refusant).toContain("marque bravo");
    }
  }, 180_000);

  it("chaque juge reçoit SON contexte (contexteDuJugeClarte) et le contrat de lecture n'est servi qu'à X", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const espion: { cle: string; compiled: string }[] = [];
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, { note: () => 9, espion });
    const vu = (cle: string): string => espion.find((e) => e.cle === cle)?.compiled ?? "";
    // Texte seul : ni bible, ni faits, ni voix, ni contrat de lecture.
    for (const cle of ["L12-clarte", "L-lecteur"]) {
      expect(vu(cle), cle).not.toContain("CONTRAT DE LECTURE");
      expect(vu(cle), cle).not.toContain("BIBLE DU LIVRE");
      expect(vu(cle), cle).not.toContain("FAITS UTILISABLES");
    }
    expect(vu("H-harmonie")).toContain("BIBLE DU LIVRE");
    expect(vu("H-harmonie")).toContain("RÉSUMÉS DES CHAPITRES PRÉCÉDENTS");
    expect(vu("X-exactitude")).toContain("FAITS UTILISABLES");
    expect(vu("X-exactitude")).toContain("CONTRAT DE LECTURE");
    expect(vu("V-voix")).toContain("VOIX DE L'AUTEUR");
    expect(vu("H-harmonie")).not.toContain("CONTRAT DE LECTURE");
    expect(vu("V-voix")).not.toContain("CONTRAT DE LECTURE");
  }, 120_000);

  it("moule fiction : en clarte-1, aucun juge fiction ne remplace les cinq juges (substituerFiction)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA, "fiction");
    const { deps, resultat } = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, { note: () => 9 });
    expect(resultat.converged).toBe(true);
    expect(resultat.verdictsRendered).toBe(5);
    const fiction = ["J-F1-intrigue", "J-F2-personnages", "J-F3-continuite", "J-F4-emotion"];
    expect(appels(deps, [...fiction, "J-F5-prose"])).toBe(0);
    const cles = (await client.verdict.findMany({ where: { runId } })).map((v) => v.judgeKey);
    expect(cles.sort()).toEqual([...JUGES_CHAPITRE_CLARTE].sort());
  }, 120_000);

  it("TÉMOIN ancienne chaîne, moule fiction : les juges fiction remplacent J1, J3 et J14", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA, "fiction");
    const fiction = [
      "J-F1-intrigue",
      "J-F2-personnages",
      "J-F3-continuite",
      "J-F4-emotion",
      "J-F5-prose",
    ];
    const cles = [
      ...JUGES_CHAPITRE_ANCIENS.filter(
        (c) => !["J1-enfant", "J3-exactitude", "J14-transformation"].includes(c),
      ),
      ...fiction,
    ];
    const { deps } = await jouer(client, runId, cles, { note: () => 9 });
    expect(appels(deps, fiction)).toBe(5);
    expect(appels(deps, ["J1-enfant", "J3-exactitude", "J14-transformation"])).toBe(0);
  }, 120_000);
});

/* ----------------------------------------- PR 64, deuxième passage : l'état des juges */

const BLOQUANTS = ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix"];

async function arbitrables(client: PrismaClient, runId: string): Promise<string[]> {
  const verdicts = await client.verdict.findMany({
    where: { runId, targetId: TARGET },
  });
  const empreinte = empreinteTexte(await texteEnBase(client, runId));
  return verdictsArbitrables(verdicts, empreinte, BLOQUANTS).map((verdict) => verdict.judgeKey);
}

describe("2e passage, B1 : l'accord ne conclut pas tant que tous les juges bloquants n'ont pas parlé", () => {
  it("boucle 1 : L12 passe, H refuse, quota sur X ; OUI sur H ; la reprise appelle X et V", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const jeu: Scenario = { note: NOTE_PAR_DEFAUT, quotaSi: (cle) => cle === "X-exactitude" };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    // X et V sont ENTENDUS avant toute convergence ; L12 et H ne sont pas repayés.
    expect(appels(reprise.deps, ["X-exactitude", "V-voix"])).toBe(2);
    expect(appels(reprise.deps, ["L12-clarte", "H-harmonie"])).toBe(0);
    expect(reprise.resultat.verdictsRendered).toBe(3);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(1);
  }, 120_000);

  it("TÉMOIN ancienne chaîne : même histoire, les juges manquants sont appelés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const jeu: Scenario = {
      note: (cle, compiled) => (cle === "J4-coherence" ? 5 : NOTE_PAR_DEFAUT(cle, compiled)),
      quotaSi: (cle) => cle === "J7-originalite",
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu)).rejects.toThrow(/quota/i);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["J4-coherence"],
      accept: true,
    });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu);
    expect(reprise.deps.gateway.transport.callCount("J7-originalite")).toBe(1);
    expect(reprise.resultat.converged).toBe(true);
  }, 180_000);
});

describe("2e passage, B2 : boucles épuisées, seul l'accord sur un juge bloquant compte", () => {
  const deuxRefus: Scenario = {
    note: (cle, compiled) =>
      cle === "H-harmonie" || cle === "V-voix" ? 5 : NOTE_PAR_DEFAUT(cle, compiled),
  };

  it("OUI sur V seul, texte retouché : H est redemandé, aucun appel payé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, deuxRefus);
    expect(premier.resultat.failedJudges.sort()).toEqual(["H-harmonie", "V-voix"]);
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA} Une phrase de Will.`);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["V-voix"],
      accept: true,
    });
    // L'accord sur V vaut pour le texte retouché (donné après la retouche) : V n'est pas rappelé.
    // H n'a aucun verdict sur ce texte : relecture (3e passage, D1), il refuse, il a son bouton.
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, deuxRefus);
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.failedJudges).toEqual(["H-harmonie"]);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(4);
    expect(appels(reprise.deps, ["V-voix"])).toBe(0);
    expect(await arbitrables(client, runId)).toEqual(["H-harmonie"]);
  }, 120_000);

  it("OUI sur L-lecteur seul : H et V sont redemandés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, deuxRefus);
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA} Une phrase de Will.`);
    // Aucun bouton n'existe pour un juge non bloquant (3e passage, D3) : l'accord est posé à
    // la main, comme l'aurait fait une version d'avant. Il ne change rien à la décision.
    await client.verdict.updateMany({
      where: { runId, targetId: TARGET, judgeKey: "L-lecteur" },
      data: { humanOverride: true, textHash: empreinteTexte(`${ALPHA} Une phrase de Will.`) },
    });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, deuxRefus);
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.failedJudges).toEqual(["H-harmonie", "V-voix"]);
    // Le lecteur porte l'accord posé à la main : il n'est pas rappelé ; les quatre autres, si.
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(4);
    expect(await arbitrables(client, runId)).toEqual(["H-harmonie", "V-voix"]);
  }, 120_000);
});

describe("2e passage, B3 : un accord périmé redevient arbitrable", () => {
  it("OUI sur H, texte changé : arbitrage redemandé avec un verdict arbitrable ; le second OUI converge", async (ctx) => {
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
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.failedJudges).toEqual(["H-harmonie"]);
    // 3e passage, D1 : le texte changé est relu (cinq juges), H le refuse encore.
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(5);
    // Chaque juge nommé a un verdict que l'écran ET le script (même fonction) savent accepter.
    expect(await arbitrables(client, runId)).toEqual(reprise.resultat.failedJudges);

    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    const fin = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(fin.resultat.converged).toBe(true);
    expect(fin.resultat.arbitrated).toBe(true);
    expect(appels(fin.deps, TOUS_LES_JUGES)).toBe(0);
  }, 180_000);
});

describe("2e passage, M1 : la W3 de fin de boucle n'a pas la clé de la W3 d'entrée", () => {
  const PHRASE =
    "Quand je garde mes photos de famille sur deux disques durs séparés, que je range l'un dans la maison et l'autre chez ma mère, je sais que chaque semaine une copie complète les protège contre une panne.";
  const LONG = `${BASE} ${PHRASE} ${PHRASE} ${PHRASE} ${PHRASE} La marque alpha est posée.`;

  it("coupure sur la W3 de fin de boucle 1 : elle est rejouée avant de rejuger", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, LONG);
    const jeu: Scenario = {
      // L12 refuse tant que la marque n'est pas passée à charlie.
      note: (cle, compiled) =>
        cle === "L12-clarte" && !compiled.includes("marque charlie") ? 5 : 9,
      quotaPasse: { cle: "W3-simplificateur-radical", appel: 2 },
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    expect(await texteEnBase(client, runId)).toContain("marque bravo");

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(1);
    expect(await texteEnBase(client, runId)).toContain("marque charlie");
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(2);
  }, 180_000);
});

describe("2e passage, M2 : version restaurée d'une boucle antérieure", () => {
  it("l'écran et le script nomment les mêmes juges que le tribunal, et l'accord fait converger", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    expect(await arbitrables(client, runId)).toEqual(premier.resultat.failedJudges);
    const verdicts = await client.verdict.findMany({ where: { runId, targetId: TARGET } });
    const etats = etatsDesJuges(verdicts, empreinteTexte(ALPHA), BLOQUANTS);
    expect(etats["H-harmonie"]).toBe("refuse");
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: await arbitrables(client, runId),
      accept: true,
    });
    const fin = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(fin.resultat.converged).toBe(true);
  }, 120_000);
});

describe("2e passage, M3 : un texte réécrit après l'accord est rejugé", () => {
  it("boucle 1 coupée, OUI sur H, texte retouché : les quatre juges bloquants rejugent le nouveau texte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const jeu: Scenario = {
      note: (cle, compiled) =>
        cle === "H-harmonie" && !compiled.includes("Une phrase de Will") ? 5 : 9,
      quotaSi: (cle) => cle === "X-exactitude",
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA} Une phrase de Will.`);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(appels(reprise.deps, BLOQUANTS)).toBe(4);
    expect(reprise.resultat.converged).toBe(true);
  }, 120_000);
});

describe("3e passage, D3 : un accord n'est posé que sur un verdict que le bouton offre", () => {
  it("un accord visant un verdict qui n'est plus décisif est refusé avec un message clair", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    const decisifs = await arbitrables(client, runId);
    expect(decisifs).toEqual(["H-harmonie"]);
    // Le verdict de la boucle 2 (autre texte) n'est pas le verdict décisif du juge.
    const ancien = await client.verdict.findFirstOrThrow({
      where: { runId, targetId: TARGET, judgeKey: "H-harmonie", loop: 2 },
    });
    await expect(
      arbitrateVerdicts(client, {
        runId,
        targetId: TARGET,
        judgeKeys: ["H-harmonie"],
        verdictId: ancien.id,
        accept: true,
      }),
    ).rejects.toThrow(/n'est plus décisif/);
    expect(await client.verdict.count({ where: { runId, humanOverride: true } })).toBe(0);

    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["H-harmonie"],
      accept: true,
    });
    // Déjà accepté : plus aucun verdict à accepter pour ce juge.
    await expect(
      arbitrateVerdicts(client, {
        runId,
        targetId: TARGET,
        judgeKeys: ["H-harmonie"],
        accept: true,
      }),
    ).rejects.toThrow(/aucun verdict/);
    // Un juge non bloquant n'a pas de bouton.
    await expect(
      arbitrateVerdicts(client, {
        runId,
        targetId: TARGET,
        judgeKeys: ["L-lecteur"],
        accept: true,
      }),
    ).rejects.toThrow(/aucun verdict/);
  }, 120_000);
});

/* ------------------------------ PR 64, 3e passage, D1 : la relecture d'un texte retouché */

const PASSES = ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"];
const RETOUCHE = " Une phrase de Will.";

/** H ne passe que sur « charlie » : le chapitre converge en boucle 3. */
const CONVERGE_EN_3: Scenario = {
  note: (cle, compiled) => (cle === "H-harmonie" && !compiled.includes("marque charlie") ? 5 : 9),
};

async function verdictsDeLaCible(client: PrismaClient, runId: string) {
  return client.verdict.findMany({ where: { runId, targetId: TARGET } });
}

describe("3e passage, D1 : relecture d'un texte retouché, jamais d'arbitrage sans bouton", () => {
  it("scénario A : converger en boucle 3, retoucher pendant une pause, reprendre : UNE relecture, aucune correction payée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    expect(premier.resultat.converged).toBe(true);
    expect(premier.resultat.loops).toBe(3);
    const retouche = `${await texteEnBase(client, runId)}${RETOUCHE}`;
    await ecrire(client, await livreDuRun(client, runId), retouche);

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(4);
    expect(appels(reprise.deps, JUGES_CHAPITRE_CLARTE)).toBe(5);
    expect(appels(reprise.deps, PASSES)).toBe(0);
    expect(await texteEnBase(client, runId)).toBe(await texteEnBase(client, runId));
    expect(empreinteTexte(await texteEnBase(client, runId))).toBe(empreinteTexte(retouche));

    // Une relecture par empreinte au plus : rejouer ne paie plus rien.
    const encore = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    expect(encore.resultat.converged).toBe(true);
    expect(appels(encore.deps, TOUS_LES_JUGES)).toBe(0);
  }, 240_000);

  it("scénario A, la relecture refuse : arbitrage des refus de CE texte, avec leur bouton, sans second paiement", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    const retouche = `${await texteEnBase(client, runId)}${RETOUCHE}`;
    await ecrire(client, await livreDuRun(client, runId), retouche);
    const refuse: Scenario = {
      note: (cle) => (cle === "V-voix" ? 4 : 9),
    };
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refuse);
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.failedJudges).toEqual(["V-voix"]);
    expect(await arbitrables(client, runId)).toEqual(["V-voix"]);
    expect(appels(reprise.deps, PASSES)).toBe(0);

    const encore = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refuse);
    expect(encore.resultat.failedJudges).toEqual(["V-voix"]);
    expect(appels(encore.deps, TOUS_LES_JUGES)).toBe(0);

    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["V-voix"],
      accept: true,
    });
    const fin = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refuse);
    expect(fin.resultat.converged).toBe(true);
    expect(fin.resultat.arbitrated).toBe(true);
    expect(appels(fin.deps, TOUS_LES_JUGES)).toBe(0);
  }, 240_000);

  it("scénario B : L12 et H acceptent en boucle 3, quota sur X, retouche, reprise : relecture complète du nouveau texte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const jeu: Scenario = {
      ...CONVERGE_EN_3,
      quotaSi: (cle, compiled) => cle === "X-exactitude" && compiled.includes("marque charlie"),
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    const retouche = `${await texteEnBase(client, runId)}${RETOUCHE}`;
    await ecrire(client, await livreDuRun(client, runId), retouche);

    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.loops).toBe(4);
    expect(appels(reprise.deps, JUGES_CHAPITRE_CLARTE)).toBe(5);
    expect(appels(reprise.deps, PASSES)).toBe(0);
  }, 240_000);

  it("retouche avec un refus en cours : l'ancien refus ne décide pas, le texte retouché est relu et converge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE);
    expect(premier.resultat.failedJudges).toEqual(["H-harmonie"]);
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA}${RETOUCHE}`);
    // Will a retouché pour répondre à H : H est content du nouveau texte.
    const content: Scenario = {
      note: (cle, compiled) => (cle === "H-harmonie" && !compiled.includes("de Will") ? 5 : 9),
    };
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, content);
    expect(reprise.resultat.converged).toBe(true);
    expect(reprise.resultat.arbitrated).toBe(false);
    expect(reprise.resultat.loops).toBe(4);
    expect(appels(reprise.deps, PASSES)).toBe(0);
  }, 240_000);

  it("coupure pendant la relecture : la reprise n'appelle que les juges manquants", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    await ecrire(
      client,
      await livreDuRun(client, runId),
      `${await texteEnBase(client, runId)}${RETOUCHE}`,
    );
    const jeu: Scenario = {
      ...CONVERGE_EN_3,
      quotaSi: (cle, compiled) => cle === "X-exactitude" && compiled.includes("de Will"),
    };
    await expect(jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu)).rejects.toThrow(/quota/i);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(reprise.resultat.converged).toBe(true);
    // Rendus avant la coupure : L12 et H. Manquants : X, V, le lecteur.
    expect(appels(reprise.deps, ["X-exactitude", "V-voix", "L-lecteur"])).toBe(3);
    expect(appels(reprise.deps, ["L12-clarte", "H-harmonie"])).toBe(0);
    const rendus = await verdictsDeLaCible(client, runId);
    const relecture = rendus.filter((v) => v.loop === 4).map((v) => v.judgeKey);
    expect([...relecture].sort()).toEqual([...JUGES_CHAPITRE_CLARTE].sort());
  }, 240_000);

  it("TÉMOIN ancienne chaîne : un texte retouché après trois boucles garde sa décision d'avant", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const refus = (cle: string, compiled: string): number =>
      cle === "J4-coherence" ? 5 : NOTE_PAR_DEFAUT(cle, compiled);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, { note: refus });
    expect(premier.resultat.converged).toBe(false);
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA}${RETOUCHE}`);
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, { note: refus });
    expect(reprise.resultat.converged).toBe(false);
    expect(reprise.resultat.failedJudges).toEqual(premier.resultat.failedJudges);
    expect(appels(reprise.deps, JUGES_CHAPITRE_ANCIENS)).toBe(0);
  }, 240_000);
});

describe("3e passage, D4 : le message d'arbitrage nomme les juges du texte gardé", () => {
  it("version restaurée : seuls les juges à accepter sur CE texte sont nommés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    // H refuse alpha et bravo ; sur charlie H passe mais V refuse : la boucle 3 nomme V, la
    // meilleure version (alpha) est restaurée, et c'est H qu'il faut accepter.
    const jeu: Scenario = {
      note: (cle, compiled) => {
        if (cle === "H-harmonie") return compiled.includes("marque charlie") ? 9 : 5;
        if (cle === "V-voix") return compiled.includes("marque charlie") ? 3 : 9;
        return 9;
      },
    };
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    expect(premier.resultat.converged).toBe(false);
    expect(await arbitrables(client, runId)).toEqual(["H-harmonie"]);
    expect(premier.resultat.failedJudges).toEqual(["H-harmonie"]);
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.pausedReason).toContain("H-harmonie");
    expect(run.pausedReason).not.toContain("V-voix");
  }, 240_000);
});

describe("4e passage, B1 : une boucle jouée laisse sa trace, même quand ses verdicts sont resservis", () => {
  const PASSES_W = ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"];
  const refusLH: Scenario = {
    abstention: true,
    note: (cle, compiled) =>
      cle === "L12-clarte" || cle === "H-harmonie"
        ? 5
        : cle === "L-lecteur"
          ? 9
          : NOTE_PAR_DEFAUT(cle, compiled),
  };

  it("L12 et H refusent, W1 et W3 s'abstiennent : arbitrage, trois reprises, OUI sur un seul juge : 0 appel, texte inchangé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refusLH);
    expect(premier.resultat.converged).toBe(false);
    expect([...premier.resultat.failedJudges].sort()).toEqual(["H-harmonie", "L12-clarte"]);
    // 5e passage, point 6 : les passes s'abstiennent, le texte est identique, donc UNE boucle
    // (avant, trois boucles payées pour rien). La boucle jouée a laissé une ligne par juge.
    expect(premier.resultat.loops).toBe(1);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    const lignes = await client.verdict.findMany({ where: { runId, targetId: TARGET } });
    expect(Math.max(...lignes.map((v) => v.loop))).toBe(1);
    expect(lignes.filter((v) => v.loop === 1)).toHaveLength(JUGES_CHAPITRE_CLARTE.length);

    for (let i = 0; i < 3; i += 1) {
      const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refusLH);
      expect(reprise.resultat.converged).toBe(false);
      expect(appels(reprise.deps, [...TOUS_LES_JUGES, ...PASSES_W])).toBe(0);
      expect(await texteEnBase(client, runId)).toBe(ALPHA);
    }
    await arbitrateVerdicts(client, {
      runId,
      targetId: TARGET,
      judgeKeys: ["L12-clarte"],
      accept: true,
    });
    const fin = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refusLH);
    expect(fin.resultat.converged).toBe(false);
    expect(fin.resultat.failedJudges).toEqual(["H-harmonie"]);
    expect(appels(fin.deps, [...TOUS_LES_JUGES, ...PASSES_W])).toBe(0);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    expect(await arbitrables(client, runId)).toEqual(["H-harmonie"]);
  }, 240_000);
});

describe("4e passage, m2 : retour exact à un ancien texte, aucune passe rejouée", () => {
  it("version restaurée, journal des passes perdu : la reprise ne rejoue pas les passes de la boucle 1", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const jeu: Scenario = {
      note: (cle, compiled) => {
        if (cle === "H-harmonie") return compiled.includes("marque charlie") ? 9 : 5;
        if (cle === "V-voix") return compiled.includes("marque charlie") ? 3 : 9;
        return 9;
      },
    };
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    // Le texte du chapitre est revenu à alpha (boucle 1) alors que le compteur est à la boucle 3 :
    // les passes de la boucle 1 ne sont pas à rejouer, quoi que dise le journal.
    await client.llmCall.deleteMany({ where: { runId, stepKey: { startsWith: "W" } } });
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, jeu);
    expect(
      appels(reprise.deps, ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"]),
    ).toBe(0);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    expect(reprise.resultat.converged).toBe(false);
  }, 240_000);
});

describe("4e passage, m1 : la relecture par empreinte est propre à clarte-1", () => {
  it("TÉMOIN ancienne chaîne : un verdict de re-jugement en boucle 4 et un texte retouché ne font payer aucun juge", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, { note: NOTE_PAR_DEFAUT });
    expect(premier.resultat.converged).toBe(true);
    // Le re-jugement sur diff écrit une ligne en boucle MAX + 1 pour un seul juge.
    const un = await client.verdict.findFirstOrThrow({ where: { runId, targetId: TARGET } });
    await client.verdict.create({
      data: {
        runId,
        judgeKey: un.judgeKey,
        language: un.language,
        targetType: un.targetType,
        targetId: TARGET,
        loop: 4,
        score: un.score,
        charges: un.charges as never,
        passed: true,
        textHash: un.textHash,
      },
    });
    await ecrire(client, await livreDuRun(client, runId), `${ALPHA}${" Une phrase de Will."}`);
    // Les `deps` sont créées HORS du `try` : le compte des appels se lit sur elles, que la reprise
    // lève ou non. Le témoin doit lever exactement « Boucle de Tribunal épuisée » (ancienne chaîne :
    // la boucle 4 existe déjà), sans payer un seul juge et sans toucher au run.
    const avant = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    const deps = executeur(JUGES_CHAPITRE_ANCIENS, { note: NOTE_PAR_DEFAUT });
    const { ctx: contexte } = await buildContext(deps, runId, ETAPE);
    let erreur: unknown;
    try {
      await runChapterTribunal(deps, runId, contexte, 1);
    } catch (e) {
      erreur = e;
    }
    expect(erreur).toBeInstanceOf(BookForgeError);
    expect((erreur as BookForgeError).code).toBe("ILLEGAL_TRANSITION");
    expect((erreur as BookForgeError).message).toContain("Boucle de Tribunal épuisée");
    expect(appels(deps, TOUS_LES_JUGES)).toBe(0);
    const apres = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(apres.pausedReason).toBe(avant.pausedReason);
    expect(apres.status).toBe(avant.status);
  }, 240_000);
});

describe("4e passage, m5 : le message d'arbitrage dit le vrai nombre de boucles", () => {
  it("relecture du texte retouché refusée : « après 3 boucles et une relecture », jamais « 4 boucles »", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    await ecrire(
      client,
      await livreDuRun(client, runId),
      `${await texteEnBase(client, runId)}${RETOUCHE}`,
    );
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, {
      note: (cle) => (cle === "V-voix" ? 4 : 9),
    });
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.pausedReason).toContain("après 3 boucles et une relecture du texte retouché");
    expect(run.pausedReason).not.toContain("4 boucles");
  }, 240_000);

  it("relecture COMPLÈTE refusée, puis reprise simple : le message garde « et une relecture du texte retouché »", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, CONVERGE_EN_3);
    await ecrire(
      client,
      await livreDuRun(client, runId),
      `${await texteEnBase(client, runId)}${RETOUCHE}`,
    );
    // Tous les juges bloquants refusent le texte retouché : la relecture est complète.
    const refuse: Scenario = { note: (cle) => (cle === "L-lecteur" ? 9 : 4) };
    await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refuse);
    const premier = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(premier.pausedReason).toContain("après 3 boucles et une relecture du texte retouché");
    // Reprise simple, rien n'a changé : aucun appel, et le message ne perd pas la relecture.
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refuse);
    expect(appels(reprise.deps, TOUS_LES_JUGES)).toBe(0);
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.pausedReason).toContain("après 3 boucles et une relecture du texte retouché");
    expect(run.pausedReason).not.toContain("4 boucles");
  }, 240_000);
});

describe("5e passage, point 6 : une boucle sans aucun changement ne se rejoue pas", () => {
  const PASSES_W = ["W1-chirurgien-du-fond", "W2-styliste", "W3-simplificateur-radical"];
  const refus: Scenario = {
    abstention: true,
    note: (cle) => (cle === "L12-clarte" || cle === "H-harmonie" ? 5 : 9),
  };

  it("toutes les passes s'abstiennent : UNE boucle payée, puis arbitrage tout de suite", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    const premier = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refus);
    expect(premier.resultat.converged).toBe(false);
    expect(premier.resultat.loops).toBe(1);
    expect([...premier.resultat.failedJudges].sort()).toEqual(["H-harmonie", "L12-clarte"]);
    // Une seule salve de juges (un appel chacun) et une seule passe de chaque, jamais rejouée.
    expect(appels(premier.deps, JUGES_CHAPITRE_CLARTE)).toBe(JUGES_CHAPITRE_CLARTE.length);
    expect(premier.deps.gateway.transport.callCount("W1-chirurgien-du-fond")).toBeLessThanOrEqual(
      1,
    );
    expect(
      premier.deps.gateway.transport.callCount("W3-simplificateur-radical"),
    ).toBeLessThanOrEqual(1);
    expect(await texteEnBase(client, runId)).toBe(ALPHA);
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_user");
    expect(run.pausedReason).toContain("Arbitrage humain requis");
    // Reprise simple : rien n'est repayé.
    const reprise = await jouer(client, runId, JUGES_CHAPITRE_CLARTE, refus);
    expect(reprise.resultat.converged).toBe(false);
    expect(appels(reprise.deps, [...TOUS_LES_JUGES, ...PASSES_W])).toBe(0);
  }, 240_000);

  it("TÉMOIN ancienne chaîne : les trois boucles se jouent comme avant", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, false, ALPHA);
    const jeu: Scenario = { abstention: true, note: () => 5 };
    const premier = await jouer(client, runId, JUGES_CHAPITRE_ANCIENS, jeu);
    expect(premier.resultat.converged).toBe(false);
    expect(premier.resultat.loops).toBe(3);
  }, 240_000);
});
