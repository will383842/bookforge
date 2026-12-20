/**
 * 3.5-b — REFUSER LE SOMMAIRE, LA PROMESSE OU LE DÉBUT, DANS LE MÊME RUN — contre une vraie base,
 * avec une passerelle ESPION (aucun appel payant : elle ne rend jamais de réponse).
 *
 * Sans base joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ (docs/16 §1) ;
 * la porte `gate.yml` exige qu'il ne le soit pas.
 */

import { z } from "zod";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  createLogger,
  errorMessage,
  readySteps,
  type CommandPayload,
  type RunPlanStep,
} from "@bookforge/shared";
import type { LlmGateway, LlmRequest, LlmResult } from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockFixture } from "@bookforge/llm";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun, loadRun, markRun, rejouerEtapes } from "./run";
import { executerCommande, traiterProchaineCommande, type CommandDeps } from "./commands";
import {
  buildContext,
  executeStep,
  reponseDejaPayee,
  upsertPiece,
  type ExecutorDeps,
} from "./execute";
import { persistStepOutput } from "./persist";
import { MESSAGE_INSPIRATION } from "./remarques";
import { runChapterTribunal } from "./tribunal";

const log = createLogger({ name: "sommaire-debut-integration", level: "fatal" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
let compteur = 0;
let relances: string[] = [];

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

function deps(): CommandDeps {
  if (prisma === undefined) throw new Error("base annoncée disponible mais client absent");
  return {
    prisma,
    log,
    relancer: async (runId) => {
      relances.push(runId);
    },
  };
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

/** Passerelle espion : enregistre chaque demande, ne rend jamais de réponse (aucun coût). */
function espion(): { gateway: LlmGateway; demandes: { stepKey: string; texte: string }[] } {
  const demandes: { stepKey: string; texte: string }[] = [];
  const gateway: LlmGateway = {
    async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
      demandes.push({ stepKey: request.meta?.stepKey ?? "?", texte: request.compiled });
      return {
        ok: false,
        failure: { kind: "quota_exhausted", message: "espion : aucune réponse" },
        usage: { durationMs: 0, resolvedModel: "espion", fellBack: false, schemaRetries: 0 },
      } as LlmResult<T>;
    },
  };
  return { gateway, demandes };
}

function executeur(client: PrismaClient, gateway: LlmGateway): ExecutorDeps {
  return {
    prisma: client,
    gateway,
    templates: new Map(loadTemplates().map((t) => [t.key, t])),
    log,
  };
}

interface Options {
  checkpointToc?: boolean;
  checkpointTrial?: boolean;
  launchBrief?: unknown;
}

async function livre(client: PrismaClient, options: Options = {}): Promise<string> {
  compteur += 1;
  const book = await client.book.create({
    data: {
      title: `Livre sommaire-début n°${compteur}`,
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
      checkpointToc: options.checkpointToc ?? false,
      checkpointTrial: options.checkpointTrial ?? false,
      ...(options.launchBrief === undefined ? {} : { launchBrief: options.launchBrief as never }),
    },
    select: { id: true },
  });
  return book.id;
}

/** Les clés d'étape d'où dépend `cle` (fermeture), `cle` comprise. */
function amont(steps: readonly RunPlanStep[], cle: string): Set<string> {
  const parCle = new Map(steps.map((s) => [s.key, s]));
  const vus = new Set<string>();
  const descendre = (k: string): void => {
    if (vus.has(k)) return;
    vus.add(k);
    for (const d of parCle.get(k)?.dependsOn ?? []) descendre(d);
  };
  descendre(cle);
  return vus;
}

/** Un run arrêté à une porte : tout ce qui la précède est `done` (avec une sortie), la porte attend. */
async function runALaPorte(
  client: PrismaClient,
  bookId: string,
  porte: string,
): Promise<{ runId: string; editionId: string; plan: RunPlanStep[] }> {
  const { runId, plan } = await launchRun(client, { bookId });
  const avant = amont(plan.steps, porte);
  avant.delete(porte);
  for (const cle of avant) {
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: cle } },
      data: {
        status: "done",
        attempt: 1,
        inputHash: `h-${cle}`,
        output: { texte: `sortie de ${cle}` } as never,
      },
    });
  }
  await markRun(client, runId, "paused_user", "attente de validation humaine (ADR-9)");
  const run = await client.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { editionId: true },
  });
  return { runId, editionId: run.editionId ?? "", plan: plan.steps };
}

async function commande(client: PrismaClient, payload: CommandPayload) {
  await client.commandQueue.create({
    data: { command: payload.command, payload: payload as never, status: "pending" },
  });
  const traitee = await traiterProchaineCommande(deps());
  if (traitee === undefined) throw new Error("aucune commande traitée");
  return traitee.outcome;
}

