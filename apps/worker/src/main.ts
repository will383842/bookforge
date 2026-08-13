/**
 * Démarrage du worker (docs/02 §2 et §3, docs/06 §4).
 *
 * Le worker exécute le pipeline et héberge LUI-MÊME le serveur WebSocket sur le port 4781 —
 * décision ferme de docs/02 §3 : Next.js App Router ne peut pas héberger de serveur ws, et
 * il n'y aura pas de serveur Next custom.
 *
 * Ce fichier est volontairement mince : toute la décision vit dans `scheduler.ts`, qui est
 * pur et testé. Ici on ne fait que brancher — Redis, les files, le WebSocket, l'arrêt
 * propre.
 */

import { createServer } from "node:http";
import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { WebSocketServer, type WebSocket } from "ws";
import { PORTS, createLogger, getRuntime, runProgress } from "@bookforge/shared";
import { createPrismaClient } from "@bookforge/db";
import { createPrismaJournal } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import type { LlmGateway } from "@bookforge/llm";
import { executeStep, type ExecutorDeps } from "./execute";
import { loadRun, markStep, mettreEnPauseSiEnCours } from "./run";
import {
  battementDuWorker,
  dispatchRun,
  resumeRun,
  runningRunIds,
  sauvegardeQuotidienneDuWorker,
} from "./dispatch";
import { startCommandConsumer } from "./commands";
import { passerelleDuMode } from "./passerelle";
import {
  DEFAULT_JOB_OPTIONS,
  QUEUE_CONCURRENCY,
  QUEUE_NAMES,
  redisUrl,
  type QueueName,
} from "./queues";
import {
  PROGRESS_CHANNEL,
  buildProgressEvent,
  traiterMessageDeProgression,
  type ProgressEvent,
} from "./events";

const log = createLogger({ name: "worker" });

/** Charge utile d'un job : l'étape à exécuter. Rien de plus — aucun état en mémoire. */
export interface StepJobData {
  runId: string;
  stepKey: string;
}

/**
 * Options de démarrage. La passerelle reste INJECTABLE — un test d'intégration doit pouvoir
 * faire tourner le worker sans toucher au quota (ADR-8) — mais elle n'a plus de valeur par
 * défaut écrite ici : sans injection, c'est `config.llm.mode` qui décide (voir
 * `passerelle.ts`). Le garde-fou tient toujours, d'un cran plus haut : le défaut de
 * `configSchema` est `mock`, donc une installation neuve ne consomme aucun quota par
 * surprise. Ce qui change, c'est que la configuration peut enfin dire le contraire — elle
 * ne le pouvait pas, et le worker restait en simulation quoi qu'on y écrive.
 */
export interface StartWorkerOptions {
  gateway?: LlmGateway;
}

export interface WorkerHandle {
  close(): Promise<void>;
}

/**
 * Diffuse les événements de progression aux clients WebSocket connectés.
 *
 * Ils arrivent par Redis pub/sub plutôt que directement : le worker peut être redémarré ou
 * multiplié sans que l'UI perde le fil, et c'est Redis qui porte la diffusion (docs/02 §3).
 */
export function startWebSocketServer(port: number = PORTS.websocket): {
  close(): Promise<void>;
  broadcast(event: ProgressEvent): void;
  /** Le port RÉELLEMENT écouté — `0` demande un port libre, ce dont les tests ont besoin. */
  port(): number;
} {
  const clients = new Set<WebSocket>();
  /**
   * Le serveur répond en HTTP, et c'est le point : sans gestionnaire de requête, Node
   * ACCEPTE la connexion et ne répond JAMAIS. Une sonde de santé — celle de Playwright,
   * celle d'un `doctor`, un simple `curl` — restait alors pendue indéfiniment, sans erreur
   * et sans message. C'est ce qui a fait attendre une suite de tests vingt-cinq minutes
   * pour zéro ligne de sortie (D-082).
   *
   * `/sante` rend l'état ; tout le reste rend 404. Un port qui parle est diagnosticable ;
   * un port muet ne l'est pas. La doublure du canal temps réel expose déjà exactement ces
   * deux surfaces : le vrai worker les lui devait.
   */
  const server = createServer((requete, reponse) => {
    if (requete.url === "/sante") {
      reponse.writeHead(200, { "content-type": "application/json" });
      reponse.end(JSON.stringify({ ok: true, service: "worker", clients: clients.size }));
      return;
    }
    reponse.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    reponse.end("Ce port ne sert que le canal temps réel et /sante.");
  });
  const wss = new WebSocketServer({ server });

  wss.on("connection", (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    // Un client qui plante ne doit pas emporter le worker avec lui.
    socket.on("error", (error) => log.warn({ err: error }, "client websocket en erreur"));
  });

  server.listen(port, () => {
    log.info({ port: portEcoute() }, "serveur websocket démarré");
  });

  function portEcoute(): number {
    const adresse = server.address();
    return typeof adresse === "object" && adresse !== null ? adresse.port : port;
  }

  return {
    port: portEcoute,
    broadcast: (event) => {
      const payload = JSON.stringify(event);
      for (const socket of clients) {
        if (socket.readyState === socket.OPEN) socket.send(payload);
      }
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of clients) socket.close();
        wss.close(() => server.close(() => resolve()));
      }),
  };
}

