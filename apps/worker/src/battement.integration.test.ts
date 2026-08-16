/**
 * LE BATTEMENT DU WORKER, CONTRE UNE VRAIE BASE (docs/06 §5 : « reprise auto 15/30/60 min »).
 *
 * Ce fichier existe à cause d'un défaut précis, et il vaut de le raconter : le réveil des
 * pauses de quota était écrit depuis le lot 3, son propre commentaire le qualifiait de
 * « défaut le plus grave du lot », il avait ses tests unitaires… et **aucune ligne du produit
 * ne l'appelait**. Un run mis en pause pour quota restait figé pour toujours, et comme
 * `paused_quota` compte parmi les statuts actifs du verrou « un seul run actif par livre »
 * (docs/04 §3), le livre devenait impossible à relancer. Six lots durant.
 *
 * Le branchement a été ajouté au lot 9. Ce qui manquait ENSUITE, et que ce fichier apporte,
 * c'est la preuve du CHAÎNAGE : que le battement réveille réellement un run pausé dont
 * l'attente est écoulée, et qu'il ne touche pas à celui dont l'attente court encore.
 * « Branché mais jamais prouvé » est la même famille de défaut que « écrit mais jamais
 * branché » — l'un et l'autre passent tous les tests qui existent.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : sans base joignable, chaque test
 * s'arrête par `ctx.skip(raison)` et apparaît IGNORÉ — jamais vert par absence.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  campaignCodeSchema,
  createLogger,
  errorMessage,
  moldConfigSchema,
  runPlanSchema,
} from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import type { Queue } from "bullmq";
import { battementDuWorker, compterLesPauses } from "./dispatch";
import { launchRun, markRun } from "./run";
import type { ExecutorDeps } from "./execute";
import type { QueueName } from "./queues";
import { reconcilierJobEchoue, type StepJobData } from "./main";

/**
 * La sauvegarde quotidienne, neutralisée pour CE fichier — et pas par commodité.
 *
 * Le battement porte deux gestes indépendants : le réveil des pauses de quota, que ces
 * tests exercent, et la sauvegarde du jour, qui lancerait un `pg_dump` complet plus une
 * archive intégrale des `assets/` DANS LE `~/BookForge` DE LA MACHINE — à chacun des onze
 * appels ci-dessous. Le comportement de la sauvegarde est prouvé ailleurs
 * (`sauvegarde-battement.test.ts` et `packages/db/src/daily-backup.test.ts`), sur une
 * racine temporaire ; ici, elle est explicitement mise de côté, ce que la signature exige
 * d'écrire noir sur blanc.
 */
const sansSauvegarde = async (
  maintenant: Date,
): Promise<{ status: "desactivee"; day: string; pruned: string[] }> => ({
  status: "desactivee",
  day: maintenant.toISOString().slice(0, 10),
  pruned: [],
});

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
let compteur = 0;

/**
 * Les jobs publiés, au lieu d'une vraie file BullMQ. Ce que le test doit prouver n'est pas
 * que Redis fonctionne : c'est que le run repart — statut en base ET étapes remises en file.
 */
let publies: string[] = [];

/**
 * Les files du test. `enPanne` simule ce que fait BullMQ quand Redis ne répond pas : `add`
 * REJETTE. C'est l'instant le plus probable de la panne — on relance après une attente, et
 * l'infrastructure a eu tout le temps de tomber pendant qu'on dormait.
 */
function files(options: { enPanne?: boolean } = {}): ReadonlyMap<QueueName, Queue<StepJobData>> {
  const faux = {
    addBulk: async (jobs: { data: StepJobData }[]) => {
      if (options.enPanne === true) throw new Error("MaxRetriesPerRequestError: Redis injoignable");
      publies.push(...jobs.map((job) => job.data.stepKey));
      return [];
    },
    add: async (_nom: string, data: StepJobData) => {
      if (options.enPanne === true) throw new Error("MaxRetriesPerRequestError: Redis injoignable");
      publies.push(data.stepKey);
      return {};
    },
    // La purge des cadavres (dispatch) interroge l'existant avant d'enfiler. « Aucun job »
    // est la réponse d'une file neuve — le comportement du transport réel, lui, est prouvé
    // par `transport.integration.test.ts` contre le vrai BullMQ.
    getJob: async () => null,
  } as unknown as Queue<StepJobData>;
  return new Map<QueueName, Queue<StepJobData>>([
    ["llm", faux],
    ["render", faux],
    ["fabrication", faux],
    ["commands", faux],
  ]);
}

