/**
 * LE CONSOMMATEUR DE `CommandQueue` CONTRE UNE VRAIE BASE (docs/02 §3, docs/06 §4, docs/15).
 *
 * Trois choses ne peuvent PAS être prouvées sans PostgreSQL, et ce sont exactement les trois
 * qui coûtent cher quand elles sont fausses :
 *
 * - **la prise atomique.** « Une seule instance doit pouvoir prendre la ligne. » Deux
 *   workers qui prennent le même `start-run` lancent deux runs sur le même livre — deux DAG
 *   concurrents écrivant les mêmes chapitres. Un `SELECT` puis un `UPDATE` passe tous les
 *   tests séquentiels du monde et échoue exactement là.
 * - **la mécanique d'édition** (docs/15 §2) : la nouvelle édition existe, l'ancienne passe
 *   `superseded` À SA VALIDATION — et pas au lancement, sans quoi un run échoué laisserait
 *   l'édition publiée remplacée pour toujours — et reste EN BASE. Chaque édition naît avec
 *   son propre `campaignCode` (un code imprimé ne se recycle pas), et REPREND l'ASIN de la
 *   précédente, qui ne change pas d'une mise à jour à l'autre (docs/15 §2 bis).
 * - **le refus nommé.** Une charge utile invalide laisse une ligne `failed` ET une trace
 *   dans `AppEvent` avec la cause. Sans cette moitié-là, le bouton du Studio est muet.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : sans base joignable, chaque test
 * s'arrête par `ctx.skip(raison)` et apparaît IGNORÉ — jamais vert par absence.
 */

import { afterAll, beforeAll, describe, expect, it, vi, type TestContext } from "vitest";
import {
  buildRunPlan,
  campaignCodeSchema,
  createLogger,
  errorMessage,
  moldConfigSchema,
  type CommandPayload,
} from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import {
  prendreCommandeSuivante,
  reprendreLesCommandesAbandonnees,
  startCommandConsumer,
  traiterProchaineCommande,
  viderLaFileDeCommandes,
  type CommandDeps,
} from "./commands";
import { launchRun, markRun, optionsFromBook } from "./run";
import { diffParChapitre, indexDuChapitre, rafraichirChangelog } from "./editions";
import { positionDuChapitre } from "./persist";

/* ============================================================== mise en place */

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
let compteur = 0;

/** Les runs relancés par les commandes — l'injection remplace BullMQ (docs/06 §4). */
let relances: string[] = [];

function deps(): CommandDeps {
  if (prisma === undefined) throw new Error("base annoncée disponible mais client absent");
  return {
    prisma,
    log: createLogger({ name: "commands-integration", level: "fatal" }),
    relancer: async (runId) => {
      relances.push(runId);
    },
  };
}

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

/** Un livre neuf par test : le verrou « un seul run actif » rend les tests dépendants sinon. */
async function livre(client: PrismaClient, titre: string): Promise<string> {
  compteur += 1;
  const book = await client.book.create({
    data: {
      title: `${titre} n°${compteur}`,
      personaId: personaId ?? "",
      moldId: moldId ?? "",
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
  return book.id;
}

/** L'édition `1.0` d'un livre déjà généré — le point de départ de toute mise à jour. */
async function edition10(client: PrismaClient, bookId: string): Promise<string> {
  const edition = await client.edition.create({
    data: { bookId, language: "fr", versionLabel: "1.0", status: "ready" },
    select: { id: true },
  });
  return edition.id;
}

/** Les trois chapitres d'un livre de test, aux positions que la base attend (docs/04). */
async function chapitres(client: PrismaClient, bookId: string): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 1; index <= 3; index += 1) {
    const chapitre = await client.chapter.create({
      data: {
        bookId,
        language: "fr",
        position: positionDuChapitre(index),
        kind: "chapitre",
        title: `Chapitre ${index}`,
      },
      select: { id: true },
    });
    ids.push(chapitre.id);
  }
  return ids;
}

async function poser(client: PrismaClient, payload: CommandPayload): Promise<string> {
  const ligne = await client.commandQueue.create({
    data: { command: payload.command, payload: payload as never, status: "pending" },
    select: { id: true },
  });
  return ligne.id;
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
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    socleErreur = "base de test injoignable après migration";
    return;
  }
  personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
  moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ====================================================== 1. la prise de ligne */

describe("prise ATOMIQUE d'une commande (docs/06 §4)", () => {
  it("cinq prises SIMULTANÉES rendent cinq lignes DIFFÉRENTES", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "prise atomique");
    const ids = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      ids.add(await poser(client, { command: "pause-run", bookId }));
    }

    // Le scénario réel : deux workers (un redémarrage pendant que l'autre tourne) regardent
    // la file en même temps. Sans `FOR UPDATE SKIP LOCKED`, ils repartent avec la MÊME ligne.
    const prises = await Promise.all(
      Array.from({ length: 5 }, () => prendreCommandeSuivante(client)),
    );
    const prisesIds = prises
      .map((prise) => prise?.id)
      .filter((id): id is string => id !== undefined);

    expect(prisesIds).toHaveLength(5);
    expect(new Set(prisesIds).size).toBe(5);
    for (const id of prisesIds) expect(ids.has(id)).toBe(true);
    expect(
      await client.commandQueue.count({ where: { id: { in: [...ids] }, status: "processing" } }),
    ).toBe(5);
  });

  it("rend `undefined` quand la file est vide, sans lever", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    expect(await prendreCommandeSuivante(client)).toBeUndefined();
  });

  it("ne prend JAMAIS deux fois la même ligne, même en rafale", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "une seule prise");
    const id = await poser(client, { command: "pause-run", bookId });

    const prises = await Promise.all(
      Array.from({ length: 4 }, () => prendreCommandeSuivante(client)),
    );
    const gagnantes = prises.filter((prise) => prise !== undefined);
    expect(gagnantes).toHaveLength(1);
    expect(gagnantes[0]?.id).toBe(id);
  });
});

/* ================================================= 2. le refus, jamais silencieux */

describe("charge utile refusée — `failed` AVEC sa cause (docs/18 §3)", () => {
  it("marque la ligne `failed` et écrit la cause dans le journal", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const ligne = await client.commandQueue.create({
      // Le vocabulaire du Studio d'avant D-032 : un nom qui n'existe pas au contrat partagé.
      data: { command: "run.start", payload: { command: "run.start" }, status: "pending" },
      select: { id: true },
    });

    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.row.id).toBe(ligne.id);
    expect(traitee?.outcome.status).toBe("failed");

    const apres = await client.commandQueue.findUniqueOrThrow({ where: { id: ligne.id } });
    expect(apres.status).toBe("failed");

    const journal = await client.appEvent.findFirst({
      where: { scope: "commands", level: "error" },
      orderBy: { createdAt: "desc" },
    });
    expect(journal).not.toBeNull();
    expect(journal?.message).toMatch(/charge utile refusée/i);
    // La cause est LISIBLE : sans elle, le carré rouge de l'UI n'explique rien.
    expect(JSON.stringify(journal?.data)).toContain(ligne.id);
  });

  it("ne laisse JAMAIS une ligne en `processing` après un échec d'exécution", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    // Livre inexistant : `launchRun` lève, et le filet doit refermer la ligne.
    const id = await poser(client, { command: "start-run", bookId: "livre_qui_n_existe_pas" });

    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/introuvable/i);
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe("failed");
  });
});

/* ================================================== 3. start-run et les éditions */

