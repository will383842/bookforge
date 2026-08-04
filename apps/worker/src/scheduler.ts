/**
 * Ordonnanceur du DAG (docs/06 §1 et §4).
 *
 * « Chaque job = exécution d'UNE étape `StepState` ; le job lit tout depuis la base, écrit
 * tout en base/disque, publie un événement de progression. AUCUN état en mémoire entre
 * jobs. »
 *
 * Ce module est PUR : il décide quoi lancer, il ne lance rien. C'est ce qui permet de
 * l'éprouver sans Redis ni PostgreSQL — et donc d'éprouver la reprise, qui est justement
 * ce qu'on ne peut pas tester à la main.
 */

import {
  blockedSteps,
  isRunSettled,
  readySteps,
  reclaimOrphanSteps,
  runProgress,
  type PlanStep,
  type StepView,
} from "@bookforge/shared";
import type { QueueName } from "./queues";

/** Une étape du plan, enrichie de la file qui l'exécute. */
export interface ScheduledStep extends PlanStep {
  queue: QueueName;
}

export interface SchedulerInput {
  plan: readonly ScheduledStep[];
  states: readonly StepView[];
  /** Étapes déjà en file, pour ne pas les enfiler deux fois. */
  enqueued?: readonly string[];
}

export interface SchedulerDecision {
  /** Étapes à mettre en file MAINTENANT. */
  toEnqueue: ScheduledStep[];
  /** Étapes qui ne partiront jamais : leur branche est cassée. */
  blocked: ScheduledStep[];
  /** Progression pondérée, pour la barre honnête de docs/06 §6. */
  progress: number;
  /** Vrai quand plus rien ne peut avancer : le run doit conclure. */
  settled: boolean;
}

/**
 * Décide de l'état suivant du run. Ne modifie rien : l'appelant écrit en base, met en file
 * et publie les événements. Séparer la décision de l'exécution est ce qui rend le
 * comportement de reprise vérifiable.
 */
export function decide(input: SchedulerInput): SchedulerDecision {
  const dejaEnFile = new Set(input.enqueued ?? []);
  const prets = readySteps(input.plan, input.states) as ScheduledStep[];

  return {
    toEnqueue: prets.filter((step) => !dejaEnFile.has(step.key)),
    blocked: blockedSteps(input.plan, input.states) as ScheduledStep[],
    progress: runProgress(input.plan, input.states),
    settled: isRunSettled(input.plan, input.states),
  };
}

/**
 * Reprise au démarrage du worker (docs/06 §5, test de robustesse n°1).
 *
 * « Au redémarrage : `running` → `pending`, le DAG reprend exactement où il était, ZÉRO
 * artefact dupliqué. » Les étapes `running` sont orphelines par construction : le processus
 * qui les tenait n'existe plus. L'idempotence par `inputHash` fait le reste — une étape
 * dont les entrées n'ont pas bougé ne sera pas repayée.
 */
export function recoverOnBoot(states: readonly StepView[]): {
  states: StepView[];
  reclaimed: string[];
} {
  const reclaimed = states.filter((state) => state.status === "running").map((state) => state.key);
  return { states: reclaimOrphanSteps(states), reclaimed };
}

/**
 * Conclusion d'un run : `completed` si tout ce qui devait aboutir a abouti, `failed` s'il
 * reste des branches cassées. On ne déclare JAMAIS `completed` un run dont une branche a
 * échoué — le livre serait incomplet et personne ne le saurait.
 */
export function concludeRun(
  plan: readonly ScheduledStep[],
  states: readonly StepView[],
): "completed" | "failed" | undefined {
  if (!isRunSettled(plan, states)) return undefined;
  const parStatut = new Map(states.map((state) => [state.key, state.status]));
  const casse = plan.some((step) => {
    const status = parStatut.get(step.key) ?? "pending";
    return status === "failed" || status === "pending";
  });
  return casse ? "failed" : "completed";
}