const SOMMAIRE = ["A1:candidat:1", "A1:candidat:2", "A1:candidat:3", "A2", "A3", "A4", "A5", "E1"];
const etats = async (client: PrismaClient, runId: string, cles: readonly string[]) =>
  client.stepState.findMany({ where: { runId, stepKey: { in: [...cles] } } });
const scopeDe = async (client: PrismaClient, runId: string) =>
  (await client.pipelineRun.findUniqueOrThrow({ where: { id: runId }, select: { scope: true } }))
    .scope as {
    remarques?: { id: string; cible: string; chapitre?: number; texte: string }[];
  } | null;

async function etape(client: PrismaClient, runId: string, key: string): Promise<RunPlanStep> {
  const snapshot = await loadRun(client, runId);
  const trouvee = snapshot.plan.steps.find((s) => s.key === key);
  if (trouvee === undefined) throw new Error(`étape ${key} absente du plan`);
  return trouvee;
}

describe("refuser le SOMMAIRE à CHECKPOINT-1 : même run, une transaction", () => {
  it("remet A1 (les trois), A2, A3, A4, A5 et E1 en attente ; la recherche reste intacte ; rien n'est annulé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    relances = [];

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "Plus de chapitres pratiques, moins de théorie.",
    });
    expect(sortie.status).not.toBe("failed");
    // Le message dit ce qui n'est PAS refait : la recherche n'est pas payée deux fois.
    expect(sortie.message).toMatch(/recherche/i);

    // Même run, repris ; aucun autre run ; l'édition n'est pas remplacée.
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("running");
    expect((await client.edition.findUniqueOrThrow({ where: { id: editionId } })).status).not.toBe(
      "superseded",
    );
    expect(relances).toEqual([runId]);

    for (const e of await etats(client, runId, SOMMAIRE)) {
      expect(e.status, e.stepKey).toBe("pending");
      expect(e.attempt, e.stepKey).toBe(0);
      expect(e.inputHash, e.stepKey).toBeNull();
      expect(e.output, e.stepKey).toBeNull();
      expect(e.error, e.stepKey).toBeNull();
    }
    for (const e of await etats(client, runId, ["R1", "R2", "R3", "R4", "R5", "S5", "S3"])) {
      expect(e.status, e.stepKey).toBe("done");
      expect(e.inputHash, e.stepKey).toBe(`h-${e.stepKey}`);
    }
    const remarques = (await scopeDe(client, runId))?.remarques ?? [];
    expect(remarques).toHaveLength(1);
    expect(remarques[0]).toMatchObject({
      cible: "sommaire",
      texte: "Plus de chapitres pratiques, moins de théorie.",
    });
  });

  it("la remarque figure dans la demande réellement envoyée à A1 et à A4, et la recherche n'est pas rappelée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const texte = "Garde sept chapitres, pas dix.";
    await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: texte,
    });

    // Le moteur a refait A2 et A3 entre-temps : A4 lit leurs sorties neuves.
    for (const [cle, sortie] of [
      ["A2", { toc: [] }],
      ["A3", { bible: "bible" }],
    ] as const) {
      await client.stepState.update({
        where: { runId_stepKey: { runId, stepKey: cle } },
        data: { status: "done", output: sortie as never },
      });
    }
    const { gateway, demandes } = espion();
    const d = executeur(client, gateway);
    for (const cle of ["A1:candidat:1", "A4"]) {
      try {
        await executeStep(d, runId, await etape(client, runId, cle));
      } catch {
        // une sortie amont fictive peut manquer : seule la demande envoyée compte ici
      }
    }
    const par = (cle: string) => demandes.find((x) => x.stepKey === cle)?.texte;
    expect(par("A1:candidat:1"), "A1 a été envoyée").toBeDefined();
    expect(par("A1:candidat:1")).toContain(`« ${texte} »`);
    expect(par("A4"), "A4 a été envoyée").toBeDefined();
    expect(par("A4")).toContain(`« ${texte} »`);
    // La recherche n'est pas rappelée : R1 est `done`, donc jamais choisie par le moteur.
    const snapshot = await loadRun(client, runId);
    const prets = readySteps(snapshot.plan.steps, snapshot.states).map((e) => e.key);
    expect(prets.some((cle) => /^R\d/.test(cle))).toBe(false);
  });

  it("deux refus de suite : les deux remarques sont gardées, les étapes sont remises une seconde fois", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "PREMIÈRE",
    });
    // Le moteur refait le sommaire : tout est de nouveau `done`, puis le run attend la porte.
    await client.stepState.updateMany({
      where: { runId, stepKey: { in: SOMMAIRE } },
      data: { status: "done", attempt: 1, inputHash: "neuf", output: { ok: true } as never },
    });
    await markRun(client, runId, "paused_user", "attente de validation humaine (ADR-9)");

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "SECONDE",
    });
    expect(sortie.status).not.toBe("failed");
    expect((await scopeDe(client, runId))?.remarques?.map((r) => r.texte)).toEqual([
      "PREMIÈRE",
      "SECONDE",
    ]);
    for (const e of await etats(client, runId, SOMMAIRE))
      expect(e.status, e.stepKey).toBe("pending");
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
  });

  it("refus pendant une étape en cours : refus propre, rien n'est touché", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "R5" } },
      data: { status: "running" },
    });

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "Trop long.",
    });
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toMatch(/en cours/i);
    expect((await scopeDe(client, runId))?.remarques ?? []).toEqual([]);
    expect((await etats(client, runId, ["A2"]))[0]?.status).toBe("done");
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
  });

  it("refuser sans dire quoi changer est refusé : rien ne serait différent", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
    });
    expect(sortie.status).toBe("failed");
    expect((await etats(client, runId, ["A2"]))[0]?.status).toBe("done");
  });
});