describe("start-run (docs/06 §2, docs/15 §1)", () => {
  it("lance un run complet, pose le code de campagne de l'édition 1.0 et relance le moteur", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "run complet");
    relances = [];
    await poser(client, { command: "start-run", bookId });

    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    expect(run.kind).toBe("full");
    expect(run.status).toBe("running");
    expect(relances).toEqual([run.id]);

    // docs/15 §2 bis : CHAQUE édition naît avec son code, la première comprise.
    const edition = await client.edition.findFirstOrThrow({ where: { bookId } });
    expect(edition.versionLabel).toBe("1.0");
    expect(campaignCodeSchema.safeParse(edition.campaignCode).success).toBe(true);
  });

  it("REFUSE un second run sur un livre déjà occupé (docs/04 §3)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "verrou du livre");
    await launchRun(client, { bookId });

    await poser(client, { command: "start-run", bookId });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/un seul run actif/i);
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
  });

  it("une mise à jour crée l'édition SUIVANTE ; l'ancienne RESTE, et reste courante", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "mise à jour de chapitre");
    const ancienneId = await edition10(client, bookId);

    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [2] },
    });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    const ancienne = await client.edition.findUniqueOrThrow({ where: { id: ancienneId } });
    // « L'ancienne passe `superseded`, JAMAIS supprimée » (docs/15 §2) — mais pas au
    // LANCEMENT. Tant que la 1.1 n'est pas validée, elle n'existe pas pour un lecteur, et
    // l'édition à montrer reste la 1.0. Le statut était posé dans la transaction de
    // lancement : un run échoué laissait alors l'édition publiée remplacée pour toujours.
    expect(ancienne.status, "l'édition d'avant reste courante tant que rien n'est validé").toBe(
      "ready",
    );
    expect(ancienne.deletedAt).toBeNull();

    const nouvelle = await client.edition.findFirstOrThrow({
      where: { bookId, versionLabel: "1.1" },
    });
    expect(nouvelle.status).toBe("building");
    expect(campaignCodeSchema.safeParse(nouvelle.campaignCode).success).toBe(true);
    expect(nouvelle.campaignCode).not.toBe(ancienne.campaignCode);
    // Le changelog naît avec l'édition : la fabrication passe avant le checkpoint, et un
    // champ nul y imprimerait « Première édition. » sur une 1.1 (docs/13 §3 bis).
    expect(nouvelle.changelog).toContain("update-chapter");

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    expect(run.kind).toBe("update-chapter");
    expect(run.editionId).toBe(nouvelle.id);
  });

  it("un run de mise à jour ÉCHOUÉ ne remplace PAS l'édition publiée (docs/15 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "mise à jour échouée");
    const publiee = await client.edition.create({
      data: {
        bookId,
        language: "fr",
        versionLabel: "1.0",
        status: "published",
        publishedAt: new Date("2026-07-01T09:00:00Z"),
        asin: "B0LOT9FAIL",
      },
      select: { id: true },
    });

    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [2] },
    });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    // Le chemin réel : l'étape tombe trois fois, la branche est cassée, le run se conclut
    // `failed`. Personne ne revient jamais sur ce qui a été écrit au lancement.
    await markRun(client, run.id, "failed");

    const apres = await client.edition.findUniqueOrThrow({ where: { id: publiee.id } });
    expect(apres.status, "l'édition publiée ne doit pas être remplacée par une édition morte").toBe(
      "published",
    );

    // Et la mise à jour suivante repart de la 1.0, pas du cadavre : le numéro se déduit de
    // l'édition VIVANTE. Reprendre la 1.1 morte enchaînerait les éditions sur une version
    // qui n'a jamais eu un fichier.
    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [2] },
    });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    const editions = await client.edition.findMany({
      where: { bookId },
      orderBy: { createdAt: "asc" },
      select: { versionLabel: true, status: true, asin: true },
    });
    expect(editions.map((edition) => edition.versionLabel)).toEqual(["1.0", "1.1", "1.2"]);
    expect(editions[2]?.asin, "l'ASIN suit la lignée VIVANTE").toBe("B0LOT9FAIL");
  });

  it("l'édition suivante REPREND l'ASIN, l'URL et l'ISBN — jamais le code de campagne", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "report du retour de publication");
    const ancienne = await client.edition.create({
      data: {
        bookId,
        language: "fr",
        versionLabel: "1.0",
        status: "published",
        publishedAt: new Date("2026-06-15T09:00:00Z"),
        webPublishedAt: new Date("2026-06-16T09:00:00Z"),
        asin: "B0LOT9ASIN",
        amazonUrl: "https://www.amazon.fr/dp/B0LOT9ASIN",
        printIsbn: "9782123456803",
        campaignCode: "abcde23456",
      },
    });

    await poser(client, { command: "start-run", bookId, runKind: "refabricate" });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");

    const nouvelle = await client.edition.findFirstOrThrow({
      where: { bookId, versionLabel: "1.1" },
    });
    // docs/15 §2 : « l'ASIN NE CHANGE PAS lors d'une mise à jour » — chez KDP, une mise à
    // jour remplace le fichier d'un titre déjà en ligne. Sans le report, chaque édition
    // repartait « paquet web incomplet » (docs/13 §3 bis) : le bouton d'achat de la page
    // produit perdait sa destination et l'écran redemandait une donnée déjà saisie.
    expect(nouvelle.asin).toBe(ancienne.asin);
    expect(nouvelle.amazonUrl).toBe(ancienne.amazonUrl);
    expect(nouvelle.printIsbn).toBe(ancienne.printIsbn);
    // Le code de campagne, LUI, ne se reporte JAMAIS (docs/15 §2 bis) : il désigne une
    // édition et une seule, et des exemplaires papier circulent avec celui de la 1.0.
    expect(nouvelle.campaignCode).not.toBe(ancienne.campaignCode);
    expect(campaignCodeSchema.safeParse(nouvelle.campaignCode).success).toBe(true);
    // Ni la publication ni la mise en ligne ne se reportent : cette édition-ci n'est ni
    // publiée ni en ligne, et le prétendre ferait disparaître le rappel de mise à jour KDP.
    expect(nouvelle.publishedAt).toBeNull();
    expect(nouvelle.webPublishedAt).toBeNull();
  });

  it("start-run : la réserve sur la consigne dit la vérité selon le kind (PR 22 §8)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    // update-chapter + chapitres visés : la consigne dirige la réécriture, aucune réserve.
    const dirige = await livre(client, "consigne qui dirige");
    await edition10(client, dirige);
    await chapitres(client, dirige);
    await poser(client, {
      command: "start-run",
      bookId: dirige,
      runKind: "update-chapter",
      scope: { chapterPositions: [2], reason: "Plus concret." },
    });
    const a = await traiterProchaineCommande(deps());
    expect(a?.outcome.reserves?.join(" ") ?? "").not.toMatch(/ne la dirige pas|pas encore/i);

    // Un autre kind : la consigne est archivée seulement, et la phrase le dit sans se tromper.
    const archivee = await livre(client, "consigne archivée");
    await edition10(client, archivee);
    await chapitres(client, archivee);
    await poser(client, {
      command: "start-run",
      bookId: archivee,
      runKind: "refresh-facts",
      scope: { chapterPositions: [2], reason: "Vérifier les prix." },
    });
    const b = await traiterProchaineCommande(deps());
    const reserve = b?.outcome.reserves?.join(" ") ?? "";
    expect(reserve).toMatch(/archivée/);
    expect(reserve).toMatch(/update-chapter/);
    expect(reserve).not.toMatch(/W1-W3/);
  });

  it("le plan d'une mise à jour est PARTIEL — c'est la promesse chiffrée de docs/15 §2", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "plan partiel");
    await edition10(client, bookId);

    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [2] },
    });
    await traiterProchaineCommande(deps());

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    const book = await client.book.findUniqueOrThrow({
      where: { id: bookId },
      include: { mold: true },
    });
    const complet = buildRunPlan({
      options: optionsFromBook(book),
      mold: moldConfigSchema.parse(book.mold.config),
    });
    const etapes = await client.stepState.count({ where: { runId: run.id } });

    // « Une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota. »
    expect(etapes).toBeGreaterThan(0);
    expect(etapes).toBeLessThan(complet.steps.length);
    // La recherche et l'architecture ne sont PAS refaites : elles ont déjà produit leurs
    // artefacts. Ce sont les DESCENDANTS du chapitre qui repartent.
    const cles = (
      await client.stepState.findMany({ where: { runId: run.id }, select: { stepKey: true } })
    ).map((etat) => etat.stepKey);
    expect(cles).toContain("E3:chapitre:2");
    expect(cles).not.toContain("R2");
    expect(cles).not.toContain("A1:1");
  });

  it("refuse une mise à jour de chapitre qui ne nomme aucun chapitre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "mise à jour sans cible");
    await edition10(client, bookId);

    await poser(client, { command: "start-run", bookId, runKind: "update-chapter" });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/au moins un chapitre/i);
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(0);
    // Aucune édition n'a été créée : un refus ne doit rien laisser derrière lui.
    expect(await client.edition.count({ where: { bookId } })).toBe(1);
  });

  it("refuse une mise à jour sur un livre qui n'a jamais été généré", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "jamais généré");

    await poser(client, { command: "start-run", bookId, runKind: "refabricate" });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/aucune édition/i);
  });

  it("les codes de campagne ne sont JAMAIS réutilisés (docs/15 §2 bis)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "codes jamais recyclés");
    await edition10(client, bookId);

    for (let tour = 0; tour < 3; tour += 1) {
      await poser(client, { command: "start-run", bookId, runKind: "refabricate" });
      const traitee = await traiterProchaineCommande(deps());
      expect(traitee?.outcome.status).toBe("done");
      // Le run doit être terminé pour libérer le verrou du livre avant le tour suivant.
      const run = await client.pipelineRun.findFirstOrThrow({
        where: { bookId, status: "running" },
      });
      await markRun(client, run.id, "completed");
    }

    const editions = await client.edition.findMany({
      where: { bookId },
      orderBy: { createdAt: "asc" },
    });
    expect(editions.map((edition) => edition.versionLabel)).toEqual(["1.0", "1.1", "1.2", "1.3"]);
    const codes = editions.map((edition) => edition.campaignCode).filter((code) => code !== null);
    expect(new Set(codes).size).toBe(codes.length);
    // Toutes conservées : « ni réutilisés ni retirés ».
    expect(editions).toHaveLength(4);
    // Et AUCUNE n'est encore remplacée : quatre runs lancés, zéro édition validée. Le
    // `superseded` suit la validation, pas le lancement — sinon trois éditions vides
    // auraient déjà chassé la 1.0 du catalogue sans qu'un seul fichier soit sorti.
    expect(editions.filter((edition) => edition.status === "superseded")).toHaveLength(0);
  });
});

