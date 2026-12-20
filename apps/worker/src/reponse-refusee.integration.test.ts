/**
 * UNE RÉPONSE REFUSÉE N'EST JAMAIS RELUE COMME « DÉJÀ PAYÉE » (2.4-b, audit argent PR 38).
 *
 * L'argent est dans ce fichier : une réponse que `controlerStructure` ou la persistance a
 * REFUSÉE restait journalisée `ok`. « Reprendre » efface l'erreur, la demande redevient
 * identique, et la réponse refusée était relue — le livre restait coincé sans aucun appel.
 *
 * Aucune valeur écrite à la main : le refus vient d'un E3 réellement trop court, passé par
 * `executeStep`/`driveRun`, la reprise par les commandes `resume-run` et `retry-step`
 * (`executerCommande`), la coupure par `recoverRun`.
 *
 * Sans base joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ (docs/16 §1) ;
 * la porte `gate.yml` exige qu'il ne le soit pas.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, type RunPlanStep } from "@bookforge/shared";
import {
  createMockGateway,
  createPrismaJournal,
  type LlmGateway,
  type LlmRequest,
  type LlmResult,
} from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { executerCommande } from "./commands";
import { driveRun } from "./drive";
import { executeStep, type ExecutorDeps } from "./execute";
import { launchRun, markRun, recoverRun } from "./run";

const log = createLogger({ name: "reponse-refusee-integration", level: "error" });
const CHAPITRE_1 = "E3:chapitre:1";
const PROMPT_E3 = "E3-redacteur-chapitre";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
let compteur = 0;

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
    personaId = (await prisma.authorPersona.findFirstOrThrow({ select: { id: true } })).id;
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" }, select: { id: true } }))
      .id;
  } catch (erreur) {
    socleErreur = `socle de test indisponible : ${errorMessage(erreur)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

async function nouveauLivre(client: PrismaClient): Promise<string> {
  compteur += 1;
  const book = await client.book.create({
    data: {
      title: `Livre de la réponse refusée n°${compteur}`,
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
    select: { id: true },
  });
  return book.id;
}

/** Un chapitre que `controlerStructure` refuse : très loin de la longueur visée. */
const CHAPITRE_TROP_COURT = {
  content: "Un chapitre bien trop court pour tenir le contrat de longueur du livre.",
  wordCount: 14,
  figKeys: [],
  glossaryTerms: [],
  factsUsed: [],
};

interface Banc {
  gateway: LlmGateway;
  /** Appels reçus par la passerelle pour l'étape E3 du chapitre 1. */
  appelsE3: () => number;
  /** Appels reçus au total. */
  appels: () => number;
  /** Fait répondre « plafond atteint » (pause de quota) au prochain appel E3. */
  pauseAuProchainE3: () => void;
}

/**
 * La passerelle simulée, qui journalise comme la vraie. E3 rend un chapitre trop court ; les
 * étapes d'amont rendent leurs fixtures. `courtJusquA` : nombre de réponses E3 courtes avant de
 * rendre la vraie fixture (infini par défaut).
 */
function banc(client: PrismaClient, options: { courtJusquA?: number } = {}): Banc {
  const fixtureCourte = () => CHAPITRE_TROP_COURT;
  const fixtures: Record<string, () => unknown> = {};
  for (const n of [1, 2, 3]) fixtures[`${PROMPT_E3}@E3-chapitre-${n}`] = fixtureCourte;
  const interne = createMockGateway({
    journal: createPrismaJournal(client, () => {}),
    fixtures,
    sleep: async () => {},
  });
  const normal = createMockGateway({
    journal: createPrismaJournal(client, () => {}),
    sleep: async () => {},
  });
  let appels = 0;
  let appelsE3 = 0;
  let pause = false;
  const gateway: LlmGateway = {
    async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
      appels += 1;
      const estE3 = request.meta.stepKey === CHAPITRE_1;
      if (estE3) appelsE3 += 1;
      if (estE3 && pause) {
        pause = false;
        return {
          ok: false,
          failure: {
            kind: "quota_exhausted",
            message: "Plafond de dépense atteint.",
            motif: "plafond",
          },
        } as LlmResult<T>;
      }
      const court = options.courtJusquA === undefined || appelsE3 <= options.courtJusquA;
      return (estE3 && court ? interne : normal).run<T>(request);
    },
  };
  return {
    gateway,
    appelsE3: () => appelsE3,
    appels: () => appels,
    pauseAuProchainE3: () => {
      pause = true;
    },
  };
}