describe("refuser la PROMESSE à CHECKPOINT-1", () => {
  it("remet S5 et le sommaire en attente ; R1 à R6 ne sont pas refaites ; A1 attend la nouvelle promesse", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "promesse",
      note: "La promesse doit parler d'argent gagné, pas de temps gagné.",
    });
    expect(sortie.status).not.toBe("failed");
    expect(sortie.message).toMatch(/recherche/i);

    for (const e of await etats(client, runId, ["S5", ...SOMMAIRE])) {
      expect(e.status, e.stepKey).toBe("pending");
      expect(e.output, e.stepKey).toBeNull();
    }
    for (const e of await etats(client, runId, ["R1", "R2", "R3", "R4", "R5"])) {
      expect(e.status, e.stepKey).toBe("done");
    }
    expect((await scopeDe(client, runId))?.remarques?.[0]).toMatchObject({ cible: "promesse" });

    // Ordre : tant que S5 attend, aucune étape qui en descend (A1 ne dépend que de R1 à R6) ne part.
    const snapshot = await loadRun(client, runId);
    const prets = readySteps(snapshot.plan.steps, snapshot.states).map((s) => s.key);
    expect(prets).toEqual(["S5"]);
  });
});

describe("rejouerEtapes (run.ts)", () => {
  it("remet `done`, `failed` et `skipped` à `pending`, vide tout, refuse s'il y a une étape en cours", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "A2" } },
      data: { status: "failed", error: "boum" },
    });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "A3" } },
      data: { status: "skipped" },
    });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "R5" } },
      data: { status: "running" },
    });

    const refus = await client.$transaction((tx) => rejouerEtapes(tx, runId, ["A2", "A3", "A4"]));
    expect(refus).toEqual({ ok: false, enCours: ["R5"] });
    expect((await etats(client, runId, ["A4"]))[0]?.status).toBe("done");

    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "R5" } },
      data: { status: "done" },
    });
    const ok = await client.$transaction((tx) => rejouerEtapes(tx, runId, ["A2", "A3", "A4"]));
    expect(ok).toEqual({ ok: true, remises: ["A2", "A3", "A4"] });
    for (const e of await etats(client, runId, ["A2", "A3", "A4"])) {
      expect(e).toMatchObject({
        status: "pending",
        attempt: 0,
        inputHash: null,
        output: null,
        error: null,
      });
    }
  });
});

