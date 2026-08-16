/**
 * Le maillon entre l'ordonnanceur et les files (docs/06 §4).
 *
 * `scheduler.ts` décide ce qui est prêt ; `execute.ts` exécute une étape ; BullMQ transporte.
 * Il manquait ce qui relie les trois : quelqu'un doit ENFILER les étapes devenues prêtes,
 * après chaque étape terminée et au démarrage du worker.
 *
 * Deux garanties sont exigées ici, et aucune n'est décorative :
 *
 * - **Aucun doublon.** Un job enfilé deux fois exécuterait deux fois une étape déjà payée.
 *   L'identifiant de job est donc DÉTERMINISTE (`<runId>:<stepKey>`) : BullMQ refuse alors
 *   lui-même le doublon, sans qu'on ait à tenir une liste en mémoire — ce que docs/06 §4
 *   interdit de toute façon (« aucun état en mémoire entre jobs »).
 * - **Aucune étape oubliée.** Un run dont la dernière étape se termine sans que personne ne
 *   regarde ce qu'elle a débloqué s'arrête en silence, à mi-parcours, sans erreur nulle
 *   part. C'est la panne la plus difficile à voir : le run a l'air d'attendre.
 */

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { findRepoRoot, getRuntime, runProgress, type RunPlanStep } from "@bookforge/shared";
import { QUOTA_BACKOFF_MINUTES } from "@bookforge/llm";
import { databaseUrl } from "@bookforge/db";
import {
  runDailyBackup,
  type DailyBackupOptions,
  type DailyBackupReport,
} from "@bookforge/db/backup";
import type { Queue } from "bullmq";
import { concludeRun, decide, type ScheduledStep } from "./scheduler";
import { bailDeLEtape, incrementerLesPausesQuota, loadRun, markRun, recoverRun } from "./run";
import { rattraperLesCodesDeCampagne } from "./editions";
import type { ExecutorDeps } from "./execute";
import type { QueueName } from "./queues";
import type { StepJobData } from "./main";

/**
 * Identifiant de job déterministe.
 *
 * Ce n'est pas une commodité de nommage : c'est le mécanisme d'anti-doublon. BullMQ refuse
 * d'ajouter un job dont le `jobId` existe déjà, tant qu'il n'a pas été purgé — et
 * `DEFAULT_JOB_OPTIONS` conserve les jobs terminés (docs/06 §6, timeline consultable), donc
 * la protection tient pour toute la durée du run.
 *
 * AUCUN deux-points dans l'identifiant. BullMQ 6 refuse les `jobId` contenant `:` (réservé
 * à ses clés Redis internes), avec une tolérance accidentelle pour EXACTEMENT trois
 * segments — `runId:BRIEF` (2) et `runId:REDACTION:chapitre:1` (4) jetaient tous les deux.
 * En production, CHAQUE `start-run` échouait donc à l'enfilage : run créé « running »,
 * zéro job, livre figé à 0 % pour toujours. Le Livre d'Or ne pouvait pas le voir : son
 * moteur (`driveRun`) exécute les étapes en boucle dans le processus, sans jamais toucher
 * au transport. Trouvé le 2026-08-09 par le premier livre créé dans le VRAI produit.
 * Le point remplace le deux-points : absent des clés d'étapes comme des cuid, il préserve
 * l'unicité — et `verifierJobId` fige le contrat.
 */
export function jobId(runId: string, stepKey: string): string {
  return `${runId}.${stepKey}`.replaceAll(":", ".");
}

/** Le contrat que BullMQ impose aux identifiants — exporté pour être TESTÉ contre le vrai. */
export function verifierJobId(id: string): boolean {
  return !id.includes(":") && `${parseInt(id, 10)}` !== id;
}

/**
 * Enfile une étape en écartant d'abord son CADAVRE, s'il y en a un.
 *
 * L'anti-doublon par `jobId` a un revers que seul le transport réel montre : BullMQ ignore
 * SILENCIEUSEMENT un `add` dont l'identifiant existe déjà — y compris quand le job existant
 * est `failed` ou `completed`, que `removeOnFail/removeOnComplete: false` conservent pour
 * toujours. Conséquence mesurée le 2026-08-09 : après UN échec de job, l'étape restait
 * `pending` en base et AUCUNE relance ne pouvait plus l'atteindre — `retry-step`,
 * `regenerate-chapter` et la reprise après pause enfilaient dans le vide, sans erreur.
 * Les tests ne pouvaient pas le voir : toutes les files y sont des objets maison.
 *
 * La règle : l'anti-doublon protège les jobs VIVANTS (waiting, active, delayed,
 * prioritized) — deux dispatchs simultanés de la même étape n'en font qu'un. Un job mort,
 * lui, n'est pas un doublon : c'est de l'histoire, et l'histoire du run vit dans
 * `StepState`, pas dans Redis. On l'écarte, puis on enfile.
 */