/* ========================================================= 4. pause / reprise / annulation */

describe("pause, reprise et annulation d'un run (docs/06 §5)", () => {
  it("met en pause, reprend, puis annule — dans cet ordre et sans jamais perdre le run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "cycle de vie");
    const { runId } = await launchRun(client, { bookId });
    relances = [];

    await poser(client, { command: "pause-run", bookId, runId, note: "je relis le sommaire" });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    let run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_user");
    expect(run.pausedReason).toContain("je relis le sommaire");

    await poser(client, { command: "resume-run", runId });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("running");
    // La reprise ne sert à rien si personne ne relance le moteur.
    expect(relances).toContain(runId);

    await poser(client, { command: "cancel-run", runId });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("cancelled");
    // Les artefacts restent : annuler libère le verrou, ça n'efface rien.
    expect(await client.stepState.count({ where: { runId } })).toBeGreaterThan(0);
  });

  it("refuse de mettre en pause un run terminé plutôt que de le prétendre gelé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "pause impossible");
    const { runId } = await launchRun(client, { bookId });
    await markRun(client, runId, "completed");

    await poser(client, { command: "pause-run", runId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/completed/);
  });

  it("DIT qu'une pause utilisateur ne se superpose pas à une pause quota", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "pause sur pause");
    const { runId } = await launchRun(client, { bookId });
    await markRun(client, runId, "paused_quota", "quota épuisé");

    await poser(client, { command: "pause-run", runId });
    const traitee = await traiterProchaineCommande(deps());
    // Ni un mensonge (`done`) ni un échec : les deux pauses ont des reprises différentes,
    // et l'utilisateur doit savoir que celle-ci se lèvera toute seule.
    expect(traitee?.outcome.status).toBe("partial");
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/annulez/i);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_quota",
    );
  });

  it("refuse de reprendre un run annulé — un run fini ne repart pas (docs/06 §1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "reprise impossible");
    const { runId } = await launchRun(client, { bookId });
    await markRun(client, runId, "cancelled");

    await poser(client, { command: "resume-run", runId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/ne repart pas/i);
  });

  /**
   * LA REPRISE CHIRURGICALE D'UN RUN `failed`.
   *
   * Le 2026-08-12, un run de 126 étapes terminées est mort sur une limite hebdomadaire
   * d'abonnement — une cause EXTÉRIEURE au livre, qui se lève d'elle-même trois jours plus
   * tard. `resume-run` refusait le statut `failed` : la seule issue était un livre neuf et
   * quarante minutes de replay, ou une recette SQL à la main (DECISIONS, run 7).
   *
   * Tout l'état vit dans `StepState`, et la reprise relit tout depuis la base : le statut
   * `failed` n'était donc pas une impossibilité technique, seulement une porte fermée.
   */
  it("REPREND un run `failed` sans repayer une seule étape acquise", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "reprise après échec");
    const { runId } = await launchRun(client, { bookId });
    relances = [];

    // Le décor du run mort : une étape acquise, une étape échouée, une restée en vol.
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
      data: { status: "done", attempt: 1, output: { fait: true } },
    });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S2" } },
      data: { status: "failed", attempt: 3, error: "quota épuisé" },
    });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S3" } },
      data: { status: "running", attempt: 1 },
    });
    await markRun(client, runId, "failed");

    await poser(client, { command: "resume-run", runId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("running");
    expect(relances).toContain(runId);

    // CE QUI COMPTE : l'étape acquise n'est pas retouchée — c'est elle qu'on refuse de repayer.
    const s1 = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
    });
    expect(s1.status).toBe("done");
    expect(s1.output).toEqual({ fait: true });

    // L'échouée et celle restée en vol repartent PROPRES : sans quoi la première retombe
    // aussitôt sur son plafond de tentatives, et la seconde reste orpheline pour toujours.
    for (const stepKey of ["S2", "S3"]) {
      const etape = await client.stepState.findUniqueOrThrow({
        where: { runId_stepKey: { runId, stepKey } },
      });
      expect(etape.status, stepKey).toBe("pending");
      expect(etape.attempt, stepKey).toBe(0);
      expect(etape.error, stepKey).toBeNull();
    }
  });

  it("REFUSE de reprendre un run échoué quand le livre a déjà repris avec un run neuf", async (ctx) => {
    // `failed` ne tient pas le verrou « un seul run actif par livre » : c'est ce qui permet
    // d'en lancer un neuf après un échec. Reprendre l'ancien pendant que le neuf tourne
    // ferait DEUX DAG concurrents écrivant les mêmes chapitres — la corruption silencieuse
    // que docs/04 §3 interdit. La base le refuserait ; on veut une phrase lisible avant.
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "reprise concurrente");
    const { runId: ancien } = await launchRun(client, { bookId });
    await markRun(client, ancien, "failed");
    const { runId: neuf } = await launchRun(client, { bookId });

    await poser(client, { command: "resume-run", runId: ancien });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toContain(neuf);

    // L'ancien n'a pas bougé, et le neuf non plus : le refus ne casse rien au passage.
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: ancien } })).status).toBe(
      "failed",
    );
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: neuf } })).status).toBe(
      "running",
    );
  });

  it("refuse toujours de reprendre un run TERMINÉ — `failed` n'est pas `completed`", async (ctx) => {
    // La porte ouverte au-dessus est étroite et le reste : un run allé au bout n'a rien à
    // reprendre, et le rouvrir écrirait par-dessus un livre déjà rendu.
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "reprise d'un run terminé");
    const { runId } = await launchRun(client, { bookId });
    await markRun(client, runId, "completed");

    await poser(client, { command: "resume-run", runId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/ne repart pas/i);
  });
});