/**
 * Démarre le worker. Rend une poignée de fermeture : sans elle, un test ou un `bookforge up`
 * qui s'arrête laisserait des connexions Redis ouvertes et le port 4781 occupé.
 */
export async function startWorker(options?: StartWorkerOptions): Promise<WorkerHandle> {
  const url = redisUrl();
  // `maxRetriesPerRequest: null` est EXIGÉ par BullMQ pour les connexions de workers :
  // sans lui, une coupure Redis fait échouer les jobs en cours au lieu de les reprendre.
  const connection = new IORedis(url, { maxRetriesPerRequest: null });
  const subscriber = new IORedis(url, { maxRetriesPerRequest: null });
  // Connexion DISTINCTE pour publier : une connexion ioredis abonnée à un canal refuse
  // toute autre commande. Réutiliser `subscriber` ferait échouer chaque publication.
  const publisher = new IORedis(url, { maxRetriesPerRequest: null });

  const websocket = startWebSocketServer();

  await subscriber.subscribe(PROGRESS_CHANNEL);
  // `traiterMessageDeProgression` ne lève JAMAIS — c'est sa raison d'être : la version
  // précédente faisait `JSON.parse` hors du `safeParse` ici même, et un octet non-JSON
  // publié sur le canal tuait le processus entier (reproduit le 2026-08-09).
  subscriber.on("message", (_channel, raw) =>
    traiterMessageDeProgression(raw, websocket.broadcast, log),
  );

  const queues = new Map<QueueName, Queue<StepJobData>>(
    QUEUE_NAMES.map((name) => [
      name,
      new Queue<StepJobData>(name, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
    ]),
  );

  // Les dépendances d'exécution sont construites UNE fois par processus : charger les 69
  // gabarits depuis le disque à chaque job coûterait plus cher que le job lui-même. Ce n'est
  // pas un état partagé entre jobs au sens de docs/06 §4 — c'est du référentiel en lecture
  // seule, versionné avec le code ; l'état du run, lui, vient toujours de la base.
  const prisma = createPrismaClient();

  /**
   * LA PASSERELLE VIENT DE `config.llm.mode` (docs/05 §1, ADR-8).
   *
   * Cette ligne écrivait `options?.gateway ?? createMockGateway()`, et le démarrage réel
   * appelle `startWorker()` sans options : le worker tournait TOUJOURS sur la simulation,
   * quelle que soit la configuration. Un utilisateur qui posait `claude-max` obtenait un
   * manuscrit de fixtures après deux heures d'attente, sans un message nulle part.
   *
   * Le garde-fou d'ADR-8 est déplacé, pas retiré : le défaut de `configSchema` est `mock`,
   * donc une installation neuve ne consomme toujours aucun quota par surprise — mais la
   * configuration peut désormais dire le contraire, ce qui était tout l'objet du réglage.
   */
  const runtime = getRuntime();
  const choisie =
    options?.gateway === undefined
      ? await passerelleDuMode(runtime.config, {
          secretsDir: runtime.paths.secrets,
          // ADR-7 : chaque appel écrit sa ligne `LlmCall` AVANT de retourner (docs/05 §2).
          journal: createPrismaJournal(prisma),
        })
      : { mode: "injectée" as const, gateway: options.gateway };
  log.info({ mode: choisie.mode }, "passerelle LLM choisie (docs/05 §1)");

  const executeur: ExecutorDeps = {
    prisma,
    gateway: choisie.gateway,
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };

  const workers = QUEUE_NAMES.map(
    (name) =>
      new Worker(
        name,
        async (job: Job<StepJobData>) => {
          const { runId, stepKey } = job.data;
          const snapshot = await loadRun(prisma, runId);
          const step = snapshot.plan.steps.find((candidate) => candidate.key === stepKey);
          if (step === undefined) {
            // Une étape absente du plan archivé ne peut PAS être exécutée : on ne saurait ni
            // quel gabarit appeler, ni ce dont elle dépend. Le job échoue franchement plutôt
            // que d'inventer un défaut raisonnable.
            throw new Error(
              `L'étape « ${stepKey} » n'existe pas dans le plan du run ${runId} (docs/06 §1).`,
            );
          }

          const outcome = await executeStep(executeur, runId, step);
          const etats = (await loadRun(prisma, runId)).states;
          await publisher.publish(
            PROGRESS_CHANNEL,
            JSON.stringify(
              buildProgressEvent({
                runId,
                stepKey,
                // `paused_quota`, `retry` et `awaiting_human` laissent tous l'étape `pending`
                // en base : l'événement doit dire ce que la timeline affichera, pas un statut
                // interne au moteur.
                stepStatus: ["paused_quota", "retry", "awaiting_human"].includes(outcome.status)
                  ? "pending"
                  : (outcome.status as "done" | "failed" | "skipped"),
                progress: runProgress(snapshot.plan.steps, etats),
                message: outcome.message ?? "",
              }),
            ),
          );

          if (outcome.status === "awaiting_human" || outcome.status === "paused_quota") {
            /**
             * Le RUN passe en pause, pas l'étape en échec (docs/06 §5). Rien n'est enfilé —
             * `dispatchRun` refuserait de toute façon, mais le dire ici évite de compter
             * sur ce refus.
             *
             * `mettreEnPauseSiEnCours` et non `markRun` : deux étapes qui tombent sur la
             * même fenêtre de quota au même instant demandaient toutes deux la pause, et la
             * seconde transition — illégale — faisait échouer le job d'une étape qui avait
             * pourtant fait exactement ce qu'il fallait.
             */
            await mettreEnPauseSiEnCours(
              prisma,
              runId,
              outcome.status === "paused_quota" ? "paused_quota" : "paused_user",
              outcome.message,
            );
          } else {
            // Ce que cette étape vient de débloquer part MAINTENANT. Sans ce dispatch, un run
            // s'arrêterait dès la première étape en ayant l'air d'attendre : la panne la plus
            // difficile à voir, parce qu'elle ne produit aucune erreur.
            await dispatchRun(executeur, queues, runId);
          }

          // Un échec est REMONTÉ à BullMQ : c'est lui qui compte les tentatives et applique
          // le back-off. Le taire ferait passer pour réussi un job qui n'a rien produit.
          if (outcome.status === "failed") {
            throw new Error(`Étape ${stepKey} en échec : ${outcome.message ?? "sans message"}`);
          }
          return outcome;
        },
        { connection, concurrency: QUEUE_CONCURRENCY[name] },
      ),
  );

  /**
   * LA RELANCE D'APRÈS-JOB — le seul moment où une étape peut se ré-enfiler ELLE-MÊME.
   *
   * Quand une étape échoue avec sursis (« Tentative 1/3 »), son job se termine `completed`
   * et le dispatch DU PROCESSEUR tente de la remettre en file — pendant que son propre job
   * est encore `active`. BullMQ avale silencieusement cet `add` (anti-doublon), et le run
   * cale pour toujours : mesuré le 2026-08-09 sur A4, 19/92, rien en vol, rien en échec.
   * `driveRun` ne pouvait pas le voir — il boucle en processus, sans file.
   *
   * D'où ce dispatch au `completed` : le job est fini, son cadavre se purge, la relance
   * part vraiment. Il est idempotent avec celui du processeur — l'anti-doublon des jobs
   * VIVANTS fait qu'un même travail n'est jamais doublé.
   */
  for (const worker of workers) {
    worker.on("completed", (job) => {
      void dispatchRun(executeur, queues, job.data.runId).catch((cause) => {
        log.error({ err: cause, jobId: job.id }, "dispatch d'après-job impossible");
      });
    });
  }

  /**
   * LE RÉCONCILIATEUR — un job qui meurt hors du processeur ne doit pas laisser un run
   * « running » pour l'éternité.
   *
   * Le processeur ci-dessus marque lui-même les étapes qu'il exécute. Mais une erreur levée
   * AVANT l'exécution — un contexte incomposable (« A4 n'a produit aucun brief pour le
   * chapitre 4 », mesuré le 2026-08-09), un plan illisible — fait échouer le JOB sans que
   * la base n'en sache rien : étape `pending`, run `running`, timeline muette, et rien ne
   * viendra jamais. L'échec doit exister QUELQUE PART où l'on regarde : dans `StepState`,
   * dans le statut du run, et sur le canal de progression.
   */
  for (const worker of workers) {
    worker.on("failed", (job) => {
      void (async () => {
        if (job === undefined) return;
        const { runId, stepKey } = job.data;
        const raison = job.failedReason ?? "échec sans message";
        const etat = await prisma.stepState.findFirst({
          where: { runId, stepKey },
          select: { status: true },
        });
        // `done` : une relance a gagné la course, il n'y a rien à réconcilier. `failed` :
        // le processeur a déjà marqué l'étape — on ne réécrit pas l'histoire, mais le run,
        // lui, doit encore être conclu. Autrement (`pending`, `running`) : c'est le cas
        // orphelin, l'étape porte enfin son échec.
        if (etat === null || etat.status === "done") return;
        if (etat.status === "pending") {
          // Le job A tourné — l'erreur a levé avant `claimStep` (contexte incomposable).
          // La machine à états n'a pas de `pending → failed`, et elle a raison : on passe
          // par `running`, qui est la vérité de ce qui vient d'arriver.
          await markStep(prisma, runId, stepKey, "running");
        }
        if (etat.status !== "failed") {
          await markStep(prisma, runId, stepKey, "failed", { error: raison });
        }
        // La CONCLUSION appartient à `dispatchRun` : lui seul sait si d'autres branches
        // restent exécutables. Conclure ici en `failed` a fauché un run dont 42 étapes
        // indépendantes (traduction, visuels, fabrication) pouvaient encore tourner —
        // docs/06 §5 ne condamne que l'AVAL d'une étape morte, jamais ses voisines.
        await dispatchRun(executeur, queues, runId);
        const apres = await loadRun(prisma, runId);
        await publisher.publish(
          PROGRESS_CHANNEL,
          JSON.stringify(
            buildProgressEvent({
              runId,
              stepKey,
              stepStatus: "failed",
              runStatus: "failed",
              progress: runProgress(apres.plan.steps, apres.states),
              message: raison,
            }),
          ),
        );
      })().catch((cause) => {
        // Le réconciliateur ne doit jamais tuer le worker : c'est lui le filet.
        log.error({ err: cause, jobId: job?.id }, "réconciliation d'un job échoué impossible");
      });
    });
  }

  // Reprise au démarrage (docs/06 §5) : les runs `running` que personne ne porte plus. Les
  // runs en PAUSE sont laissés tels quels — les reprendre annulerait une décision.
  for (const runId of await runningRunIds(executeur)) {
    const reprise = await resumeRun(executeur, queues, runId);
    log.info({ runId, ...reprise }, "run repris au démarrage");
  }

  // Le consommateur de `CommandQueue` (docs/02 §3, dette D-032). Sans lui, les neuf boutons
  // du Studio écrivent une ligne que personne ne lit : l'UI dit « le worker la prendra » et
  // rien ne se passe, sans la moindre erreur nulle part.
  const commandes = startCommandConsumer(
    {
      prisma,
      log,
      relancer: async (runId) => {
        await dispatchRun(executeur, queues, runId);
      },
    },
    {
      /**
       * Le battement périodique du worker — aujourd'hui, le réveil des pauses de quota
       * (docs/06 §5 : « reprise auto 15/30/60 min »).
       *
       * `rearmerLesPausesQuota` a passé six lots écrit, testé, et appelé par personne : un
       * run pausé restait figé pour toujours, et comme `paused_quota` tient le verrou
       * « un seul run actif par livre », le livre devenait impossible à relancer. Le
       * battement est donc une fonction NOMMÉE de `dispatch.ts` et non une closure écrite
       * ici : une closure anonyme aurait reproduit le même défaut d'un cran plus haut —
       * correcte, et invérifiable. `dispatch.integration.test.ts` exerce ce code, et
       * `main-cablage.test.ts` vérifie que cette ligne le branche encore.
       */
      aChaqueTour: async () => {
        await battementDuWorker(executeur, queues, new Date(), sauvegardeQuotidienneDuWorker);
      },
    },
  );

  log.info({ queues: QUEUE_NAMES }, "worker démarré");

  return {
    close: async () => {
      // ATTENDU, et non simplement demandé : un tour de file déjà parti continuerait
      // sinon ses requêtes pendant que `prisma.$disconnect()` ferme le client trois lignes
      // plus bas — et relèverait des commandes posées après l'arrêt.
      await commandes.close();
      await Promise.all([...workers].map((worker) => worker.close()));
      await Promise.all([...queues.values()].map((queue) => queue.close()));
      await websocket.close();
      await prisma.$disconnect();
      subscriber.disconnect();
      publisher.disconnect();
      connection.disconnect();
    },
  };
}

/* Démarrage direct : `pnpm --filter @bookforge/worker dev`. */
if (process.argv[1]?.endsWith("main.ts")) {
  const handle = await startWorker();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      log.info({ signal }, "arrêt demandé");
      void handle.close().then(() => process.exit(0));
    });
  }
}
