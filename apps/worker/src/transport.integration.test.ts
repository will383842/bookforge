/**
 * LE TRANSPORT RÉEL — ce qu'aucun des 2 236 tests du projet n'avait jamais exécuté.
 *
 * Tous les tests du worker remplacent la file BullMQ par un objet maison (`as unknown as
 * Queue`), et le Livre d'Or exécute ses étapes en boucle dans le processus (`driveRun`),
 * sans transport du tout. Résultat, découvert le 2026-08-09 par le premier livre créé dans
 * le VRAI produit : BullMQ 6 refuse les `jobId` contenant `:`, les clés d'étapes en sont
 * pleines (`REDACTION:chapitre:1`), et CHAQUE `start-run` de production échouait à
 * l'enfilage — run « running », zéro job, livre figé à 0 % pour toujours.
 *
 * Un faux transport accepte ce que le vrai refuse. Ce fichier fait donc UNE chose :
 * exécuter `queue.add` du VRAI BullMQ, contre le VRAI Redis, avec les identifiants exacts
 * que la production construit. Il échoue sur le `jobId` d'avant — c'est sa raison d'être.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { jobId, verifierJobId } from "./dispatch";
import { redisUrl } from "./queues";

/** File dédiée au test — jamais celles de production, qu'un vrai worker écoute peut-être. */
const FILE_DE_TEST = "audit-transport-jobids";

let queue: Queue | undefined;
let socleErreur: string | undefined;

beforeAll(async () => {
  const connexion = new IORedis(redisUrl(), {
    maxRetriesPerRequest: null,
    retryStrategy: () => null,
    lazyConnect: true,
  });
  try {
    await connexion.connect();
    queue = new Queue(FILE_DE_TEST, { connection: connexion });
  } catch (cause) {
    socleErreur = `Redis injoignable (${String(cause)}) — le transport réel ne peut pas être éprouvé`;
    connexion.disconnect();
  }
});

afterAll(async () => {
  if (queue !== undefined) {
    // `obliterate` efface la file de test et ses clés Redis : un test qui laisse des jobs
    // derrière lui fera dérailler sa prochaine exécution (les jobId sont déterministes).
    await queue.obliterate({ force: true });
    await queue.close();
  }
});

function fileReelle(ctx: TestContext): Queue {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (queue === undefined) ctx.skip("file annoncée disponible mais absente");
  return queue as Queue;
}

/** Les formes réelles de clés d'étapes, une par famille du plan (docs/06 §2). */
const CLES_REELLES = [
  "BRIEF",
  "REDACTION:chapitre:12",
  "TRIBUNAL:chapitre:3",
  "VISUELS:graphique:1",
  "TRADUCTION:chapitre:7",
  "FABRICATION:epub:fr",
];

describe("le transport BullMQ accepte les identifiants que la production construit", () => {
  it("enfile une étape à clé multi-segments — le cas qui échouait en production", async (ctx) => {
    const file = fileReelle(ctx);
    // Le cuid est de la forme réelle ; la clé est celle d'une étape de rédaction.
    const job = await file.add(
      "REDACTION:chapitre:1",
      { runId: "cmsl8tkvz0001utlkqued4jsb", stepKey: "REDACTION:chapitre:1" },
      { jobId: jobId("cmsl8tkvz0001utlkqued4jsb", "REDACTION:chapitre:1") },
    );
    expect(job.id).toBeDefined();
  });

  it("enfile CHAQUE famille de clé du plan, y compris les mono-segment", async (ctx) => {
    const file = fileReelle(ctx);
    for (const cle of CLES_REELLES) {
      // Un seul refus suffisait à tuer le run entier : chaque famille doit passer.
      const job = await file.add(
        cle,
        { runId: "run-audit", stepKey: cle },
        { jobId: jobId("run-audit", cle) },
      );
      expect(job.id, `la clé « ${cle} » doit être acceptée par le vrai BullMQ`).toBeDefined();
    }
  });

  it("préserve l'anti-doublon : deux enfilages du même jobId ne font qu'UN job", async (ctx) => {
    const file = fileReelle(ctx);
    const identifiant = jobId("run-doublon", "TRIBUNAL:chapitre:2");
    await file.add(
      "TRIBUNAL:chapitre:2",
      { runId: "run-doublon", stepKey: "TRIBUNAL:chapitre:2" },
      { jobId: identifiant },
    );
    await file.add(
      "TRIBUNAL:chapitre:2",
      { runId: "run-doublon", stepKey: "TRIBUNAL:chapitre:2" },
      { jobId: identifiant },
    );
    // C'est le mécanisme sur lequel repose l'idempotence du dispatch (docs/06 §5) : le
    // changement de séparateur ne doit pas l'avoir affaibli.
    const jobs = await file.getJobs();
    expect(jobs.filter((j) => j.id === identifiant)).toHaveLength(1);
  });

  it("garde des identifiants distincts pour des étapes distinctes", (ctx) => {
    fileReelle(ctx);
    // Le remplacement `:` → `.` ne doit pas créer de collision entre clés voisines.
    const tous = CLES_REELLES.map((cle) => jobId("run-audit", cle));
    expect(new Set(tous).size).toBe(tous.length);
  });

  it("`verifierJobId` dit la même chose que le vrai BullMQ", () => {
    // Le contrat local qui protège les tests unitaires doit refléter le comportement réel :
    // sans deux-points, jamais un entier pur.
    for (const cle of CLES_REELLES) {
      expect(verifierJobId(jobId("cmsl8tkvz0001utlkqued4jsb", cle))).toBe(true);
    }
    expect(verifierJobId("run:BRIEF")).toBe(false);
    expect(verifierJobId("12345")).toBe(false);
  });
});

