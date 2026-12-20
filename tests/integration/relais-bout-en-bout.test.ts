/**
 * LE RELAIS DE BOUT EN BOUT (PR 48, second passage, point 5) — sur la vraie base, avec la VRAIE
 * garde (`creerGardeLivre`), le VRAI `driveRun` et une passerelle factice qui passe par la garde
 * avant chaque appel (comme la passerelle réelle). Aucun appel payant, aucun réseau.
 *
 * Prouvé : l'échéance puis une demande en attente mettent le run en `paused_quota` (raison à
 * code) ; le passage suivant reprend et termine sans refaire une étape déjà finie.
 * Sans base joignable chaque test est IGNORÉ ; la porte de `gate.yml` exige qu'il ne le soit pas.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage } from "@bookforge/shared";
import {
  ErreurGarde,
  createMockGateway,
  createPrismaJournal,
  type GardeDepense,
  type LlmGateway,
  type LlmRequest,
} from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "../../apps/worker/src/run";
import type { ExecutorDeps } from "../../apps/worker/src/execute";
import { creerMoteurPrisma } from "../../scripts/lib/ecrire-livre/moteur-prisma";
import {
  codeDeRaison,
  creerGardeLivre,
  echeancesDepuis,
  ecrireLivre,
  type DepsEcrireLivre,
  type Moteur,
} from "../../scripts/lib/ecrire-livre";

const log = createLogger({ name: "relais-bout-en-bout", level: "fatal" });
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

async function nouveauLivre(client: PrismaClient): Promise<{ livre: string; runId: string }> {
  compteur += 1;
  const persona = await client.authorPersona.findFirstOrThrow();
  const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });
  const book = await client.book.create({
    data: {
      title: `Livre relais n°${compteur}`,
      personaId: persona.id,
      moldId: mold.id,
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
  const lance = await launchRun(client, { bookId: book.id, until: ["DOUBLE-JURY"] });
  return { livre: book.id, runId: lance.runId };
}

/** Garde interne qui accorde toujours (le plafond d'argent est prouvé ailleurs, en 2.4). */
const accorde: GardeDepense = {
  dernierRefus: null,
  reserver: async () => "reserve",
  solder: async () => {},
};

/** Comme la passerelle réelle : la garde AVANT chaque appel, le solde APRÈS. */
function passerelleGardee(interne: LlmGateway, garde: GardeDepense): LlmGateway {
  return {
    async run<T>(requete: LlmRequest) {
      let id: string;
      try {
        id = await garde.reserver({
          ...(requete.meta.runId === undefined ? {} : { runId: requete.meta.runId }),
          ...(requete.meta.stepKey === undefined ? {} : { stepKey: requete.meta.stepKey }),
          promptKey: requete.promptKey,
          compte: "A",
          model: String(requete.model),
          montantMax: 1n,
        });
      } catch (erreur) {
        // Comme `LlmGateway.#classify` : un refus de la garde est un quota épuisé, avec son motif.
        if (!(erreur instanceof ErreurGarde)) throw erreur;
        return {
          ok: false as const,
          failure: {
            kind: "quota_exhausted" as const,
            message: erreur.message,
            motif: erreur.motifGarde,
          },
          usage: {
            durationMs: 0,
            resolvedModel: String(requete.model),
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        };
      }
      const r = await interne.run<T>(requete);
      await garde.solder(id, {
        cout: 0n,
        jetons: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 },
        recherchesWeb: 0,
        dureeMs: 0,
      });
      return r;
    },
  };
}

describe("le relais de bout en bout (vraie garde, vrai driveRun)", () => {
  it("échéance puis demande en attente : paused_quota avec code ; le passage suivant finit sans refaire une étape finie", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const mock = createMockGateway({ journal: createPrismaJournal(db) });
    const horloge = { t: 0 };
    let attend = false;
    const ech = echeancesDepuis(0);
    const sonde = { signal: () => false, verifier: async () => attend };
    const cmd = JSON.stringify({
      version: 1,
      id: `cmd-relais-${compteur}x`,
      livre,
      type: "reprendre",
    });

    /** Un passage : sa propre garde, sa propre passerelle, un `piloter` qui déclenche `evenement`. */
    function passage(evenement: (cle: string) => void): DepsEcrireLivre & { relais: number[] } {
      const garde = creerGardeLivre(accorde, { echeance: ech, maintenant: () => horloge.t, sonde });
      const executeur: ExecutorDeps = {
        prisma: db,
        gateway: passerelleGardee(mock, garde),
        templates: new Map(loadTemplates().map((t) => [t.key, t])),
        log,
      };
      const reel = creerMoteurPrisma(db, executeur);
      const moteur: Moteur = {
        ...reel,
        piloter: (rid, o) =>
          reel.piloter(rid, {
            stopBefore: (cle) => {
              evenement(cle);
              return o.stopBefore(cle);
            },
          }),
      };
      const relais: number[] = [];
      return {
        relais,
        moteur,
        garde,
        sonde,
        maintenant: () => horloge.t,
        relayer: async (p) => {
          relais.push(p);
        },
        force: new Promise<void>(() => {}),
      };
    }
    const entree = (n: number) => ({ livre, commande: cmd, echeance: ech, passage: n });

    // Passage 1 : l'échéance de 4 h 45 tombe avant le chapitre 2 (la limite d'étape de 5 h non).
    const p1 = passage((cle) => {
      if (cle === "E3:chapitre:2") horloge.t = ech.garde + 1;
    });
    const r1 = await ecrireLivre(p1, entree(1));
    expect(r1.issue).toBe("a_relancer");
    expect(p1.relais).toEqual([2]);
    const run1 = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run1.status).toBe("paused_quota");
    expect(codeDeRaison(run1.pausedReason)).toBe("echeance");

    // Passage 2 : horloge neuve ; une demande attend avant le chapitre 3.
    horloge.t = 0;
    const p2 = passage((cle) => {
      if (cle === "E3:chapitre:3") attend = true;
    });
    const r2 = await ecrireLivre(p2, entree(2));
    expect(r2.issue).toBe("commande_en_attente");
    expect(p2.relais).toEqual([]);
    const run2 = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run2.status).toBe("paused_quota");
    expect(codeDeRaison(run2.pausedReason)).toBe("commande_en_attente");

    const faites = await db.stepState.findMany({
      where: { runId, status: "done" },
      select: { stepKey: true },
    });
    expect(faites.length).toBeGreaterThan(0);
    const appels = async () =>
      Object.fromEntries(
        (
          await db.llmCall.groupBy({ by: ["stepKey"], where: { runId }, _count: { _all: true } })
        ).map((g) => [g.stepKey ?? "", g._count._all]),
      );
    const avant = await appels();

    // Passage 3 : plus rien n'attend, l'horloge est neuve : le livre se termine.
    attend = false;
    horloge.t = 0;
    const p3 = passage(() => {});
    const r3 = await ecrireLivre(p3, entree(3));
    expect(r3.issue).toBe("termine");
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "completed",
    );
    // Aucune étape déjà finie n'est refaite : aucun appel de plus pour elle.
    const apres = await appels();
    for (const { stepKey } of faites) expect(apres[stepKey]).toBe(avant[stepKey]);
    expect(await db.pipelineRun.count({ where: { bookId: livre } })).toBe(1);
  }, 300_000);
});
