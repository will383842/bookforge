/**
 * Le moteur du run : boucle décider → exécuter → conclure (docs/06 §1, §4 et §5).
 *
 * Il est séparé de BullMQ à dessein. `main.ts` branche les files et Redis ; ici on ne fait
 * que faire avancer un run, une étape à la fois, en relisant la base entre chaque. C'est ce
 * qui rend le Livre d'Or (docs/16) exécutable en moins de cinq minutes et le test de reprise
 * après coupure possible du tout : on peut arrêter la boucle N'IMPORTE OÙ et la relancer,
 * exactement comme le ferait une machine qu'on éteint.
 *
 * La sérialisation n'est pas une simplification : docs/06 §4 rappelle que la file `llm` est à
 * concurrence 1-2 et « sérialise les juges d'un même chapitre — le parallélisme logique du
 * DAG reste correct, le débit est celui du quota ». Exécuter dans l'ordre que
 * `readySteps` rend produit donc le même livre que la vraie file, en moins de plomberie.
 */

import {
  errorMessage,
  isBookForgeError,
  runProgress,
  type RunPlanStep,
  type StepView,
} from "@bookforge/shared";
import { concludeRun, decide, type ScheduledStep } from "./scheduler";
import { executeStep, type ExecutorDeps } from "./execute";
import { loadRun, markRun, markStep, recoverRun } from "./run";

export interface DriveOptions {
  /** Plafond d'étapes exécutées — garde-fou anti-boucle, jamais un plafond métier. */
  maxSteps?: number;
  /**
   * Interrompt la boucle AVANT d'exécuter cette étape, en laissant le run exactement dans
   * l'état où une coupure de courant l'aurait laissé. C'est le seul moyen honnête de tester
   * la reprise de docs/06 §5 : simuler la panne plutôt que la décrire.
   */
  stopBefore?: (step: RunPlanStep, done: number) => boolean;
  /** Rappel de progression — l'UI le reçoit par WebSocket, les tests s'en servent pour tracer. */
  onProgress?: (event: {
    stepKey: string;
    status: string;
    progress: number;
    message?: string;
  }) => void;
}

export interface DriveResult {
  /** Conclusion du run, ou `undefined` si la boucle s'est arrêtée avant la fin. */
  status: "completed" | "failed" | "paused_quota" | undefined;
  executed: string[];
  reused: string[];
  failed: { stepKey: string; message: string }[];
  progress: number;
  /** Vrai si la boucle s'est arrêtée sur `stopBefore` — le run n'est ni fini ni cassé. */
  interrupted: boolean;
}

/**
 * Fait avancer un run jusqu'à ce qu'il conclue, se mette en pause, ou soit interrompu.
 *
 * `recoverRun` est appelé D'ABORD, systématiquement : c'est littéralement le comportement de
 * docs/06 §5 (« au redémarrage : `running` → `pending` »). Le faire à chaque démarrage plutôt
 * qu'au premier seulement est ce qui rend la reprise idempotente — relancer deux fois de
 * suite ne doit rien casser.
 */
