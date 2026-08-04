/**
 * TDD — file d'appels (CLAUDE.md : zone quota). Écrit avant `queue.ts`.
 *
 * La concurrence 1 n'est PAS un réglage de performance : c'est une exigence de conformité
 * d'usage (ADR-10, docs/19 R2 — « pas de parallélisme agressif visant à contourner les
 * quotas »). Ces tests la figent, ainsi que le plafond de 2 et la priorité interactive.
 */

import { describe, expect, it } from "vitest";
import { LlmQueue, MAX_CONCURRENCY } from "./queue";

/** Promesse dont on garde la main : permet de contrôler l'ordre sans horloge. */
function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("concurrence 1 par défaut (ADR-10)", () => {
  it("SÉRIALISE réellement : le second appel n'entre pas tant que le premier tourne", async () => {
    const queue = new LlmQueue();
    const premier = deferred();
    let enCours = 0;
    let maxSimultane = 0;

    const observer = async (attendre: Promise<void>): Promise<void> => {
      enCours += 1;
      maxSimultane = Math.max(maxSimultane, enCours);
      await attendre;
      enCours -= 1;
    };

    const a = queue.run("background", () => observer(premier.promise));
    const b = queue.run("background", () => observer(Promise.resolve()));

    // `b` ne doit pas avoir démarré : la preuve est qu'un seul travail est en cours.
    await Promise.resolve();
    expect(enCours).toBe(1);

    premier.resolve();
    await Promise.all([a, b]);
    expect(maxSimultane).toBe(1);
  });

  it("plafonne la concurrence à 2, même si on en demande davantage", () => {
    // « file à concurrence 1 (configurable à 2 max) » — docs/05 §3. Un réglage qui
    // laisserait passer 8 contournerait le quota, ce qu'ADR-10 interdit.
    expect(MAX_CONCURRENCY).toBe(2);
    expect(new LlmQueue({ concurrency: 8 }).concurrency).toBe(2);
    expect(new LlmQueue({ concurrency: 2 }).concurrency).toBe(2);
    expect(new LlmQueue({ concurrency: 0 }).concurrency).toBe(1);
    expect(new LlmQueue({ concurrency: -3 }).concurrency).toBe(1);
    expect(new LlmQueue({ concurrency: 1.7 }).concurrency).toBe(1);
  });
});

describe("priorités : l'interactif double le travail de fond (docs/05 §3)", () => {
  it("sert les requêtes interactives avant les gros jobs déjà en attente", async () => {
    const queue = new LlmQueue();
    const bloquant = deferred();
    const ordre: string[] = [];

    // Un gros job occupe la file…
    const occupe = queue.run("background", async () => {
      ordre.push("fond-1");
      await bloquant.promise;
    });
    // …trois autres s'empilent derrière lui, dont un interactif arrivé EN DERNIER.
    const fond2 = queue.run("background", () => {
      ordre.push("fond-2");
      return Promise.resolve();
    });
    const fond3 = queue.run("background", () => {
      ordre.push("fond-3");
      return Promise.resolve();
    });
    const interactif = queue.run("interactive", () => {
      ordre.push("interactif");
      return Promise.resolve();
    });

    bloquant.resolve();
    await Promise.all([occupe, fond2, fond3, interactif]);

    expect(ordre[0]).toBe("fond-1");
    // Arrivé dernier, servi premier : c'est tout l'intérêt de la priorité.
    expect(ordre[1]).toBe("interactif");
    expect(ordre.slice(2)).toEqual(["fond-2", "fond-3"]);
  });

  it("préserve l'ordre d'arrivée à priorité égale (pas de famine)", async () => {
    const queue = new LlmQueue();
    const bloquant = deferred();
    const ordre: number[] = [];

    const premier = queue.run("background", () => bloquant.promise);
    const suivants = [1, 2, 3, 4].map((n) =>
      queue.run("background", () => {
        ordre.push(n);
        return Promise.resolve();
      }),
    );

    bloquant.resolve();
    await Promise.all([premier, ...suivants]);
    expect(ordre).toEqual([1, 2, 3, 4]);
  });
});

describe("robustesse de la file", () => {
  it("un appel qui ÉCHOUE ne bloque pas la file", async () => {
    // docs/05 §4 : « jamais de crash du worker ». Une tâche qui jette ne doit pas laisser
    // le verrou pris — sinon un seul échec gèle toute la génération du livre.
    const queue = new LlmQueue();
    const echec = queue.run("background", () => Promise.reject(new Error("boum")));
    await expect(echec).rejects.toThrow("boum");

    const apres = await queue.run("background", () => Promise.resolve("vivant"));
    expect(apres).toBe("vivant");
    expect(queue.pending).toBe(0);
  });

  it("rend le résultat de chaque tâche à SON appelant", async () => {
    const queue = new LlmQueue();
    const resultats = await Promise.all([
      queue.run("background", () => Promise.resolve("a")),
      queue.run("interactive", () => Promise.resolve("b")),
      queue.run("background", () => Promise.resolve("c")),
    ]);
    expect(resultats).toEqual(["a", "b", "c"]);
  });

  it("compte ce qui reste à faire", async () => {
    const queue = new LlmQueue();
    const bloquant = deferred();
    const travaux = [
      queue.run("background", () => bloquant.promise),
      queue.run("background", () => Promise.resolve()),
      queue.run("background", () => Promise.resolve()),
    ];
    expect(queue.pending).toBe(3);
    bloquant.resolve();
    await Promise.all(travaux);
    expect(queue.pending).toBe(0);
  });
});