function executeur(client: PrismaClient, gateway: LlmGateway): ExecutorDeps {
  return {
    prisma: client,
    gateway,
    templates: new Map(loadTemplates().map((t) => [t.key, t])),
    log,
    reutiliserReponses: true,
  };
}

async function etape(client: PrismaClient, runId: string, cle: string): Promise<RunPlanStep> {
  const run = await client.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { plan: true },
  });
  const trouvee = (run.plan as { steps: RunPlanStep[] }).steps.find((s) => s.key === cle);
  if (trouvee === undefined) throw new Error(`étape ${cle} absente du plan`);
  return trouvee;
}

const etatDe = (client: PrismaClient, runId: string, cle: string) =>
  client.stepState.findUniqueOrThrow({ where: { runId_stepKey: { runId, stepKey: cle } } });

/** Fait tourner le run jusqu'à ce que E3:chapitre:1 soit refusé trois fois (étape `failed`). */
async function jusquaTroisRefus(client: PrismaClient, b: Banc, runId: string): Promise<void> {
  const sortie = await driveRun(executeur(client, b.gateway), runId);
  expect(sortie.status).toBe("failed");
  expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("failed");
  expect(b.appelsE3()).toBe(3);
}

/**
 * Fait exécuter UNE SEULE tentative de E3:chapitre:1 par le moteur : la boucle s'arrête avant la
 * suivante. Sans cela, une réponse relue (aucun appel) suivie d'un nouveau refus se confondrait,
 * dans le compte d'appels, avec une passerelle réellement rappelée.
 */
async function uneTentativeE3(client: PrismaClient, b: Banc, runId: string): Promise<number> {
  let departs = 0;
  const avant = b.appelsE3();
  await driveRun(executeur(client, b.gateway), runId, {
    stopBefore: (pas) => {
      if (pas.key !== CHAPITRE_1) return false;
      departs += 1;
      return departs > 1;
    },
  });
  return b.appelsE3() - avant;
}

async function commande(
  client: PrismaClient,
  payload: Record<string, unknown>,
  relances: string[] = [],
) {
  return executerCommande(
    { prisma: client, log, relancer: async (id) => void relances.push(id) },
    { id: `cmd-${payload["command"] as string}`, command: payload["command"] as string, payload },
  );
}

describe("une réponse refusée par la structure n'est pas relue", () => {
  it("trois refus, puis `resume-run` : la passerelle est rappelée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const b = banc(client);
    await jusquaTroisRefus(client, b, runId);
    // Les trois réponses sont PAYÉES (donc comptées) mais plus aucune n'est `ok`.
    expect(
      await client.llmCall.count({ where: { runId, stepKey: CHAPITRE_1, outcome: "ok" } }),
    ).toBe(0);
    expect(await client.llmCall.count({ where: { runId, stepKey: CHAPITRE_1 } })).toBe(3);

    const relances: string[] = [];
    const sortie = await commande(client, { command: "resume-run", runId }, relances);
    expect(sortie.status).toBe("done");
    expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("pending");

    // La reprise rend la demande IDENTIQUE à la toute première : sans marquage, les trois
    // réponses refusées seraient relues et le livre resterait coincé sans aucun appel.
    expect(await uneTentativeE3(client, b, runId)).toBe(1);
  });

  it("trois refus, puis `retry-step` : la passerelle est rappelée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const b = banc(client);
    await jusquaTroisRefus(client, b, runId);
    // `retry-step` ne relance qu'un run en cours : on le remet `running` par la commande.
    await markRun(client, runId, "running");
    const sortie = await commande(client, { command: "retry-step", runId, stepKey: CHAPITRE_1 });
    expect(sortie.status).toBe("done");

    expect(await uneTentativeE3(client, b, runId)).toBe(1);
  });

  it("refus, pause plafond, reprise : la première réponse refusée n'est pas relue", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const b = banc(client);
    // Remonte jusqu'à E3:chapitre:1 : un seul refus, puis arrêt avant la deuxième tentative.
    let tentatives = 0;
    await driveRun(executeur(client, b.gateway), runId, {
      stopBefore: (pas) => {
        if (pas.key !== CHAPITRE_1) return false;
        tentatives += 1;
        return tentatives > 1;
      },
    });
    expect(b.appelsE3()).toBe(1);
    expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("pending");

    // Deuxième tentative : le plafond de dépense met le run en pause. La pause EFFACE l'erreur
    // (`error: null`), donc la demande redevient identique à celle de la première réponse.
    b.pauseAuProchainE3();
    const pause = await driveRun(executeur(client, b.gateway), runId);
    expect(pause.status).toBe("paused_quota");
    expect((await etatDe(client, runId, CHAPITRE_1)).error).toBeNull();
    expect(b.appelsE3()).toBe(2);

    await commande(client, { command: "resume-run", runId });
    // La première réponse (refusée) n'a pas été relue : la passerelle est rappelée.
    expect(await uneTentativeE3(client, b, runId)).toBe(1);
  });
});

