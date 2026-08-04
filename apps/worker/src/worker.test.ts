/**
 * Ordonnanceur et événements du worker (docs/06 §1, §4, §5, §6).
 *
 * Le cœur est PUR : ces tests éprouvent la reprise après coupure — c'est-à-dire exactement
 * ce qu'on ne peut pas vérifier à la main — sans Redis ni PostgreSQL.
 */

import { describe, expect, it } from "vitest";
import { QUEUE_CONCURRENCY, QUEUE_NAMES, redisUrl } from "./queues";
import { concludeRun, decide, recoverOnBoot, type ScheduledStep } from "./scheduler";
import { PROGRESS_CHANNEL, buildProgressEvent, progressEventSchema } from "./events";
import type { StepView } from "@bookforge/shared";

const PLAN: ScheduledStep[] = [
  { key: "S1", queue: "llm", cost: 1 },
  { key: "S2", queue: "llm", dependsOn: ["S1"], cost: 3 },
  { key: "V1", queue: "render", dependsOn: ["S1"], cost: 1 },
  { key: "F1", queue: "fabrication", dependsOn: ["S2", "V1"], cost: 5 },
];

function etats(entries: Record<string, StepView["status"]>): StepView[] {
  return Object.entries(entries).map(([key, status]) => ({ key, status }));
}

/* ------------------------------------------------------------------------- files */

describe("files BullMQ (docs/06 §4)", () => {
  it("déclare les quatre files du doc", () => {
    expect([...QUEUE_NAMES]).toEqual(["llm", "render", "fabrication", "commands"]);
  });

  it("SÉRIALISE la file `llm` — c'est une contrainte de conformité, pas un réglage", () => {
    // ADR-10 : la passerelle sérialise déjà ; cette valeur ne doit jamais la contredire,
    // sinon la file contournerait le quota que la passerelle protège.
    expect(QUEUE_CONCURRENCY.llm).toBe(1);
    expect(QUEUE_CONCURRENCY.fabrication).toBe(1);
  });

  it("laisse `render` paralléliser : elle ne consomme que du CPU local", () => {
    expect(QUEUE_CONCURRENCY.render).toBe(4);
  });

  it("prend l'URL Redis de l'environnement, sinon le port décalé de docker-compose", () => {
    expect(redisUrl({ REDIS_URL: "redis://ailleurs:1234" })).toBe("redis://ailleurs:1234");
    expect(redisUrl({})).toBe("redis://localhost:6380");
    expect(redisUrl({ REDIS_URL: "   " })).toBe("redis://localhost:6380");
  });
});

/* ------------------------------------------------------------------ ordonnancement */

describe("décision d'ordonnancement", () => {
  it("ne lance que la racine au départ", () => {
    const decision = decide({ plan: PLAN, states: [] });
    expect(decision.toEnqueue.map((s) => s.key)).toEqual(["S1"]);
    expect(decision.settled).toBe(false);
  });

  it("ouvre les deux branches parallèles ensemble", () => {
    const decision = decide({ plan: PLAN, states: etats({ S1: "done" }) });
    expect(decision.toEnqueue.map((s) => s.key)).toEqual(["S2", "V1"]);
  });

  it("N'ENFILE PAS DEUX FOIS une étape déjà en file", () => {
    // Sans cela, un redémarrage du worker relancerait un appel LLM déjà en cours : payé
    // deux fois pour un seul résultat (docs/19 R1).
    const decision = decide({ plan: PLAN, states: etats({ S1: "done" }), enqueued: ["S2"] });
    expect(decision.toEnqueue.map((s) => s.key)).toEqual(["V1"]);
  });

  it("porte la file de chaque étape jusqu'à la décision", () => {
    const decision = decide({ plan: PLAN, states: etats({ S1: "done" }) });
    expect(decision.toEnqueue.map((s) => s.queue)).toEqual(["llm", "render"]);
  });

  it("signale les branches définitivement cassées", () => {
    const decision = decide({ plan: PLAN, states: etats({ S1: "done", S2: "failed" }) });
    expect(decision.blocked.map((s) => s.key)).toEqual(["F1"]);
    // V1 reste lançable : une branche cassée n'arrête que la sienne (docs/06 §5).
    expect(decision.toEnqueue.map((s) => s.key)).toEqual(["V1"]);
  });

  it("rend une progression pondérée par le coût", () => {
    expect(decide({ plan: PLAN, states: etats({ S1: "done" }) }).progress).toBeCloseTo(0.1, 5);
  });
});

/* ------------------------------------------------------------------------ reprise */