function deps(): ExecutorDeps {
  if (prisma === undefined) throw new Error("base annoncée disponible mais client absent");
  return {
    prisma,
    gateway: createMockGateway(),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log: createLogger({ name: "battement-integration", level: "fatal" }),
  };
}

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

/**
 * Choisit une étape du plan ARCHIVÉ par ce qu'elle FAIT, jamais par son nom.
 *
 * Depuis D-151 le bail dépend de `mechanical` et de `queue` : prendre « la première étape
 * venue » rendrait le test non déterministe, puisque son bail dépendrait de laquelle sort.
 * Les trois prédicats ci-dessous nomment les trois profils, et un plan qui n'en contiendrait
 * aucun doit faire ÉCHOUER le test plutôt que le laisser passer sur rien.
 */
type ProfilDEtape = (step: { mechanical: boolean; queue: string }) => boolean;

/** Un gabarit, un appel à la passerelle. */
const unAppel: ProfilDEtape = (step) => !step.mechanical;
/** Orchestre des salves de juges : c'est elle qui peut faire payer le quota deux fois. */
const orchestrateur: ProfilDEtape = (step) =>
  step.mechanical && step.queue !== "render" && step.queue !== "fabrication";
/** Travail local — rendu, fabrication : aucun modèle, donc aucun quota à repayer. */
const sansQuota: ProfilDEtape = (step) =>
  step.mechanical && (step.queue === "render" || step.queue === "fabrication");

async function etapeDuPlan(
  client: PrismaClient,
  runId: string,
  profil: ProfilDEtape,
): Promise<string> {
  const run = await client.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { plan: true },
  });
  const etape = runPlanSchema.parse(run.plan).steps.find((step) => profil(step));
  if (etape === undefined) {
    throw new Error("aucune étape du plan ne correspond au profil demandé");
  }
  return etape.key;
}

/** Vieillit le `startedAt` d'une étape : le bail se juge dessus, et lui seul. */
async function tenirDepuis(
  client: PrismaClient,
  runId: string,
  stepKey: string,
  minutes: number,
): Promise<void> {
  await client.$executeRawUnsafe(
    `UPDATE "StepState" SET status = 'running', "startedAt" = now() - interval '${String(minutes)} minutes' WHERE "runId" = $1 AND "stepKey" = $2`,
    runId,
    stepKey,
  );
}

/** Un livre neuf par test : le verrou « un seul run actif » rend les tests dépendants sinon. */
async function livreAvecRun(client: PrismaClient, titre: string): Promise<string> {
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
    select: { id: true },
  });
  const lance = await launchRun(client, { bookId: book.id });
  return lance.runId;
}

/**
 * Met un run en pause quota et DATE cette pause. `updatedAt` est géré par Prisma
 * (`@updatedAt`) : le forcer demande du SQL brut, et c'est le seul moyen de faire vieillir
 * une attente sans faire attendre le test.
 */
async function pauseDatee(client: PrismaClient, runId: string, ilYAMinutes: number): Promise<void> {
  await markRun(client, runId, "paused_quota", "usage limit reached");
  await vieillirLaPause(client, runId, ilYAMinutes);
}

/**
 * Fait VIEILLIR une pause déjà posée, sans repasser par la machine à états — `paused_quota →
 * paused_quota` est une transition illégale, et c'est juste : une pause ne se re-pause pas.
 */