/* ================================================================ 5. retry-step */

describe("retry-step — le bouton « réessayer cette étape » (docs/06 §5)", () => {
  it("remet l'étape en attente ET le compteur de tentatives à zéro", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "réessayer une étape");
    const { runId } = await launchRun(client, { bookId });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
      data: { status: "failed", attempt: 3, error: "trois fois de suite" },
    });
    relances = [];

    await poser(client, { command: "retry-step", runId, stepKey: "S1" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
    });
    expect(etat.status).toBe("pending");
    // Sans la remise à zéro, l'étape repartirait au seuil et se déclarerait `failed` au
    // premier accroc : le bouton aurait l'air cassé.
    expect(etat.attempt).toBe(0);
    expect(relances).toContain(runId);
  });

  it("REFUSE de relancer une étape en cours — l'appel serait payé deux fois", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "étape en vol");
    const { runId } = await launchRun(client, { bookId });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
      data: { status: "running", startedAt: new Date() },
    });

    await poser(client, { command: "retry-step", runId, stepKey: "S1" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/deux fois/i);
  });

  it("DIT que l'étape ne repartira qu'à la reprise si le run est en pause", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "réessai en pause");
    const { runId } = await launchRun(client, { bookId });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "S1" } },
      data: { status: "failed", attempt: 3 },
    });
    await markRun(client, runId, "paused_user", "pause");

    await poser(client, { command: "retry-step", runId, stepKey: "S1" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("partial");
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/reprise du run/i);
  });

  it("refuse une étape qui n'appartient pas au run", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "étape inconnue");
    const { runId } = await launchRun(client, { bookId });

    await poser(client, { command: "retry-step", runId, stepKey: "ETAPE-INVENTEE" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/jamais été planifiée/i);
  });
});

/* ======================================================= 6. regenerate-chapter */

describe("regenerate-chapter — la réécriture ciblée (docs/15 §1)", () => {
  it("lance un run `update-chapter` sur le BON chapitre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "régénérer un chapitre");
    await edition10(client, bookId);
    await chapitres(client, bookId);

    await poser(client, {
      command: "regenerate-chapter",
      bookId,
      chapterPosition: positionDuChapitre(2),
      note: "Le passage sur les prix est faux depuis janvier.",
    });
    const traitee = await traiterProchaineCommande(deps());

    // La consigne atteint les gabarits (3.5-a) : plus de réserve, et la remarque est dans le scope.
    expect(traitee?.outcome.status).toBe("done");
    expect(traitee?.outcome.reserves?.join(" ") ?? "").not.toMatch(/consigne/i);

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    expect(run.kind).toBe("update-chapter");
    expect(run.scope).toMatchObject({
      chapterPositions: [2],
      reason: "Le passage sur les prix est faux depuis janvier.",
      remarques: [
        {
          cible: "chapitre",
          chapitre: 2,
          texte: "Le passage sur les prix est faux depuis janvier.",
        },
      ],
    });
    const cles = (
      await client.stepState.findMany({ where: { runId: run.id }, select: { stepKey: true } })
    ).map((etat) => etat.stepKey);
    // Position 3 en base = chapitre 2 du plan. Confondre les deux réécrirait le mauvais texte.
    expect(indexDuChapitre(positionDuChapitre(2))).toBe(2);
    expect(cles).toContain("E3:chapitre:2");
    expect(cles).not.toContain("E3:chapitre:1");
  });

  it("refuse de « régénérer » une pièce qui n'est pas un chapitre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "régénérer l'introduction");
    await edition10(client, bookId);
    await client.chapter.create({
      data: { bookId, language: "fr", position: 1, kind: "introduction", title: "Introduction" },
    });

    await poser(client, { command: "regenerate-chapter", bookId, chapterPosition: 1 });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/introduction/);
  });

  it("refuse une position qui n'existe pas dans ce livre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "position forgée");
    await edition10(client, bookId);

    await poser(client, { command: "regenerate-chapter", bookId, chapterPosition: 99 });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/aucune pièce/i);
  });
});

/* ====================================================== 7. approve-checkpoint */

/** Un run complet arrêté à son point de contrôle final, comme au vrai bout d'un livre. */
async function runAuCheckpoint(
  client: PrismaClient,
  bookId: string,
): Promise<{ runId: string; editionId: string }> {
  const { runId } = await launchRun(client, { bookId });
  await client.stepState.updateMany({
    where: { runId, stepKey: { not: "CHECKPOINT-FINAL" } },
    data: { status: "done" },
  });
  await markRun(client, runId, "paused_user", "attente de validation humaine (ADR-9)");
  const run = await client.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { editionId: true },
  });
  if (run.editionId === null) throw new Error("run sans édition");
  return { runId, editionId: run.editionId };
}

