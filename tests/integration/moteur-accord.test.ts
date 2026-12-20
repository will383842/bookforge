/**
 * « ACCORD » ET « REFAIRE UN CHAPITRE » DANS LE MOTEUR contre une vraie base (3.3-b b1, D-203 §2).
 * L'état du livre est RECALCULÉ depuis la base (jamais lu sur la branche de lecture) ; la commande
 * traverse `versCommandeMoteur`, puis le gestionnaire du worker. Aucun appel payant.
 * Sans base joignable chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { errorMessage, type Commande, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { launchRun, markRun } from "../../apps/worker/src/run";
import { creerMoteurPrisma } from "../../scripts/lib/ecrire-livre/moteur-prisma";
import { etatPourDecision } from "../../scripts/lib/livre-github/etat-base";
import { MESSAGE_TEXTE_CHANGE } from "../../scripts/lib/livre-github/commun";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let compteur = 0;

function exige(ctx: TestContext): PrismaClient {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (prisma === undefined) ctx.skip("client indisponible");
  return prisma as PrismaClient;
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
  } catch (erreur) {
    socleErreur = `socle de test indisponible : ${errorMessage(erreur)}`;
    prisma = undefined;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

async function nouveauLivre(db: PrismaClient): Promise<string> {
  compteur += 1;
  const persona = await db.authorPersona.findFirstOrThrow();
  const mold = await db.mold.findUniqueOrThrow({ where: { key: "guide" } });
  const book = await db.book.create({
    data: {
      id: `livre-accord-${compteur}`,
      title: `Livre accord n°${compteur}`,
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
      checkpointToc: true,
    },
  });
  return book.id;
}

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

/** Un run arrêté à une porte : tout ce qui la précède est `done`, la porte attend. */
async function runALaPorte(db: PrismaClient, bookId: string, porte: string): Promise<string> {
  const { runId, plan } = await launchRun(db, { bookId });
  const avant = amont(plan.steps, porte);
  avant.delete(porte);
  for (const cle of avant) {
    await db.stepState.update({
      where: { runId_stepKey: { runId, stepKey: cle } },
      data: {
        status: "done",
        attempt: 1,
        inputHash: `h-${cle}`,
        output: { texte: `sortie de ${cle}` } as never,
      },
    });
  }
  await markRun(db, runId, "paused_user", "attente de validation humaine (ADR-9)");
  return runId;
}

function accord(livre: string, extra: Record<string, unknown>): Commande {
  compteur += 1;
  return {
    version: 1,
    id: `cmd-accord-${compteur}`,
    livre,
    type: "accord",
    accord: "sommaire",
    decision: "continuer",
    ...extra,
  } as unknown as Commande;
}

describe("moteur : accord", () => {
  it("l'état recalculé dit « à toi de jouer » au sommaire, avec une empreinte et deux parties", async (ctx) => {
    const db = exige(ctx);
    const livre = await nouveauLivre(db);
    await runALaPorte(db, livre, "CHECKPOINT-1");
    const etat = await etatPourDecision(db, livre);
    expect(etat.id).toBe(livre);
    expect(etat.etat).toBe("a_toi_de_jouer");
    expect(etat.accordAttendu?.accord).toBe("sommaire");
    expect(etat.accordAttendu?.empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(etat.accordAttendu?.parties.map((p) => p.cle)).toEqual(["promesse", "sommaire"]);
    // Recalculé deux fois sur la même base : la même empreinte.
    expect((await etatPourDecision(db, livre)).accordAttendu?.empreinte).toBe(
      etat.accordAttendu?.empreinte,
    );
  });

  it("accord « continuer » avec la bonne empreinte : la porte est franchie, le run repart", async (ctx) => {
    const db = exige(ctx);
    const livre = await nouveauLivre(db);
    const runId = await runALaPorte(db, livre, "CHECKPOINT-1");
    const etat = await etatPourDecision(db, livre);
    const c = accord(livre, { empreinte: etat.accordAttendu?.empreinte });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBeUndefined();
    expect(r.runId).toBe(runId);
    const porte = await db.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "CHECKPOINT-1" } },
    });
    expect(porte.status).toBe("done");
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
    expect((await db.commandQueue.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("done");
  });

  it("empreinte périmée : refus « Ce texte a changé… », rien n'est franchi, la ligne est en échec", async (ctx) => {
    const db = exige(ctx);
    const livre = await nouveauLivre(db);
    const runId = await runALaPorte(db, livre, "CHECKPOINT-1");
    const c = accord(livre, { empreinte: "0".repeat(64) });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toBe(MESSAGE_TEXTE_CHANGE);
    const porte = await db.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "CHECKPOINT-1" } },
    });
    expect(porte.status).toBe("pending");
    expect((await db.commandQueue.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(
      "failed",
    );
    // Rejouée : le MÊME refus.
    const encore = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(encore.refusee).toBe(true);
    expect(encore.message).toBe(MESSAGE_TEXTE_CHANGE);
  });

  it("aucun accord n'est attendu (run en cours) : refus, rien n'est touché", async (ctx) => {
    const db = exige(ctx);
    const livre = await nouveauLivre(db);
    const { runId } = await launchRun(db, { bookId: livre });
    const c = accord(livre, { empreinte: "a".repeat(64) });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toBe(MESSAGE_TEXTE_CHANGE);
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
  });

  it("refuser le sommaire (partie « sommaire ») : la remarque est gardée, le même run reprend", async (ctx) => {
    const db = exige(ctx);
    const livre = await nouveauLivre(db);
    const runId = await runALaPorte(db, livre, "CHECKPOINT-1");
    const etat = await etatPourDecision(db, livre);
    const partie = etat.accordAttendu?.parties.find((p) => p.cle === "sommaire");
    const c = accord(livre, {
      decision: "a_revoir",
      partie: "sommaire",
      remarque: "Plus de chapitres pratiques.",
      empreinte: partie?.empreinte,
    });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBeUndefined();
    expect(await db.pipelineRun.count({ where: { bookId: livre } })).toBe(1);
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("running");
    const scope = run.scope as { remarques?: { texte: string }[] } | null;
    expect(scope?.remarques?.[0]?.texte).toBe("Plus de chapitres pratiques.");
  });
});