describe("une réponse refusée à la persistance n'est pas relue non plus", () => {
  it("la persistance échoue (`failStep`), `resume-run` rappelle la passerelle", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    // Un chapitre VALIDE (la vraie fixture) que la base refuse de ranger : un déclencheur
    // Postgres rejette l'écriture de la version — une vraie panne de persistance.
    const b = banc(client, { courtJusquA: 0 });
    await client.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION refus_test() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'disque plein (test)'; END; $$ LANGUAGE plpgsql`,
    );
    await client.$executeRawUnsafe(
      `CREATE TRIGGER refus_test BEFORE INSERT ON "ChapterVersion" FOR EACH ROW EXECUTE FUNCTION refus_test()`,
    );
    try {
      const sortie = await driveRun(executeur(client, b.gateway), runId);
      expect(sortie.status).toBe("failed");
      // Un seul appel payé : le message d'échec (texte de Prisma, en anglais) fait refuser les
      // tentatives suivantes AVANT tout appel (contrôle de langue des prompts).
      expect(b.appelsE3()).toBe(1);
    } finally {
      await client.$executeRawUnsafe(`DROP TRIGGER IF EXISTS refus_test ON "ChapterVersion"`);
    }
    expect(
      await client.llmCall.count({ where: { runId, stepKey: CHAPITRE_1, outcome: "ok" } }),
    ).toBe(0);

    await commande(client, { command: "resume-run", runId });
    expect(await uneTentativeE3(client, b, runId)).toBe(1);
  });
});

describe("`retry-step` sur une étape terminée", () => {
  it("rend une réponse NEUVE : l'ancienne n'est pas relue", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const b = banc(client, { courtJusquA: 0 });
    await driveRun(executeur(client, b.gateway), runId, {
      stopBefore: (pas) => pas.key === "E3:chapitre:2",
    });
    expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("done");
    expect(b.appelsE3()).toBe(1);

    const sortie = await commande(client, { command: "retry-step", runId, stepKey: CHAPITRE_1 });
    expect(sortie.status).toBe("done");
    await driveRun(executeur(client, b.gateway), runId, {
      stopBefore: (pas) => pas.key === "E3:chapitre:2",
    });
    expect(b.appelsE3()).toBe(2);
  });
});

describe("la coupure reste couverte : une réponse valide payée n'est pas repayée", () => {
  it("coupure réelle (`recoverRun`) : la réponse acceptée est relue, un seul appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const b = banc(client, { courtJusquA: 0 });
    await driveRun(executeur(client, b.gateway), runId, {
      stopBefore: (pas) => pas.key === CHAPITRE_1,
    });
    const pas = await etape(client, runId, CHAPITRE_1);
    // Le programme meurt entre la réponse et l'enregistrement : l'étape reste `running`.
    const mort: LlmGateway = {
      async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
        await b.gateway.run<T>(request);
        throw new Error("programme tué");
      },
    };
    await expect(executeStep(executeur(client, mort), runId, pas)).rejects.toThrow(/tué/);
    expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("running");
    // La vraie reprise : le bail est expiré, `recoverRun` remet l'étape en attente.
    const reprises = await recoverRun(client, runId, { now: new Date(Date.now() + 3 * 3_600_000) });
    expect(reprises).toContain(CHAPITRE_1);

    const avant = b.appelsE3();
    await executeStep(executeur(client, b.gateway), runId, pas);
    expect(b.appelsE3()).toBe(avant);
    expect((await etatDe(client, runId, CHAPITRE_1)).status).toBe("done");
  });
});
