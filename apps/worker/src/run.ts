/**
 * Cycle de vie d'un `PipelineRun` en base (docs/06 §1, §4 et §5).
 *
 * Trois responsabilités, et rien d'autre :
 *
 * - **Lancer** : construire le plan à partir du moule et des options du livre, l'ARCHIVER
 *   avec le run, et matérialiser une ligne `StepState` par étape.
 * - **Relire** : rendre le plan et l'état des étapes tels qu'ils sont EN BASE. docs/06 §4 est
 *   catégorique — « le job lit tout depuis la base […] aucun état en mémoire entre jobs ».
 * - **Reprendre** : au démarrage, remettre les `running` orphelins en `pending`. C'est le
 *   test de robustesse n°1 de docs/16, et il ne tient que si le plan a survécu au
 *   redémarrage — d'où la colonne `PipelineRun.plan`.
 *
 * L'ordonnancement lui-même vit dans `scheduler.ts`, qui est pur. Ici on ne fait que lire et
 * écrire.
 */

import {
  BookForgeError,
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  reclaimOrphanSteps,
  runPlanSchema,
  transitionRun,
  transitionStep,
  type LaunchOptions,
  type RunPlan,
  type RunPlanStep,
  type RunStatus,
  type StepStatus,
  type StepView,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";

/* ================================================================= lancement */

export interface LaunchRunInput {
  bookId: string;
  /** `full` par défaut : la génération initiale de docs/06 §2. */
  kind?: string;
  /**
   * Restreint le run aux étapes menant à ces clés (fermeture transitive).
   *
   * Sert au gate du lot 3 — « Livre d'Or jusqu'au manuscrit complet en mock » — sans
   * fabriquer un second plan à côté du vrai : un plan de test distinct du plan de production
   * ne testerait pas le plan de production. Le plan ARCHIVÉ est alors le sous-plan, ce qui
   * est exact : c'est bien lui que le run exécute.
   */
  until?: readonly string[];
}

export interface LaunchedRun {
  runId: string;
  plan: RunPlan;
  options: LaunchOptions;
}

/**
 * Reconstitue les options de lancement depuis la ligne `Book`.
 *
 * Les colonnes sont la source ; le schéma applique les défauts de docs/10 §1 et refuse les
 * combinaisons impossibles (EN sans FR, grands caractères sans tirage papier). Passer par le
 * schéma plutôt que par un objet littéral n'est pas une politesse : une valeur écrite en base
 * avant l'ajout d'une règle ne serait jamais revalidée autrement, et le plan partirait faux.
 */
export function optionsFromBook(book: {
  title: string;
  subtitle: string | null;
  targetWords: number;
  audience: string;
  sliders: unknown;
  brand: string | null;
  locales: string[];
  formats: string[];
  forcedChapters: number | null;
  checkpointToc: boolean;
  coverMode: string | null;
  mold: { key: string };
}): LaunchOptions {
  return launchOptionsSchema.parse({
    title: book.title,
    subtitle: book.subtitle ?? undefined,
    mold: book.mold.key,
    targetWords: book.targetWords,
    forcedChapters: book.forcedChapters ?? undefined,
    audience: book.audience,
    sliders: book.sliders,
    locales: book.locales,
    formats: book.formats,
    // `null` en base signifie « jamais tranché », ce que le schéma traduit par son défaut
    // (`aucune`). C'est le seul défaut sûr : il déclenche le contrôle de marque plutôt que
    // de l'omettre, donc il ne peut pas laisser passer une référence non voulue.
    brand: book.brand ?? undefined,
    checkpointToc: book.checkpointToc,
    cover: book.coverMode ?? undefined,
  });
}

/**
 * Crée le run, archive son plan, et matérialise ses étapes.
 *
 * Tout en UNE transaction : un run sans ses `StepState` serait un run qui n'avance jamais,
 * et le verrou « un seul run actif par livre » (docs/04 §3) le rendrait impossible à
 * relancer. La création partielle est donc pire que l'échec.
 */
export async function launchRun(prisma: PrismaClient, input: LaunchRunInput): Promise<LaunchedRun> {
  const book = await prisma.book.findUnique({
    where: { id: input.bookId },
    include: { mold: true },
  });
  if (book === null) {
    throw new BookForgeError("CONFIG_INVALID", `Livre introuvable : ${input.bookId}.`, {
      bookId: input.bookId,
    });
  }

  const options = optionsFromBook(book);
  const mold = moldConfigSchema.parse(book.mold.config);
  const complet = buildRunPlan({ options, mold });

  const plan =
    input.until === undefined
      ? complet
      : runPlanSchema.parse({
          ...complet,
          steps: subPlan(complet.steps, input.until),
        });

  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.pipelineRun.create({
      data: {
        bookId: book.id,
        kind: input.kind ?? "full",
        status: "running",
        plan,
      },
    });
    await tx.stepState.createMany({
      data: plan.steps.map((step) => ({
        runId: created.id,
        stepKey: step.key,
        status: "pending" satisfies StepStatus,
      })),
    });
    return created;
  });

  return { runId: run.id, plan, options };
}

