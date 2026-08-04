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
import { PORTS, createLogger } from "@bookforge/shared";
import { DEFAULT_JOB_OPTIONS, QUEUE_CONCURRENCY, QUEUE_NAMES, redisUrl } from "./queues";
import { PROGRESS_CHANNEL, progressEventSchema, type ProgressEvent } from "./events";

const log = createLogger({ name: "worker" });

/** Charge utile d'un job : l'étape à exécuter. Rien de plus — aucun état en mémoire. */
export interface StepJobData {
  runId: string;
  stepKey: string;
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
export async function startWorker(): Promise<WorkerHandle> {
  const url = redisUrl();
  // `maxRetriesPerRequest: null` est EXIGÉ par BullMQ pour les connexions de workers :
  // sans lui, une coupure Redis fait échouer les jobs en cours au lieu de les reprendre.
  const connection = new IORedis(url, { maxRetriesPerRequest: null });
  const subscriber = new IORedis(url, { maxRetriesPerRequest: null });

  const websocket = startWebSocketServer();

  await subscriber.subscribe(PROGRESS_CHANNEL);
  subscriber.on("message", (_channel, raw) => {
    const parsed = progressEventSchema.safeParse(JSON.parse(raw));
    // Un événement malformé est ignoré et JOURNALISÉ : le laisser passer afficherait une
    // progression fausse dans la timeline (docs/06 §6).
    if (parsed.success) websocket.broadcast(parsed.data);
    else log.warn({ issues: parsed.error.issues }, "événement de progression invalide, ignoré");
  });

  const queues = QUEUE_NAMES.map(
    (name) => new Queue(name, { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS }),
  );

  const workers = QUEUE_NAMES.map(
    (name) =>
      new Worker(
        name,
        async (job: Job<StepJobData>) => {
          // L'exécution réelle d'une étape arrive avec les 57 prompts : elle a besoin du
          // compilateur, du jeu de gabarits et des schémas de sortie. Le squelette est ici
          // pour que la mécanique de file soit éprouvable dès maintenant.
          log.info({ queue: name, ...job.data }, "étape reçue");
          throw new Error(
            `Exécution de l'étape « ${job.data.stepKey} » non encore branchée : elle arrive avec les 57 prompts (docs/17 §4, lot 3).`,
          );
        },
        { connection, concurrency: QUEUE_CONCURRENCY[name] },
      ),
  );

  log.info({ queues: QUEUE_NAMES }, "worker démarré");

  return {
    close: async () => {
      await Promise.all(workers.map((worker) => worker.close()));
      await Promise.all(queues.map((queue) => queue.close()));
      await websocket.close();
      subscriber.disconnect();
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