export async function enfilerEnPurgeantLeCadavre(
  queue: Queue<StepJobData>,
  runId: string,
  stepKey: string,
): Promise<void> {
  const id = jobId(runId, stepKey);
  const existant = await queue.getJob(id);
  if (existant !== undefined && existant !== null) {
    const etat = await existant.getState();
    if (etat === "completed" || etat === "failed") await existant.remove();
  }
  await queue.add(stepKey, { runId, stepKey }, { jobId: id });
}

export interface DispatchResult {
  /** Étapes réellement mises en file par cet appel. */
  enqueued: string[];
  /** Étapes qui ne partiront jamais : leur branche est cassée (docs/06 §5). */
  blocked: string[];
  progress: number;
  /** Conclusion du run, s'il vient de se régler. */
  concluded?: "completed" | "failed";
}

/**
 * Regarde l'état du run en base et enfile ce qui est devenu prêt.
 *
 * Appelée au démarrage du worker ET après chaque étape terminée. L'idempotence est assurée
 * par `jobId` : appeler deux fois de suite n'enfile rien de plus.
 */
export async function dispatchRun(
  deps: ExecutorDeps,
  queues: ReadonlyMap<QueueName, Queue<StepJobData>>,
  runId: string,
): Promise<DispatchResult> {
  const snapshot = await loadRun(deps.prisma, runId);

  // Un run en pause ou terminé n'enfile RIEN. Sans ce garde-fou, une pause utilisateur
  // (docs/06 §5) serait immédiatement contredite par le premier dispatch venu, et une pause
  // quota relancerait des appels que la passerelle vient justement de refuser.
  if (snapshot.status !== "running") {
    return {
      enqueued: [],
      blocked: [],
      progress: runProgress(scheduled(snapshot.plan.steps), snapshot.states),
    };
  }

  const plan = scheduled(snapshot.plan.steps);
  const decision = decide({ plan, states: snapshot.states });

  if (decision.settled) {
    const conclusion = concludeRun(plan, snapshot.states);
    if (conclusion !== undefined) await markRun(deps.prisma, runId, conclusion);
    return {
      enqueued: [],
      blocked: decision.blocked.map((step) => step.key),
      progress: decision.progress,
      ...(conclusion === undefined ? {} : { concluded: conclusion }),
    };
  }

  const enqueued: string[] = [];
  for (const step of decision.toEnqueue) {
    const queue = queues.get(step.queue);
    if (queue === undefined) {
      // Une file inconnue signifie que le plan désigne une file que le worker n'a pas
      // ouverte : l'étape ne partirait jamais, et le run attendrait indéfiniment.
      deps.log.error({ runId, step: step.key, queue: step.queue }, "file inconnue dans le plan");
      continue;
    }
    await enfilerEnPurgeantLeCadavre(queue, runId, step.key);
    enqueued.push(step.key);
  }

  return {
    enqueued,
    blocked: decision.blocked.map((step) => step.key),
    progress: decision.progress,
  };
}

/**
 * Reprise complète au démarrage du worker (docs/06 §5).
 *
 * Deux gestes, dans cet ordre : remettre les `running` orphelins en `pending` — le processus
 * qui les tenait n'existe plus — PUIS enfiler ce qui est prêt. L'inverse laisserait les
 * orphelines hors du calcul et le run reprendrait amputé d'une branche.
 */
export async function resumeRun(
  deps: ExecutorDeps,
  queues: ReadonlyMap<QueueName, Queue<StepJobData>>,
  runId: string,
): Promise<DispatchResult & { reclaimed: string[] }> {
  const reclaimed = await recoverRun(deps.prisma, runId);
  if (reclaimed.length > 0) {
    deps.log.info({ runId, reclaimed }, "étapes orphelines remises en attente (docs/06 §5)");
  }
  const resultat = await dispatchRun(deps, queues, runId);
  await direCeQueLeBailRetient(deps, runId, resultat);
  return { ...resultat, reclaimed };
}