describe("approve-checkpoint — l'écran le plus important (docs/14 §2, ADR-9)", () => {
  it("ACCEPTER franchit la porte, repart et fait passer l'édition en `ready`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "validation finale");
    const { runId, editionId } = await runAuCheckpoint(client, bookId);
    relances = [];

    await poser(client, { command: "approve-checkpoint", bookId, editionId, decision: "accept" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    const porte = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "CHECKPOINT-FINAL" } },
    });
    // `pending → done` est illégal : la porte passe par `running`, ce qui est la vérité —
    // c'est l'humain qui l'exécute.
    expect(porte.status).toBe("done");
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
    expect(relances).toContain(runId);

    const edition = await client.edition.findUniqueOrThrow({ where: { id: editionId } });
    expect(edition.status).toBe("ready");
    // docs/15 §2 : le changelog est GÉNÉRÉ à partir du diff par chapitre.
    expect(edition.changelog).toContain("ce qui change");
    expect((await client.book.findUniqueOrThrow({ where: { id: bookId } })).status).toBe("ready");
  });

  it("VALIDER une mise à jour fait passer l'édition précédente en `superseded` (docs/15 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "bascule à la validation");
    const publiee = await client.edition.create({
      data: {
        bookId,
        language: "fr",
        versionLabel: "1.0",
        status: "published",
        publishedAt: new Date("2026-05-01T09:00:00Z"),
      },
      select: { id: true },
    });

    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [2] },
    });
    expect((await traiterProchaineCommande(deps()))?.outcome.status).toBe("done");
    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    const suivanteId = run.editionId ?? "";
    await client.stepState.updateMany({
      where: { runId: run.id, stepKey: { not: "CHECKPOINT-FINAL" } },
      data: { status: "done" },
    });
    // AVANT la validation : la 1.0 est toujours l'édition publiée du livre. Tout le run a
    // beau être passé, tant qu'un humain n'a pas décidé, il n'existe pas d'édition plus
    // récente — c'est ce que `superseded` affirme, et il serait faux ici.
    expect(
      (await client.edition.findUniqueOrThrow({ where: { id: publiee.id } })).status,
      "rien n'est validé : la 1.0 reste publiée",
    ).toBe("published");

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId: suivanteId,
      decision: "accept",
    });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    // La bascule a bien lieu — elle a seulement changé de MOMENT. « L'ancienne passe
    // `superseded` » (docs/15 §2) devient vrai quand il existe réellement une plus récente,
    // c'est-à-dire quand un humain l'a validée. Sans ce chaînage, la correction du défaut
    // aurait supprimé la mécanique d'édition au lieu de la réparer.
    expect(
      (await client.edition.findUniqueOrThrow({ where: { id: suivanteId } })).status,
      "l'édition validée passe `ready`",
    ).toBe("ready");
    expect(
      (await client.edition.findUniqueOrThrow({ where: { id: publiee.id } })).status,
      "la 1.0 est remplacée — mais seulement maintenant",
    ).toBe("superseded");
  });

  it("NE FRANCHIT PAS le checkpoint final d'un livre dont les chapitres ne sont pas écrits", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "checkpoint prématuré");
    const { runId } = await launchRun(client, { bookId });
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { editionId: true },
    });

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId: run.editionId ?? "",
      decision: "accept",
    });
    const traitee = await traiterProchaineCommande(deps());

    // Aucune dépendance n'est réglée : la porte n'est pas atteinte, et la commande le DIT
    // au lieu de marquer `done` une étape dont rien n'a été produit.
    expect(traitee?.outcome.status).toBe("partial");
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/aucune étape de point de contrôle/i);
    expect(
      (
        await client.stepState.findUniqueOrThrow({
          where: { runId_stepKey: { runId, stepKey: "CHECKPOINT-FINAL" } },
        })
      ).status,
    ).toBe("pending");

    // CE QUI MANQUAIT, et c'était le vrai dégât. Le test s'arrêtait à l'étape ; il ne
    // regardait ni l'édition ni le livre. Or `porte === undefined` couvrait DEUX
    // situations opposées — « c'est le point de contrôle final » et « aucune porte n'était
    // franchissable » — et le code posait `ready` dans les deux cas. Un run qui échoue en
    // arrière-plan pendant que l'écran est ouvert, un clic sur « valider », et le livre
    // partait « prêt à publier » sans un seul chapitre écrit.
    expect(
      (await client.edition.findUniqueOrThrow({ where: { id: run.editionId ?? "" } })).status,
      "l'édition ne doit PAS être prête : aucun chapitre n'est écrit",
    ).not.toBe("ready");
    expect(
      (await client.book.findUniqueOrThrow({ where: { id: bookId } })).status,
      "le livre ne doit PAS être prêt : aucun chapitre n'est écrit",
    ).not.toBe("ready");
    // Et la réserve doit le DIRE : « décision enregistrée » n'est pas « livre validé ».
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/n'a PAS été déclarée prête/i);
  });

  it("REFUSER annule le run refusé et ouvre une édition de reprise sur les pièces visées", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "checkpoint refusé");
    const ids = await chapitres(client, bookId);
    const { runId, editionId } = await runAuCheckpoint(client, bookId);

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Le chapitre 2 promet une méthode et n'en donne pas.",
      targets: [ids[1] ?? ""],
    });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("partial");

    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "cancelled",
    );
    // L'édition refusée n'est pas effacée : elle passe `superseded` (docs/15 §2).
    const refusee = await client.edition.findUniqueOrThrow({ where: { id: editionId } });
    expect(refusee.status).toBe("superseded");

    const reprise = await client.pipelineRun.findFirstOrThrow({
      where: { bookId, kind: "update-chapter" },
    });
    expect(reprise.scope).toMatchObject({ chapterPositions: [2] });
    expect(reprise.scope).toMatchObject({
      reason: "Le chapitre 2 promet une méthode et n'en donne pas.",
    });
  });

  it("REFUSE une cible qui n'appartient pas au livre plutôt que de réécrire « ce qu'on a reconnu »", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "cible forgée");
    const ids = await chapitres(client, bookId);
    const { editionId } = await runAuCheckpoint(client, bookId);

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "à reprendre",
      targets: [ids[0] ?? "", "chapitre_d_un_autre_livre"],
    });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/pas celui qui a été demandé/i);
    // Rien n'a bougé : ni run annulé, ni édition créée.
    expect(await client.edition.count({ where: { bookId } })).toBe(1);
  });

  it("une note de 6 000 signes est refusée AVANT d'annuler le run actif : rien n'est écrit (PR 22 §1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "note trop longue");
    const ids = await chapitres(client, bookId);
    const { runId, editionId } = await runAuCheckpoint(client, bookId);

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "x".repeat(6000),
      targets: [ids[0] ?? ""],
    });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/5 000 caractères/);
    // Le run actif N'EST PAS annulé : l'auteur peut raccourcir sa note et renvoyer.
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
    expect((await client.edition.findUniqueOrThrow({ where: { id: editionId } })).status).not.toBe(
      "superseded",
    );
    expect(await client.pipelineRun.count({ where: { bookId, kind: "update-chapter" } })).toBe(0);
    expect(await client.edition.count({ where: { bookId } })).toBe(1);
  });

  it("une remarque visant plus de 50 chapitres est refusée avant toute écriture, avec une phrase claire (PR 22 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "cinquante et un chapitres");
    await client.chapter.createMany({
      data: Array.from({ length: 51 }, (_, i) => ({
        bookId,
        language: "fr",
        position: positionDuChapitre(i + 1),
        kind: "chapitre",
        title: `Chapitre ${i + 1}`,
      })),
    });
    const { runId, editionId } = await runAuCheckpoint(client, bookId);
    // Depuis 3.5-b, un refus au livre fini nomme ses chapitres : ici, les 51.
    const tous = await client.chapter.findMany({
      where: { bookId, kind: "chapitre" },
      select: { id: true },
    });

    await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Tout est trop long.",
      targets: tous.map((c) => c.id),
    });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/51 chapitres/);
    expect(traitee?.outcome.message).toMatch(/50/);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
    expect(await client.pipelineRun.count({ where: { bookId, kind: "update-chapter" } })).toBe(0);
  });

  it("une commande rejouée après un arrêt brutal ne crée ni second run ni remarque en double (PR 22 §4)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "commande rejouée");
    const ids = await chapitres(client, bookId);
    const { editionId } = await runAuCheckpoint(client, bookId);

    const ligne = await poser(client, {
      command: "approve-checkpoint",
      bookId,
      editionId,
      decision: "reject",
      note: "Plus concret.",
      targets: [ids[1] ?? ""],
    });
    await traiterProchaineCommande(deps());
    // Arrêt brutal : la ligne était `processing` quand le processus est mort, elle est reprise.
    await client.commandQueue.update({
      where: { id: ligne },
      data: { status: "pending", startedAt: null },
    });
    const rejouee = await traiterProchaineCommande(deps());

    expect(rejouee?.outcome.status).not.toBe("failed");
    const runs = await client.pipelineRun.findMany({ where: { bookId, kind: "update-chapter" } });
    expect(runs).toHaveLength(1);
    const remarques = (runs[0]?.scope as { remarques?: { id: string }[] }).remarques ?? [];
    expect(remarques.map((r) => r.id)).toEqual([`${ligne}:2`]);
  });
});