/** Fermeture transitive des dépendances — la même que `subPlanThrough`, appliquée ici. */
function subPlan(steps: readonly RunPlanStep[], targets: readonly string[]): RunPlanStep[] {
  const byKey = new Map(steps.map((step) => [step.key, step]));
  for (const target of targets) {
    if (!byKey.has(target)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `Étape cible inconnue dans le plan : ${target}.`,
        { target },
      );
    }
  }
  const retenues = new Set<string>();
  const descendre = (key: string): void => {
    if (retenues.has(key)) return;
    retenues.add(key);
    for (const dependance of byKey.get(key)?.dependsOn ?? []) descendre(dependance);
  };
  for (const target of targets) descendre(target);
  return steps.filter((step) => retenues.has(step.key));
}

/* =================================================================== lecture */

export interface RunSnapshot {
  runId: string;
  bookId: string;
  status: RunStatus;
  plan: RunPlan;
  states: StepView[];
}

/**
 * Relit un run tel qu'il est en base. Le plan est REPARSÉ : il vient d'une colonne `Json`,
 * et docs/04 pose que tout `Json` franchit son schéma zod. Un plan corrompu doit échouer ici,
 * bruyamment, plutôt que de faire boucler l'ordonnanceur sur des dépendances fantômes.
 */
export async function loadRun(prisma: PrismaClient, runId: string): Promise<RunSnapshot> {
  const run = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    include: { steps: { select: { stepKey: true, status: true } } },
  });
  if (run === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }
  if (run.plan === null) {
    // Un run sans plan est un run qu'aucun worker ne peut reprendre : `StepState` ne porte
    // aucune arête. Le dire franchement vaut mieux que de « reprendre » sur rien.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le run ${runId} n'a pas de plan archivé : il ne peut pas être repris (docs/06 §5).`,
      { runId },
    );
  }

  return {
    runId: run.id,
    bookId: run.bookId,
    status: run.status as RunStatus,
    plan: runPlanSchema.parse(run.plan),
    states: run.steps.map((step) => ({ key: step.stepKey, status: step.status as StepStatus })),
  };
}

/* ==================================================================== reprise */

/**
 * Reprise au démarrage (docs/06 §5) : « au redémarrage : `running` → `pending`, le DAG
 * reprend exactement où il était, ZÉRO artefact dupliqué ».
 *
 * Les `running` sont orphelines par construction — le processus qui les tenait n'existe plus.
 * L'idempotence par `inputHash` fait le reste : une étape dont les entrées n'ont pas bougé ne
 * sera pas repayée (docs/04 §1).
 *
 * `attempt` n'est PAS incrémenté ici. Un redémarrage machine n'est pas une tentative ratée :
 * l'incrémenter ferait franchir le seuil des trois échecs (docs/06 §5) à une étape que
 * personne n'a jamais vue échouer, et la branche serait déclarée morte après trois coupures
 * de courant.
 */