describe("les persisteurs de A3 et A4 REMPLACENT leurs lignes au lieu de les doubler", () => {
  it("A4 deux fois = trois chapitres ; A3 deux fois = le lexique du second passage, sans terme périmé (sauf approuvé)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, plan } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const base = { prisma: client, runId, bookId, locale: "fr", pieces: [], chapterCount: 3 };
    const tpl = (key: string) => ({ key }) as never;
    const brief = (t: string) => ({
      briefs: [1, 2, 3].map((p) => ({
        position: p,
        workingTitle: `${t} ${p}`,
        brief: { objectif: t },
      })),
    });
    await persistStepOutput({
      ...base,
      step: plan.find((s) => s.key === "A4") as RunPlanStep,
      template: tpl("A4-briefs-chapitres"),
      output: brief("Ancien"),
    });
    await persistStepOutput({
      ...base,
      step: plan.find((s) => s.key === "A4") as RunPlanStep,
      template: tpl("A4-briefs-chapitres"),
      output: brief("Nouveau"),
    });
    const chapitres = await client.chapter.findMany({
      where: { bookId, language: "fr" },
      orderBy: { position: "asc" },
    });
    expect(chapitres).toHaveLength(3);
    expect(chapitres.map((c) => c.title)).toEqual(["Nouveau 1", "Nouveau 2", "Nouveau 3"]);

    const a3 = (termes: string[]) => ({
      glossary: termes.map((term) => ({ term, definition: `def ${term}`, chapterPositions: [1] })),
    });
    const stepA3 = plan.find((s) => s.key === "A3") as RunPlanStep;
    await persistStepOutput({
      ...base,
      step: stepA3,
      template: tpl("A3-bible-du-livre"),
      output: a3(["ancien", "gardé", "approuvé"]),
    });
    await client.glossaryEntry.updateMany({
      where: { bookId, term: "approuvé" },
      data: { approved: true },
    });
    await persistStepOutput({
      ...base,
      step: stepA3,
      template: tpl("A3-bible-du-livre"),
      output: a3(["gardé", "neuf"]),
    });
    const termes = (
      await client.glossaryEntry.findMany({ where: { bookId }, orderBy: { term: "asc" } })
    ).map((g) => g.term);
    expect(termes).toEqual(["approuvé", "gardé", "neuf"]);
  });
});

describe("l'accord « début » (checkpointTrial)", () => {
  it("le plan porte CHECKPOINT-DEBUT ; l'accepter franchit la porte et fait repartir le run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointTrial: true });
    const { runId, editionId, plan } = await runALaPorte(client, bookId, "CHECKPOINT-DEBUT");
    expect(plan.some((s) => s.key === "CHECKPOINT-DEBUT")).toBe(true);
    relances = [];

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "accept",
    });
    expect(sortie.status).not.toBe("failed");
    expect((await etats(client, runId, ["CHECKPOINT-DEBUT"]))[0]?.status).toBe("done");
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
    expect(relances).toEqual([runId]);
    // CHECKPOINT-DEBUT n'est pas la porte finale : l'édition n'est pas prête.
    expect((await client.edition.findUniqueOrThrow({ where: { id: editionId } })).status).not.toBe(
      "ready",
    );
  });

  it("le refuser = remarque « chapitre 1 » et toute la chaîne du chapitre 1 rejouée, dans le même run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointTrial: true });
    const { runId, editionId, plan } = await runALaPorte(client, bookId, "CHECKPOINT-DEBUT");

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Ouvre sur une scène, pas sur une définition.",
    });
    expect(sortie.status).not.toBe("failed");
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);

    const chaine = plan
      .filter((s) => s.chapterIndex === 1 && /^(E2|E3|E4|TRIBUNAL):/.test(s.key))
      .map((s) => s.key);
    expect(chaine).toEqual([
      "E2:chapitre:1",
      "E3:chapitre:1",
      "E4:chapitre:1",
      "TRIBUNAL:chapitre:1",
    ]);
    for (const e of await etats(client, runId, chaine)) {
      expect(e).toMatchObject({ status: "pending", attempt: 0, output: null, inputHash: null });
    }
    // Ce qui précède (recherche, sommaire) n'est pas refait.
    expect((await etats(client, runId, ["A4", "E1", "R1"])).every((e) => e.status === "done")).toBe(
      true,
    );
    expect((await scopeDe(client, runId))?.remarques?.[0]).toMatchObject({
      cible: "chapitre",
      chapitre: 1,
      texte: "Ouvre sur une scène, pas sur une définition.",
    });
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
  });
});

describe("le livre fini : le comportement d'avant, avec ses garde-fous", () => {
  it("un refus sans chapitre désigné est refusé avec la phrase exacte, et rien n'est annulé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client);
    for (let i = 1; i <= 3; i += 1) {
      await upsertPiece(
        { prisma: client },
        {
          bookId,
          locale: "fr",
          position: i + 1,
          kind: "chapitre",
          title: `C${i}`,
          content: "Texte. ".repeat(30),
          producedBy: "E3-redacteur-chapitre",
        },
      );
    }
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-FINAL");
    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Tout est à revoir.",
    });
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toBe(
      "Choisis les chapitres à reprendre : sans choix, tout le livre serait réécrit et payé.",
    );
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
    expect(await client.pipelineRun.count({ where: { bookId, kind: "update-chapter" } })).toBe(0);
  });
});