/**
 * DIRE À VOIX HAUTE CE QUE LE BAIL RETIENT ENCORE (D-137).
 *
 * Un worker redémarré MOINS de 20 minutes après avoir été tué laisse ses étapes `running`
 * intactes : le bail de `recoverRun` les protège, et il a raison — rien en base ne distingue
 * un processus mort d'un appel en cours. Mais le démarrage journalise alors
 * `reclaimed: [], enqueued: []`, ce qui se lit « rien à faire » là où il faudrait lire
 * « une étape est tenue par un fantôme pour encore quinze minutes ».
 *
 * Le run repart tout seul au redémarrage suivant. En attendant, il ne se passe RIEN, et rien
 * ne le dit — c'est la panne la plus désagréable qui soit, celle qui ressemble à du travail.
 * Vécu le 2026-08-16 en rechargeant le worker pour un correctif : quinze minutes d'arrêt
 * silencieux qu'aucune ligne de journal n'annonçait.
 *
 * On ne TOUCHE à rien — forcer serait exactement ce que D-129 interdit. On nomme.
 */
async function direCeQueLeBailRetient(
  deps: ExecutorDeps,
  runId: string,
  resultat: DispatchResult,
): Promise<void> {
  if (resultat.enqueued.length > 0) return;

  const tenues = await deps.prisma.stepState.findMany({
    where: { runId, status: "running" },
    select: { stepKey: true, startedAt: true },
  });
  if (tenues.length === 0) return;

  const maintenant = Date.now();
  // Le bail n'est plus une constante du dépôt : il dépend de ce que l'étape FAIT (D-151).
  // Annoncer « il reste 4 min » sur un `REJUGEMENT-DIFF` qui en a encore 200 serait la même
  // faute que D-148 — un message affirmatif qui fait chercher au mauvais endroit.
  const parCle = new Map(
    (await loadRun(deps.prisma, runId)).plan.steps.map((step) => [step.key, step]),
  );
  const detail = tenues.map((step) => ({
    step: step.stepKey,
    minutesRestantes:
      step.startedAt === null
        ? 0
        : Math.max(
            0,
            Math.ceil(
              (bailDeLEtape(parCle.get(step.stepKey)) - (maintenant - step.startedAt.getTime())) /
                60_000,
            ),
          ),
  }));
  deps.log.warn(
    { runId, tenues: detail },
    "rien enfilé : des étapes restent `running` sous bail. Le run ne repartira qu'au " +
      "redémarrage suivant l'expiration du bail (docs/06 §5, D-137).",
  );
}

/**
 * Tous les runs encore actifs, à reprendre au démarrage.
 *
 * `paused_user` est volontairement EXCLU : c'est une décision de l'utilisateur, et la
 * reprendre au démarrage du worker l'annulerait. `paused_quota`, en revanche, est traité par
 * `rearmerLesPausesQuota` : c'est une attente, pas une décision.
 */
export async function runningRunIds(deps: Pick<ExecutorDeps, "prisma">): Promise<string[]> {
  const runs = await deps.prisma.pipelineRun.findMany({
    where: { status: "running" },
    select: { id: true },
  });
  return runs.map((run) => run.id);
}

/**
 * Progression des pauses de quota, en minutes (docs/06 §5 : « reprise auto 15/30/60 min »).
 *
 * La valeur est celle de la passerelle (`QUOTA_BACKOFF_MINUTES`, lot 2) : deux progressions
 * concurrentes pour la même attente auraient fini par diverger, et l'heure annoncée à l'UI
 * n'aurait plus été celle de la reprise réelle.
 */
export { QUOTA_BACKOFF_MINUTES };

/**
 * Remet en marche les runs mis en pause pour quota dont l'attente est écoulée.
 *
 * **C'était le défaut le plus grave du lot** : rien ne faisait jamais `paused_quota → running`.
 * Un run pausé restait figé POUR TOUJOURS, et comme `paused_quota` compte parmi les statuts
 * actifs du verrou « un seul run actif par livre » (docs/04 §3), le livre devenait impossible
 * à relancer. La pause de docs/06 §5 est une ATTENTE — « reprise auto (15/30/60 min), UI
 * affiche l'heure estimée » — et une attente sans réveil est un blocage.
 *
 * Le délai croît avec le nombre de pauses déjà subies sur ce run (`costTokens.totals
 * .quotaPauses`, alimenté par la passerelle) : c'est la progression 15/30/60 du document.
 */
