/**
 * RÉUTILISER UNE RÉPONSE DÉJÀ PAYÉE, ET LES MODÈLES / PLAFOND DU LANCEMENT (2.4-b) — contre une
 * vraie base, avec la passerelle SIMULÉE (aucun appel payant) qui écrit son journal comme la
 * vraie et dont on compte les appels.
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
import { launchRun, markRun, modelesDuRunDepuisBase } from "./run";
import { launchUpdateRun } from "./editions";
import { executeStep, type ExecutorDeps } from "./execute";

const log = createLogger({ name: "reponse-reutilisee-integration", level: "error" });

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
      title: `Livre de la réponse réutilisée n°${compteur}`,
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

/** La passerelle simulée, qui journalise comme la vraie ; `tuerApres` simule la mort du programme. */
function passerelle(
  client: PrismaClient,
  options: { tuerApres?: boolean; fixtures?: Record<string, unknown> } = {},
): { gateway: LlmGateway; appels: () => number } {
  const interne = createMockGateway({
    journal: createPrismaJournal(client, () => {}),
    ...(options.fixtures === undefined ? {} : { fixtures: options.fixtures }),
  });
  let appels = 0;
  const gateway: LlmGateway = {
    async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
      appels += 1;
      const resultat = await interne.run<T>(request);
      // La réponse est PAYÉE et journalisée ; le programme meurt avant l'enregistrement de l'étape.
      if (options.tuerApres === true) throw new Error("programme tué");
      return resultat;
    },
  };
  return { gateway, appels: () => appels };
}

function executeur(
  client: PrismaClient,
  gateway: LlmGateway,
  reutiliserReponses: boolean,
): ExecutorDeps {
  return {
    prisma: client,
    gateway,
    templates: new Map(loadTemplates().map((t) => [t.key, t])),
    log,
    reutiliserReponses,
  };
}

/** Première étape à appel LLM du plan, sans amont : sert de sujet aux tests. */
async function premiereEtape(client: PrismaClient, runId: string): Promise<RunPlanStep> {
  const run = await client.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { plan: true },
  });
  const steps = (run.plan as { steps: RunPlanStep[] }).steps;
  const etape = steps.find(
    (s) => s.dependsOn.length === 0 && s.promptKey !== undefined && !s.mechanical && !s.humanGate,
  );
  if (etape === undefined) throw new Error("aucune étape racine à appel LLM");
  return etape;
}

/** Remet l'étape comme `recoverRun` après une coupure : `pending`, sans sortie. */
async function apresCoupure(client: PrismaClient, runId: string, cle: string): Promise<void> {
  await client.stepState.update({
    where: { runId_stepKey: { runId, stepKey: cle } },
    data: { status: "pending", output: null as never },
  });
}

describe("processus tué entre la réponse payée et l'enregistrement de l'étape", () => {
  it("un seul appel au total : la reprise relit la réponse du journal", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);

    const mort = passerelle(client, { tuerApres: true });
    await expect(executeStep(executeur(client, mort.gateway, true), runId, etape)).rejects.toThrow(
      /tué/,
    );
    expect(mort.appels()).toBe(1);
    // La réponse payée est bien au journal.
    expect(
      await client.llmCall.count({ where: { runId, stepKey: etape.key, outcome: "ok" } }),
    ).toBe(1);

    await apresCoupure(client, runId, etape.key);
    const vivant = passerelle(client);
    const sortie = await executeStep(executeur(client, vivant.gateway, true), runId, etape);
    expect(sortie.status).toBe("done");
    expect(vivant.appels()).toBe(0);
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: etape.key } },
    });
    expect(etat.status).toBe("done");
    expect(etat.output).not.toBeNull();
  });

  it("une clé en trop acceptée par la passerelle : coupure, reprise, aucun appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);
    // La vraie fixture de l'étape, avec une clé que son schéma ne connaît pas.
    const sain = createMockGateway({ loadFromDisk: true });
    const demande = {
      promptKey: etape.promptKey ?? "",
      compiled: "x",
      model: "sonnet" as const,
      outputSchema: { safeParse: () => ({ success: true }) } as never,
      meta: { runId, stepKey: etape.key, context: "t" },
    };
    const brut = await sain.transport.send({ request: demande as never, model: "m" });
    const fixture = { ...(JSON.parse(brut.text) as Record<string, unknown>), cleEnTrop: "bavard" };

    const mort = passerelle(client, {
      tuerApres: true,
      fixtures: { [etape.promptKey ?? ""]: fixture },
    });
    await expect(executeStep(executeur(client, mort.gateway, true), runId, etape)).rejects.toThrow(
      /tué/,
    );
    const ligne = await client.llmCall.findFirstOrThrow({ where: { runId, stepKey: etape.key } });
    expect(ligne.response).toContain("cleEnTrop");

    await apresCoupure(client, runId, etape.key);
    const vivant = passerelle(client);
    const sortie = await executeStep(executeur(client, vivant.gateway, true), runId, etape);
    expect(sortie.status).toBe("done");
    expect(vivant.appels()).toBe(0);
  });

  it("sans l'option (mode simulé, défaut), la reprise rappelle la passerelle", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);
    await expect(
      executeStep(
        executeur(client, passerelle(client, { tuerApres: true }).gateway, false),
        runId,
        etape,
      ),
    ).rejects.toThrow(/tué/);
    await apresCoupure(client, runId, etape.key);
    const vivant = passerelle(client);
    await executeStep(executeur(client, vivant.gateway, false), runId, etape);
    expect(vivant.appels()).toBe(1);
  });

  it("une demande différente d'un caractère = nouvel appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);
    await expect(
      executeStep(
        executeur(client, passerelle(client, { tuerApres: true }).gateway, true),
        runId,
        etape,
      ),
    ).rejects.toThrow(/tué/);
    // La demande archivée n'est plus celle qui serait envoyée : un caractère de plus.
    const ligne = await client.llmCall.findFirstOrThrow({ where: { runId, stepKey: etape.key } });
    await client.llmCall.update({
      where: { id: ligne.id },
      data: { request: `${ligne.request} ` },
    });
    await apresCoupure(client, runId, etape.key);
    const vivant = passerelle(client);
    await executeStep(executeur(client, vivant.gateway, true), runId, etape);
    expect(vivant.appels()).toBe(1);
  });

  it("échec de structure ou de persistance = pas de réutilisation (le rappel change la demande)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);
    await expect(
      executeStep(
        executeur(client, passerelle(client, { tuerApres: true }).gateway, true),
        runId,
        etape,
      ),
    ).rejects.toThrow(/tué/);
    // La tentative précédente a été REFUSÉE par un contrôle : l'étape repart avec son message.
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: etape.key } },
      data: { status: "pending", error: "Structure du chapitre — TROP COURT", attempt: 1 },
    });
    const vivant = passerelle(client);
    await executeStep(executeur(client, vivant.gateway, true), runId, etape);
    expect(vivant.appels()).toBe(1);
  });

  it("une étape terminée puis rejouée volontairement veut une réponse neuve", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const etape = await premiereEtape(client, runId);
    const premier = passerelle(client);
    await executeStep(executeur(client, premier.gateway, true), runId, etape);
    expect(premier.appels()).toBe(1);
    // Empreinte périmée : l'étape `done` doit repartir, et ne relit PAS son ancienne réponse.
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: etape.key } },
      data: { inputHash: "ancienne-empreinte" },
    });
    const second = passerelle(client);
    await executeStep(executeur(client, second.gateway, true), runId, etape);
    expect(second.appels()).toBe(1);
  });
});

