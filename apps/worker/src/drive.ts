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
import { QUOTA_BACKOFF_MINUTES } from "@bookforge/llm";
import { concludeRun, decide, type ScheduledStep } from "./scheduler";
import { executeStep, type ExecutorDeps } from "./execute";
import { STEP_LEASE_MS, loadRun, markRun, markStep, recoverRun } from "./run";

export interface DriveOptions {
  /** Plafond d'étapes exécutées — garde-fou anti-boucle, jamais un plafond métier. */
  maxSteps?: number;
  /**
   * Horloge injectable. Sert au seul cas où le temps EST le sujet : prouver qu'une pause de
   * quota de quinze minutes se termine, sans attendre quinze minutes.
   */
  now?: () => Date;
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
  /** Étapes qui ont échoué mais gardaient des tentatives (docs/06 §5). */
  retried: string[];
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
  const reprises = await recoverRun(deps.prisma, runId, { now: options.now?.() });
  if (reprises.length > 0) {
    deps.log.info({ runId, reprises }, "étapes orphelines remises en attente (docs/06 §5)");
  }

  const executed: string[] = [];
  const reused: string[] = [];
  const failed: { stepKey: string; message: string }[] = [];
  const retried: string[] = [];
  const plafond = options.maxSteps ?? 5_000;