export async function driveRun(
  deps: ExecutorDeps,
  runId: string,
  options: DriveOptions = {},
): Promise<DriveResult> {
  const reprises = await recoverRun(deps.prisma, runId);
  if (reprises.length > 0) {
    deps.log.info({ runId, reprises }, "étapes orphelines remises en attente (docs/06 §5)");
  }

  const executed: string[] = [];
  const reused: string[] = [];
  const failed: { stepKey: string; message: string }[] = [];
  const plafond = options.maxSteps ?? 5_000;

  for (let tour = 0; tour < plafond; tour += 1) {
    const snapshot = await loadRun(deps.prisma, runId);
    const scheduled: ScheduledStep[] = snapshot.plan.steps.map((step) => ({
      key: step.key,
      dependsOn: step.dependsOn,
      cost: step.cost,
      queue: step.queue,
    }));
    const decision = decide({ plan: scheduled, states: snapshot.states });

    if (decision.settled) {
      const conclusion = concludeRun(scheduled, snapshot.states);
      if (conclusion !== undefined) {
        await markRun(deps.prisma, runId, conclusion);
      }
      return {
        status: conclusion,
        executed,
        reused,
        failed,
        progress: decision.progress,
        interrupted: false,
      };
    }

    const suivante = decision.toEnqueue[0];
    if (suivante === undefined) {
      // Ni réglé, ni rien à lancer : des étapes sont `running` sans processus pour les
      // porter. Ne pas boucler à vide — le dire.
      deps.log.warn({ runId }, "aucune étape prête alors que le run n'est pas réglé");
      return {
        status: undefined,
        executed,
        reused,
        failed,
        progress: decision.progress,
        interrupted: true,
      };
    }

    const step = snapshot.plan.steps.find((candidate) => candidate.key === suivante.key);
    /* c8 ignore next 3 — `decide` ne rend que des étapes du plan qu'on vient de lui passer. */
    if (step === undefined) {
      throw new Error(`Étape ${suivante.key} absente du plan du run ${runId}.`);
    }

    if (options.stopBefore?.(step, executed.length) === true) {
      // On laisse l'étape `pending` : c'est l'état d'une machine éteinte avant de commencer.
      // Le cas où la coupure survient PENDANT une étape est couvert par `simulateCrash`.
      return {
        status: undefined,
        executed,
        reused,
        failed,
        progress: decision.progress,
        interrupted: true,
      };
    }

    const outcome = await executerAvecFilet(deps, runId, step);
    options.onProgress?.({
      stepKey: step.key,
      status: outcome.status,
      progress: runProgress(scheduled, snapshot.states),
      message: outcome.message,
    });

    if (outcome.status === "paused_quota") {
      // docs/06 §5 : quota atteint ⇒ le RUN passe en pause, pas l'étape en échec. La reprise
      // est automatique (15/30/60 min) et pilotée par la passerelle ; ici on rend la main.
      await markRun(deps.prisma, runId, "paused_quota", outcome.message);
      return {
        status: "paused_quota",
        executed,
        reused,
        failed,
        progress: decision.progress,
        interrupted: false,
      };
    }

    if (outcome.status === "failed") {
      failed.push({ stepKey: step.key, message: outcome.message ?? "échec sans message" });
    } else if (outcome.reused) {
      reused.push(step.key);
    } else {
      executed.push(step.key);
    }
  }

  throw new Error(
    `Le run ${runId} a dépassé ${plafond} étapes : boucle probable dans le plan ou dans la reprise.`,
  );
}

/**
 * Exécute une étape en garantissant qu'elle ne reste JAMAIS `running`.
 *
 * Une exception non rattrapée laisserait l'étape en `running` sans processus pour la porter :
 * le run paraîtrait avancer, `decide` ne rendrait plus rien, et la boucle sortirait en
 * « aucune étape prête » sans jamais dire pourquoi. On la marque donc `failed` avec le
 * message réel — un échec nommé vaut mieux qu'un blocage muet.
 */
async function executerAvecFilet(
  deps: ExecutorDeps,
  runId: string,
  step: RunPlanStep,
): ReturnType<typeof executeStep> {
  try {
    return await executeStep(deps, runId, step);
  } catch (error) {
    const message = isBookForgeError(error)
      ? `${error.code} — ${error.message}`
      : errorMessage(error);
    deps.log.error({ runId, step: step.key, err: error }, "étape en échec");
    const etat = await deps.prisma.stepState.findUnique({
      where: { runId_stepKey: { runId, stepKey: step.key } },
      select: { status: true },
    });
    if (etat !== null && etat.status !== "failed") {
      // Une étape peut tomber AVANT d'être passée `running` — résolution du contexte,
      // gabarit introuvable, plan incohérent. `pending → failed` est une transition illégale
      // (docs/06 §1), et c'est voulu : une étape qui échoue a bien été tentée. On la fait
      // donc passer par `running`, ce qui est la vérité — l'exécution a commencé, elle n'a
      // simplement pas dépassé la préparation. Court-circuiter la machine à états ici aurait
      // été le premier pas vers un `done` posé de la même façon.
      if (etat.status === "pending") {
        await markStep(deps.prisma, runId, step.key, "running", { incrementAttempt: true });
      }
      await markStep(deps.prisma, runId, step.key, "failed", { error: message });
    }
    return { status: "failed", reused: false, message };
  }
}

/**
 * Simule une coupure PENDANT une étape : elle reste `running`, personne ne la porte.
 *
 * C'est l'état exact que docs/06 §5 décrit (« machine éteinte/crash »), et il ne se produit
 * pas tout seul dans un test — d'où cette fonction, réservée aux tests de robustesse et
 * assumée comme telle.
 */
export async function simulateCrash(
  deps: Pick<ExecutorDeps, "prisma">,
  runId: string,
  stepKey: string,
): Promise<void> {
  await deps.prisma.stepState.update({
    where: { runId_stepKey: { runId, stepKey } },
    data: { status: "running", startedAt: new Date() },
  });
}

/** Vue des étapes d'un run — utilisée par les tests pour assertions lisibles. */
export async function stepViews(
  deps: Pick<ExecutorDeps, "prisma">,
  runId: string,
): Promise<StepView[]> {
  const rows = await deps.prisma.stepState.findMany({
    where: { runId },
    select: { stepKey: true, status: true },
    orderBy: { stepKey: "asc" },
  });
  return rows.map((row) => ({ key: row.stepKey, status: row.status as StepView["status"] }));
}