describe("reprise au démarrage (docs/06 §5, robustesse n°1)", () => {
  it("récupère les étapes orphelines et les nomme", () => {
    const { states, reclaimed } = recoverOnBoot(
      etats({ S1: "done", S2: "running", V1: "running", F1: "pending" }),
    );
    expect(reclaimed.sort()).toEqual(["S2", "V1"]);
    expect(states.find((s) => s.key === "S2")?.status).toBe("pending");
    expect(states.find((s) => s.key === "S1")?.status).toBe("done");
  });

  it("le DAG repart EXACTEMENT où il en était", () => {
    // Une étape `running` au moment de la coupure redevient lançable, et rien d'autre ne
    // bouge : c'est la définition contractuelle de la reprise.
    const { states } = recoverOnBoot(etats({ S1: "done", S2: "running" }));
    const decision = decide({ plan: PLAN, states });
    expect(decision.toEnqueue.map((s) => s.key).sort()).toEqual(["S2", "V1"]);
  });

  it("ne signale rien quand aucune étape n'était en cours", () => {
    expect(recoverOnBoot(etats({ S1: "done" })).reclaimed).toEqual([]);
  });
});

/* --------------------------------------------------------------------- conclusion */

describe("conclusion d'un run", () => {
  it("ne conclut pas tant que le run avance", () => {
    expect(concludeRun(PLAN, etats({ S1: "done" }))).toBeUndefined();
  });

  it("conclut `completed` quand tout a abouti", () => {
    expect(concludeRun(PLAN, etats({ S1: "done", S2: "done", V1: "done", F1: "done" }))).toBe(
      "completed",
    );
  });

  it("NE DÉCLARE JAMAIS `completed` un run dont une branche a échoué", () => {
    // Le livre serait incomplet et personne ne le saurait — c'est le pire des deux mondes.
    expect(concludeRun(PLAN, etats({ S1: "done", S2: "failed", V1: "done" }))).toBe("failed");
  });

  it("compte `skipped` comme abouti", () => {
    expect(concludeRun(PLAN, etats({ S1: "done", S2: "skipped", V1: "done", F1: "skipped" }))).toBe(
      "completed",
    );
  });
});

/* ---------------------------------------------------------------------- événements */

describe("événements de progression (docs/06 §6)", () => {
  const NOW = new Date("2026-08-04T10:00:00.000Z");

  it("construit un événement valide", () => {
    const event = buildProgressEvent({
      runId: "run_1",
      stepKey: "S2",
      stepStatus: "running",
      progress: 0.25,
      message: "rédaction du chapitre 2",
      now: NOW,
    });
    expect(event.runId).toBe("run_1");
    expect(event.progress).toBe(0.25);
    expect(event.emittedAt).toBe("2026-08-04T10:00:00.000Z");
    expect(progressEventSchema.safeParse(event).success).toBe(true);
  });

  it("BORNE la progression au lieu d'échouer sur un arrondi flottant", () => {
    // Un 1.0000000002 ferait échouer la validation au pire moment : juste à la fin d'un
    // run réussi.
    expect(buildProgressEvent({ runId: "r", progress: 1.0000000002, now: NOW }).progress).toBe(1);
    expect(buildProgressEvent({ runId: "r", progress: -0.5, now: NOW }).progress).toBe(0);
  });

  it("porte l'heure de reprise en pause quota (docs/05 §3)", () => {
    const event = buildProgressEvent({
      runId: "r",
      runStatus: "paused_quota",
      progress: 0.4,
      retryAt: new Date("2026-08-04T10:15:00.000Z"),
      now: NOW,
    });
    expect(event.retryAt).toBe("2026-08-04T10:15:00.000Z");
    expect(event.runStatus).toBe("paused_quota");
  });

  it("REFUSE un événement malformé plutôt que de le publier", () => {
    // Un événement invalide afficherait une progression fausse dans la timeline, alors que
    // docs/06 §6 exige précisément une barre honnête.
    expect(() => buildProgressEvent({ runId: "", progress: 0.5, now: NOW })).toThrow();
    expect(progressEventSchema.safeParse({ runId: "r", progress: 2 }).success).toBe(false);
    expect(
      progressEventSchema.safeParse({
        runId: "r",
        progress: Number.NaN,
        emittedAt: NOW.toISOString(),
      }).success,
    ).toBe(false);
  });

  it("publie sur un canal unique, l'UI filtrant par run", () => {
    expect(PROGRESS_CHANNEL).toBe("bookforge:progress");
  });
});