  for (let tour = 0; tour < plafond; tour += 1) {
    const snapshot = await loadRun(deps.prisma, runId);

    // Le statut du run est RELU à chaque tour, et pas seulement au départ. Sans cela, une
    // pause utilisateur posée en base pendant l'exécution (docs/06 §5, « fin propre de
    // l'étape en cours puis gel ») n'arrêterait rien : le moteur finirait le run entier en
    // ignorant une commande déjà acquittée. La pause s'applique donc APRÈS l'étape en cours,
    // ce qui est exactement ce que le document demande.
    //
    // Une pause de QUOTA est une attente, pas une décision : docs/06 §5 promet une « reprise
    // auto (15/30/60 min) ». Sans ce réveil, un run pausé restait figé POUR TOUJOURS — et
    // comme `paused_quota` compte parmi les statuts actifs du verrou « un seul run actif par
    // livre » (docs/04 §3), le livre devenait impossible à relancer. C'était le défaut le
    // plus grave du lot.
    //
    // Deux cas, et la différence compte. AU PREMIER TOUR, appeler `driveRun` EST la décision
    // de reprendre : c'est l'opérateur, le worker qui redémarre ou l'ordonnanceur de reprise
    // qui le demande, et le garde-fou contre le martèlement du quota vit dans la passerelle
    // (elle repausera aussitôt si le quota est toujours épuisé, docs/05 §3). AUX TOURS
    // SUIVANTS, la pause vient d'être posée par CE moteur : il faut alors attendre la
    // progression 15/30/60 de docs/06 §5, sinon la boucle relancerait l'appel que la
    // passerelle vient de refuser.
    if (
      snapshot.status === "paused_quota" &&
      (tour === 0 || (await quotaEcoule(deps, runId, options)))
    ) {
      await markRun(deps.prisma, runId, "running");
      deps.log.info({ runId, tour }, "reprise après pause quota (docs/06 §5)");
      continue;
    }

    if (snapshot.status !== "running") {
      deps.log.info({ runId, statut: snapshot.status }, "run en pause : le moteur rend la main");
      return {
        status: snapshot.status === "paused_quota" ? "paused_quota" : undefined,
        executed,
        reused,
        failed,
        retried,
        progress: runProgress(
          snapshot.plan.steps.map((step) => ({ key: step.key, dependsOn: step.dependsOn })),
          snapshot.states,
        ),
        interrupted: true,
      };
    }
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
        retried,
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
        retried,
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
        retried,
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

    if (outcome.status === "awaiting_human") {
      // Le run se GÈLE en attendant une validation humaine (ADR-9). Ce n'est ni un échec ni
      // une fin : la reprise viendra d'un clic, et l'étape est restée `pending`.
      //
      // Le statut est RELU avant d'être posé : la non-convergence du Tribunal met déjà le
      // run en `paused_user` (docs/08 §2.3), et `paused_user → paused_user` serait une
      // transition illégale — à raison, elle réécrirait une raison de pause déjà donnée.
      const courant = await deps.prisma.pipelineRun.findUniqueOrThrow({
        where: { id: runId },
        select: { status: true },
      });
      if (courant.status === "running") {
        await markRun(deps.prisma, runId, "paused_user", outcome.message);
      }
      return {
        status: undefined,
        executed,
        reused,
        failed,
        retried,
        progress: decision.progress,
        interrupted: true,
      };
    }

    if (outcome.status === "paused_quota") {
      // docs/06 §5 : quota atteint ⇒ le RUN passe en pause, pas l'étape en échec. La reprise
      // est automatique (15/30/60 min) et pilotée par la passerelle ; ici on rend la main.
      await markRun(deps.prisma, runId, "paused_quota", outcome.message);
      return {
        status: "paused_quota",
        executed,
        reused,
        failed,
        retried,
        progress: decision.progress,
        interrupted: false,
      };
    }

    if (outcome.status === "failed") {
      failed.push({ stepKey: step.key, message: outcome.message ?? "échec sans message" });
    } else if (outcome.status === "retry") {
      // Sursis : l'étape est repassée `pending` et repartira au tour suivant. Ne PAS la
      // compter parmi les échecs — le run n'est pas cassé — mais la tracer, sinon une étape
      // qui rate deux fois sur trois se réparerait en silence et personne ne le saurait.
      deps.log.warn(
        { runId, step: step.key, message: outcome.message },
        "étape en échec, nouvelle tentative",
      );
      retried.push(step.key);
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
 * L'attente de quota est-elle écoulée ?
 *
 * Le délai suit la progression 15/30/60 de docs/06 §5, indexée par le nombre de pauses déjà
 * subies sur ce run. `now` est INJECTABLE : un test de reprise ne doit pas attendre un quart
 * d'heure pour prouver qu'une attente d'un quart d'heure se termine.
 */
async function quotaEcoule(
  deps: ExecutorDeps,
  runId: string,
  options: DriveOptions,
): Promise<boolean> {
  const run = await deps.prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { updatedAt: true, costTokens: true },
  });
  /* c8 ignore next — le run vient d'être relu par `loadRun` juste au-dessus. */
  if (run === null) return false;

  const totals = (run.costTokens as { totals?: { quotaPauses?: unknown } } | null)?.totals;
  const subies = typeof totals?.quotaPauses === "number" ? totals.quotaPauses : 0;
  const minutes = QUOTA_BACKOFF_MINUTES[Math.min(subies, QUOTA_BACKOFF_MINUTES.length - 1)] ?? 60;
  const maintenant = options.now?.() ?? new Date();
  return maintenant.getTime() - run.updatedAt.getTime() >= minutes * 60_000;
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
  options: { depuisMs?: number } = {},
): Promise<void> {
  // `startedAt` est reculé AU-DELÀ DU BAIL, et ce détail est le cœur du sujet : rien en base
  // ne distingue une étape dont le processus est mort d'une étape en plein travail. Le seul
  // signal disponible est le temps écoulé, d'où le bail de `recoverRun`.
  //
  // Le prix est explicite : après une vraie coupure, le run attend l'expiration du bail avant
  // de reprendre l'étape en vol. Vingt minutes, parce qu'un appel ne peut pas légitimement
  // durer plus longtemps — la passerelle abandonne à quinze (docs/05 §4). L'alternative
  // serait un battement de cœur par worker ; elle est plus juste et n'existe pas encore.
  const recul = options.depuisMs ?? STEP_LEASE_MS + 60_000;
  await deps.prisma.stepState.update({
    where: { runId_stepKey: { runId, stepKey } },
    data: { status: "running", startedAt: new Date(Date.now() - recul) },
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