async function vieillirLaPause(
  client: PrismaClient,
  runId: string,
  ilYAMinutes: number,
): Promise<void> {
  const quand = new Date(Date.now() - ilYAMinutes * 60_000);
  await client.$executeRawUnsafe(
    `UPDATE "PipelineRun" SET "updatedAt" = $1 WHERE "id" = $2`,
    quand,
    runId,
  );
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test introuvable (TEST_DATABASE_URL)";
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    socleErreur = "base de test injoignable — PostgreSQL est-il démarré ?";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma, { onWarning: () => {} });
    const persona = await prisma.authorPersona.findFirstOrThrow({ select: { id: true } });
    const mold = await prisma.mold.findFirstOrThrow({
      where: { key: "essai" },
      select: { id: true, config: true },
    });
    moldConfigSchema.parse(mold.config);
    personaId = persona.id;
    moldId = mold.id;
  } catch (error) {
    socleErreur = `mise en place impossible : ${errorMessage(error)}`;
  }
}, 180_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("battementDuWorker — le réveil des pauses de quota, de bout en bout", () => {
  it("réveille un run dont l'attente est écoulée, et le remet en file", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Réveil dû");
    // Première pause : la progression de docs/06 §5 commence à 15 minutes. Vingt minutes
    // plus tard, l'attente est écoulée.
    await pauseDatee(client, runId, 20);
    publies = [];

    const rapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    expect(rapport.reprises, "le run devait être repris").toContain(runId);
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true },
    });
    expect(run.status).toBe("running");
    // Repris ne suffit pas : sans job en file, le run serait « running » et immobile.
    expect(publies.length, "aucune étape remise en file").toBeGreaterThan(0);
  });

  it("laisse dormir un run dont l'attente court encore", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Attente en cours");
    await pauseDatee(client, runId, 2);
    publies = [];

    const rapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    expect(rapport.reprises).not.toContain(runId);
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true },
    });
    // Réveiller trop tôt ferait échouer l'appel et repartir la progression pour rien : la
    // tentative serait refusée par le service, et le run repausé une pause plus loin.
    expect(run.status).toBe("paused_quota");
    expect(publies).toEqual([]);
  });

  it("ne touche JAMAIS à une pause demandée par l'utilisateur", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Pause humaine");
    await markRun(client, runId, "paused_user", "arrêt demandé");
    await client.$executeRawUnsafe(
      `UPDATE "PipelineRun" SET "updatedAt" = $1 WHERE "id" = $2`,
      new Date(Date.now() - 48 * 60 * 60_000),
      runId,
    );
    publies = [];

    const rapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    // `paused_user` est une DÉCISION, pas une attente : la reprendre après deux jours
    // annulerait ce que l'utilisateur a demandé, et il ne comprendrait pas pourquoi son
    // livre a recommencé à consommer du quota tout seul.
    expect(rapport.reprises).not.toContain(runId);
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true },
    });
    expect(run.status).toBe("paused_user");
    expect(publies).toEqual([]);
  });

  it("est idempotent : deux battements de suite ne remettent RIEN de plus en file", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Deux battements");
    await pauseDatee(client, runId, 90);

    publies = [];
    const premier = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    expect(premier.reprises).toContain(runId);
    expect(publies.length, "le premier battement doit bien enfiler quelque chose").toBeGreaterThan(
      0,
    );

    // L'ASSERTION QUI MANQUAIT. Le test s'appelait « ne relance pas deux fois » et ne
    // regardait que la liste des reprises — c'est-à-dire la sortie de la fonction, jamais
    // ce qui part en file. Republier le plan entier à chaque tour de deux secondes aurait
    // laissé `reprises` vide et passé le test : l'anti-doublon n'était pas mesuré.
    publies = [];
    const second = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    expect(second.reprises).not.toContain(runId);
    expect(publies, "le second battement ne doit rien republier").toEqual([]);
  });

  it("REMET EN PAUSE le run si la file est injoignable au moment du réveil", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Redis à terre au réveil");
    await pauseDatee(client, runId, 20);
    publies = [];

    /**
     * Le run est marqué `running` AVANT que l'enfilage ne réussisse — l'ordre est imposé :
     * `dispatchRun` refuse d'enfiler tant que le run est en pause. Mais si l'enfilage tombe,
     * le run restait `running` avec RIEN en file, et le battement ne regarde que les
     * `paused_quota` : il ne le revoyait JAMAIS. Le livre gardait le verrou « un seul run
     * actif » jusqu'au prochain redémarrage du worker.
     */
    const rapport = await battementDuWorker(
      deps(),
      files({ enPanne: true }),
      new Date(),
      sansSauvegarde,
    );

    expect(rapport.reprises, "rien n'a pu être enfilé : ce n'est pas une reprise").not.toContain(
      runId,
    );
    expect(publies).toEqual([]);
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true, pausedReason: true },
    });
    expect(run.status, "un run `running` sans job en file ne repart jamais tout seul").toBe(
      "paused_quota",
    );
    expect(run.pausedReason).toMatch(/reprise impossible/i);

    // Et la panne d'un run n'emporte pas le battement : le suivant retrouve celui-ci et le
    // réveille pour de bon dès que la file répond. L'attente est repartie de zéro à la
    // remise en pause — c'est voulu : retenter à chaque tour martèlerait un Redis à terre.
    await vieillirLaPause(client, runId, 20);
    publies = [];
    const secondRapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    expect(secondRapport.reprises).toContain(runId);
    expect(publies.length).toBeGreaterThan(0);
  });

  it("un compteur de pauses CORROMPU ne quadruple pas l'attente (docs/06 §5)", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Compteur corrompu");
    // Un rang négatif — un compteur décrémenté deux fois, une migration bancale, un JSON
    // écrit à la main. `QUOTA_BACKOFF_MINUTES[-3]` vaut `undefined`, et le repli tombait
    // sur la DERNIÈRE valeur de la progression : 60 minutes au lieu de 15. Le run dormait
    // trois quarts d'heure de plus que promis, sans un mot nulle part.
    //
    // L'écriture vient AVANT la datation de la pause : toute écriture sur `PipelineRun`
    // remet `updatedAt` à maintenant (`@updatedAt`), donc rajeunirait l'attente.
    await client.pipelineRun.update({
      where: { id: runId },
      data: { costTokens: { totals: { quotaPauses: -3 } } },
    });
    await pauseDatee(client, runId, 20);
    publies = [];

    const rapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    expect(rapport.reprises, "première attente = 15 minutes, et 20 sont passées").toContain(runId);
    expect(publies.length).toBeGreaterThan(0);
  });

  it("un rang de pause FRACTIONNAIRE retombe sur la première attente, pas sur la dernière", () => {
    // Même mécanique, sans base : `Math.min(1.5, 2)` vaut `1.5`, et un tableau indexé par
    // `1.5` rend `undefined`. Trois valeurs absurdes, un seul comportement attendu — « rang
    // inconnu » veut dire « aucune pause connue », donc l'attente la plus COURTE.
    expect(compterLesPauses({ totals: { quotaPauses: 1.5 } })).toBe(0);
    expect(compterLesPauses({ totals: { quotaPauses: -3 } })).toBe(0);
    expect(compterLesPauses({ totals: { quotaPauses: "2" } })).toBe(0);
    expect(compterLesPauses(null)).toBe(0);
    // Un rang VALIDE, lui, est rendu tel quel : la progression 15/30/60 doit continuer de
    // croître, sinon un run qui a déjà subi deux pauses repartirait toutes les 15 minutes.
    expect(compterLesPauses({ totals: { quotaPauses: 2 } })).toBe(2);
  });
});