export async function rearmerLesPausesQuota(
  deps: ExecutorDeps,
  queues: ReadonlyMap<QueueName, Queue<StepJobData>>,
  maintenant: Date,
): Promise<{ runId: string; repris: boolean; reprendreA: Date }[]> {
  const pauses = await deps.prisma.pipelineRun.findMany({
    where: { status: "paused_quota" },
    select: { id: true, updatedAt: true, costTokens: true },
  });

  const rapport: { runId: string; repris: boolean; reprendreA: Date }[] = [];
  for (const run of pauses) {
    const subies = compterLesPauses(run.costTokens);
    const minutes =
      QUOTA_BACKOFF_MINUTES[Math.min(subies, QUOTA_BACKOFF_MINUTES.length - 1)] ??
      QUOTA_BACKOFF_MINUTES[QUOTA_BACKOFF_MINUTES.length - 1] ??
      60;
    const reprendreA = new Date(run.updatedAt.getTime() + minutes * 60_000);

    if (reprendreA > maintenant) {
      rapport.push({ runId: run.id, repris: false, reprendreA });
      continue;
    }

    /**
     * LE RÉVEIL EST UNE OPÉRATION EN DEUX TEMPS, ET LE SECOND PEUT TOMBER.
     *
     * `dispatchRun` refuse d'enfiler quoi que ce soit tant que le run n'est pas `running`
     * (c'est ce qui fait tenir la pause), donc l'ordre « marquer puis enfiler » est imposé.
     * Mais l'enfilage parle à Redis, et l'instant du réveil est précisément celui où Redis
     * peut manquer. L'exception remontait alors telle quelle : le run restait `running` avec
     * RIEN en file, le battement ne regarde que les `paused_quota`, et il ne le revoyait
     * jamais. Le livre gardait le verrou « un seul run actif » jusqu'au prochain
     * redémarrage — le défaut même que ce réveil corrigeait, décalé d'un cran.
     *
     * Le run est donc REMIS en pause si l'enfilage échoue. `updatedAt` repart de maintenant
     * (`@updatedAt`), ce qui redonne une attente complète avant le prochain essai : sans
     * cela, chaque battement retenterait aussitôt et martèlerait un Redis déjà à terre. Et
     * l'échec d'un run n'emporte pas les autres : chacun est traité pour son compte.
     */
    await markRun(deps.prisma, run.id, "running");
    try {
      await dispatchRun(deps, queues, run.id);
    } catch (erreur) {
      const cause = erreur instanceof Error ? erreur.message : String(erreur);
      await markRun(
        deps.prisma,
        run.id,
        "paused_quota",
        `Reprise impossible (file indisponible) : ${cause}. Nouvelle tentative après l'attente.`,
      );
      deps.log.error(
        { runId: run.id, err: erreur },
        "réveil de quota : rien n'a pu être enfilé, le run est REMIS en pause (docs/06 §5)",
      );
      rapport.push({ runId: run.id, repris: false, reprendreA });
      continue;
    }
    /**
     * LE COMPTEUR DE PAUSES SUBIES — la moitié ÉCRIVANTE de la progression 15/30/60, qui
     * n'existait pas.
     *
     * `compterLesPauses(run.costTokens)`, six lignes plus haut, lisait une valeur que
     * PERSONNE n'écrivait : elle valait `0` à vie, et l'attente était donc toujours de
     * quinze minutes. Contre une fenêtre Max fermée cinq heures, le run se réveillait vingt
     * fois pour produire vingt appels refusés et vingt lignes de journal, au lieu de trois.
     * Le commentaire de la fonction promettait « alimenté par la passerelle » ; la
     * passerelle tient bien un compteur (`#quotaStreak`), mais en MÉMOIRE et par instance,
     * jamais persisté — deux progressions, dont celle qui décide du réveil était morte.
     *
     * Il s'incrémente ici pour deux raisons précises. **Au réveil**, parce qu'il compte les
     * attentes DÉJÀ SUBIES : c'est exactement l'index de la progression, et l'incrémenter à
     * la mise en pause aurait fait durer la toute première attente trente minutes au lieu
     * de quinze. **Après un enfilage RÉUSSI**, parce qu'un réveil avorté faute de Redis
     * n'est pas une pause de quota qui s'achève : le run est remis en pause juste au-dessus
     * avec une attente entière repartie de `updatedAt`, ce qui suffit déjà à ne pas
     * marteler un Redis à terre, et il serait absurde de faire payer à une panne
     * d'infrastructure un cran de la progression du quota.
     */
    await deps.prisma.pipelineRun.update({
      where: { id: run.id },
      data: { costTokens: incrementerLesPausesQuota(run.costTokens) as never },
    });
    deps.log.info({ runId: run.id, minutes }, "pause quota écoulée : run repris (docs/06 §5)");
    rapport.push({ runId: run.id, repris: true, reprendreA });
  }
  return rapport;
}

