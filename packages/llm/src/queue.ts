/**
 * File d'appels à priorités (docs/05 §3).
 *
 * « File unique sérialisée : tous les appels LLM du système passent par une file à
 * concurrence 1 (configurable à 2 max) — pas de parallélisme agressif (ADR-10). Le débit
 * est celui que votre abonnement permet, point. »
 *
 * La concurrence n'est donc pas un curseur de performance mais une CONTRAINTE DE
 * CONFORMITÉ : le plafond de 2 est dur, et aucune option ne le franchit.
 */

import type { LlmPriority } from "./types";

/** Plafond dur (docs/05 §3, ADR-10). Aucune configuration ne le dépasse. */
export const MAX_CONCURRENCY = 2;

interface Waiting<T> {
  priority: LlmPriority;
  /** Rang d'arrivée : préserve l'ordre à priorité égale, donc pas de famine. */
  sequence: number;
  task: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export interface LlmQueueOptions {
  concurrency?: number;
}

/**
 * LA file du processus. docs/05 §3 dit « **TOUS** les appels LLM du système passent par une
 * file à concurrence 1 » : une file par instance de passerelle ne tiendrait pas cette
 * promesse. Dès le lot 3, le worker et l'éditeur interactif coexistent dans le même
 * processus — deux passerelles, donc deux files, donc une concurrence réelle de 2 sans que
 * le plafond ne s'en aperçoive. Ce serait un contournement de quota par construction
 * (ADR-10), et aucun test portant sur une seule instance ne pourrait le voir.
 */
let sharedQueue: LlmQueue | undefined;

export function getSharedQueue(): LlmQueue {
  sharedQueue ??= new LlmQueue();
  return sharedQueue;
}

/** Réinitialise la file partagée — tests uniquement. */
export function resetSharedQueue(): void {
  sharedQueue = undefined;
}

export class LlmQueue {
  readonly concurrency: number;
  #waiting: Waiting<never>[] = [];
  #running = 0;
  #sequence = 0;

  constructor(options: LlmQueueOptions = {}) {
    const asked = options.concurrency ?? 1;
    const whole = Number.isFinite(asked) ? Math.trunc(asked) : 1;
    this.concurrency = Math.min(MAX_CONCURRENCY, Math.max(1, whole));
  }

  /** Appels en attente ou en cours. */
  get pending(): number {
    return this.#waiting.length + this.#running;
  }

  /**
   * Met une tâche en file et rend SON résultat à SON appelant. La tâche n'est appelée
   * qu'au moment où un créneau se libère : c'est là qu'est la sérialisation réelle.
   */
  run<T>(priority: LlmPriority, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#waiting.push({
        priority,
        sequence: this.#sequence++,
        task,
        resolve,
        reject,
      } as unknown as Waiting<never>);
      this.#pump();
    });
  }

  #pump(): void {
    while (this.#running < this.concurrency && this.#waiting.length > 0) {
      const next = this.#takeNext();
      if (!next) return;
      this.#running += 1;

      // `void` + `finally` : une tâche qui JETTE doit libérer le créneau, sinon un seul
      // échec gèlerait toute la génération du livre (docs/05 §4, « jamais de crash »).
      void (async () => {
        try {
          next.resolve((await next.task()) as never);
        } catch (error) {
          next.reject(error);
        } finally {
          this.#running -= 1;
          this.#pump();
        }
      })();
    }
  }

  /** L'interactif passe devant ; à priorité égale, le premier arrivé est le premier servi. */
  #takeNext(): Waiting<never> | undefined {
    let best = -1;
    for (let index = 0; index < this.#waiting.length; index += 1) {
      const candidate = this.#waiting[index]!;
      const champion = best === -1 ? undefined : this.#waiting[best]!;
      if (!champion) {
        best = index;
        continue;
      }
      const candidateIsInteractive = candidate.priority === "interactive";
      const championIsInteractive = champion.priority === "interactive";
      if (candidateIsInteractive !== championIsInteractive) {
        if (candidateIsInteractive) best = index;
        continue;
      }
      if (candidate.sequence < champion.sequence) best = index;
    }
    if (best === -1) return undefined;
    return this.#waiting.splice(best, 1)[0];
  }
}