describe("une remarque qui cite un nom d'inspiration interdit est refusée", () => {
  const brief = {
    style: {
      cle: "d-apres-un-livre",
      livreModele: { titre: "Atomic Habits", auteur: "James Clear" },
    },
  };

  it("au sommaire : refus avec la phrase exacte, rien n'est remis en attente", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true, launchBrief: brief });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "Fais comme James Clear.",
    });
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toBe(MESSAGE_INSPIRATION);
    expect((await etats(client, runId, ["A2"]))[0]?.status).toBe("done");
    expect((await scopeDe(client, runId))?.remarques ?? []).toEqual([]);
  });

  it("sur un chapitre (livre fini) : refus avant d'annuler quoi que ce soit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { launchBrief: brief });
    const ids: string[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const p = await upsertPiece(
        { prisma: client },
        {
          bookId,
          locale: "fr",
          position: i + 1,
          kind: "chapitre",
          title: `C${i}`,
          content: "Texte. ".repeat(30),
          producedBy: "E3-redacteur-chapitre",
        },
      );
      ids.push(p.chapterId);
    }
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-FINAL");
    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      targets: [ids[1] ?? ""],
      note: "Écris dans le style d'Atomic Habits.",
    });
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toBe(MESSAGE_INSPIRATION);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
  });
});

describe("l'auteur peut retirer une remarque", () => {
  async function avecUneRemarque(client: PrismaClient) {
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      partie: "sommaire",
      note: "À RETIRER",
    });
    const remarqueId = (await scopeDe(client, runId))?.remarques?.[0]?.id ?? "";
    return { bookId, runId, remarqueId };
  }

  it("la remarque disparaît du run et de la demande suivante ; aucun appel, aucun rejeu", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId, runId, remarqueId } = await avecUneRemarque(client);
    const sortie = await commande(client, { command: "remove-remark", bookId, remarqueId });
    expect(sortie.status).toBe("done");
    expect((await scopeDe(client, runId))?.remarques ?? []).toEqual([]);

    const { gateway, demandes } = espion();
    const d = executeur(client, gateway);
    const { ctx: c } = await buildContext(d, runId, await etape(client, runId, "A4"));
    expect(c.remarques ?? []).toEqual([]);
    expect(demandes).toEqual([]);
  });

  it("une remarque inconnue, ou d'un autre livre, est refusée ; retirer deux fois ne casse rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId, remarqueId } = await avecUneRemarque(client);
    const autre = await livre(client);
    expect(
      (await commande(client, { command: "remove-remark", bookId: autre, remarqueId })).status,
    ).toBe("failed");
    expect(
      (await commande(client, { command: "remove-remark", bookId, remarqueId: "nexistepas" }))
        .status,
    ).toBe("failed");
    expect((await commande(client, { command: "remove-remark", bookId, remarqueId })).status).toBe(
      "done",
    );
    expect((await commande(client, { command: "remove-remark", bookId, remarqueId })).status).toBe(
      "failed",
    );
  });

  it("pas pendant qu'une étape tourne : la demande en cours ne doit pas changer en route", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId, runId, remarqueId } = await avecUneRemarque(client);
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "A1:candidat:1" } },
      data: { status: "running" },
    });
    const sortie = await commande(client, { command: "remove-remark", bookId, remarqueId });
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toMatch(/en cours/i);
    expect((await scopeDe(client, runId))?.remarques).toHaveLength(1);
  });
});

describe("PR 47 point 8 : remove-remark relit les étapes SOUS le verrou du run, quand un autre écrivain le tient", () => {
  // Ce que ce test PROUVE : `remove-remark` prend le verrou du run (`FOR UPDATE`) avant de lire
  // les étapes, donc il attend un écrivain qui le tient et voit son état validé. Ce qu'il ne
  // prouve PAS : le vrai `claimStep` ne prend pas ce verrou ; ici l'« autre exécuteur » le prend
  // lui-même. La fenêtre restante est notée dans D-182.
  it("un écrivain tient le verrou du run et passe une étape `running` : le retrait attend ce verrou, voit l'étape validée, et refuse", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "À RETIRER",
    });
    const remarqueId = (await scopeDe(client, runId))?.remarques?.[0]?.id ?? "";

    let liberer: () => void = () => {};
    const attente = new Promise<void>((resolve) => {
      liberer = resolve;
    });
    let verrouPris: () => void = () => {};
    const pris = new Promise<void>((resolve) => {
      verrouPris = resolve;
    });
    // L'autre exécuteur : tient le verrou du run et passe une étape `running`, sans valider encore.
    const autre = client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PipelineRun" WHERE id = ${runId} FOR UPDATE`;
      await tx.stepState.update({
        where: { runId_stepKey: { runId, stepKey: "A1:candidat:1" } },
        data: { status: "running" },
      });
      verrouPris();
      await attente;
    });
    await pris;
    const retrait = commande(client, { command: "remove-remark", bookId, remarqueId });
    await new Promise((r) => setTimeout(r, 300));
    liberer();
    await autre;
    const sortie = await retrait;
    expect(sortie.status).toBe("failed");
    expect(sortie.message).toMatch(/en cours/i);
    expect((await scopeDe(client, runId))?.remarques).toHaveLength(1);
  });
});

