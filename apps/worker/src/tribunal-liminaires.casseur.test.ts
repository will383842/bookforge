/**
 * RELECTURE ADVERSARIALE — LE TRIBUNAL DES PIÈCES LIMINAIRES (docs/17 §5, rôle « casseur »).
 *
 * `runPiecesTribunal` n'avait AUCUN test. Sa docstring promettait « mêmes juges, mêmes
 * boucles, même arbitrage que pour un chapitre » ; son code jugeait UNE fois et partait
 * directement en arbitrage, avec ce commentaire pour toute justification : « c'est rare ».
 *
 * Sur le run 7, le 2026-08-12, onze juges sur douze ont refusé les liminaires — jusqu'à 3,7
 * sur 10 — et le préambule, l'introduction et la conclusion sont partis en fabrication sans
 * qu'une seule ligne soit corrigée. Ce sont les pages les plus lues du livre.
 *
 * Ce fichier éprouve la boucle qui remplace ce renvoi : un refus déclenche une réécriture,
 * la réécriture change le texte, et le tour suivant juge la NOUVELLE version.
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
import { launchRun } from "./run";
import { buildContext, upsertPiece, type ExecutorDeps } from "./execute";
import { runPiecesTribunal } from "./tribunal";

const log = createLogger({ name: "tribunal-liminaires-casseur", level: "error" });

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

/** La phrase reprochée, et celle qui doit la remplacer. Elle vit dans l'INTRODUCTION. */
const FAUTIVE = "Ce livre va changer votre vie de fond en comble.";
const CORRIGEE = "Ce livre vous fait sauvegarder vos fichiers, et rien de plus.";

const LIMINAIRES = [
  {
    position: 0,
    kind: "preambule",
    title: "Préambule",
    content: "Vous avez déjà perdu un fichier. Ce livre part de là.",
  },
  {
    position: 1,
    kind: "introduction",
    title: "Introduction",
    content: `${FAUTIVE} Vous y apprendrez la règle des trois copies.`,
  },
] as const;

