/**
 * LA GARDE D'ARGENT CONTRE UNE VRAIE BASE (tâche 2.4-a) — ce qu'aucun faux ne prouve :
 * le verrou du livre (deux réserves simultanées pour un seul reste), le plafond additionné sur
 * plusieurs runs, et l'absence de toute écriture quand le plafond refuse.
 *
 * Sans base joignable, chaque test s'arrête par `ctx.skip(raison)` : IGNORÉ, jamais vert par absence.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage } from "@bookforge/shared";
import { ErreurGarde, createApiKeyGateway, type MessagesClient } from "@bookforge/llm";
import { z } from "zod";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { creerGardeDepense, creerGardeParRun } from "./garde-depense";
import { mettreEnPauseSelonSortie } from "./run";
import { rearmerLesPausesQuota } from "./dispatch";
import { depenseDuLivre } from "./editions";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId = "";
let moldId = "";
let compteur = 0;

function exige(ctx: TestContext): PrismaClient {
  if (prisma === undefined) {
    ctx.skip(socleErreur ?? "base indisponible");
    throw new Error("inatteignable");
  }
  return prisma;
}

async function livreEtRun(
  client: PrismaClient,
  maxCostUsd: string | null,
): Promise<{ bookId: string; runId: string }> {
  compteur += 1;
  const book = await client.book.create({
    data: {
      title: `Garde n°${compteur}`,
      personaId,
      moldId,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  const run = await client.pipelineRun.create({
    data: {
      bookId: book.id,
      kind: "full",
      scope: {},
      plan: { steps: [] },
      status: "completed",
      ...(maxCostUsd === null ? {} : { maxCostUsd }),
    },
  });
  return { bookId: book.id, runId: run.id };
}

const demande = (runId: string, montantMax: bigint, extra: Record<string, unknown> = {}) => ({
  runId,
  stepKey: "E3:1",
  promptKey: "E3-test",
  compte: "A",
  model: "claude-sonnet-5-5",
  montantMax,
  ...extra,
});
const D = 1_000_000_000n;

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
    prisma = undefined;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("garde d'argent contre une vraie base", () => {
  it("réserve puis solde : la ligne passe de `reservee` à `soldee`, argent exact", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "60.00");
    const garde = creerGardeDepense(db, { bookId });
    const id = await garde.reserver(demande(runId, 2_900_000_000n));
    let ligne = await db.llmCall.findUniqueOrThrow({ where: { id } });
    expect(ligne.outcome).toBe("reservee");
    expect(ligne.reservedUsd?.toString()).toBe("2.9");
    expect(ligne.costUsd).toBeNull();
    expect(ligne.mode).toBe("api");
    expect(ligne.compte).toBe("A");

    await garde.solder(id, {
      cout: 1_234_567_891n,
      jetons: { inputTokens: 10, outputTokens: 20, cacheCreationTokens: 3, cacheReadTokens: 4 },
      recherchesWeb: 3,
      dureeMs: 1500,
    });
    ligne = await db.llmCall.findUniqueOrThrow({ where: { id } });
    expect(ligne.outcome).toBe("soldee");
    expect(ligne.costUsd?.toString()).toBe("1.234567891");
    expect(ligne.inputTokens).toBe(10);
    expect(ligne.cacheWriteTokens).toBe(3);
    expect(JSON.parse(ligne.response)).toEqual({ recherchesWeb: 3 });
  });

  it("plafond dépassé : refus `plafond`, RIEN d'écrit, message exact", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "60.00");
    const garde = creerGardeDepense(db, { bookId });
    await garde.reserver(demande(runId, 58_400_000_000n));
    const avant = await db.llmCall.count({ where: { runId } });
    const refus = await garde.reserver(demande(runId, 2_900_000_000n)).catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(ErreurGarde);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    expect((refus as ErreurGarde).message).toBe(
      "Plafond de 60,00 $ atteint : 58,40 $ dépensés ou réservés, le prochain appel peut coûter jusqu'à 2,90 $. Rien n'a été envoyé. Augmente le plafond pour reprendre.",
    );
    expect(await db.llmCall.count({ where: { runId } })).toBe(avant);
    expect(garde.dernierRefus).toBe("plafond");
  });

  it("deux réserves SIMULTANÉES pour un seul reste : une seule passe", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    const garde = creerGardeDepense(db, { bookId });
    const resultats = await Promise.allSettled([
      garde.reserver(demande(runId, 6n * D)),
      garde.reserver(demande(runId, 6n * D)),
    ]);
    expect(resultats.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(resultats.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await db.llmCall.count({ where: { runId } })).toBe(1);
  });

  it("le plafond est additionné sur TOUS les runs du livre", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    const garde = creerGardeDepense(db, { bookId });
    const id = await garde.reserver(demande(runId, 6n * D));
    await garde.solder(id, {
      cout: 6n * D,
      jetons: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
      recherchesWeb: 0,
      dureeMs: 1,
    });
    const second = await db.pipelineRun.create({
      data: {
        bookId,
        kind: "chapter-update",
        scope: {},
        plan: { steps: [] },
        status: "running",
        maxCostUsd: "10.00",
      },
    });
    const refus = await garde.reserver(demande(second.id, 5n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    await expect(garde.reserver(demande(second.id, 4n * D))).resolves.toEqual(expect.any(String));
  });

  it("un solde à 0 libère la réserve ; une réserve non soldée reste comptée", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    const garde = creerGardeDepense(db, { bookId });
    const id = await garde.reserver(demande(runId, 9n * D));
    await garde.solder(id, {
      cout: 0n,
      jetons: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 },
      recherchesWeb: 0,
      dureeMs: 1,
    });
    await garde.reserver(demande(runId, 9n * D));
    const refus = await garde.reserver(demande(runId, 2n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
  });

  it("plafond absent, run étranger, run absent : refus nommés", async (ctx) => {
    const db = exige(ctx);
    const a = await livreEtRun(db, null);
    const b = await livreEtRun(db, "10.00");
    const garde = creerGardeDepense(db, { bookId: a.bookId });
    const motif = async (d: ReturnType<typeof demande>): Promise<string> =>
      ((await garde.reserver(d).catch((e: unknown) => e)) as ErreurGarde).motifGarde;
    expect(await motif(demande(a.runId, 1n))).toBe("plafond_absent");
    expect(await motif(demande(b.runId, 1n))).toBe("reserve_impossible");
    expect(await motif({ ...demande(a.runId, 1n), runId: undefined as never })).toBe(
      "reserve_impossible",
    );
    expect(await motif(demande("inexistant", 1n))).toBe("reserve_impossible");
  });

  it("échéance passée : refus `echeance`", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    const garde = creerGardeDepense(db, {
      bookId,
      echeance: new Date("2026-01-01T00:00:00Z"),
      now: () => new Date("2026-06-01T00:00:00Z"),
    });
    const refus = await garde.reserver(demande(runId, 1n)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("echeance");
  });

  it("enveloppe plus basse que le plafond du run : elle l'emporte", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "60.00");
    const garde = creerGardeDepense(db, { bookId, enveloppe: 5n * D });
    const refus = await garde.reserver(demande(runId, 6n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
  });

  it("base en panne : `reserve_impossible`, et le client n'est JAMAIS appelé", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    const casse = {
      ...db,
      $transaction: () => Promise.reject(new Error("connexion perdue")),
    } as unknown as PrismaClient;
    let appels = 0;
    const client: MessagesClient = {
      messages: {
        stream() {
          appels += 1;
          throw new Error("ne devrait pas être appelé");
        },
      },
    };
    const gw = createApiKeyGateway({
      cles: [{ compte: "A", valeur: "sk-ant-api03-FAUSSE" }],
      creerClient: () => client,
      garde: creerGardeDepense(casse, { bookId }),
      sleep: () => Promise.resolve(),
    });
    const r = await gw.run({
      promptKey: "E3-test",
      compiled: "x",
      model: "sonnet",
      outputSchema: z.object({ ok: z.boolean() }),
      meta: { runId, context: "test" },
    });
    expect(appels).toBe(0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.motif).toBe("reserve_impossible");
  });

  it("garde par run : le livre se déduit du run ; sans run = refus", async (ctx) => {
    const db = exige(ctx);
    const { runId } = await livreEtRun(db, "10.00");
    const garde = creerGardeParRun(db);
    await expect(garde.reserver(demande(runId, 1n * D))).resolves.toEqual(expect.any(String));
    const refus = await garde
      .reserver({ ...demande(runId, 1n), runId: undefined as never })
      .catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("reserve_impossible");
  });

  it("depenseDuLivre : total, par étape, par langue et par compte", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "100.00");
    const garde = creerGardeDepense(db, { bookId });
    const sol = {
      jetons: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
      recherchesWeb: 0,
      dureeMs: 1,
    };
    const a = await garde.reserver(demande(runId, 3n * D, { stepKey: "E3:1" }));
    await garde.solder(a, { ...sol, cout: 2n * D });
    const b = await garde.reserver(demande(runId, 3n * D, { stepKey: "T1:en", compte: "B" }));
    await garde.solder(b, { ...sol, cout: 1n * D });
    await garde.reserver(demande(runId, D / 2n, { stepKey: "E3:1" })); // non soldée : réserve comptée
    const d = await depenseDuLivre(db, bookId);
    expect(d.total).toBe(3n * D + D / 2n);
    expect(d.parEtape["E3:1"]).toBe(2n * D + D / 2n);
    expect(d.parEtape["T1:en"]).toBe(D);
    expect(d.parLangue["fr"]).toBe(2n * D + D / 2n);
    expect(d.parLangue["en"]).toBe(D);
    expect(d.parCompte["A"]).toBe(2n * D + D / 2n);
    expect(d.parCompte["B"]).toBe(D);
  });

  it("montant mesuré NUL (non mesuré) : la réserve compte, jamais zéro", async (ctx) => {
    const db = exige(ctx);
    const { bookId, runId } = await livreEtRun(db, "10.00");
    // Une ligne réservée dont le coût n'a jamais été mesuré (`costUsd` nul).
    await db.llmCall.create({
      data: {
        runId,
        stepKey: "E3:1",
        promptKey: "p",
        model: "claude-sonnet-5-5",
        request: "",
        response: "",
        durationMs: 0,
        mode: "api",
        compte: "A",
        reservedUsd: "9.00",
        costUsd: null,
        outcome: "reservee",
      },
    });
    const garde = creerGardeDepense(db, { bookId });
    const refus = await garde.reserver(demande(runId, 2n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    const d = await depenseDuLivre(db, bookId);
    expect(d.total).toBe(9n * D);
  });

  describe("plafond PAR LANGUE", () => {
    const sol = {
      jetons: { inputTokens: 1, outputTokens: 1, cacheCreationTokens: 0, cacheReadTokens: 0 },
      recherchesWeb: 0,
      dureeMs: 1,
    };

    it("français à 55 $ (plafond 60) : une langue neuve a ses 20 $ entiers", async (ctx) => {
      const db = exige(ctx);
      const { bookId, runId } = await livreEtRun(db, "60.00");
      const garde = creerGardeDepense(db, { bookId });
      const fr = await garde.reserver(demande(runId, 55n * D, { stepKey: "E3:1" }));
      await garde.solder(fr, { ...sol, cout: 55n * D });
      await expect(garde.reserver(demande(runId, 20n * D, { stepKey: "T1:en" }))).resolves.toEqual(
        expect.any(String),
      );
      // Le français n'a plus que 5 $ : 6 $ sont refusés, 5 $ passent.
      const refusFr = await garde
        .reserver(demande(runId, 6n * D, { stepKey: "E3:2" }))
        .catch((e: unknown) => e);
      expect((refusFr as ErreurGarde).motifGarde).toBe("plafond");
    });

    it("langue à 19,90 $ : 0,20 $ refusé, 0,10 $ accepté", async (ctx) => {
      const db = exige(ctx);
      const { bookId, runId } = await livreEtRun(db, "60.00");
      const garde = creerGardeDepense(db, { bookId });
      const id = await garde.reserver(
        demande(runId, 19_900_000_000n / 1n, { stepKey: "T2:no:chapitre:1" }),
      );
      await garde.solder(id, { ...sol, cout: 19_900_000_000n });
      const refus = await garde
        .reserver(demande(runId, 200_000_000n, { stepKey: "T2:no:chapitre:2" }))
        .catch((e: unknown) => e);
      expect((refus as ErreurGarde).motifGarde).toBe("plafond");
      await expect(
        garde.reserver(demande(runId, 100_000_000n, { stepKey: "T2:no:chapitre:2" })),
      ).resolves.toEqual(expect.any(String));
    });

    it("une langue pleine ne bloque ni le français ni une autre langue", async (ctx) => {
      const db = exige(ctx);
      const { bookId, runId } = await livreEtRun(db, "60.00");
      const garde = creerGardeDepense(db, { bookId });
      await garde.reserver(demande(runId, 20n * D, { stepKey: "T1:en" }));
      for (const cle of ["E3:1", "T1:de"]) {
        await expect(garde.reserver(demande(runId, 10n * D, { stepKey: cle }))).resolves.toEqual(
          expect.any(String),
        );
      }
      const refus = await garde
        .reserver(demande(runId, D, { stepKey: "T4:en:tour:1" }))
        .catch((e: unknown) => e);
      expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    });

    it("juges et étapes d'une langue (T4, T5, J18, TRIBUNAL) comptent dans cette langue", async (ctx) => {
      const db = exige(ctx);
      const { bookId, runId } = await livreEtRun(db, "60.00");
      const garde = creerGardeDepense(db, { bookId });
      for (const cle of ["T4:en:tour:1", "T5:en", "J18:en", "TRIBUNAL:en"]) {
        await garde.reserver(demande(runId, 5n * D, { stepKey: cle }));
      }
      const refus = await garde
        .reserver(demande(runId, D, { stepKey: "T3:en:correction:1" }))
        .catch((e: unknown) => e);
      expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    });

    it("la réserve écrit la langue de la ligne", async (ctx) => {
      const db = exige(ctx);
      const { bookId, runId } = await livreEtRun(db, "60.00");
      const garde = creerGardeDepense(db, { bookId });
      const id = await garde.reserver(demande(runId, D, { stepKey: "T1:en" }));
      const ligne = await db.llmCall.findUniqueOrThrow({ where: { id } });
      expect(ligne.language).toBe("en");
    });
  });

  describe("arrêt d'argent : jamais de remise en route automatique", () => {
    it("un run arrêté pour `plafond` reste arrêté au réveil des pauses de quota", async (ctx) => {
      const db = exige(ctx);
      const { runId } = await livreEtRun(db, "10.00");
      await db.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });
      await mettreEnPauseSelonSortie(db, runId, {
        status: "paused_quota",
        reused: false,
        message: "Plafond de 10,00 $ atteint.",
        motifGarde: "plafond",
      });
      const apres = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
      expect(apres.status).toBe("paused_user");
      expect(apres.pausedReason).toContain("plafond");
      expect(apres.pausedReason).toContain("Plafond de 10,00 $ atteint.");

      const ajoute: unknown[] = [];
      const file = {
        add: async (...a: unknown[]) => ajoute.push(a),
        addBulk: async () => [],
        getJob: async () => null,
      };
      const files = new Map(
        (["llm", "render", "fabrication", "commands"] as const).map((n) => [n, file]),
      ) as never;
      const loin = new Date(Date.now() + 7 * 24 * 3_600_000);
      const rapport = await rearmerLesPausesQuota(
        { prisma: db, log: createLogger({ name: "t", level: "error" }) } as never,
        files,
        loin,
      );
      expect(rapport.find((l) => l.runId === runId)).toBeUndefined();
      expect(ajoute).toHaveLength(0);
      const encore = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
      expect(encore.status).toBe("paused_user");
    });

    for (const motif of ["plafond_absent", "modele_sans_prix"] as const) {
      it(`motif ${motif} : paused_user, motif enregistré`, async (ctx) => {
        const db = exige(ctx);
        const { runId } = await livreEtRun(db, "10.00");
        await db.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });
        await mettreEnPauseSelonSortie(db, runId, {
          status: "paused_quota",
          reused: false,
          message: "refus",
          motifGarde: motif,
        });
        const apres = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
        expect(apres.status).toBe("paused_user");
        expect(apres.pausedReason).toContain(motif);
      });
    }

    for (const motif of ["echeance", "commande_en_attente"] as const) {
      it(`motif ${motif} : paused_quota (le relais reprend, PR 48 point 1)`, async (ctx) => {
        const db = exige(ctx);
        const { runId } = await livreEtRun(db, "10.00");
        await db.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });
        await mettreEnPauseSelonSortie(db, runId, {
          status: "paused_quota",
          reused: false,
          message: "refus",
          motifGarde: motif,
        });
        const apres = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
        expect(apres.status).toBe("paused_quota");
      });
    }

    it("une fenêtre de quota fermée (sans motif) reste une pause réveillable", async (ctx) => {
      const db = exige(ctx);
      const { runId } = await livreEtRun(db, "10.00");
      await db.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });
      await mettreEnPauseSelonSortie(db, runId, {
        status: "paused_quota",
        reused: false,
        message: "fenêtre fermée",
      });
      expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
        "paused_quota",
      );
    });

    it("`reserve_impossible` (base en panne) reste une pause réveillable", async (ctx) => {
      const db = exige(ctx);
      const { runId } = await livreEtRun(db, "10.00");
      await db.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });
      await mettreEnPauseSelonSortie(db, runId, {
        status: "paused_quota",
        reused: false,
        message: "réserve",
        motifGarde: "reserve_impossible",
      });
      expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
        "paused_quota",
      );
    });
  });
});
