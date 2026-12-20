/**
 * LA COMMANDE « LANCER » DU MOTEUR contre une vraie base (3.3-b b1, D-203 §3).
 * Passerelle simulée, aucun appel payant. Sans base joignable chaque test s'arrête par `ctx.skip` et
 * apparaît IGNORÉ ; la porte de `gate.yml` exige qu'il ne le soit pas.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, type TestContext } from "vitest";
import { errorMessage, type Commande } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { creerMoteurPrisma } from "../../scripts/lib/ecrire-livre/moteur-prisma";
import { MESSAGE_BIOGRAPHIE_MANQUE } from "../../scripts/lib/livre-github/moteur";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let n = 0;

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
  } catch (erreur) {
    socleErreur = `socle de test indisponible : ${errorMessage(erreur)}`;
    prisma = undefined;
  }
}, 240_000);

// Base NEUVE à chaque test : sans seeds, sans livre (le cas de la première écriture sur GitHub).
beforeEach(async () => {
  if (prisma !== undefined) await resetTestDatabase(prisma);
});

afterAll(async () => {
  await prisma?.$disconnect();
});

const bio = { texte: "Camille écrit des guides pratiques.", versionFiche: 7 };

function lancer(surcharge: Record<string, unknown> = {}): Commande {
  n += 1;
  return {
    version: 1,
    id: `cmd-lancer-${n}`,
    livre: `livre-lancer-${n}`,
    type: "lancer",
    titre: "Dormir mieux, pas plus",
    sousTitre: null,
    auteur: "Camille Exemple",
    sujet: "Retrouver un sommeil réparateur sans médicament",
    lecteur: "Des adultes fatigués, curieux, sans connaissance médicale",
    typeLivre: "guide",
    style: "conversation",
    histoires: ["Une nuit de février où tout a changé."],
    longueurVisee: 40000,
    formatPapier: "6x9",
    paiement: "credits_api",
    plafondCentimes: 6000,
    biographie: bio,
    ...surcharge,
  } as unknown as Commande;
}

describe("moteur : lancer", () => {
  it("sans biographie : refus au message fixe, aucun livre, aucune graine, ligne en échec", async (ctx) => {
    const db = exige(ctx);
    const c = lancer({ biographie: undefined });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toBe(MESSAGE_BIOGRAPHIE_MANQUE);
    expect(r.runId).toBeNull();
    expect(await db.book.count()).toBe(0);
    expect(await db.mold.count()).toBe(0);
    const ligne = await db.commandQueue.findUniqueOrThrow({ where: { id: c.id } });
    expect(ligne.status).toBe("failed");
  });

  it("base neuve : les graines sont posées, le livre créé (titre intact, clarte-1), le run lancé avec le plafond", async (ctx) => {
    const db = exige(ctx);
    expect(await db.book.count()).toBe(0);
    const c = lancer({ titre: "Dormir mieux, pas plus", plafondCentimes: 4550 });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBeUndefined();
    expect(r.runId).not.toBeNull();
    expect(await db.mold.count()).toBeGreaterThan(0);
    const livre = await db.book.findUniqueOrThrow({
      where: { id: (c as { livre: string }).livre },
    });
    expect(livre.title).toBe("Dormir mieux, pas plus");
    expect(livre.checkpointToc).toBe(true);
    expect((livre.launchBrief as { chaine?: string }).chaine).toBe("clarte-1");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: r.runId ?? "" } });
    expect(run.status).toBe("running");
    expect(run.kind).toBe("full");
    expect(String(run.maxCostUsd)).toBe("45.5");
    const ligne = await db.commandQueue.findUniqueOrThrow({ where: { id: c.id } });
    expect(ligne.status).toBe("done");
  });

  for (const [nom, titre] of [
    ["accents, emoji et apostrophe typographique", "Café d\u2019été : l\u2019énergie retrouvée 🌙"],
    [
      "forme NFD (lettres + accents combinants)",
      "Cafe\u0301 d\u2019e\u0301te\u0301 : re\u0301ve ide\u0301al",
    ],
  ] as const) {
    it(`titre avec ${nom} : le titre en base est le titre NFC, sans autre changement`, async (ctx) => {
      const db = exige(ctx);
      const c = lancer({ titre });
      const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
      expect(r.refusee).toBeUndefined();
      const livre = await db.book.findUniqueOrThrow({
        where: { id: (c as { livre: string }).livre },
      });
      expect(livre.title).toBe(titre.normalize("NFC"));
    });
  }

  it("une base qui contient déjà un livre : les graines ne sont JAMAIS rejouées", async (ctx) => {
    const db = exige(ctx);
    const premier = lancer();
    await creerMoteurPrisma(db, null).appliquer(premier, 1);
    await db.mold.update({ where: { key: "guide" }, data: { name: "Nom modifié à la main" } });
    const second = lancer();
    const r = await creerMoteurPrisma(db, null).appliquer(second, 1);
    expect(r.refusee).toBeUndefined();
    expect((await db.mold.findUniqueOrThrow({ where: { key: "guide" } })).name).toBe(
      "Nom modifié à la main",
    );
    expect(await db.book.count()).toBe(2);
  });

  it("promesse chiffrée fausse : refus clair, titre jamais corrigé, aucun livre, aucun run", async (ctx) => {
    const db = exige(ctx);
    const c = lancer({ titre: "47 méthodes pour dormir", longueurVisee: 20000 });
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toMatch(/promet/);
    expect(await db.book.count()).toBe(0);
    expect(await db.pipelineRun.count()).toBe(0);
    expect((await db.commandQueue.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(
      "failed",
    );
  });

  it("rejeu (ligne « processing », livre et run présents) : rien n'est recréé, le run existant est repris", async (ctx) => {
    const db = exige(ctx);
    const c = lancer();
    const premier = await creerMoteurPrisma(db, null).appliquer(c, 1);
    // Le passage est mort avant d'avoir fini : la ligne reste « processing ».
    await db.commandQueue.update({ where: { id: c.id }, data: { status: "processing" } });
    const rejeu = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(rejeu.refusee).toBeUndefined();
    expect(rejeu.runId).toBe(premier.runId);
    expect(await db.book.count()).toBe(1);
    expect(await db.pipelineRun.count()).toBe(1);
  });

  it("rejeu (livre présent, aucun run) : seul le lancement est refait", async (ctx) => {
    const db = exige(ctx);
    const c = lancer();
    const premier = await creerMoteurPrisma(db, null).appliquer(c, 1);
    await db.pipelineRun.deleteMany({ where: { bookId: (c as { livre: string }).livre } });
    await db.commandQueue.update({ where: { id: c.id }, data: { status: "processing" } });
    const rejeu = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(rejeu.refusee).toBeUndefined();
    expect(rejeu.runId).not.toBeNull();
    expect(rejeu.runId).not.toBe(premier.runId);
    expect(await db.book.count()).toBe(1);
    expect(await db.pipelineRun.count()).toBe(1);
  });

  it("ligne neuve et livre déjà présent : « Ce livre existe déjà. »", async (ctx) => {
    const db = exige(ctx);
    const c = lancer();
    await creerMoteurPrisma(db, null).appliquer(c, 1);
    const autre = { ...(c as object), id: "cmd-autre-identifiant" } as unknown as Commande;
    const r = await creerMoteurPrisma(db, null).appliquer(autre, 1);
    expect(r.refusee).toBe(true);
    expect(r.message).toBe("Ce livre existe déjà.");
    expect(await db.book.count()).toBe(1);
    expect(await db.pipelineRun.count()).toBe(1);
  });

  it("une commande déjà traitée (« done ») est ignorée, rien n'est recréé", async (ctx) => {
    const db = exige(ctx);
    const c = lancer();
    await creerMoteurPrisma(db, null).appliquer(c, 1);
    const r = await creerMoteurPrisma(db, null).appliquer(c, 1);
    expect(r.deja).toBe(true);
    expect(await db.pipelineRun.count()).toBe(1);
  });
});
