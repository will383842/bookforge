/**
 * DAG du plan de run (docs/06 §1 et §2).
 *
 * « Une étape ne démarre que si ses dépendances sont `done` ». Ce module répond à trois
 * questions, et rien d'autre : que peut-on lancer maintenant, qu'est-ce qui est
 * définitivement bloqué, et où en est-on. Il est PUR — la base est lue par l'appelant.
 */

import { BookForgeError } from "../errors";
import type { StepStatus } from "../schemas/pipeline";
import { SETTLED_STEP_STATUSES } from "./transitions";

export interface PlanStep {
  key: string;
  /** Clés dont cette étape dépend. Toutes doivent être `done` pour qu'elle démarre. */
  dependsOn?: readonly string[];
  /** Coût estimé, pour une barre de progression honnête (docs/06 §6). */
  cost?: number;
}

export interface StepView {
  key: string;
  status: StepStatus;
}

/**
 * Valide le plan : clés uniques, dépendances existantes, aucun cycle. Un cycle n'est pas
 * un détail théorique — il ferait attendre le worker indéfiniment sans qu'aucune étape ne
 * soit jamais prête, et le run paraîtrait figé sans erreur.
 */
export function validatePlan(plan: readonly PlanStep[]): void {
  const keys = new Set<string>();
  for (const step of plan) {
    if (keys.has(step.key)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `Étape en double dans le plan : ${step.key}.`,
        {
          key: step.key,
        },
      );
    }
    keys.add(step.key);
  }

  for (const step of plan) {
    for (const dependency of step.dependsOn ?? []) {
      if (!keys.has(dependency)) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          `L'étape ${step.key} dépend de ${dependency}, qui n'existe pas dans le plan.`,
          { key: step.key, dependency },
        );
      }
    }
  }

  // Détection de cycle par parcours en profondeur avec marquage tricolore.
  const byKey = new Map(plan.map((step) => [step.key, step]));
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const walk = (key: string, trail: readonly string[]): void => {
    if (visited.has(key)) return;
    if (visiting.has(key)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `Cycle de dépendances dans le plan : ${[...trail, key].join(" → ")}.`,
        { cycle: [...trail, key] },
      );
    }
    visiting.add(key);
    for (const dependency of byKey.get(key)?.dependsOn ?? []) {
      walk(dependency, [...trail, key]);
    }
    visiting.delete(key);
    visited.add(key);
  };

  for (const step of plan) walk(step.key, []);
}

/** Index rapide des statuts, avec un défaut `pending` pour une étape jamais écrite. */
function statusIndex(states: readonly StepView[]): Map<string, StepStatus> {
  return new Map(states.map((state) => [state.key, state.status]));
}

/**
 * Étapes réellement lançables : `pending` dont TOUTES les dépendances sont `done`, et dont
 * aucun ANCÊTRE n'attend encore (`pending` ou `running`).
 *
 * `failed` et `skipped` ne débloquent pas : une étape dont la dépendance a échoué ne doit
 * pas partir avec une entrée absente — c'est ainsi qu'une branche s'arrête sans arrêter
 * les autres (docs/06 §5).
 *
 * Le second critère ne change RIEN à un run ordinaire (une dépendance `done` a eu tous ses
 * ancêtres `done`). Il sert au rejeu : quand l'auteur refuse la promesse, S5 est remise en
 * attente alors que R1 à R6 restent `done` ; sans lui, A1 (qui ne dépend que de R1 à R6)
 * partirait pendant que S5 se refait, avec l'ancienne promesse ou sans elle.
 */