/* ======================================================= 8. arbitrate-verdict */

describe("arbitrate-verdict — l'arbitrage humain (docs/08 §2.3)", () => {
  async function verdictBloquant(client: PrismaClient, runId: string): Promise<string> {
    const verdict = await client.verdict.create({
      data: {
        runId,
        judgeKey: "J7-originalite",
        language: "fr",
        targetType: "chapter_version",
        targetId: "cible-1",
        loop: 3,
        score: 6.2,
        charges: { items: [] },
        passed: false,
      },
      select: { id: true },
    });
    return verdict.id;
  }

  it("ACCEPTER pose l'override et fait repartir le run gelé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "arbitrage accepté");
    const { runId } = await launchRun(client, { bookId });
    const verdictId = await verdictBloquant(client, runId);
    await markRun(client, runId, "paused_user", "arbitrage humain requis");
    relances = [];

    await poser(client, { command: "arbitrate-verdict", verdictId, decision: "accept" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");

    expect(
      (await client.verdict.findUniqueOrThrow({ where: { id: verdictId } })).humanOverride,
    ).toBe(true);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
    expect(relances).toContain(runId);
  });

  it("REFUSER ne force rien : le juge garde raison et le run reste gelé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "arbitrage refusé");
    const { runId } = await launchRun(client, { bookId });
    const verdictId = await verdictBloquant(client, runId);
    await markRun(client, runId, "paused_user", "arbitrage humain requis");

    await poser(client, { command: "arbitrate-verdict", verdictId, decision: "reject" });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");
    expect(traitee?.outcome.message).toMatch(/garde raison/i);

    // AUCUN abaissement automatique de seuil, jamais (docs/08 §2.3).
    expect(
      (await client.verdict.findUniqueOrThrow({ where: { id: verdictId } })).humanOverride,
    ).toBe(false);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
  });

  it("refuse un verdict introuvable", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await poser(client, {
      command: "arbitrate-verdict",
      verdictId: "verdict_inconnu",
      decision: "accept",
    });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/introuvable/i);
  });
});

/* ======================================================== 9. rebuild-exports */

describe("rebuild-exports — la re-fabrication de docs/15 §1", () => {
  it("lance un run `refabricate` qui n'appelle JAMAIS le modèle", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "re-fabrication");
    await edition10(client, bookId);

    await poser(client, { command: "rebuild-exports", bookId });
    const traitee = await traiterProchaineCommande(deps());
    // « 2 minutes, zéro LLM » : si le plan contenait une étape `llm`, le résultat serait
    // `partial` et le dirait — le quota serait dépensé là où l'utilisateur attend un rendu.
    expect(traitee?.outcome.status).toBe("done");

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    expect(run.kind).toBe("refabricate");
    const plan = run.plan as { steps: { queue: string }[] };
    expect(plan.steps.every((step) => step.queue !== "llm")).toBe(true);
  });

  it("retrouve le livre depuis l'édition quand la commande ne nomme que celle-ci", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "re-fabrication par édition");
    const editionId = await edition10(client, bookId);

    await poser(client, { command: "rebuild-exports", editionId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("done");
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
  });

  /**
   * LA COUVERTURE ENTRE DANS LA RE-FABRICATION (docs/15 §1, docs/11 §3).
   *
   * docs/15 §1 nomme « couverture changée » comme PREMIER cas d'usage du `refabricate`, et
   * le plan ne portait que la chaîne de livraison — qui LIT la couverture composée sans
   * jamais la recomposer. Une re-fabrication après changement de fond réécrivait donc l'EPUB
   * avec l'ancienne couverture, en deux minutes, sans un mot. Ce test échoue sur la version
   * d'avant : `livraison()` ne rendait que `FABRICATION:*`, `KIT-KDP:*`, `PAQUET-WEB:*` et
   * `CHECKPOINT-FINAL`.
   */
  it("le plan du `refabricate` porte l'étape COUVERTURE (docs/15 §1, docs/11 §3)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "re-fabrication avec couverture");
    await edition10(client, bookId);

    await poser(client, { command: "rebuild-exports", bookId });
    await traiterProchaineCommande(deps());

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    const plan = run.plan as { steps: { key: string; queue: string }[] };
    expect(plan.steps.map((step) => step.key)).toContain("COUVERTURE");
    // Et la promesse chiffrée tient : `COUVERTURE` est un RENDU, pas un appel.
    expect(plan.steps.every((step) => step.queue !== "llm")).toBe(true);
  });
});

/* ============================ 9 bis. import-cover-background (docs/11 §3) */

describe("import-cover-background — le fond importé entre dans le livre (docs/11 §3)", () => {
  /** Un `Asset` de fond et le `CoverDesign` qui le retient — ce que le Studio a déjà posé. */
  async function couvertureAvecFondImporte(
    client: PrismaClient,
    bookId: string,
    editionId: string,
  ): Promise<{ assetId: string; coverDesignId: string }> {
    const asset = await client.asset.create({
      data: {
        bookId,
        figKey: "fond-importe",
        type: "cover_bg",
        source: "upload",
        // Un chemin, pas un fichier : cette commande ne lit AUCUN octet — elle lance un run.
        filePath: "assets/couverture/fond-importe.png",
        approved: true,
      },
      select: { id: true },
    });
    const design = await client.coverDesign.create({
      data: { editionId, layers: {} as never, chosenBgAssetId: asset.id },
      select: { id: true },
    });
    return { assetId: asset.id, coverDesignId: design.id };
  }

  it("lance un run partiel qui RECOMPOSE la couverture et refabrique, sans un appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "fond importé");
    const editionId = await edition10(client, bookId);
    const { assetId } = await couvertureAvecFondImporte(client, bookId, editionId);

    await poser(client, { command: "import-cover-background", bookId, editionId, assetId });
    const traitee = await traiterProchaineCommande(deps());

    // `partial`, et jamais `done` : la couverture recomposée ne repasse PAS sous le regard
    // J11 (il appelle le modèle, docs/15 §1 promet « zéro LLM »). Un `done` laisserait croire
    // au contrôle complet de docs/11 §4.5.
    expect(traitee?.outcome.status).toBe("partial");
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/J11/);

    const run = await client.pipelineRun.findFirstOrThrow({ where: { bookId } });
    expect(run.kind).toBe("refabricate");
    const plan = run.plan as { steps: { key: string; queue: string }[] };
    const cles = plan.steps.map((step) => step.key);
    // Les deux moitiés de la commande : recomposer ET refabriquer.
    expect(cles).toContain("COUVERTURE");
    expect(cles.some((cle) => cle.startsWith("FABRICATION:"))).toBe(true);
    expect(plan.steps.every((step) => step.queue !== "llm")).toBe(true);
    // Le run est bien enfilé : sans cela, la commande annoncerait un travail que rien ne fait.
    expect(relances).toContain(run.id);
  });

  it("refuse un second run sur un livre déjà occupé (docs/04 §3)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "fond importé pendant un run");
    const editionId = await edition10(client, bookId);
    const { assetId } = await couvertureAvecFondImporte(client, bookId, editionId);
    await launchRun(client, { bookId, kind: "full" });

    await poser(client, { command: "import-cover-background", bookId, assetId });
    const traitee = await traiterProchaineCommande(deps());
    expect(traitee?.outcome.status).toBe("failed");
    expect(traitee?.outcome.message).toMatch(/un seul run actif/i);
    // Et rien n'a été créé : un refus ne laisse pas une édition orpheline derrière lui.
    expect(await client.pipelineRun.count({ where: { bookId } })).toBe(1);
  });
});

