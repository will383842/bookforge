/**
 * Machine à états du pipeline (docs/06 §1). `StepState` est la source de vérité : aucun
 * état n'est gardé en mémoire entre deux jobs (docs/06 §4).
 *
 * ```
 * pending ──► running ──► done
 *                │
 *                ├──► failed   (après 3 tentatives ; n'arrête que sa branche)
 *                └──► pending  (reprise après pause quota / redémarrage machine)
 *
 * Run : running ──► paused_quota | paused_user ──► running ──► completed | failed | cancelled
 * ```
 *
 * Ce module est PUR : aucune base, aucun réseau, aucune horloge. C'est ce qui permet de le
 * couvrir à 100 % comme l'exige docs/16 §2, et de raisonner sur la reprise sans monter un
 * environnement.
 */

import { BookForgeError } from "../errors";
import type { RunStatus, StepStatus } from "../schemas/pipeline";

/* --------------------------------------------------------------------- étapes */

/** Transitions légales d'une étape. Tout ce qui n'est pas ici est illégal. */
const STEP_TRANSITIONS: Readonly<Record<StepStatus, readonly StepStatus[]>> = Object.freeze({
  // `skipped` est atteignable dès `pending` : une branche devenue inutile (option
  // désactivée, moule sans artefact) n'a pas à passer par `running`.
  pending: ["running", "skipped"],
  // `running → pending` N'EST PAS une anomalie : c'est la reprise après pause quota ou
  // redémarrage de la machine — le test de robustesse n°1 de docs/16.
  running: ["done", "failed", "pending"],
  // `done → pending` : une étape peut être RELANCÉE par un run partiel (docs/15) ou par
  // une édition manuelle qui invalide son résultat (docs/06 §5).
  done: ["pending"],
  // `failed → pending` : bouton « réessayer cette étape » de l'UI (docs/06 §5).
  failed: ["pending"],
  skipped: ["pending"],
});

/** Statuts d'étape terminaux au sens du DAG : ils ne bloquent plus rien. */
export const SETTLED_STEP_STATUSES: readonly StepStatus[] = ["done", "failed", "skipped"];

export function canTransitionStep(from: StepStatus, to: StepStatus): boolean {
  return (STEP_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Applique une transition d'étape ou LÈVE. On refuse explicitement plutôt que d'ignorer :
 * une transition illégale silencieuse laisserait le DAG dans un état que personne ne sait
 * plus expliquer, et c'est exactement ce que `ILLEGAL_TRANSITION` existe pour dire.
 */
export function transitionStep(from: StepStatus, to: StepStatus, stepKey?: string): StepStatus {
  if (!canTransitionStep(from, to)) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Transition d'étape illégale : ${from} → ${to}${stepKey ? ` (${stepKey})` : ""}.`,
      { from, to, stepKey },
    );
  }
  return to;
}

/* ----------------------------------------------------------------------- runs */

const RUN_TRANSITIONS: Readonly<Record<RunStatus, readonly RunStatus[]>> = Object.freeze({
  running: ["paused_quota", "paused_user", "completed", "failed", "cancelled"],
  // Une pause quota se lève seule (reprise auto, docs/05 §3) ; l'utilisateur peut aussi
  // annuler pendant la pause, sans repasser par `running`.
  paused_quota: ["running", "cancelled", "failed"],
  paused_user: ["running", "cancelled", "failed"],
  // Statuts ABOUTIS : le livre est rendu, ou l'abandon est décidé. Une nouvelle génération
  // est un NOUVEAU run — c'est ce qui garde l'historique lisible.
  completed: [],
  cancelled: [],
  /**
   * `failed → running` : LA REPRISE APRÈS CORRECTION (docs/06 §5).
   *
   * `failed` était rangé avec `completed` et `cancelled`, et il ne leur ressemble pas. Les
   * deux autres disent une FIN — le livre est rendu, ou abandonné. `failed` dit seulement
   * qu'une étape est tombée, souvent pour une cause extérieure au livre : une limite
   * d'abonnement, un gabarit à corriger, une panne. Le 2026-08-12, un run de 126 étapes
   * terminées est mort sur une limite hebdomadaire, et cette porte fermée n'offrait qu'une
   * issue : un livre neuf et quarante minutes de replay pour une cause qui se levait seule.
   *
   * Tout l'état vit dans `StepState` et la reprise relit tout depuis la base : rouvrir
   * n'invente rien, cela emprunte le chemin qui existait déjà pour `paused_user`.
   *
   * **Une seule porte, et le verrou reste vrai.** `failed` demeure dans
   * {@link TERMINAL_RUN_STATUSES} : il ne tient pas le verrou « un seul run actif par
   * livre », ce qui permet d'en lancer un neuf après un échec. Reprendre un run échoué
   * alors qu'un autre est actif est donc refusé — par l'index unique partiel en base, et
   * par une vérification explicite avant lui, pour que le refus se lise.
   */
  failed: ["running"],
});

/**
 * Statuts de run terminaux. Ils libèrent le verrou « un seul run actif par livre ».
 *
 * « Terminal » ne veut PAS dire « définitif » depuis la reprise après correction : `failed`
 * libère le verrou et peut pourtant repartir. Les deux notions étaient confondues tant
 * qu'elles coïncidaient ; elles ne coïncident plus.
 */
export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = ["completed", "failed", "cancelled"];

/** Statuts dont un run ne revient JAMAIS : le livre est rendu, ou l'abandon est décidé. */
export const DEFINITIVE_RUN_STATUSES: readonly RunStatus[] = ["completed", "cancelled"];

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return (RUN_TRANSITIONS[from] ?? []).includes(to);
}

export function transitionRun(from: RunStatus, to: RunStatus, runId?: string): RunStatus {
  if (!canTransitionRun(from, to)) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Transition de run illégale : ${from} → ${to}${runId ? ` (${runId})` : ""}.`,
      { from, to, runId },
    );
  }
  return to;
}

/**
 * Remet en `pending` les étapes restées `running` — au redémarrage du worker, elles sont
 * orphelines : le processus qui les tenait n'existe plus (docs/06 §1 et §5).
 *
 * L'idempotence par `inputHash` est ce qui rend l'opération sûre : rejouer une étape déjà
 * aboutie ne produit pas un second artefact (docs/19 R1, « rien n'est payé deux fois »).
 */
export function reclaimOrphanSteps<T extends { status: StepStatus }>(steps: readonly T[]): T[] {
  return steps.map((step) => (step.status === "running" ? { ...step, status: "pending" } : step));
}