/**
 * LE BATTEMENT PÉRIODIQUE du worker : ce qui doit arriver « de temps en temps », sans que
 * personne l'ait demandé.
 *
 * Il existe comme fonction NOMMÉE et exportée pour une raison précise. Le réveil des pauses
 * de quota a passé six lots écrit, testé, et appelé par personne : la fonction était juste,
 * son test aussi, et le produit restait cassé. Une closure anonyme au fond de `main.ts`
 * aurait reproduit le défaut d'un cran plus haut — correcte, et invérifiable. Ici, le test
 * exerce EXACTEMENT le code que `main.ts` branche, et un test de câblage vérifie qu'il le
 * branche encore.
 */
export async function battementDuWorker(
  deps: ExecutorDeps,
  queues: ReadonlyMap<QueueName, Queue<StepJobData>>,
  maintenant: Date,
  sauvegarde: SauvegardeQuotidienne,
): Promise<{ reprises: string[]; codesPoses: string[]; sauvegarde: DailyBackupReport }> {
  const rapport = await rearmerLesPausesQuota(deps, queues, maintenant);
  const reprises = rapport.filter((ligne) => ligne.repris).map((ligne) => ligne.runId);
  for (const runId of reprises) {
    deps.log.info({ runId }, "pause quota écoulée : run repris (docs/06 §5)");
  }

  /**
   * LES ORPHELINES SE REPRENNENT AU BATTEMENT, PAS SEULEMENT AU DÉMARRAGE (D-147).
   *
   * `recoverRun` n'était appelée que par `resumeRun` — donc au boot du worker, ou sur une
   * commande de reprise. Une étape devenue orpheline APRÈS le démarrage (worker arrêté pour
   * livrer un correctif, conteneur redémarré, plantage isolé) n'avait aucun moyen d'être
   * reprise autrement qu'en redémarrant encore. Et redémarrer en crée de nouvelles : au
   * moment du boot, celles qu'on vient de tuer ont un `startedAt` de quelques secondes, leur
   * bail court donc toujours, et `recoverRun` les épargne — à juste titre.
   *
   * Le piège s'est refermé le 2026-08-16 : `REJUGEMENT-DIFF` et `U1:chapitre:2` sont restées
   * `running` indéfiniment pendant que le reste du run continuait, sans erreur nulle part.
   * D-137 a nommé ce symptôme et s'est arrêtée à un avertissement au démarrage. **Un
   * avertissement ne reprend rien.**
   *
   * Le bail existe pour trancher « mort ou en vol ? », et il tranche aussi bien à la minute
   * trente qu'à la seconde zéro. Le consulter au battement rend la reprise automatique, et
   * supprime du même coup la boucle qui fabriquait les orphelines suivantes.
   *
   * Aucun relâchement : c'est la MÊME fonction, avec le MÊME bail de 20 minutes, qui protège
   * les étapes réellement en vol. On la consulte simplement plus souvent qu'une fois par
   * démarrage.
   */
  for (const runId of await runningRunIds(deps)) {
    const orphelines = await recoverRun(deps.prisma, runId, { now: maintenant });
    if (orphelines.length === 0) continue;
    deps.log.warn(
      { runId, orphelines },
      "battement : étapes orphelines reprises sans redémarrage (D-147)",
    );
    await dispatchRun(deps, queues, runId);
  }

  /**
   * Le rattrapage des codes de campagne (docs/15 §2 bis : « chaque `Edition` naît avec le
   * sien »).
   *
   * Sa place est au battement et non au lancement d'un run : les éditions qui manquent de
   * code sont surtout les éditions SŒURS des langues traduites, créées par la fabrication et
   * non par une commande. Une édition sans code imprime « aucun code posé » sur son kit et
   * sort son paquet web avec `campaignCode: null` — et le QR d'un exemplaire déjà imprimé ne
   * se résout nulle part, ce qui ne se rattrape plus une fois le livre chez le lecteur.
   */
  const codesPoses = await rattraperLesCodesDeCampagne(deps.prisma);
  if (codesPoses.length > 0) {
    deps.log.warn(
      { editions: codesPoses },
      "codes de campagne rattrapés sur des éditions qui n'en portaient pas (docs/15 §2 bis)",
    );
  }

  /**
   * La sauvegarde quotidienne (docs/18 §2). Sa place est ICI et pas seulement dans
   * `bookforge up` : une machine laissée allumée une semaine ne repasse jamais par le
   * démarrage, et l'utilisateur qui a « tout laissé tourner » est justement celui qui croit
   * être couvert. La fonction est idempotente par journée — le battement tourne toutes les
   * quelques secondes, il ne déclenche qu'un dump par jour.
   *
   * Elle est PASSÉE et non appelée en dur, sans valeur par défaut : un défaut « ne rien
   * sauvegarder » serait un vert menteur, et un défaut « sauvegarder pour de vrai » ferait
   * écrire les tests d'intégration dans le `~/BookForge` de la machine. L'oubli devient une
   * erreur de compilation.
   */
  const rapportSauvegarde = await sauvegarde(maintenant);
  if (rapportSauvegarde.status === "echec") {
    // docs/18 §3 range « sauvegarde en échec » parmi les alertes. Un `info` la noierait
    // dans le bruit du battement, et une sauvegarde qu'on croit avoir est pire que pas de
    // sauvegarde du tout — c'est le jour de la restauration qu'on l'apprendrait.
    deps.log.warn(
      { jour: rapportSauvegarde.day, err: rapportSauvegarde.error },
      "sauvegarde quotidienne en ÉCHEC (docs/18 §2-3)",
    );
  } else if (rapportSauvegarde.status === "creee") {
    deps.log.info(
      { jour: rapportSauvegarde.day, id: rapportSauvegarde.id, purgees: rapportSauvegarde.pruned },
      "sauvegarde quotidienne créée (docs/18 §2)",
    );
  }

  return { reprises, codesPoses, sauvegarde: rapportSauvegarde };
}