export function readySteps(plan: readonly PlanStep[], states: readonly StepView[]): PlanStep[] {
  const status = statusIndex(states);
  const byKey = new Map(plan.map((step) => [step.key, step]));
  const attend = (key: string): boolean => {
    const s = status.get(key) ?? "pending";
    return s === "pending" || s === "running";
  };
  // PR 47, point 5 : un ancêtre tombé (`failed`/`skipped`) bloque aussi une étape remise en
  // attente. Dans un run ordinaire, une dépendance `done` n'a jamais d'ancêtre tombé : rien ne
  // change.
  const tombe = (key: string): boolean => {
    const s = status.get(key);
    return s === "failed" || s === "skipped";
  };
  const memo = new Map<string, boolean>();
  /** Vrai si un ancêtre (direct ou non) de `key` attend encore. */
  const ancetreEnAttente = (key: string): boolean => {
    const connu = memo.get(key);
    if (connu !== undefined) return connu;
    memo.set(key, false); // coupe les cycles éventuels ; `validatePlan` les refuse déjà
    const resultat = (byKey.get(key)?.dependsOn ?? []).some(
      (dependance) => attend(dependance) || tombe(dependance) || ancetreEnAttente(dependance),
    );
    memo.set(key, resultat);
    return resultat;
  };
  return plan.filter((step) => {
    if ((status.get(step.key) ?? "pending") !== "pending") return false;
    if (!(step.dependsOn ?? []).every((dependency) => status.get(dependency) === "done")) {
      return false;
    }
    return !ancetreEnAttente(step.key);
  });
}

/**
 * Étapes définitivement bloquées : au moins une dépendance (directe ou transitive) est
 * `failed` ou `skipped`. Elles ne démarreront jamais — l'UI doit le dire plutôt que de
 * laisser croire à une attente.
 */
export function blockedSteps(plan: readonly PlanStep[], states: readonly StepView[]): PlanStep[] {
  const status = statusIndex(states);
  const byKey = new Map(plan.map((step) => [step.key, step]));
  const blocked = new Map<string, boolean>();

  const isBlocked = (key: string): boolean => {
    const known = blocked.get(key);
    if (known !== undefined) return known;
    blocked.set(key, false); // coupe les cycles éventuels ; `validatePlan` les refuse déjà

    // Pas de contrôle du statut de `key` lui-même : cette fonction n'est appelée que sur des
    // étapes `pending` (le filtre final) ou sur des dépendances déjà reconnues ni `failed`
    // ni `skipped` (le court-circuit ci-dessous). Le contrôle qui figurait ici était
    // inatteignable — c'est l'exigence de 100 % de couverture qui l'a révélé.
    const result = (byKey.get(key)?.dependsOn ?? []).some((dependency) => {
      const dependencyStatus = status.get(dependency) ?? "pending";
      if (dependencyStatus === "failed" || dependencyStatus === "skipped") return true;
      return isBlocked(dependency);
    });
    blocked.set(key, result);
    return result;
  };

  return plan.filter(
    (step) => (status.get(step.key) ?? "pending") === "pending" && isBlocked(step.key),
  );
}

/**
 * Progression pondérée par le coût estimé (docs/06 §6) : « pas de 99 % qui dure une heure ».
 * Une moyenne d'étapes mentirait — compiler 57 prompts et rédiger un chapitre ne pèsent pas
 * pareil.
 */
export function runProgress(plan: readonly PlanStep[], states: readonly StepView[]): number {
  if (plan.length === 0) return 1;
  const status = statusIndex(states);
  let total = 0;
  let acquis = 0;
  for (const step of plan) {
    const cost = step.cost ?? 1;
    total += cost;
    const own = status.get(step.key) ?? "pending";
    // `skipped` compte comme acquis : l'étape ne sera jamais faite, l'attendre bloquerait
    // la barre à jamais.
    if (own === "done" || own === "skipped") acquis += cost;
  }
  return total === 0 ? 1 : acquis / total;
}

/** Vrai quand plus rien ne peut avancer : tout est réglé, ou le reste est bloqué. */
export function isRunSettled(plan: readonly PlanStep[], states: readonly StepView[]): boolean {
  const status = statusIndex(states);
  const encore = plan.filter(
    (step) => !SETTLED_STEP_STATUSES.includes(status.get(step.key) ?? "pending"),
  );
  if (encore.length === 0) return true;
  return (
    readySteps(plan, states).length === 0 &&
    !encore.some((step) => (status.get(step.key) ?? "pending") === "running") &&
    encore.every((step) => blockedSteps(plan, states).some((blocked) => blocked.key === step.key))
  );
}