/* ==================================================== 10. la file dans son ensemble */

describe("vidage de la file", () => {
  it("traite les commandes dans l'ordre où elles ont été posées", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "ordre de la file");
    const { runId } = await launchRun(client, { bookId });

    // Pause puis reprise : dans le bon ordre le run tourne, dans l'autre il reste gelé.
    await poser(client, { command: "pause-run", runId });
    await poser(client, { command: "resume-run", runId });
    const traitees = await viderLaFileDeCommandes(deps());

    expect(traitees.map((traitee) => traitee.row.command)).toEqual(["pause-run", "resume-run"]);
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "running",
    );
    expect(await client.commandQueue.count({ where: { status: "pending" } })).toBe(0);
  });

  it("s'arrête au plafond au lieu de tourner indéfiniment", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "plafond de la file");
    for (let i = 0; i < 5; i += 1) await poser(client, { command: "pause-run", bookId });

    const traitees = await viderLaFileDeCommandes(deps(), { max: 2 });
    expect(traitees).toHaveLength(2);
    expect(await client.commandQueue.count({ where: { status: "pending" } })).toBe(3);
  });
});

/* ================================================ 11. le changelog par diff (docs/15 §2) */

describe("changelog généré à partir du diff par chapitre (docs/15 §2)", () => {
  it("NOMME le chapitre réécrit et son écart de mots", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "changelog mesuré");
    await edition10(client, bookId);

    // Le chapitre existe AVANT l'édition 1.1 : c'est la borne que `diffParChapitre` utilise
    // pour séparer « avant » et « après » — `ChapterVersion` n'est rattachée à aucune édition.
    const chapitre = await client.chapter.create({
      data: {
        bookId,
        language: "fr",
        position: positionDuChapitre(1),
        kind: "chapitre",
        title: "Le premier réflexe",
      },
      select: { id: true },
    });
    const avant = await client.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 1,
        content: "texte d'origine",
        wordCount: 1234,
        producedBy: "E3-redacteur-chapitre",
        createdAt: new Date(Date.now() - 3_600_000),
      },
      select: { id: true },
    });
    await client.chapter.update({
      where: { id: chapitre.id },
      data: { currentVersionId: avant.id },
    });

    await poser(client, { command: "rebuild-exports", bookId });
    await traiterProchaineCommande(deps());
    const edition = await client.edition.findFirstOrThrow({
      where: { bookId, versionLabel: "1.1" },
    });

    // La réécriture arrive APRÈS la naissance de l'édition : c'est ce que le run a produit.
    const apres = await client.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 2,
        content: "texte réécrit",
        wordCount: 1310,
        producedBy: "W1-chirurgien-du-fond",
      },
      select: { id: true },
    });
    await client.chapter.update({
      where: { id: chapitre.id },
      data: { currentVersionId: apres.id },
    });

    const diff = await diffParChapitre(client, edition.id);
    expect(diff).toHaveLength(1);
    expect(diff[0]?.etat).toBe("reecrit");

    const ecriture = await rafraichirChangelog(client, edition.id);
    expect(ecriture.ecrit).toBe(true);
    const relue = await client.edition.findUniqueOrThrow({ where: { id: edition.id } });
    expect(relue.changelog).toContain("Le premier réflexe");
    expect(relue.changelog).toContain("réécrit");
  });

  it("N'ÉCRASE PAS un changelog repris à la main — il est « éditable » (docs/15 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "changelog édité à la main");
    await edition10(client, bookId);
    await poser(client, { command: "rebuild-exports", bookId });
    await traiterProchaineCommande(deps());
    const edition = await client.edition.findFirstOrThrow({
      where: { bookId, versionLabel: "1.1" },
    });

    const ecritParUnHumain = "Cette édition corrige la coquille de la page 42.";
    await client.edition.update({
      where: { id: edition.id },
      data: { changelog: ecritParUnHumain },
    });

    const ecriture = await rafraichirChangelog(client, edition.id);
    expect(ecriture.ecrit).toBe(false);
    expect(ecriture.raison).toMatch(/à la main/i);
    expect((await client.edition.findUniqueOrThrow({ where: { id: edition.id } })).changelog).toBe(
      ecritParUnHumain,
    );
  });
});

/* ================================================= 12. le consommateur en marche */

describe("consommateur en marche (docs/02 §3)", () => {
  it("prend les commandes tout seul, et s'arrête quand on le ferme", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "consommateur en marche");
    const { runId } = await launchRun(client, { bookId });
    const id = await poser(client, { command: "pause-run", runId });

    const consommateur = startCommandConsumer(deps(), { intervalMs: 25 });
    try {
      // Personne n'appelle le consommateur : c'est LUI qui va chercher la ligne. Sans ce
      // tour de boucle, le Studio écrirait dans une file que rien ne relève (dette D-032).
      await vi.waitFor(
        async () => {
          const ligne = await client.commandQueue.findUniqueOrThrow({ where: { id } });
          expect(ligne.status).toBe("done");
        },
        { timeout: 10_000, interval: 50 },
      );
    } finally {
      // ATTENDU : `close` rend maintenant une promesse, et c'est le correctif lui-même.
      // Elle attend le tour EN COURS — sans quoi un tour déjà parti continuait de relever
      // des commandes posées après la fermeture, sur un worker réputé arrêté. Ce test
      // tombait alors une fois sur trois au gate complet, et jamais en isolation : ce
      // n'était pas de l'instabilité, c'était la course elle-même (D-037).
      await consommateur.close();
    }
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );

    // Fermé, il ne prend plus rien : un worker arrêté ne doit pas continuer à agir.
    const apres = await poser(client, { command: "resume-run", runId });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id: apres } })).status).toBe(
      "pending",
    );
  });
});

/* ========================= 13. la reprise des commandes abandonnées (D-034) */

/**
 * LE WORKER TUÉ ENTRE LA PRISE ET LE TRAITEMENT.
 *
 * `prendreCommandeSuivante` passe la ligne `processing` dans sa propre transaction ; le
 * traitement vient après. Un `SIGKILL`, une machine éteinte, un conteneur remplacé entre les
 * deux laissait la ligne `processing` POUR TOUJOURS : plus personne ne la lit, et le bouton
 * du Studio qui l'avait posée reste sans effet et sans trace.
 *
 * Le seul critère qui compte ici n'est pas le statut de la ligne : c'est que la commande
 * FINISSE par produire son effet. Une ligne repassée `pending` que personne n'exécuterait
 * serait le même défaut d'un cran plus loin.
 */