describe("la purge des cadavres — sans elle, aucune relance n'atteint jamais Redis", () => {
  /**
   * BullMQ ignore SILENCIEUSEMENT un `add` dont le jobId existe — y compris failed ou
   * completed, que `removeOnFail/removeOnComplete: false` gardent pour toujours. Mesuré le
   * 2026-08-09 : après UN échec de job, `retry-step`, `regenerate-chapter` et la reprise
   * après pause enfilaient dans le vide. Ces tests utilisent le VRAI `getState` et le VRAI
   * dédoublonnage — un faux BullMQ accepterait ce que le vrai ignore.
   */
  /**
   * Le cadavre est produit par un VRAI `Worker` BullMQ éphémère qui exécute (ou rate) le
   * job : `moveToCompleted` à la main exige le verrou d'un worker, et un état fabriqué par
   * un autre chemin que celui de production ne prouverait rien.
   */
  async function produireUnCadavre(
    identifiant: string,
    issue: "completed" | "failed",
  ): Promise<void> {
    const { Worker } = await import("bullmq");
    const connexion = new IORedis(redisUrl(), { maxRetriesPerRequest: null });
    await new Promise<void>((resolve, reject) => {
      const minuteur = setTimeout(
        () => reject(new Error("cadavre jamais produit en 15 s")),
        15_000,
      );
      const ouvrier = new Worker(
        FILE_DE_TEST,
        async () => {
          if (issue === "failed") throw new Error("échec voulu — production du cadavre");
          return "fini";
        },
        { connection: connexion },
      );
      const conclure = (id: string | undefined): void => {
        if (id !== identifiant) return;
        clearTimeout(minuteur);
        void ouvrier.close().then(() => resolve());
      };
      ouvrier.on("completed", (job) => conclure(job.id));
      ouvrier.on("failed", (job) => conclure(job?.id));
      ouvrier.on("error", () => {});
    });
    connexion.disconnect();
  }

  it("ré-enfile par-dessus un job COMPLETED — le chemin de « régénérer ce chapitre »", async (ctx) => {
    const file = fileReelle(ctx);
    const { enfilerEnPurgeantLeCadavre } = await import("./dispatch");
    const identifiant = jobId("run-cadavre-done", "E3:chapitre:1");

    await file.add(
      "E3:chapitre:1",
      { runId: "run-cadavre-done", stepKey: "E3:chapitre:1" },
      { jobId: identifiant },
    );
    await produireUnCadavre(identifiant, "completed");
    expect(await (await file.getJob(identifiant))?.getState()).toBe("completed");

    await enfilerEnPurgeantLeCadavre(file, "run-cadavre-done", "E3:chapitre:1");
    const ressuscite = await file.getJob(identifiant);
    expect(ressuscite).toBeDefined();
    // Un job `completed` relu ici serait le CADAVRE, pas la relance : l'état le distingue.
    expect(await ressuscite?.getState()).not.toBe("completed");
  });

  it("ré-enfile par-dessus un job FAILED — le chemin de « réessayer l'étape »", async (ctx) => {
    const file = fileReelle(ctx);
    const { enfilerEnPurgeantLeCadavre } = await import("./dispatch");
    const identifiant = jobId("run-cadavre-failed", "TRIBUNAL:chapitre:1");

    await file.add(
      "TRIBUNAL:chapitre:1",
      { runId: "run-cadavre-failed", stepKey: "TRIBUNAL:chapitre:1" },
      { jobId: identifiant },
    );
    await produireUnCadavre(identifiant, "failed");
    expect(await (await file.getJob(identifiant))?.getState()).toBe("failed");

    await enfilerEnPurgeantLeCadavre(file, "run-cadavre-failed", "TRIBUNAL:chapitre:1");
    const ressuscite = await file.getJob(identifiant);
    expect(ressuscite).toBeDefined();
    expect(await ressuscite?.getState()).not.toBe("failed");
  });

  it("NE double PAS un job vivant : l'anti-doublon des jobs en attente tient toujours", async (ctx) => {
    const file = fileReelle(ctx);
    const { enfilerEnPurgeantLeCadavre } = await import("./dispatch");

    await enfilerEnPurgeantLeCadavre(file, "run-vivant", "E2:chapitre:1");
    await enfilerEnPurgeantLeCadavre(file, "run-vivant", "E2:chapitre:1");
    // Deux dispatchs simultanés de la même étape (battement + fin d'étape) ne doivent
    // produire qu'UN travail : c'est le contrat d'idempotence de docs/06 §5.
    const jobs = await file.getJobs(["waiting", "prioritized", "delayed", "active"]);
    expect(jobs.filter((j) => j.id === jobId("run-vivant", "E2:chapitre:1"))).toHaveLength(1);
  });
});