/** Verdict conforme à la grille SEEDÉE du juge, note pilotée, charge citant l'introduction. */
function verdict(judgeKey: string, score: number, citation: string): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === judgeKey && s.language === "fr");
  if (seed === undefined) throw new Error(`seed absent : ${judgeKey}`);
  return {
    criterionScores: seed.rubric.criteria.map((critere) => ({
      criterion: critere.key,
      score,
      reason: `Ancré sur la grille (${critere.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, () => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "majeur" as const,
      quote: citation,
      location: "introduction, première phrase",
      explanation: "Promesse démesurée : le livre ne tient pas cela.",
    })),
    strengths: ["Le propos est concret."],
    summary: "Verdict de fixture, note pilotée.",
  };
}

/** La sortie d'une passe W1 : une chirurgie ancrée sur la phrase fautive. */
function passeW1(): MockFixture {
  return {
    content: `${CORRIGEE} Vous y apprendrez la règle des trois copies.`,
    wordCountBefore: 18,
    wordCountAfter: 18,
    tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
    removed: [],
    unaddressed: [],
    factsUsed: [],
    changes: [
      {
        chargeQuote: FAUTIVE,
        operation: "reformule" as const,
        excerptBefore: FAUTIVE,
        excerptAfter: CORRIGEE,
        rationale: "La promesse est ramenée à ce que le livre tient réellement.",
      },
    ],
  };
}

function executeur(
  client: PrismaClient,
  fixtures: Record<string, MockFixture>,
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  return {
    prisma: client,
    gateway: createMockGateway({ fixtures, loadFromDisk: false, sleep: () => Promise.resolve() }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

const ETAPE: RunPlanStep = {
  key: "TRIBUNAL:pieces",
  dependsOn: [],
  cost: 2,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  locale: "fr",
} as RunPlanStep;

async function decor(client: PrismaClient, titre: string): Promise<{ runId: string }> {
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
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  const { runId } = await launchRun(client, { bookId: book.id, until: ["S1"] });

  // Les sorties dont les juges ont besoin pour se compiler : carte d'identité (S1), bible
  // (A3) et voix de l'auteur (E1). Sans elles, la boucle échoue sur une arête manquante et
  // le test croirait avoir éprouvé le Tribunal.
  for (const [stepKey, output] of [
    [
      "S1",
      {
        title: titre,
        promise: "Sauvegarder ses fichiers, sans y penser.",
        audience: "grand-public",
      },
    ],
    ["S2", { positioning: "Le guide qui tient en trois gestes." }],
    ["S5", { readingContract: "Le lecteur repart avec une sauvegarde qui tourne seule." }],
    ["R2", { forbidden: ["révolutionnaire", "incontournable"] }],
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

  for (const piece of LIMINAIRES) {
    await upsertPiece(
      { prisma: client },
      {
        bookId: book.id,
        locale: "fr",
        position: piece.position,
        kind: piece.kind,
        title: piece.title,
        content: piece.content,
        producedBy: "E5-intro-magistrale",
        summary: null,
      },
    );
  }
  return { runId };
}

/* ==================================================================== épreuves */

describe("les liminaires sont RÉÉCRITES entre deux jugements", () => {
  it("un refus déclenche une passe, et le tour suivant juge le texte corrigé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Liminaires — refus puis correction");

    // Tour 1 : tous les juges refusent en citant l'introduction. Tour 2 : tous acceptent.
    let tour = 0;
    const jugees = new Set<string>();
    const fixtures: Record<string, MockFixture> = {};
    for (const seed of JUDGE_SEEDS.filter((s) => s.language === "fr")) {
      fixtures[seed.key] = () => {
        // Le passage d'un tour au suivant se lit au nombre de juges déjà interrogés.
        if (jugees.has(seed.key)) {
          tour = 2;
          return verdict(seed.key, 9.2, CORRIGEE);
        }
        jugees.add(seed.key);
        return verdict(seed.key, 5.5, FAUTIVE);
      };
    }
    fixtures["W1-chirurgien-du-fond"] = passeW1;
    fixtures["W2-styliste"] = passeW1;
    fixtures["W3-simplificateur-radical"] = passeW1;

    const deps = executeur(client, fixtures);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    const resultat = await runPiecesTribunal(deps, runId, runCtx);

    expect(resultat.converged, `refus restants : ${resultat.failedJudges.join(", ")}`).toBe(true);
    expect(resultat.loops).toBe(2);
    expect(tour).toBe(2);

    // LE FAIT QUI COMPTE : l'introduction en base porte la correction. Avant la boucle, un
    // refus sur les liminaires les laissait TELLES QUELLES et partait en arbitrage.
    const intro = await client.chapter.findFirstOrThrow({
      where: { bookId: runCtx.bookId, language: "fr", position: 1 },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(intro.currentVersion?.content).toContain(CORRIGEE);
    expect(intro.currentVersion?.content).not.toContain(FAUTIVE);

    // Le préambule, qu'aucun reproche ne cite, n'a pas été touché.
    const preambule = await client.chapter.findFirstOrThrow({
      where: { bookId: runCtx.bookId, language: "fr", position: 0 },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(preambule.currentVersion?.content).toBe(LIMINAIRES[0].content);
  }, 300_000);

  it("un refus qui PERSISTE va en arbitrage, après avoir tout de même tenté les passes", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Liminaires — refus persistant");

    /**
     * Le reproche cite une phrase qui SURVIT à la correction, et chaque passe la retouche
     * autrement. Sans cela, le tour 2 citerait un passage que le tour 1 a fait disparaître —
     * et le contrôle de citation rejetterait le verdict avant que la boucle ait pu se
     * prononcer, ce qui éprouverait le contrôle de citation, pas la boucle.
     */
    const STABLE = "Vous y apprendrez la règle des trois copies.";
    let passes = 0;
    const fixtures: Record<string, MockFixture> = {};
    for (const seed of JUDGE_SEEDS.filter((s) => s.language === "fr")) {
      fixtures[seed.key] = () => verdict(seed.key, 5.5, STABLE);
    }
    // Chaque passe a SON schéma de sortie : W1 opère des `changes` motivés par une charge,
    // W2 des `changes` qui nomment un tic, W3 des `rewrittenSentences` qui nomment l'obstacle.
    const socle = (retouche: string) => ({
      content: `${FAUTIVE} ${retouche}`,
      wordCountBefore: 18,
      wordCountAfter: 20,
      tagsBefore: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
      tagsAfter: { fig: 0, encadre: 0, aretenir: 0, lexique: 0, action: 0 },
      removed: [],
      unaddressed: [],
    });
    const retoucheSuivante = (): string => {
      passes += 1;
      return `${STABLE} (retouche ${String(passes)})`;
    };
    fixtures["W1-chirurgien-du-fond"] = () => {
      const retouche = retoucheSuivante();
      return {
        ...socle(retouche),
        factsUsed: [],
        changes: [
          {
            chargeQuote: STABLE,
            operation: "reformule" as const,
            excerptBefore: STABLE,
            excerptAfter: retouche,
            rationale: "La promesse est précisée d'un cran.",
          },
        ],
      };
    };
    fixtures["W2-styliste"] = () => {
      const retouche = retoucheSuivante();
      return {
        ...socle(retouche),
        meaningDrifts: [],
        changes: [
          {
            before: STABLE,
            after: retouche,
            tic: "formule-creuse" as const,
            rationale: "La phrase annonçait sans rien montrer.",
          },
        ],
      };
    };
    fixtures["W3-simplificateur-radical"] = () => {
      const retouche = retoucheSuivante();
      return {
        ...socle(retouche),
        addedAnalogies: [],
        averageSentenceWordsAfter: 11,
        rewrittenSentences: [
          { before: STABLE, after: retouche, obstacle: "deux idées dans une phrase" },
        ],
      };
    };

    const deps = executeur(client, fixtures);
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE);
    const resultat = await runPiecesTribunal(deps, runId, runCtx);

    expect(resultat.converged).toBe(false);
    expect(resultat.failedJudges.length).toBeGreaterThan(0);
    // Les passes ont bien EU LIEU avant l'arbitrage — c'est toute la différence avec
    // l'ancien comportement, qui renvoyait à l'humain sans avoir rien tenté.
    expect(passes).toBeGreaterThan(0);
    // Et l'arbitrage est demandé : le run GÈLE en `paused_user`, il ne publie pas.
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true, pausedReason: true },
    });
    expect(run.status).toBe("paused_user");
    expect(run.pausedReason).toContain("pieces:liminaires");
  }, 300_000);
});