describe("commandes prises puis abandonnées — la reprise au bail (docs/06 §5)", () => {
  it("un worker tué entre la prise et le traitement ne PERD pas la commande", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "commande abandonnée");
    const { runId } = await launchRun(client, { bookId });
    const id = await poser(client, { command: "pause-run", runId });

    // La fenêtre exacte : la ligne est PRISE, et le processus meurt là.
    expect((await prendreCommandeSuivante(client))?.id).toBe(id);
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe(
      "processing",
    );

    // Bail à zéro : la ligne est orpheline tout de suite, plutôt que de faire attendre au
    // test les cinq minutes que le worker attend en production.
    const traitees = await viderLaFileDeCommandes(deps(), { leaseMs: 0 });

    expect(traitees.map((traitee) => traitee.row.id)).toContain(id);
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe("done");
    // LE critère : le bouton a fini par avoir son effet.
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
  });

  it("laisse une trace au journal — une reprise silencieuse cacherait un worker qui meurt", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "reprise journalisée");
    const { runId } = await launchRun(client, { bookId });
    const commandeId = await poser(client, { command: "pause-run", runId });
    await prendreCommandeSuivante(client);

    /**
     * On vérifie que LA commande de ce test est reprise, pas combien le sont EN TOUT.
     *
     * La base de test est partagée par les fichiers de suite, que vitest exécute en
     * parallèle : un `toHaveLength(1)` comptait aussi les commandes posées au même instant
     * par un autre fichier, et rougissait au hasard selon la composition de la suite (mesuré
     * le 2026-08-12, une exécution sur deux après l'ajout de deux fichiers de Tribunal). Le
     * `updateMany` d'en-tête ne protège de rien : il solde le passé, pas le concurrent.
     */
    const reprises = await reprendreLesCommandesAbandonnees(deps(), { leaseMs: 0 });
    expect(reprises).toContain(commandeId);

    const journal = await client.appEvent.findFirst({
      where: { scope: "commands", level: "warn", message: { contains: "abandonnée" } },
      orderBy: { createdAt: "desc" },
    });
    expect(journal).not.toBeNull();
    // Un worker qui meurt à chaque fois sur la même commande doit se VOIR au journal : c'est
    // ce qui remplace le compteur de tentatives que cette table n'a pas.
    expect(JSON.stringify(journal?.data)).toContain("pause-run");
  });

  it("ne VOLE pas une commande qu'un worker VIVANT vient de prendre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "commande en cours");
    const { runId } = await launchRun(client, { bookId });
    const id = await poser(client, { command: "pause-run", runId });
    await prendreCommandeSuivante(client);

    // Bail par défaut : la prise date de quelques millisecondes. Sans borne de temps, la
    // reprise remettrait `pending` une commande EN COURS et elle s'exécuterait deux fois —
    // exactement ce que la prise atomique existe pour empêcher.
    expect(await reprendreLesCommandesAbandonnees(deps())).toHaveLength(0);
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe(
      "processing",
    );
  });

  it("reprend une ligne `processing` SANS date de prise — celles d'avant la colonne", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "ligne héritée");
    const { runId } = await launchRun(client, { bookId });
    // Ce qu'un worker d'avant la migration a laissé : `processing`, aucune date. Son
    // exécuteur est un processus qui n'existe plus — orpheline par construction.
    const ligne = await client.commandQueue.create({
      data: {
        command: "pause-run",
        payload: { command: "pause-run", runId } as never,
        status: "processing",
      },
      select: { id: true },
    });

    // Bail par DÉFAUT : c'est l'absence de date, et non l'âge, qui doit suffire.
    expect(await reprendreLesCommandesAbandonnees(deps())).toEqual([ligne.id]);
    expect((await client.commandQueue.findUniqueOrThrow({ where: { id: ligne.id } })).status).toBe(
      "pending",
    );
  });
});

/* ============ 14. la traduction laissée en arrière par une mise à jour FR (D-034) */

/**
 * LE « LIVRE INCOHÉRENT » QUE docs/15 CHERCHE À ÉVITER.
 *
 * `regenerate-chapter` et `update-chapter` rendaient `done` sans un mot. Sur un livre
 * bilingue, l'édition 1.1 sortait avec le NOUVEAU chapitre en français et l'ANCIEN en
 * anglais, sous le même numéro de version. `translate-sync` est un `kind` à part (docs/15
 * §1, docs/12 §2) : la correction n'est pas de retraduire d'office — ce serait une dépense
 * de quota que personne n'a demandée, sur un texte pas encore validé — mais que le produit
 * le DISE et nomme le geste.
 */
describe("mise à jour FRANÇAISE d'un livre déjà traduit (docs/15 §1, docs/12 §2)", () => {
  /** Un livre dont le chapitre 1 existe DÉJÀ en anglais — la traduction qui va vieillir. */
  async function livreBilingue(client: PrismaClient, titre: string): Promise<string> {
    // `traiterProchaineCommande` prend la PLUS ANCIENNE ligne en attente : une ligne laissée
    // par un test précédent ferait porter l'assertion sur une autre commande que la sienne.
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, titre);
    await edition10(client, bookId);
    const [premier] = await chapitres(client, bookId);
    await client.chapter.create({
      data: {
        bookId,
        language: "en",
        sourceChapterId: premier ?? null,
        position: positionDuChapitre(1),
        kind: "chapitre",
        title: "Chapter 1",
      },
    });
    return bookId;
  }

  it("regenerate-chapter DIT que la traduction reste en arrière, et NOMME le geste", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreBilingue(client, "bilingue régénéré");

    await poser(client, {
      command: "regenerate-chapter",
      bookId,
      chapterPosition: positionDuChapitre(1),
    });
    const traitee = await traiterProchaineCommande(deps());

    // `done` sur un travail à moitié fait est un mensonge dont on ne se remet pas.
    expect(traitee?.outcome.status).toBe("partial");
    const reserves = traitee?.outcome.reserves?.join(" ") ?? "";
    expect(reserves).toMatch(/translate-sync/);
    expect(reserves).toMatch(/traduction/i);
    // Le détail MACHINE, pour qu'un écran puisse en faire un bouton sans qu'on ait posé une
    // colonne que rien ne lirait.
    expect(traitee?.outcome.details?.chainerTranslateSync).toBe("en");

    // Et la réserve est au journal, en `warn` : le canal que le Studio lit déjà.
    const journal = await client.appEvent.findFirst({
      where: { scope: "commands", level: "warn" },
      orderBy: { createdAt: "desc" },
    });
    expect(journal?.data === null ? "" : JSON.stringify(journal?.data)).toContain("translate-sync");
  });

  it("start-run `update-chapter` porte la même réserve", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreBilingue(client, "bilingue mis à jour");

    await poser(client, {
      command: "start-run",
      bookId,
      runKind: "update-chapter",
      scope: { chapterPositions: [1] },
    });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("partial");
    expect(traitee?.outcome.reserves?.join(" ")).toMatch(/translate-sync/);
    expect(traitee?.outcome.details?.chainerTranslateSync).toBe("en");
  });

  it("ne dit RIEN sur un livre qui n'a aucune traduction — la réserve serait du bruit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await client.commandQueue.updateMany({
      where: { status: "pending" },
      data: { status: "done" },
    });
    const bookId = await livre(client, "monolingue régénéré");
    await edition10(client, bookId);
    await chapitres(client, bookId);

    await poser(client, {
      command: "regenerate-chapter",
      bookId,
      chapterPosition: positionDuChapitre(1),
    });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("done");
    expect(traitee?.outcome.reserves).toBeUndefined();
    expect(traitee?.outcome.details?.chainerTranslateSync).toBeUndefined();
  });

  it("ne dit rien non plus pour une RE-FABRICATION : elle ne touche pas une ligne de texte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreBilingue(client, "bilingue refabriqué");

    await poser(client, { command: "start-run", bookId, runKind: "refabricate" });
    const traitee = await traiterProchaineCommande(deps());

    expect(traitee?.outcome.status).toBe("done");
    expect(traitee?.outcome.details?.chainerTranslateSync).toBeUndefined();
  });
});