/* ================================ le rattrapage des codes de campagne (D-034) */

/**
 * « Chaque `Edition` naît avec le sien » (docs/15 §2 bis) — sauf celles qui étaient déjà là.
 *
 * La correction du lot posait le code à la NAISSANCE de l'édition, ce qui est la bonne règle
 * pour l'avenir. Les éditions SŒURS des langues traduites, elles, naissent dans la
 * fabrication et n'en portaient pas : leur kit imprime « aucun code posé », leur paquet web
 * sort avec `campaignCode: null` (docs/13 §3 bis), et le QR d'un exemplaire déjà imprimé ne
 * se résout nulle part. Un livre papier ne se rattrape pas après coup.
 */
describe("battementDuWorker — le rattrapage des codes de campagne (docs/15 §2 bis)", () => {
  it("pose un code sur une édition traduite qui n'en portait pas", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Édition sœur sans code");
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    // L'édition sœur, telle que la fabrication la crée aujourd'hui : sans code.
    const soeur = await client.edition.create({
      data: { bookId: run.bookId, language: "en", versionLabel: "1.0", status: "building" },
      select: { id: true },
    });

    const rapport = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    expect(rapport.codesPoses).toContain(soeur.id);
    const apres = await client.edition.findUniqueOrThrow({
      where: { id: soeur.id },
      select: { campaignCode: true },
    });
    expect(apres.campaignCode).not.toBeNull();
    // Le format est celui du contrat partagé : un code que `campaignCodeSchema` refuserait
    // serait un QR que la résolution côté site ne saurait pas relire.
    expect(campaignCodeSchema.parse(apres.campaignCode)).toBe(apres.campaignCode);
  });

  it("ne RÉÉCRIT jamais un code déjà posé — un QR imprimé est irrévocable", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Code déjà posé");
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    const soeur = await client.edition.create({
      data: { bookId: run.bookId, language: "en", versionLabel: "1.0", status: "building" },
      select: { id: true },
    });

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    const premier = (
      await client.edition.findUniqueOrThrow({
        where: { id: soeur.id },
        select: { campaignCode: true },
      })
    ).campaignCode;

    // Le battement repasse toutes les deux secondes : un rattrapage qui réécrirait ferait
    // tourner le code d'une édition en boucle, et chaque exemplaire imprimé pointerait vers
    // un code mort le tour suivant.
    const second = await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    expect(second.codesPoses).not.toContain(soeur.id);
    expect(
      (
        await client.edition.findUniqueOrThrow({
          where: { id: soeur.id },
          select: { campaignCode: true },
        })
      ).campaignCode,
    ).toBe(premier);
  });
});

