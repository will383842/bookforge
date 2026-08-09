/**
 * RELECTURE ADVERSARIALE FINALE — LE QUOTA AU PIRE MOMENT (docs/17 §5, audit du PRODUIT).
 *
 * Le contrat de docs/05 §3 et docs/06 §5 tient en une phrase : une fenêtre Claude fermée
 * MET LE RUN EN PAUSE et le fait repartir ; elle ne brûle jamais une tentative d'étape et
 * ne condamne jamais une branche. Le lot 6 l'a vérifié sur la salve de juges et sur le banc
 * d'essai. Ce fichier attaque les deux endroits que personne n'a visés : la passe de
 * RÉÉCRITURE (W1/W2/W3), et le compteur qui décide de la durée de la pause.
 *
 * Sans PostgreSQL joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ
 * (docs/16 §1) — un test ignoré ne prouve rien et ne prétend rien.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, isBookForgeError, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockScenario } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun, markRun, mettreEnPauseSiEnCours } from "./run";
import { buildContext, upsertPiece, type ExecutorDeps } from "./execute";
import { runChapterTribunal } from "./tribunal";
import { compterLesPauses, QUOTA_BACKOFF_MINUTES, rearmerLesPausesQuota } from "./dispatch";
import type { QueueName } from "./queues";
import type { StepJobData } from "./main";
import type { Queue } from "bullmq";

/** Des files qui acceptent tout : ce fichier teste le quota, pas BullMQ. */
function filesFactices(): ReadonlyMap<QueueName, Queue<StepJobData>> {
  const faux = {
    add: async () => ({}),
    addBulk: async () => [],
    // La purge des cadavres interroge l'existant avant d'enfiler ; « aucun job » suffit
    // ici — le transport réel a son propre fichier (`transport.integration.test.ts`).
    getJob: async () => null,
  } as unknown as Queue<StepJobData>;
  return new Map<QueueName, Queue<StepJobData>>([
    ["llm", faux],
    ["render", faux],
    ["fabrication", faux],
    ["commands", faux],
  ]);
}