/* ------------------------------------------------ correction PR 47, point 1 : tribunal rappelé */

const JUGES_CH = [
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
] as const;

function fixtureJuge(judgeKey: string): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === judgeKey && s.language === "fr");
  if (seed === undefined) throw new Error(`seed absent : ${judgeKey}`);
  return {
    criterionScores: seed.rubric.criteria.map((c) => ({
      criterion: c.key,
      score: 9,
      reason: "Ancré sur la grille.",
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, () => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "mineur" as const,
      quote: "je fais une copie",
      location: "paragraphe 1",
      explanation: "Reproche mineur, cité verbatim.",
    })),
    strengths: ["Concret."],
    summary: "Verdict de fixture.",
  };
}

const TEXTE_CH1 =
  "Je garde mes photos sur deux disques. Le premier reste dans la maison. " +
  "Le second dort chez ma mère. Chaque semaine je fais une copie. Cela prend cinq minutes. " +
  "Si mon ordinateur tombe en panne je ne perds rien. Ma famille fait pareil depuis deux ans. " +
  "Personne ne pleure ses fichiers perdus.";

describe("PR 47 point 1 : après le refus du début, le tribunal rejuge le nouveau chapitre 1", () => {
  it("les anciens verdicts (arbitrés compris) sont écartés sans être effacés, les juges sont rappelés, les anciennes réponses ne sont plus relues", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointTrial: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-DEBUT");
    await upsertPiece(
      { prisma: client },
      {
        bookId,
        locale: "fr",
        position: 2,
        kind: "chapitre",
        title: "Chapitre 1 — Les deux disques",
        content: TEXTE_CH1,
        producedBy: "E3-redacteur-chapitre",
        summary: "Deux copies.",
      },
    );
    // L'ancien chapitre 1 : une salve complète, J1 refusé puis arbitré par l'humain.
    await client.verdict.createMany({
      data: JUGES_CH.map((judgeKey) => ({
        runId,
        judgeKey,
        language: "fr",
        targetType: "chapter_version",
        targetId: "chapitre:1",
        loop: 1,
        score: judgeKey === "J1-enfant" ? 4 : 9,
        charges: [],
        passed: judgeKey !== "J1-enfant",
        humanOverride: judgeKey === "J1-enfant",
      })),
    });
    for (const stepKey of [
      "W3-simplificateur-radical:chapitre:1:boucle:1",
      // `clarte-1` : la W3 d'entrée a sa propre clé (PR 64, 3e passage, D2).
      "W3-simplificateur-radical:chapitre:1:entree",
      "J1:chapitre:1:boucle:1",
    ]) {
      await client.llmCall.create({
        data: {
          runId,
          stepKey,
          promptKey: "x",
          model: "m",
          request: "r",
          response: "ancienne",
          durationMs: 1,
          outcome: "ok",
        },
      });
    }

    const sortie = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Ouvre sur une scène.",
    });
    expect(sortie.status).not.toBe("failed");

    // Rien n'est effacé : les 12 verdicts existent, renommés, humanOverride compris.
    expect(await client.verdict.count({ where: { runId, targetId: "chapitre:1" } })).toBe(0);
    const ecartes = await client.verdict.findMany({
      where: { runId, targetId: "chapitre:1:refus:1" },
    });
    expect(ecartes).toHaveLength(12);
    expect(ecartes.filter((v) => v.humanOverride).map((v) => v.judgeKey)).toEqual(["J1-enfant"]);
    // Les anciennes réponses payées ne sont plus relues.
    expect(
      await client.llmCall.count({
        where: { runId, outcome: "ok", stepKey: { contains: ":chapitre:1:boucle:" } },
      }),
    ).toBe(0);
    // Toute clé d'étape du chapitre 1 est neutralisée, la W3 d'entrée comprise (PR 64, D2).
    expect(
      await client.llmCall.count({
        where: { runId, outcome: "ok", stepKey: { contains: ":chapitre:1:" } },
      }),
    ).toBe(0);

    // Dérouler jusqu'au tribunal : les 12 juges sont rappelés.
    const fixtures: Record<string, MockFixture> = {};
    for (const k of JUGES_CH) fixtures[k] = fixtureJuge(k);
    const gateway = createMockGateway({
      fixtures,
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    });
    const exec = {
      prisma: client,
      gateway,
      templates: new Map(loadTemplates().map((t) => [t.key, t])),
      log,
    } as ExecutorDeps;
    const tribunal = await etape(client, runId, "TRIBUNAL:chapitre:1");
    const { ctx: runCtx } = await buildContext(exec, runId, tribunal);
    const resultat = await runChapterTribunal(exec, runId, runCtx, 1);
    expect(resultat.verdictsRendered).toBe(12);
    expect(gateway.transport.callCount("J1-enfant")).toBeGreaterThan(0);
    expect(await client.verdict.count({ where: { runId, targetId: "chapitre:1" } })).toBe(12);
  }, 60_000);
});