/**
 * D-147 — LES ORPHELINES SE REPRENNENT SANS REDÉMARRAGE.
 *
 * `recoverRun` n'était appelée qu'au démarrage du worker. Une étape devenue orpheline APRÈS
 * le boot restait `running` pour toujours : le seul remède était un redémarrage, qui crée
 * de nouvelles orphelines — au moment du boot, celles qu'on vient de tuer ont un bail qui
 * court encore. Vécu le 2026-08-16 sur « Le Second » : `REJUGEMENT-DIFF` et `U1:chapitre:2`
 * bloquées pendant que le reste du run avançait, sans erreur nulle part.
 *
 * Ces deux tests tiennent les deux bouts : reprendre au-delà du bail, ne RIEN toucher en
 * deçà. Le second est le plus important — c'est lui qui interdit de payer deux fois un appel
 * réellement en vol.
 */
describe("battementDuWorker — reprise des étapes orphelines (D-147)", () => {
  it("reprend une étape tenue au-delà de SON bail, sans qu'on redémarre quoi que ce soit", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Orpheline reprise");
    const stepKey = await etapeDuPlan(client, runId, unAppel);
    await tenirDepuis(client, runId, stepKey, 50);

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true, startedAt: true },
    });
    expect(etat.status, "l'étape orpheline devait repasser en attente").toBe("pending");
    expect(etat.startedAt).toBeNull();
  });

  it("ne touche PAS à une étape dont le bail court encore — un appel en vol se paie une fois", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Etape en vol");
    const stepKey = await etapeDuPlan(client, runId, unAppel);
    await tenirDepuis(client, runId, stepKey, 5);

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true },
    });
    expect(etat.status, "une étape de 5 minutes est EN VOL, pas orpheline").toBe("running");
  });
});

