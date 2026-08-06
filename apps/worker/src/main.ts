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
import { PORTS, createLogger, runProgress } from "@bookforge/shared";
import { createPrismaClient } from "@bookforge/db";
import { createMockGateway } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import type { LlmGateway } from "@bookforge/llm";
import { executeStep, type ExecutorDeps } from "./execute";
import { loadRun, markRun } from "./run";
import { dispatchRun, rearmerLesPausesQuota, resumeRun, runningRunIds } from "./dispatch";
import { startCommandConsumer } from "./commands";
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
  progressEventSchema,
  type ProgressEvent,
} from "./events";

const log = createLogger({ name: "worker" });

/** Charge utile d'un job : l'étape à exécuter. Rien de plus — aucun état en mémoire. */
export interface StepJobData {
  runId: string;
  stepKey: string;
}

/**
 * Options de démarrage. La passerelle est INJECTABLE : en production c'est la passerelle
 * Claude Max (ADR-2), mais un `bookforge up` de démonstration ou un test d'intégration doit
 * pouvoir faire tourner le worker en mock sans toucher au quota (ADR-8). Le défaut est donc
 * le MOCK, jamais la vraie passerelle : un worker qui consommerait du quota parce que
 * quelqu'un a oublié un argument serait un défaut coûteux et silencieux.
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
function startWebSocketServer(): { close(): Promise<void>; broadcast(event: ProgressEvent): void } {
  const clients = new Set<WebSocket>();
  const server = createServer();
  const wss = new WebSocketServer({ server });

  wss.on("connection", (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    // Un client qui plante ne doit pas emporter le worker avec lui.
    socket.on("error", (error) => log.warn({ err: error }, "client websocket en erreur"));
  });

  server.listen(PORTS.websocket, () => {
    log.info({ port: PORTS.websocket }, "serveur websocket démarré");
  });

  return {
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
  subscriber.on("message", (_channel, raw) => {
    const parsed = progressEventSchema.safeParse(JSON.parse(raw));
    // Un événement malformé est ignoré et JOURNALISÉ : le laisser passer afficherait une
    // progression fausse dans la timeline (docs/06 §6).
    if (parsed.success) websocket.broadcast(parsed.data);
    else log.warn({ issues: parsed.error.issues }, "événement de progression invalide, ignoré");
  });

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
  const executeur: ExecutorDeps = {
    prisma,
    gateway: options?.gateway ?? createMockGateway(),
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

          if (outcome.status === "awaiting_human") {
            await markRun(prisma, runId, "paused_user", outcome.message);
          } else if (outcome.status === "paused_quota") {
            // Quota atteint : le RUN passe en pause, pas l'étape en échec (docs/06 §5). Rien
            // n'est enfilé — `dispatchRun` refuserait de toute façon, mais le dire ici évite
            // de compter sur ce refus.
            await markRun(prisma, runId, "paused_quota", outcome.message);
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
       * Le réveil des pauses de quota (docs/06 §5 : « reprise auto 15/30/60 min »).
       *
       * `rearmerLesPausesQuota` existait depuis le lot 3, documenté comme « le défaut le
       * plus grave du lot »… et n'était appelé par personne. Un correctif écrit et jamais
       * branché ne corrige rien : le run restait `paused_quota` pour toujours, et comme ce
       * statut tient le verrou « un seul run actif par livre », le livre devenait
       * impossible à relancer. C'est la même famille de défaut que les commandes du lot 8
       * — quelque chose d'écrit, testé, et que rien n'exécute.
       */
      aChaqueTour: async () => {
        const rapport = await rearmerLesPausesQuota(executeur, queues, new Date());
        for (const ligne of rapport.filter((reprise) => reprise.repris)) {
          log.info({ runId: ligne.runId }, "pause quota écoulée : run repris");
        }
      },
    },
  );

  log.info({ queues: QUEUE_NAMES }, "worker démarré");

  return {
    close: async () => {
      commandes.close();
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