describe("PR 47 point 2 : une réponse refusée n'est jamais resservie", () => {
  it("refus « X » puis retrait de X : la réponse payée avant le refus ne revient pas (reutiliserReponses)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    // Le sommaire refusé : A4 a été payé AVANT le refus, avec la demande sans remarque.
    const demande = {
      runId,
      stepKey: "A4",
      promptKey: "A4-test",
      compiled: "demande sans remarque",
    };
    const schema = z.object({ titre: z.string() });
    await client.llmCall.create({
      data: {
        runId,
        stepKey: "A4",
        promptKey: "A4-test",
        model: "m",
        request: "demande sans remarque",
        response: '{"titre":"sommaire refusé"}',
        durationMs: 1,
        outcome: "ok",
      },
    });
    const avant = await reponseDejaPayee(client, { ...demande, outputSchema: schema });
    expect(avant).toEqual({ titre: "sommaire refusé" });

    const refus = await commande(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "X",
    });
    expect(refus.status).not.toBe("failed");
    const remarqueId = (await scopeDe(client, runId))?.remarques?.[0]?.id ?? "";
    const retrait = await commande(client, { command: "remove-remark", bookId, remarqueId });
    expect(retrait.status).toBe("done");

    // La demande est de nouveau celle d'avant le refus : l'ancienne réponse ne doit pas revenir.
    expect(await reponseDejaPayee(client, { ...demande, outputSchema: schema })).toBeUndefined();
  });
});

describe("PR 47 point 3 : commande rejouée, second clic", () => {
  const rejouer = (_client: PrismaClient, id: string, payload: CommandPayload) =>
    executerCommande(deps(), { id, command: payload.command, payload });

  it("la même commande rejouée après sa transaction répond « déjà pris en compte », avec ou sans `targets`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const base: CommandPayload = {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Plus court.",
    };
    const premiere = await rejouer(client, "cmd-rejeu-1", base);
    expect(premiere.status).toBe("done");
    relances = [];

    for (const payload of [base, { ...base, targets: ["inconnu-1"] }]) {
      const seconde = await rejouer(client, "cmd-rejeu-1", payload);
      expect(seconde.status).toBe("done");
      expect(seconde.message).toMatch(/déjà été pris en compte/);
    }
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
    expect((await scopeDe(client, runId))?.remarques).toHaveLength(1);
    expect(relances).toEqual([]);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).not.toBe(
      "cancelled",
    );
  });

  it("second clic (autre commande) pendant la réécriture : refusé, le run n'est pas annulé, aucun update-chapter", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    await upsertPiece(
      { prisma: client },
      {
        bookId,
        locale: "fr",
        position: 2,
        kind: "chapitre",
        title: "C1",
        content: "Texte. ".repeat(30),
        producedBy: "E3-redacteur-chapitre",
      },
    );
    const payload: CommandPayload = {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Plus court.",
    };
    expect((await rejouer(client, "cmd-clic-1", payload)).status).toBe("done");
    relances = [];

    const clic2 = await rejouer(client, "cmd-clic-2", {
      ...payload,
      note: "Encore plus court.",
      targets: [
        (await client.chapter.findFirstOrThrow({ where: { bookId, kind: "chapitre" } })).id,
      ],
    });
    expect(clic2.status).toBe("failed");
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).not.toBe(
      "cancelled",
    );
    expect(relances).toEqual([]);
  });
});