/**
 * D-151 — LE BAIL APPARTIENT À L'ÉTAPE, PAS AU DÉPÔT.
 *
 * Un bail unique de vingt minutes déclarait orphelin, TOUTES LES VINGT MINUTES, un
 * `REJUGEMENT-DIFF` parfaitement vivant qui met deux heures — et le remettait en file, donc
 * en DOUBLE. Le bail existe précisément pour empêcher ça (docs/19 R1 : « le quota payait deux
 * fois le même chapitre »). Mesuré sur « Le Second » le 2026-08-16 : quatre reprises, à
 * 18:30, 18:50, 19:57 et 21:30.
 *
 * Une étape mécanique des files `llm`/`commands` ORCHESTRE des salves de juges ; une étape à
 * gabarit fait UN appel ; une étape `render`/`fabrication` ne parle à aucun modèle. Trois
 * profils, trois compromis — et le plan porte déjà de quoi les distinguer.
 */
describe("battementDuWorker — le bail dépend de ce que fait l'étape (D-151)", () => {
  it("laisse travailler DEUX HEURES une étape qui orchestre des juges", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Orchestration longue");
    const stepKey = await etapeDuPlan(client, runId, orchestrateur);
    await tenirDepuis(client, runId, stepKey, 120);

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true },
    });
    // Sans le correctif : `pending`, l'étape repart, et la salve de juges se paie deux fois.
    expect(etat.status, "deux heures de salves ne sont pas une étape morte").toBe("running");
  });

  it("finit quand même par reprendre une orchestration tenue CINQ heures", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Orchestration morte");
    const stepKey = await etapeDuPlan(client, runId, orchestrateur);
    await tenirDepuis(client, runId, stepKey, 300);

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true },
    });
    // Le bail allongé n'est pas un bail supprimé : un porteur mort finit par être remplacé.
    expect(etat.status).toBe("pending");
  });

  it("garde le bail COURT sur une étape qui ne consomme aucun quota", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Rendu local");
    const stepKey = await etapeDuPlan(client, runId, sansQuota);
    await tenirDepuis(client, runId, stepKey, 50);

    await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true },
    });
    // Rasteriser un schéma ou assembler un EPUB ne se paie pas en quota : le compromis
    // s'inverse, et faire attendre quatre heures protégerait quelque chose de gratuit.
    expect(etat.status, "une étape locale n'a pas besoin de quatre heures").toBe("pending");
  });
});

/**
 * D-149 — REPRENDRE UNE ORPHELINE NE CONSOMME PAS DE TENTATIVE.
 *
 * `claimStep` incrémente `attempt` à chaque PRISE. Une étape dont le porteur meurt a donc
 * consommé une tentative sans rien avoir tenté. Tant que `recoverRun` ne tournait qu'au
 * démarrage, c'était rare ; depuis D-147 elle tourne au battement, et trois reprises
 * suffisaient à atteindre `STEP_FAILURE_THRESHOLD` — `decide()` déclarait alors la branche
 * morte, avec tout l'aval `blocked`. Vécu sur `REJUGEMENT-DIFF` le 2026-08-16.
 */
describe("battementDuWorker — une reprise rend la tentative (D-149)", () => {
  it("trois reprises d'affilée ne consomment pas le budget d'échecs", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Budget de tentatives");
    const stepKey = await etapeDuPlan(client, runId, unAppel);

    for (let tour = 0; tour < 3; tour += 1) {
      // Le cycle réel : l'étape est PRISE (attempt++), son porteur meurt, le bail expire.
      await client.stepState.update({
        where: { runId_stepKey: { runId, stepKey } },
        data: { status: "running", attempt: { increment: 1 } },
      });
      await tenirDepuis(client, runId, stepKey, 50);
      await battementDuWorker(deps(), files(), new Date(), sansSauvegarde);
    }

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey },
      select: { status: true, attempt: true },
    });
    expect(etat.status).toBe("pending");
    // Sans le correctif, `attempt` vaudrait 3 : le seuil d'échec, atteint sans un seul échec.
    expect(etat.attempt, "trois accidents d'hébergement ne sont pas trois échecs").toBe(0);
  });
});

