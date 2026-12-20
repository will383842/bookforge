/**
 * LE PASSAGE « ÉCRIRE UN LIVRE SUR GITHUB » contre une vraie base (tâche 3.1, D-184).
 * Passerelle simulée : aucun appel payant. Sans base joignable chaque test s'arrête par
 * `ctx.skip` et apparaît IGNORÉ ; la porte de `gate.yml` exige qu'il ne le soit pas.
 *
 * Prouvé ici : tuer le processus au milieu d'un chapitre puis relancer = livre fini, aucune
 * pièce doublée, aucun appel refait pour une étape terminée ; une commande en double est
 * ignorée ; l'arrêt met le run en pause utilisateur (`paused_user`, pas une fin) et « reprendre »
 * continue le MÊME run ; une pause posée par la coupure (`echeance`, `commande_en_attente`) est un
 * `paused_quota` à code.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage } from "@bookforge/shared";
import { createMockGateway, createPrismaJournal } from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun, markRun } from "../../apps/worker/src/run";
import { phraseArretArgent } from "../../apps/worker/src/arret-argent";
import { simulateCrash } from "../../apps/worker/src/drive";
import type { ExecutorDeps } from "../../apps/worker/src/execute";
import { creerMoteurPrisma } from "../../scripts/lib/ecrire-livre/moteur-prisma";
import {
  ECHEANCE_ETAPE_MS,
  MESSAGE_DEJA_TRAITEE,
  codeDeRaison,
  echeancesDepuis,
  ecrireLivre,
  type DepsEcrireLivre,
  type Moteur,
} from "../../scripts/lib/ecrire-livre";

const log = createLogger({ name: "ecrire-livre-integration", level: "fatal" });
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

function executeur(client: PrismaClient): ExecutorDeps {
  return {
    prisma: client,
    gateway: createMockGateway({ journal: createPrismaJournal(client) }),
    templates: new Map(loadTemplates().map((t) => [t.key, t])),
    log,
  };
}

async function nouveauLivre(client: PrismaClient): Promise<{ livre: string; runId: string }> {
  compteur += 1;
  const persona = await client.authorPersona.findFirstOrThrow();
  const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });
  const book = await client.book.create({
    data: {
      title: `Livre écrire-livre n°${compteur}`,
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

function commande(livre: string, id: string, type: "reprendre" | "arreter" = "reprendre"): string {
  return JSON.stringify({ version: 1, id, livre, type });
}

function dependances(moteur: Moteur, relais: number[], horloge: { t: number }): DepsEcrireLivre {
  return {
    moteur,
    garde: { dernierMotif: () => null },
    sonde: { signal: () => false, verifier: async () => false },
    maintenant: () => horloge.t,
    relayer: async (p) => {
      relais.push(p);
    },
    force: new Promise<void>(() => {}),
  };
}

describe("ecrireLivre contre une vraie base", () => {
  it("le livre est tué au milieu d'un chapitre : le passage suivant le finit, rien n'est doublé", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const exec = executeur(db);
    const transport = (exec.gateway as unknown as { transport: { callCount(k: string): number } })
      .transport;
    // Identifiant valide pour le contrat : lettres, chiffres, tiret.
    const id = `cmd-reprise-${compteur}x`;
    const cmd = commande(livre.toLowerCase(), id);
    // Le livre doit respecter ^[a-z0-9-]{1,40}$ : on prend l'identifiant en base en minuscules.
    const moteurReel = creerMoteurPrisma(db, exec);
    const horloge = { t: 0 };
    const relais: number[] = [];
    const moteur: Moteur = {
      ...moteurReel,
      // « Coupure » : on arrête juste avant le chapitre 2 ; le temps passe au-delà des 5 h.
      piloter: (rid, o) =>
        moteurReel.piloter(rid, {
          stopBefore: (cle) => {
            if (cle === "E3:chapitre:2") {
              horloge.t = ECHEANCE_ETAPE_MS + 1;
              return true;
            }
            return o.stopBefore(cle);
          },
        }),
    };
    const entree = { livre: livre.toLowerCase(), commande: cmd, echeance: echeancesDepuis(0) };
    const premier = await ecrireLivre(dependances(moteur, relais, horloge), {
      ...entree,
      passage: 1,
    });
    // Le livre de ce test est identifié par son identifiant en base : s'il n'est pas conforme au
    // contrat (^[a-z0-9-]{1,40}$), le test échoue ici, ce qui est voulu.
    expect(premier.issue).toBe("a_relancer");
    expect(premier.progres).toBe(true);
    expect(relais).toEqual([2]);

    // La machine s'éteint PENDANT le chapitre 2 : étape `running`, personne ne la porte.
    await simulateCrash(exec, runId, "E3:chapitre:2", { depuisMs: 0 });
    const redigesAvant = transport.callCount("E3-redacteur-chapitre");

    horloge.t = 0;
    const second = await ecrireLivre(dependances(moteurReel, relais, horloge), {
      ...entree,
      passage: 2,
    });
    expect(second.issue).toBe("termine");

    // Chapitre 1 non réécrit : deux rédactions seulement (2 et 3) après la reprise.
    expect(transport.callCount("E3-redacteur-chapitre") - redigesAvant).toBe(2);
    const redactions = await db.chapterVersion.count({
      where: { chapter: { bookId: livre, kind: "chapitre" }, producedBy: "E3-redacteur-chapitre" },
    });
    expect(redactions).toBe(3);
    const doublons = await db.chapterVersion.groupBy({
      by: ["chapterId", "producedBy"],
      where: { chapter: { bookId: livre } },
      _count: { _all: true },
    });
    expect(
      doublons.filter((d) => d.producedBy === "E3-redacteur-chapitre" && d._count._all > 1),
    ).toEqual([]);
  }, 240_000);

  it("une commande en double au premier passage est ignorée : « déjà traitée », rien n'est piloté", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const exec = executeur(db);
    const moteur = creerMoteurPrisma(db, exec);
    const id = `cmd-double-${compteur}x`;
    const entree = {
      livre,
      commande: commande(livre, id),
      echeance: echeancesDepuis(0),
      passage: 1,
    };
    const relais: number[] = [];
    const premier = await ecrireLivre(
      dependances(
        { ...moteur, piloter: async () => ({ status: undefined, interrupted: true, failed: [] }) },
        relais,
        { t: 0 },
      ),
      entree,
    );
    expect(premier.issue).not.toBe("arrete");
    // Un run « running » en début de passage est orphelin et se continue : pour prouver le doublon,
    // le livre est ici en pause utilisateur (« arrêter » reçu entre-temps).
    // (Depuis 3.2-b, un pilotage coupé sans motif met le run en pause au lieu de le laisser
    // « running » : l'arrêt de l'auteur est posé directement, comme le ferait `pause-run`.)
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_user", pausedReason: "Arrêt demandé par l'auteur." },
    });
    const second = await ecrireLivre(dependances(moteur, relais, { t: 0 }), entree);
    expect(second.issue).toBe("arrete");
    expect(second.message).toBe(MESSAGE_DEJA_TRAITEE);
    expect(await db.commandQueue.count({ where: { id } })).toBe(1);
  });

  it("« arrêter » met le run en pause utilisateur (pas une fin) : issue « arrete », rien n'est repayé", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const exec = executeur(db);
    const moteur = creerMoteurPrisma(db, exec);
    const avant = await db.llmCall.count();
    const r = await ecrireLivre(dependances(moteur, [], { t: 0 }), {
      livre,
      commande: commande(livre, `cmd-arret-${compteur}x`, "arreter"),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("arrete");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_user");
    expect(await db.llmCall.count()).toBe(avant);
  });

  it("« arrêter » sur un run déjà en pause de quota le met aussi en pause utilisateur", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await markRun(db, runId, "paused_quota", "fenêtre fermée");
    const r = await ecrireLivre(dependances(creerMoteurPrisma(db, executeur(db)), [], { t: 0 }), {
      livre,
      commande: commande(livre, `cmd-arretq-${compteur}x`, "arreter"),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("arrete");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_user");
  });

  for (const cle of ["echeance", "commande_en_attente"] as const) {
    it(`« arrêter » reçu pendant la pause « ${cle} » (posée par la coupure) donne la pause utilisateur`, async (ctx) => {
      const db = exige(ctx);
      const { livre, runId } = await nouveauLivre(db);
      const moteur = creerMoteurPrisma(db, executeur(db));
      await moteur.mettreEnPause(runId, `[${cle}] pause de relais`);
      const pose = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
      expect(pose.status).toBe("paused_quota");
      expect(pose.pausedReason).toBe(`[${cle}] pause de relais`);
      const r = await ecrireLivre(dependances(moteur, [], { t: 0 }), {
        livre,
        commande: commande(livre, `cmd-arp-${cle.slice(0, 3)}-${compteur}x`, "arreter"),
        echeance: echeancesDepuis(0),
        passage: 1,
      });
      expect(r.issue).toBe("arrete");
      expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
        "paused_user",
      );
    });
  }

  it("poserRaison écrit aussi le code des arrêts durs (pause utilisateur d'argent), jamais sur un arrêt de l'auteur", async (ctx) => {
    const db = exige(ctx);
    const moteur = creerMoteurPrisma(db, executeur(db));
    const dur = await nouveauLivre(db);
    await markRun(db, dur.runId, "paused_user", phraseArretArgent("plafond", "Plafond atteint."));
    await moteur.poserRaison(dur.runId, "[plafond] Plafond de dépense atteint.");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: dur.runId } });
    expect(run.status).toBe("paused_user");
    expect(codeDeRaison(run.pausedReason)).toBe("plafond");

    const auteur = await nouveauLivre(db);
    await markRun(db, auteur.runId, "paused_user", "Arrêt demandé par l'auteur.");
    await moteur.poserRaison(auteur.runId, "[plafond] Plafond de dépense atteint.");
    const intact = await db.pipelineRun.findUniqueOrThrow({ where: { id: auteur.runId } });
    expect(intact.pausedReason).toBe("Arrêt demandé par l'auteur.");
  });

  it("une pause utilisateur n'est jamais reprise par une demande sans effet ; mettreEnPause ne la touche pas", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await markRun(db, runId, "paused_user", "Arrêt demandé par l'auteur.");
    const moteur = creerMoteurPrisma(db, executeur(db));
    await moteur.mettreEnPause(runId, "[echeance] x");
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
    // Une demande « ajouter_langues » est refusée (pas encore disponible) : sans effet, le run reste en pause.
    const r = await ecrireLivre(dependances(moteur, [], { t: 0 }), {
      livre,
      commande: JSON.stringify({
        version: 1,
        id: `cmd-sans-${compteur}x`,
        livre,
        type: "ajouter_langues",
        langues: [{ code: "en", titreTraduit: null, plafondCentimes: 1000 }],
      }),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("refusee");
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
  });

  it("« changer_plafond » écrit le plafond du dernier run, ne relance rien, et un livre en pause y reste (D-203 §4)", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_quota", pausedReason: "[plafond] x", maxCostUsd: "10.00" },
    });
    const moteur = creerMoteurPrisma(db, executeur(db));
    const r = await ecrireLivre(dependances(moteur, [], { t: 0 }), {
      livre,
      commande: JSON.stringify({
        version: 1,
        id: `cmd-plaf-${compteur}x`,
        livre,
        type: "changer_plafond",
        plafondCentimes: 8000,
      }),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("arrete");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.maxCostUsd?.toString()).toBe("80");
    expect(run.status).toBe("paused_quota");
    expect(await db.llmCall.count({ where: { runId } })).toBe(0);
    expect(
      (await db.commandQueue.findUniqueOrThrow({ where: { id: `cmd-plaf-${compteur}x` } })).status,
    ).toBe("done");
  });

  it("« changer_plafond » sur un run en pause de relais [commande_en_attente] : le pilotage reprend", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await db.pipelineRun.update({
      where: { id: runId },
      data: {
        status: "paused_quota",
        pausedReason: "[commande_en_attente] Une demande attend.",
        maxCostUsd: "10.00",
      },
    });
    const moteur = creerMoteurPrisma(db, executeur(db));
    let pilote = 0;
    const r = await ecrireLivre(
      dependances(
        {
          ...moteur,
          piloter: async () => {
            pilote += 1;
            return { status: undefined, interrupted: true, failed: [] };
          },
        },
        [],
        { t: 0 },
      ),
      {
        livre,
        commande: JSON.stringify({
          version: 1,
          id: `cmd-plaf-relais-${compteur}x`,
          livre,
          type: "changer_plafond",
          plafondCentimes: 8000,
        }),
        echeance: echeancesDepuis(0),
        passage: 1,
      },
    );
    expect(pilote).toBe(1);
    expect(r.issue).not.toBe("arrete");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.maxCostUsd?.toString()).toBe("80");
  });

  it("« changer_plafond » au passage 2 avec un run en pause d'échéance : le pilotage reprend", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_quota", pausedReason: "[plafond] x", maxCostUsd: "10.00" },
    });
    const moteur = creerMoteurPrisma(db, executeur(db));
    const entree = {
      livre,
      commande: JSON.stringify({
        version: 1,
        id: `cmd-plaf-p2-${compteur}x`,
        livre,
        type: "changer_plafond",
        plafondCentimes: 8000,
      }),
      echeance: echeancesDepuis(0),
    };
    // Passage 1 : la commande est appliquée, le livre en pause de plafond y reste.
    const p1 = await ecrireLivre(dependances(moteur, [], { t: 0 }), { ...entree, passage: 1 });
    expect(p1.issue).toBe("arrete");
    // Passage 2 : le run attend à cause de l'échéance du passage précédent.
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_quota", pausedReason: "[echeance] Échéance atteinte." },
    });
    let pilote = 0;
    await ecrireLivre(
      dependances(
        {
          ...moteur,
          piloter: async () => {
            pilote += 1;
            return { status: undefined, interrupted: true, failed: [] };
          },
        },
        [],
        { t: 0 },
      ),
      { ...entree, passage: 2 },
    );
    expect(pilote).toBe(1);
  });

  it("« changer_plafond » d'une langue : seule cette langue change, le français est intact", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await db.book.update({ where: { id: livre }, data: { locales: ["fr", "en"] } });
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_user", pausedReason: "À toi de jouer.", maxCostUsd: "60.00" },
    });
    const moteur = creerMoteurPrisma(db, executeur(db));
    const r = await ecrireLivre(dependances(moteur, [], { t: 0 }), {
      livre,
      commande: JSON.stringify({
        version: 1,
        id: `cmd-plafen-${compteur}x`,
        livre,
        type: "changer_plafond",
        plafondCentimes: 1500,
        langue: "en",
      }),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("arrete");
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.maxCostUsd?.toString()).toBe("60");
    expect((run.costTokens as { plafondsLangues?: unknown }).plafondsLangues).toEqual({ en: 1500 });
    expect(run.status).toBe("paused_user");
  });

  it("« arrêter » un livre terminé ou déjà arrêté : issue « arrete » (vert) ; sans livre : « refusee »", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const moteur = creerMoteurPrisma(db, executeur(db));
    const arreter = (livreId: string, suffixe: string) =>
      ecrireLivre(dependances(moteur, [], { t: 0 }), {
        livre: livreId,
        commande: commande(livreId, `cmd-vert-${suffixe}-${compteur}x`, "arreter"),
        echeance: echeancesDepuis(0),
        passage: 1,
      });
    await markRun(db, runId, "completed");
    expect((await arreter(livre, "fin")).issue).toBe("arrete");
    const autre = await nouveauLivre(db);
    await markRun(db, autre.runId, "paused_user", "déjà");
    expect((await arreter(autre.livre, "pau")).issue).toBe("arrete");
    expect((await arreter("livre-qui-nexiste-pas", "inc")).issue).toBe("refusee");
  });

  it("arrêter puis reprendre continue le MÊME run, sans repayer ce qui est fait", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const moteur = creerMoteurPrisma(db, executeur(db));
    // Du travail d'abord : quelques étapes, puis l'arrêt demandé.
    let vues = 0;
    await moteur.piloter(runId, { stopBefore: () => ++vues > 4 });
    const faites = await db.stepState.findMany({
      where: { runId, status: "done" },
      select: { stepKey: true },
    });
    expect(faites.length).toBeGreaterThan(0);
    const parCle = async () =>
      Object.fromEntries(
        (
          await db.llmCall.groupBy({ by: ["stepKey"], where: { runId }, _count: { _all: true } })
        ).map((g) => [g.stepKey ?? "", g._count._all]),
      );
    const avant = await parCle();
    const entree = (cmd: string) => ({
      livre,
      commande: cmd,
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    const arret = await ecrireLivre(
      dependances(moteur, [], { t: 0 }),
      entree(commande(livre, `cmd-ar1-${compteur}x`, "arreter")),
    );
    expect(arret.issue).toBe("arrete");
    expect((await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
    expect(await parCle()).toEqual(avant);
    const fini = await ecrireLivre(
      dependances(moteur, [], { t: 0 }),
      entree(commande(livre, `cmd-re1-${compteur}x`)),
    );
    expect(fini.issue).toBe("termine");
    expect(await db.pipelineRun.count({ where: { bookId: livre } })).toBe(1);
    const apres = await parCle();
    for (const { stepKey } of faites) expect(apres[stepKey]).toBe(avant[stepKey]);
  }, 240_000);

  it("reprendre après un échec : le dernier run du livre repart (même run)", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await markRun(db, runId, "failed", "panne");
    const r = await ecrireLivre(dependances(creerMoteurPrisma(db, executeur(db)), [], { t: 0 }), {
      livre,
      commande: commande(livre, `cmd-echec-${compteur}x`),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("termine");
    expect(await db.pipelineRun.count({ where: { bookId: livre } })).toBe(1);
  }, 240_000);

  it("une ligne CommandQueue restée « processing » est orpheline : la demande est rejouée", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await markRun(db, runId, "paused_user", "en pause");
    const id = `cmd-orphelin-${compteur}x`;
    await db.commandQueue.create({
      data: {
        id,
        command: "resume-run",
        payload: { command: "resume-run", bookId: livre },
        status: "processing",
        startedAt: new Date(),
      },
    });
    const r = await ecrireLivre(dependances(creerMoteurPrisma(db, executeur(db)), [], { t: 0 }), {
      livre,
      commande: commande(livre, id),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("termine");
    expect((await db.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe("done");
  }, 240_000);

  it("« reprendre » réveille un run en pause utilisateur", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    await markRun(db, runId, "paused_user", "en pause");
    const exec = executeur(db);
    const r = await ecrireLivre(dependances(creerMoteurPrisma(db, exec), [], { t: 0 }), {
      livre,
      commande: commande(livre, `cmd-reprend-${compteur}x`),
      echeance: echeancesDepuis(0),
      passage: 1,
    });
    expect(r.issue).toBe("termine");
  }, 240_000);
  it("relancer un job dont la demande a été refusée redonne le MÊME refus, avec l'issue « refusee » (PR 48, point 4)", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const moteur = creerMoteurPrisma(db, executeur(db));
    // Le livre attend l'auteur : la demande refusée ne continue donc pas l'écriture.
    await db.pipelineRun.update({
      where: { id: runId },
      data: { status: "paused_user", pausedReason: "À toi de jouer." },
    });
    const id = `cmd-refus-${compteur}x`;
    // Une action que le moteur ne branche pas encore : refusée, et marquée « failed » dans la file.
    const demande = JSON.stringify({
      version: 1,
      id,
      livre,
      type: "ajouter_langues",
      langues: [{ code: "en", titreTraduit: null, plafondCentimes: 8000 }],
    });
    const entree = { livre, commande: demande, echeance: echeancesDepuis(0), passage: 1 };
    const premier = await ecrireLivre(dependances(moteur, [], { t: 0 }), entree);
    expect(premier.issue).toBe("refusee");
    expect(premier.message).toBeTruthy();
    expect((await db.commandQueue.findUniqueOrThrow({ where: { id } })).status).toBe("failed");

    // Le même job relancé (la base est conservée entre deux passages) : le même refus, pas « déjà traitée ».
    const second = await ecrireLivre(dependances(moteur, [], { t: 0 }), entree);
    expect(second.issue).toBe("refusee");
    expect(second.message).toBe(premier.message);
    expect(second.message).not.toBe(MESSAGE_DEJA_TRAITEE);
    expect(await db.commandQueue.count({ where: { id } })).toBe(1);
  });

  it("la limite d'étape de `ecrireLivre` coupe réellement un livre, sur une vraie base : pause d'échéance, rien n'est refait", async (ctx) => {
    const db = exige(ctx);
    const { livre, runId } = await nouveauLivre(db);
    const exec = executeur(db);
    const transport = (exec.gateway as unknown as { transport: { callCount(k: string): number } })
      .transport;
    const horloge = { t: 0 };
    let terminees = 0;
    // Aucun enrobage de `stopBefore` : c'est le `stopBefore` de `ecrireLivre` lui-même qui coupe,
    // dès que l'horloge dépasse 5 h, après quatre étapes terminées.
    const moteur = creerMoteurPrisma(db, exec, {
      onProgress: (_cle, statut) => {
        if (statut === "done" && ++terminees >= 4) horloge.t = ECHEANCE_ETAPE_MS + 1;
      },
    });
    const relais: number[] = [];
    const entree = {
      livre,
      commande: commande(livre, `cmd-coupure-${compteur}x`),
      echeance: echeancesDepuis(0),
    };
    const premier = await ecrireLivre(dependances(moteur, relais, horloge), {
      ...entree,
      passage: 1,
    });
    expect(premier.issue).toBe("a_relancer");
    expect(relais).toEqual([2]);
    const run = await db.pipelineRun.findUniqueOrThrow({ where: { id: runId } });
    expect(run.status).toBe("paused_quota");
    expect(codeDeRaison(run.pausedReason)).toBe("echeance");
    const faites = await db.stepState.findMany({
      where: { runId, status: "done" },
      select: { stepKey: true },
    });
    expect(faites.length).toBeGreaterThanOrEqual(4);
    const appelsAvant = transport.callCount("E3-redacteur-chapitre");

    // Passage suivant : le livre se termine, sans rien refaire de ce qui est fait.
    horloge.t = 0;
    terminees = Number.NEGATIVE_INFINITY;
    const second = await ecrireLivre(dependances(moteur, relais, horloge), {
      ...entree,
      passage: 2,
    });
    expect(second.issue).toBe("termine");
    const doublons = await db.chapterVersion.groupBy({
      by: ["chapterId", "producedBy"],
      where: { chapter: { bookId: livre } },
      _count: { _all: true },
    });
    expect(doublons.filter((d) => d._count._all > 1)).toEqual([]);
    expect(transport.callCount("E3-redacteur-chapitre")).toBeGreaterThanOrEqual(appelsAvant);
  }, 240_000);
});