/** Trois chapitres écrits (positions 2, 3, 4), un run terminé : le livre peut refaire un chapitre. */
async function livreAvecChapitres(db: PrismaClient): Promise<{ livre: string; runId: string }> {
  const livre = await nouveauLivre(db);
  const { runId } = await launchRun(db, { bookId: livre });
  for (const position of [2, 3, 4]) {
    const chapitre = await db.chapter.create({
      data: {
        bookId: livre,
        language: "fr",
        position,
        kind: "chapitre",
        title: `Chapitre ${position - 1}`,
      },
    });
    const version = await db.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 1,
        content: `Texte du chapitre ${position - 1}.`,
        wordCount: 4,
        producedBy: "E3",
      },
    });
    await db.chapter.update({ where: { id: chapitre.id }, data: { currentVersionId: version.id } });
  }
  await db.pipelineRun.update({ where: { id: runId }, data: { status: "completed" } });
  return { livre, runId };
}

function refaire(livre: string, extra: Record<string, unknown>): Commande {
  compteur += 1;
  return {
    version: 1,
    id: `cmd-refaire-${compteur}`,
    livre,
    type: "refaire_chapitre",
    chapitre: 2,
    remarque: "Plus concret, moins de théorie.",
    ...extra,
  } as unknown as Commande;
}

describe("moteur : refaire un chapitre", () => {
  it("l'état recalculé numérote les chapitres 1..n et donne l'empreinte du texte courant", async (ctx) => {
    const db = exige(ctx);
    const { livre } = await livreAvecChapitres(db);
    const etat = await etatPourDecision(db, livre, { enPassage: true });
    expect(etat.etat).toBe("termine");
    expect(etat.chapitres.map((c) => c.numero)).toEqual([1, 2, 3]);
    expect(etat.chapitres[1]?.empreinte).toMatch(/^[0-9a-f]{64}$/);
    expect(etat.chapitres[0]?.empreinte).not.toBe(etat.chapitres[1]?.empreinte);
  });

  it("bonne empreinte : une mise à jour du SEUL chapitre demandé part (numéro 2 = position 3)", async (ctx) => {
    const db = exige(ctx);
    const { livre } = await livreAvecChapitres(db);
    const etat = await etatPourDecision(db, livre, { enPassage: true });
    const c = refaire(livre, { chapitre: 2, empreinte: etat.chapitres[1]?.empreinte });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBeUndefined();
    const runs = await db.pipelineRun.findMany({
      where: { bookId: livre },
      orderBy: { createdAt: "asc" },
    });
    expect(runs).toHaveLength(2);
    const nouveau = runs[1];
    expect(nouveau?.kind).toBe("update-chapter");
    const scope = nouveau?.scope as {
      chapterPositions?: number[];
      remarques?: { texte: string; chapitre?: number }[];
    } | null;
    // `chapterPositions` porte le numéro du chapitre dans le livre (indexDuChapitre), pas `Chapter.position`.
    expect(scope?.chapterPositions).toEqual([2]);
    expect(scope?.remarques?.[0]?.texte).toBe("Plus concret, moins de théorie.");
    expect(r.runId).toBe(nouveau?.id);
  });

  it("empreinte périmée (le texte a changé) : refus, aucun nouveau run", async (ctx) => {
    const db = exige(ctx);
    const { livre } = await livreAvecChapitres(db);
    const etat = await etatPourDecision(db, livre, { enPassage: true });
    const ancienne = etat.chapitres[1]?.empreinte;
    const chapitre = await db.chapter.findFirstOrThrow({ where: { bookId: livre, position: 3 } });
    const v2 = await db.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 2,
        content: "Un autre texte.",
        wordCount: 3,
        producedBy: "E3",
      },
    });
    await db.chapter.update({ where: { id: chapitre.id }, data: { currentVersionId: v2.id } });
    const c = refaire(livre, { chapitre: 2, empreinte: ancienne });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toBe(MESSAGE_TEXTE_CHANGE);
    expect(await db.pipelineRun.count({ where: { bookId: livre } })).toBe(1);
  });

  it("livre en cours d'écriture (hors panne) : refus, rien n'est lancé", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await livreAvecChapitres(db);
    expect(runId).not.toBe("");
    await db.pipelineRun.create({
      data: {
        bookId: livre,
        kind: "full",
        status: "paused_quota",
        pausedReason: "[echeance] pause de relais",
        plan: {} as never,
      },
    });
    const etat = await etatPourDecision(db, livre, { enPassage: true });
    expect(etat.etat).toBe("en_cours");
    const c = refaire(livre, { chapitre: 2, empreinte: etat.chapitres[1]?.empreinte });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(await db.pipelineRun.count({ where: { bookId: livre, kind: "update-chapter" } })).toBe(
      0,
    );
  });
});