/** Ce que le battement attend : une sauvegarde du jour, qui ne lève jamais. */
export type SauvegardeQuotidienne = (maintenant: Date) => Promise<DailyBackupReport>;

/**
 * La VRAIE sauvegarde quotidienne du worker : l'assemblage des quatre choses que
 * `runDailyBackup` ne peut pas deviner — la racine de données, la configuration qui dit si
 * elle est active et combien d'archives garder, l'URL de la base, et la racine du dépôt (où
 * vit `docker-compose.yml`, puisque `pg_dump` tourne dans le conteneur).
 *
 * `getRuntime()` est relu à chaque appel et non capturé au démarrage : couper `autoDaily`
 * dans `config.json` doit se voir sans redémarrer le worker.
 */
export async function sauvegardeQuotidienneDuWorker(
  maintenant: Date,
  options?: { exec?: DailyBackupOptions["exec"] },
): Promise<DailyBackupReport> {
  const { paths, config } = getRuntime({ reload: true });
  return runDailyBackup({
    paths,
    config,
    databaseUrl: databaseUrl(),
    repoRoot: findRepoRoot(dirname(fileURLToPath(import.meta.url))),
    now: maintenant,
    ...(options?.exec ? { exec: options.exec } : {}),
  });
}

/**
 * Le compteur de pauses, tel qu'il peut être lu dans une colonne JSON — donc tel qu'il peut
 * être ABSENT, NUL, ou franchement absurde.
 *
 * `typeof x === "number"` laissait passer `NaN`, les négatifs et les fractionnaires, et le
 * calcul d'index les transformait tous en la MÊME chose : `QUOTA_BACKOFF_MINUTES[NaN]`,
 * `[-3]` et `[1.5]` valent `undefined`, donc le repli tombait sur la dernière valeur de la
 * progression. Un compteur corrompu quadruplait silencieusement l'attente — 60 minutes au
 * lieu de 15 — sans un mot dans les journaux. Un rang inconnu doit valoir « aucune pause
 * connue », c'est-à-dire l'attente la plus COURTE : c'est le sens de docs/06 §5, où le délai
 * croît avec les pauses subies.
 */
const rangDePauseSchema = z.number().int().nonnegative().catch(0);

/** Nombre de pauses de quota déjà subies par ce run — `0` si le compteur est absent ou faux. */
export function compterLesPauses(costTokens: unknown): number {
  const totals = (costTokens as { totals?: { quotaPauses?: unknown } } | null)?.totals;
  return rangDePauseSchema.parse(totals?.quotaPauses);
}

function scheduled(steps: readonly RunPlanStep[]): ScheduledStep[] {
  return steps.map((step) => ({
    key: step.key,
    dependsOn: step.dependsOn,
    cost: step.cost,
    queue: step.queue,
  }));
}