/**
 * D-150 — UN JOB QUI STALLE N'EST PAS UNE ÉTAPE QUI A ÉCHOUÉ.
 *
 * Le réconciliateur (`main.ts`) marquait `failed` DIRECTEMENT tout job que BullMQ déclarait
 * en échec, sans passer par `failStep` et donc sans consulter `STEP_FAILURE_THRESHOLD`. Or
 * BullMQ émet aussi `failed` quand un job STALLE — le processus qui le tenait est mort. Le
 * 2026-08-16, un job `REJUGEMENT-DIFF` resté `active` dans Redis a stallé trente secondes
 * après un redémarrage : étape `failed` avec `attempt = 0`, run entier `failed` en 150 ms.
 *
 * Ce fichier n'avait AUCUN test sur le réconciliateur — c'est ce qui a permis au défaut de
 * survivre à onze lots.
 */
describe("réconciliateur — un job en échec passe par le seuil (D-150)", () => {
  it("un premier échec accorde un SURSIS au lieu de condamner la branche", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Sursis du réconciliateur");
    const etape = await client.stepState.findFirstOrThrow({
      where: { runId },
      select: { stepKey: true },
    });

    const ecrit = await reconcilierJobEchoue(
      { prisma: client, relancer: async () => {}, publier: async () => {} },
      runId,
      etape.stepKey,
      "job stalled more than allowable limit",
    );

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey: etape.stepKey },
      select: { status: true, attempt: true },
    });
    // Sans le correctif : `failed` dès le premier événement, et tout l'aval bloqué.
    expect(ecrit, "un stall n'est pas trois échecs").toBe("pending");
    expect(etat.status).toBe("pending");
    expect(etat.attempt, "la tentative est comptée — c'est le sursis, pas l'impunité").toBe(1);
  });

  it("condamne quand même la branche au TROISIÈME échec", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Seuil du réconciliateur");
    const etape = await client.stepState.findFirstOrThrow({
      where: { runId },
      select: { stepKey: true },
    });
    const filet = { prisma: client, relancer: async () => {}, publier: async () => {} };

    // Une erreur DÉTERMINISTE — contexte incomposable, plan illisible — échoue à chaque
    // tour. Le seuil garde exactement son sens : trois échecs, puis la branche est morte.
    const ecrits = [];
    for (let tour = 0; tour < 3; tour += 1) {
      ecrits.push(await reconcilierJobEchoue(filet, runId, etape.stepKey, "contexte incomposable"));
    }

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey: etape.stepKey },
      select: { status: true, attempt: true, error: true },
    });
    expect(ecrits).toEqual(["pending", "pending", "failed"]);
    expect(etat.status).toBe("failed");
    expect(etat.attempt).toBe(3);
    expect(etat.error).toContain("contexte incomposable");
  });

  it("ne réécrit RIEN sur une étape déjà terminée — une relance a gagné la course", async (ctx) => {
    const client = exige(ctx, prisma, "base de test");
    const runId = await livreAvecRun(client, "Course du réconciliateur");
    const etape = await client.stepState.findFirstOrThrow({
      where: { runId },
      select: { stepKey: true },
    });
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: etape.stepKey } },
      data: { status: "done", attempt: 1 },
    });

    let relances = 0;
    const ecrit = await reconcilierJobEchoue(
      { prisma: client, relancer: async () => void (relances += 1), publier: async () => {} },
      runId,
      etape.stepKey,
      "job stalled more than allowable limit",
    );

    const etat = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey: etape.stepKey },
      select: { status: true, attempt: true },
    });
    expect(ecrit, "rien à réconcilier").toBeUndefined();
    expect(etat.status).toBe("done");
    expect(etat.attempt).toBe(1);
    expect(relances, "on ne relance pas un run pour une étape déjà faite").toBe(0);
  });
});