describe("lancement : plafond et modèles du livre", () => {
  it("un run lancé porte TOUJOURS un plafond : 60 $ par défaut", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await launchRun(client, { bookId: await nouveauLivre(client) });
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.maxCostUsd?.toString()).toBe("60");
  });

  it("une valeur choisie n'est pas écrasée, et une mise à jour la reprend", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    const { runId } = await launchRun(client, { bookId, maxCostUsd: "25.50" });
    expect(
      (await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).maxCostUsd?.toString(),
    ).toBe("25.5");
    await markRun(client, runId, "completed");
    const maj = await launchUpdateRun(client, {
      bookId,
      kind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    expect(
      (
        await client.pipelineRun.findUniqueOrThrow({ where: { id: maj.runId } })
      ).maxCostUsd?.toString(),
    ).toBe("25.5");
  });

  it("un plafond nul ou illisible est refusé : aucun run n'est créé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    await expect(launchRun(client, { bookId, maxCostUsd: "0" })).rejects.toThrow(/plafond/i);
    await expect(launchRun(client, { bookId, maxCostUsd: "beaucoup" })).rejects.toThrow(/plafond/i);
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(0);
  });

  it("une mise à jour sur un livre dont l'ancien run n'avait pas de plafond en pose un", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    const { runId } = await launchRun(client, { bookId });
    await client.pipelineRun.update({ where: { id: runId }, data: { maxCostUsd: null } });
    await markRun(client, runId, "completed");
    const maj = await launchUpdateRun(client, {
      bookId,
      kind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    expect(
      (
        await client.pipelineRun.findUniqueOrThrow({ where: { id: maj.runId } })
      ).maxCostUsd?.toString(),
    ).toBe("60");
  });

  it("livre neuf = nouveaux modèles, et sa mise à jour les garde", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    const { runId } = await launchRun(client, { bookId });
    await markRun(client, runId, "completed");
    const maj = await launchUpdateRun(client, {
      bookId,
      kind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    const choix = modelesDuRunDepuisBase(client);
    expect(await choix(runId)).toBe("nouveaux");
    expect(await choix(maj.runId)).toBe("nouveaux");
  });

  it("livre déjà commencé (premier run sans marqueur) = anciens modèles, mises à jour comprises", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    const { runId } = await launchRun(client, { bookId });
    // Un livre d'AVANT le changement : son premier run n'a jamais porté de marqueur.
    await client.pipelineRun.update({ where: { id: runId }, data: { costTokens: null as never } });
    await markRun(client, runId, "completed");
    const maj = await launchUpdateRun(client, {
      bookId,
      kind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    const choix = modelesDuRunDepuisBase(client);
    expect(await choix(runId)).toBe("anciens");
    expect(await choix(maj.runId)).toBe("anciens");
  });

  it("le marqueur ne gêne pas les lecteurs de `costTokens` ni de `scope`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await nouveauLivre(client);
    const { runId } = await launchRun(client, { bookId });
    const { incrementerLesPausesQuota } = await import("./run");
    const { compterLesPauses } = await import("./dispatch");
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    const apres = incrementerLesPausesQuota(run.costTokens);
    expect(apres["modeles"]).toBe("nouveaux");
    expect(compterLesPauses(apres)).toBe(1);
    expect(run.scope).toBeNull();
  });
});