describe("PR 47 point 4 : l'étape I1 (directeur artistique) est remise en attente", () => {
  it("I1 `done` avant le refus du sommaire redevient `pending`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    for (const partie of ["sommaire", "promesse"] as const) {
      const bookId = await livre(client, { checkpointToc: true });
      const { runId, editionId } = await runALaPorte(client, bookId, "CHECKPOINT-1");
      await client.stepState.update({
        where: { runId_stepKey: { runId, stepKey: "I1" } },
        data: { status: "done", attempt: 1, inputHash: "h-I1", output: { x: 1 } as never },
      });
      const sortie = await commande(client, {
        command: "approve-checkpoint",
        bookId,
        editionId,
        decision: "reject",
        note: "Autre angle.",
        partie,
      });
      expect(sortie.status).toBe("done");
      expect((await etats(client, runId, ["I1"]))[0]).toMatchObject({
        status: "pending",
        attempt: 0,
        output: null,
        inputHash: null,
      });
    }
  });
});

describe("PR 47 point 7 : A3 ne vide pas le lexique sur un glossaire vide, et reste atomique", () => {
  it("un glossaire absent ou vide ne retire aucun terme ; une panne en cours de route ne change rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, { checkpointToc: true });
    const { runId, plan } = await runALaPorte(client, bookId, "CHECKPOINT-1");
    const base = { prisma: client, runId, bookId, locale: "fr", pieces: [], chapterCount: 3 };
    const stepA3 = plan.find((s) => s.key === "A3") as RunPlanStep;
    const persister = (output: unknown) =>
      persistStepOutput({
        ...base,
        step: stepA3,
        template: { key: "A3-bible-du-livre" } as never,
        output,
      });
    const termes = async () =>
      (await client.glossaryEntry.findMany({ where: { bookId }, orderBy: { term: "asc" } })).map(
        (g) => g.term,
      );

    await persister({
      glossary: ["a", "b"].map((term) => ({
        term,
        definition: `def ${term}`,
        chapterPositions: [1],
      })),
    });
    expect(await termes()).toEqual(["a", "b"]);

    await persister({ glossary: [] });
    expect(await termes()).toEqual(["a", "b"]);
    await persister({});
    expect(await termes()).toEqual(["a", "b"]);

    // Une panne au second terme : ni ajout du premier, ni retrait de « a » et « b ».
    await expect(
      persister({
        glossary: ["neuf", "mauvais\u0000"].map((term) => ({
          term,
          definition: "d",
          chapterPositions: [1],
        })),
      }),
    ).rejects.toThrow();
    expect(await termes()).toEqual(["a", "b"]);
  });
});

describe("PR 47, second passage, point 1 : refus venu d'une AUTRE édition du livre", () => {
  const rejouer = (id: string, payload: CommandPayload) =>
    executerCommande(deps(), { id, command: payload.command, payload });

  for (const ctx_porte of ["CHECKPOINT-1", "CHECKPOINT-DEBUT"] as const) {
    it(`run à ${ctx_porte} sur l'édition A, refus visant l'édition B : refusé, rien n'est changé, aucun run ni commande créé`, async (ctx) => {
      const client = exige(ctx, prisma, "base");
      const bookId = await livre(client, {
        checkpointToc: ctx_porte === "CHECKPOINT-1",
        checkpointTrial: ctx_porte === "CHECKPOINT-DEBUT",
      });
      const { runId } = await runALaPorte(client, bookId, ctx_porte);
      const autre = await client.edition.create({
        data: { bookId, language: "fr", versionLabel: "9.9", status: "ready" },
        select: { id: true },
      });
      await upsertPiece(
        { prisma: client },
        {
          bookId,
          locale: "fr",
          position: 2,
          kind: "chapitre",
          title: "C1",
          content: "Texte. ".repeat(30),
          producedBy: "E3-redacteur-chapitre",
        },
      );
      const chapitreId = (
        await client.chapter.findFirstOrThrow({ where: { bookId, kind: "chapitre" } })
      ).id;
      const avant = await client.stepState.findMany({
        where: { runId },
        orderBy: { stepKey: "asc" },
      });
      const scopeAvant = await scopeDe(client, runId);
      const commandesAvant = await client.commandQueue.count();
      relances = [];

      const sortie = await rejouer(`cmd-autre-edition-${ctx_porte}`, {
        command: "approve-checkpoint",
        bookId,
        editionId: autre.id,
        decision: "reject",
        note: "Plus court.",
        targets: [chapitreId],
      });

      expect(sortie.status).toBe("failed");
      expect(sortie.message).toMatch(/autre édition/);
      expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
      const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
      expect(run.status).toBe("paused_user");
      expect(
        await client.stepState.findMany({ where: { runId }, orderBy: { stepKey: "asc" } }),
      ).toEqual(avant);
      expect(await scopeDe(client, runId)).toEqual(scopeAvant);
      expect(await client.commandQueue.count()).toBe(commandesAvant);
      expect(relances).toEqual([]);
    });
  }
});