export async function recoverRun(prisma: PrismaClient, runId: string): Promise<string[]> {
  const orphelines = await prisma.stepState.findMany({
    where: { runId, status: "running" },
    select: { stepKey: true },
  });
  if (orphelines.length === 0) return [];

  // `reclaimOrphanSteps` porte la règle ; on la fait tourner sur les mêmes données pour que
  // le comportement testé en pur soit littéralement celui qui s'exécute.
  const reprises = reclaimOrphanSteps(
    orphelines.map((step) => ({ key: step.stepKey, status: "running" as StepStatus })),
  ).map((step) => step.key);

  await prisma.stepState.updateMany({
    where: { runId, stepKey: { in: reprises }, status: "running" },
    data: { status: "pending", startedAt: null },
  });
  return reprises;
}

/* =================================================================== écriture */

export interface StepPatch {
  inputHash?: string;
  artifactRef?: unknown;
  output?: unknown;
  error?: string | null;
  incrementAttempt?: boolean;
}

/**
 * Change le statut d'une étape en faisant passer la transition par la machine à états.
 *
 * `transitionStep` lève sur une transition illégale : c'est voulu. Un `done` → `running`
 * silencieux referait une étape déjà payée, et un `failed` → `done` masquerait une branche
 * cassée derrière un run « réussi ».
 */
export async function markStep(
  prisma: PrismaClient,
  runId: string,
  stepKey: string,
  to: StepStatus,
  patch: StepPatch = {},
): Promise<void> {
  const current = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey } },
    select: { status: true, attempt: true },
  });
  if (current === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Étape ${stepKey} absente du run ${runId} : elle n'a jamais été planifiée.`,
      { runId, stepKey },
    );
  }

  transitionStep(current.status as StepStatus, to, stepKey);

  await prisma.stepState.update({
    where: { runId_stepKey: { runId, stepKey } },
    data: {
      status: to,
      ...(patch.incrementAttempt === true ? { attempt: current.attempt + 1 } : {}),
      ...(patch.inputHash === undefined ? {} : { inputHash: patch.inputHash }),
      ...(patch.artifactRef === undefined ? {} : { artifactRef: patch.artifactRef as never }),
      ...(patch.output === undefined ? {} : { output: patch.output as never }),
      ...(patch.error === undefined ? {} : { error: patch.error }),
      ...(to === "running" ? { startedAt: new Date() } : {}),
      ...(to === "done" || to === "failed" || to === "skipped" ? { endedAt: new Date() } : {}),
    },
  });
}

/** Change le statut du run, en passant par la machine à états pour les mêmes raisons. */
export async function markRun(
  prisma: PrismaClient,
  runId: string,
  to: RunStatus,
  pausedReason?: string,
): Promise<void> {
  const current = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { status: true },
  });
  if (current === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }
  transitionRun(current.status as RunStatus, to, runId);
  await prisma.pipelineRun.update({
    where: { id: runId },
    data: {
      status: to,
      // La raison est EFFACÉE quand le run repart : la laisser afficherait indéfiniment
      // « en pause pour quota » sur un run qui tourne.
      pausedReason: to === "running" ? null : (pausedReason ?? null),
    },
  });
}

/** Sorties déjà produites par le run, indexées par clé d'étape — l'entrée du contexte. */
export async function stepOutputs(
  prisma: PrismaClient,
  runId: string,
): Promise<Map<string, unknown>> {
  const rows = await prisma.stepState.findMany({
    where: { runId, status: "done" },
    select: { stepKey: true, output: true },
  });
  const sorties = new Map<string, unknown>();
  for (const row of rows) {
    if (row.output !== null) sorties.set(row.stepKey, row.output);
  }
  return sorties;
}