const log = createLogger({ name: "quota-final-casseur", level: "error" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;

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
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/**
 * Un chapitre volontairement ILLISIBLE : phrases de plus de trente mots, ratio de phrases
 * longues à 100 %. `runChapterTribunal` déclenche alors W3 « hors boucle » (docs/08 §1 bis)
 * AVANT même de charger les juges — c'est le chemin le plus court vers `appliquerPasse`.
 */
const CHAPITRE_ILLISIBLE =
  "Lorsque l'on considère l'ensemble des dispositifs de sauvegarde disponibles aujourd'hui " +
  "pour un particulier soucieux de conserver durablement ses documents personnels, il " +
  "apparaît que la multiplication des supports constitue une réponse partielle mais " +
  "néanmoins raisonnable à la question posée. " +
  "Il convient dès lors de rappeler que la redondance géographique des copies, laquelle " +
  "suppose un second exemplaire hébergé dans un lieu distinct du domicile principal, " +
  "demeure la condition sans laquelle aucune stratégie de conservation ne saurait être " +
  "tenue pour sérieuse. " +
  "On observera enfin que la périodicité des vérifications, trop souvent négligée par les " +
  "utilisateurs qui se contentent d'installer un dispositif automatique, conditionne " +
  "entièrement la valeur probante de l'ensemble du dispositif ainsi constitué.";

const ETAPE_TRIBUNAL: RunPlanStep = {
  key: "TRIBUNAL:chapitre:1",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  chapterIndex: 1,
};

function executeur(
  client: PrismaClient,
  scenarios: Record<string, MockScenario>,
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  return {
    prisma: client,
    gateway: createMockGateway({
      fixtures: {},
      scenarios,
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

async function decor(client: PrismaClient, titre: string): Promise<string> {
  const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });
  const book = await client.book.create({
    data: {
      title: titre,
      personaId: personaId ?? "",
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
  });
  // Le plan va jusqu'au Tribunal du chapitre 1 et non jusqu'à S1 : avec la seule étape S1
  // marquée `done`, le run se CONCLUT au premier `dispatchRun`, et un run conclu ne peut
  // plus être mis en pause — le scénario de quota s'évanouissait avant d'avoir commencé.
  const { runId } = await launchRun(client, {
    bookId: book.id,
    until: ["TRIBUNAL:chapitre:1"],
  });
  // Les sorties amont dont le gabarit W3 a besoin (`identityCard` ⇐ S1, `styleGuide` ⇐ E1,
  // `analogies` ⇐ R5). Elles sont posées directement : le sujet du test est la passe de
  // réécriture, pas la production de ces trois étapes.
  for (const [stepKey, output] of [
    ["S1", { identity: "Guide pratique de la sauvegarde personnelle." }],
    ["E1", { styleGuide: "Phrases courtes, verbes d'action, aucun jargon." }],
    [
      "R5",
      {
        analogies: [
          { id: "a1", concept: "redondance", analogy: "les deux clés du même appartement" },
        ],
      },
    ],
  ] as const) {
    // `upsert` : `launchRun` a déjà créé la ligne des étapes présentes au plan.
    await client.stepState.upsert({
      where: { runId_stepKey: { runId, stepKey } },
      update: { status: "done", output: output as never },
      create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
    });
  }
  await upsertPiece(
    { prisma: client },
    {
      bookId: book.id,
      locale: "fr",
      position: 2,
      kind: "chapitre",
      title: "Chapitre 1 — La redondance géographique",
      content: CHAPITRE_ILLISIBLE,
      producedBy: "E3-redacteur-chapitre",
      summary: "Trois phrases interminables.",
    },
  );
  return runId;
}

/* ========================= le quota pendant une PASSE DE RÉÉCRITURE (W1/W2/W3) */

describe("quota pendant une passe de réécriture — le seul appel LLM qui ne le reconnaît pas", () => {
  it("DÉFAUT : un quota sur W3 devient LLM_OUTPUT_INVALID, pas LLM_QUOTA_REACHED", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, "Quota pendant W3");
    // W3 est déclenché « hors boucle » par la lisibilité (tribunal.ts:301) : c'est le
    // premier appel LLM de l'étape, et il tombe sur une fenêtre fermée.
    const deps = executeur(client, { "W3-simplificateur-radical": { quotaOnce: true } });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    let erreur: unknown;
    try {
      await runChapterTribunal(deps, runId, runCtx, 1);
    } catch (error) {
      erreur = error;
    }

    // Preuve qu'on a bien atteint `appliquerPasse` et non un autre chemin d'erreur.
    expect(errorMessage(erreur)).toMatch(/passe W3/);
    expect(isBookForgeError(erreur)).toBe(true);
    // CE QUE LE PRODUIT DOIT FAIRE : `appliquerPasse` (tribunal.ts:598-604) enveloppe TOUT
    // échec de passerelle dans `LLM_OUTPUT_INVALID`, y compris `quota_exhausted`.
    // `executeStep` (execute.ts:434-456) ne reconnaît que `LLM_QUOTA_REACHED` : le reste
    // remonte brut. Conséquence en production — l'étape reste `running` en base, la
    // tentative est CONSOMMÉE, le run n'est PAS mis en `paused_quota`, et trois fenêtres
    // fermées d'affilée condamnent le chapitre (STEP_FAILURE_THRESHOLD = 3) pour une
    // ressource qui revenait toute seule. C'est exactement ce que le lot 6 a corrigé pour
    // le banc d'essai (bench.ts:87-106) et pour les visuels (visuals.ts:494) — et jamais
    // pour les passes de réécriture, qui sont pourtant appelées jusqu'à 3 fois par
    // chapitre et par boucle.
    expect(isBookForgeError(erreur) ? erreur.code : "").toBe("LLM_QUOTA_REACHED");
  }, 120_000);
});

/* ============================= le compteur qui décide de la durée de la pause */

describe("la progression 15/30/60 minutes de docs/06 §5", () => {
  it("DÉFAUT : aucune pause de quota n'est jamais COMPTÉE — l'attente reste à 15 min pour toujours", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, "Compteur de pauses");

    // Le cycle réel du produit, deux fois, et par les VRAIS chemins : le worker met le run
    // en pause, puis le BATTEMENT le réveille — c'est lui qui compte l'attente subie, et
    // c'est ce comptage qui n'existait pas. Passer par `markRun` des deux côtés ne
    // prouverait que la transition.
    for (let cycle = 0; cycle < 2; cycle += 1) {
      await markRun(client, runId, "paused_quota", "usage limit reached");
      // L'attente est écoulée : `updatedAt` est reculé de deux heures, plus que la plus
      // longue attente de la progression.
      await client.$executeRawUnsafe(
        'UPDATE "PipelineRun" SET "updatedAt" = $1 WHERE "id" = $2',
        new Date(Date.now() - 2 * 60 * 60_000),
        runId,
      );
      await rearmerLesPausesQuota(executeur(client, {}), filesFactices(), new Date());
    }

    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    // `rearmerLesPausesQuota` (dispatch.ts:185-187) choisit l'attente avec
    // `QUOTA_BACKOFF_MINUTES[compterLesPauses(costTokens)]`. Personne n'écrit jamais
    // `costTokens.totals.quotaPauses` : un `grep` sur tout le code de PRODUCTION ne trouve
    // que des lectures (dispatch.ts, drive.ts). Le compteur vaut donc 0 à vie, la
    // progression 15 → 30 → 60 de docs/06 §5 ne se produit JAMAIS, et un run repart
    // toutes les 15 minutes contre une fenêtre Max fermée pour cinq heures : vingt
    // réveils, vingt appels refusés, vingt lignes de journal.
    expect(compterLesPauses(run.costTokens)).toBe(2);
    expect(QUOTA_BACKOFF_MINUTES[compterLesPauses(run.costTokens)]).toBe(60);
  }, 120_000);

  it("DÉFAUT : deux étapes qui tombent sur le quota en même temps font PLANTER le worker", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, "Double pause simultanée");

    // La file `render` tourne à concurrence 4 (queues.ts) et ses exécuteurs de visuels
    // lèvent `LLM_QUOTA_REACHED` (visuals.ts:494, 549, 600). Deux jobs de rendu qui
    // tombent sur la même fenêtre fermée appellent tous deux `markRun(paused_quota)`
    // (main.ts:215, sans garde de statut, contrairement à drive.ts:209-215). La seconde
    // transition est `paused_quota → paused_quota`, INTERDITE par la machine à états
    // (transitions.ts:69) : `transitionRun` lève, l'exception sort du handler BullMQ, le
    // job est marqué en échec alors que le run est correctement en pause.
    // La correction ne consiste PAS à rendre `markRun` tolérant : l'interdiction de
    // `paused_quota → paused_quota` est juste — elle empêche de réécrire une raison de pause
    // déjà donnée — et la machine à états est le contrat. Elle consiste à ne demander la
    // pause que si le run est encore EN COURS : une garde qui existait déjà, écrite à la
    // main dans `drive.ts`, et qui manquait dans `main.ts`. Elle est désormais nommée et
    // partagée, et c'est elle que ce test exerce.
    expect(await mettreEnPauseSiEnCours(client, runId, "paused_quota", "usage limit")).toBe(true);
    expect(await mettreEnPauseSiEnCours(client, runId, "paused_quota", "usage limit")).toBe(false);
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_quota");
    // Et la machine à états n'a PAS été assouplie au passage.
    await expect(markRun(client, runId, "paused_quota", "encore")).rejects.toThrow(/illégale/i);
  }, 120_000);
});
