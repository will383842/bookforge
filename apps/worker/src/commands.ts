/**
 * LE CONSOMMATEUR DE `CommandQueue` (docs/02 §3, docs/04, docs/06 §4).
 *
 * « Toute commande UI (lancer, mettre en pause, régénérer un chapitre, valider un
 * checkpoint) = une ligne dans `CommandQueue` en base + un job BullMQ ; l'UI n'attend jamais
 * une réponse longue en HTTP. » Le Studio pose les lignes depuis le lot 8 ; personne ne les
 * lisait. C'est la dette D-032 (« consommateur de `CommandQueue` côté worker — lot 9 »), et
 * elle rendait muets les neuf boutons du Studio : le message disait « le worker la prendra »
 * et le worker ne prenait rien.
 *
 * Trois règles gouvernent ce fichier, et aucune n'est négociable :
 *
 * - **La prise est ATOMIQUE.** `UPDATE … WHERE status = 'pending' … RETURNING`, avec
 *   `FOR UPDATE SKIP LOCKED` : deux workers (un redémarrage pendant que l'autre tourne, deux
 *   conteneurs) doivent pouvoir regarder la même file sans exécuter deux fois la même
 *   commande. Un `SELECT` suivi d'un `UPDATE` laisse précisément la fenêtre où deux
 *   `start-run` partent sur le même livre.
 * - **Une charge utile refusée est un ÉCHEC NOMMÉ, jamais un silence.** La ligne passe
 *   `failed` et la cause est journalisée dans `AppEvent` (docs/18 §3). Ignorer une commande
 *   malformée laisserait un bouton du Studio sans effet et sans trace — la panne la plus
 *   difficile à diagnostiquer qui soit.
 * - **Une commande qui ne fait qu'une PARTIE du travail le DIT.** Le résultat porte des
 *   `reserves` et le journal les remonte en `warn`. Un `done` sur un travail à moitié fait
 *   est un mensonge dont on ne se remet pas : l'utilisateur croit sa consigne appliquée.
 *
 * Ce que ce fichier ne fait PAS : exécuter des étapes. Il pose des décisions en base
 * (statuts, éditions, périmètres) et rend la main au moteur (`dispatchRun` / `driveRun`),
 * injecté sous le nom `relancer` — pour que la couche des commandes reste testable sans
 * Redis ni passerelle.
 */

import { randomUUID } from "node:crypto";
import {
  ACTIVE_RUN_STATUSES,
  appEventDataSchema,
  commandPayloadSchema,
  errorMessage,
  isBookForgeError,
  type CommandName,
  type CommandPayload,
  type Remarque,
  type RunKind,
  type RunPlan,
  runScopeSchema,
  type RunStatus,
  type StepStatus,
  transitionRun,
} from "@bookforge/shared";
import type { createLogger } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import {
  claimStep,
  launchRun,
  loadRun,
  markRun,
  markStep,
  neutraliserReponses,
  rejouerEtapes,
  ecarterChapitreUn,
} from "./run";
import { setCap } from "./plafond";
import {
  assignerCodeCampagne,
  indexDuChapitre,
  launchUpdateRun,
  rafraichirChangelog,
  supersederLesPrecedentes,
} from "./editions";
import { arbitrateVerdicts } from "./tribunal";
import {
  LIMITE_BLOC_REMARQUES,
  blocRemarques,
  collecterRemarques,
  refusInspiration,
  remarquesPour,
  tailleMaxBloc,
} from "./remarques";

/* ================================================================== le contrat */

export interface CommandDeps {
  prisma: PrismaClient;
  log: ReturnType<typeof createLogger>;
  /**
   * Rend la main au moteur pour le run visé. En production c'est `dispatchRun` (BullMQ) ;
   * dans les tests, une fonction qui note l'appel. Sans injection, la moindre commande
   * traînerait Redis et la passerelle derrière elle.
   */
  relancer?: (runId: string) => Promise<void>;
  /**
   * Identifiant de la ligne de file en cours d'exécution. Il sert à dériver des identifiants
   * STABLES (remarques) : une commande reprise après un arrêt brutal doit retrouver ce qu'elle
   * avait déjà écrit au lieu de le refaire.
   */
  commandId?: string;
}

/**
 * Résultat d'une commande.
 *
 * `partial` n'est pas un demi-`done` de confort : c'est le seul statut honnête pour une
 * commande dont une part du travail exige quelque chose qui n'existe pas encore. Il s'écrit
 * `done` dans `CommandQueue` — la commande est consommée, elle ne sera pas rejouée — mais il
 * porte ses `reserves` et se journalise en `warn`.
 */
export interface CommandOutcome {
  status: "done" | "partial" | "failed";
  message: string;
  /** Ce que la commande n'a PAS pu faire, dit en clair. */
  reserves?: string[];
  details?: Record<string, string | number | boolean | null>;
}

/** Une ligne prise dans la file. `payload` est encore brut : il n'a pas franchi son schéma. */
export interface CommandRow {
  id: string;
  command: string;
  payload: unknown;
}

/* ================================================================ prise de ligne */

/**
 * Prend UNE commande en attente, de façon atomique.
 *
 * `FOR UPDATE SKIP LOCKED` sur la sous-requête : deux instances qui interrogent la file en
 * même temps repartent chacune avec une ligne DIFFÉRENTE au lieu de se disputer la première.
 * Le `WHERE status = 'pending'` de l'`UPDATE` referme la course pour de bon — PostgreSQL ne
 * met à jour que si personne n'a bougé, et la clause `RETURNING` dit qui a gagné.
 *
 * L'ordre est `createdAt` puis `id` : deux commandes posées dans la même milliseconde
 * doivent quand même sortir dans un ordre stable, sinon un `pause-run` peut doubler le
 * `start-run` qu'il est censé suivre.
 */
export async function prendreCommandeSuivante(
  prisma: PrismaClient,
): Promise<CommandRow | undefined> {
  const lignes = await prisma.$queryRaw<CommandRow[]>`
    UPDATE "CommandQueue"
       SET status = 'processing', "startedAt" = NOW(), "updatedAt" = NOW()
     WHERE id = (
       SELECT id
         FROM "CommandQueue"
        WHERE status = 'pending'
        ORDER BY "createdAt" ASC, id ASC
          FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
    RETURNING id, command, payload`;
  return lignes[0];
}

/* ============================================================ reprise des orphelines */

/**
 * Durée au-delà de laquelle une commande `processing` est tenue pour ABANDONNÉE.
 *
 * Cinq minutes, et le chiffre se déduit du travail réel : aucune commande n'appelle le
 * modèle (`relancer` ne fait qu'enfiler), la plus longue est une transaction qui construit un
 * plan et matérialise ses `StepState` — quelques secondes. Une ligne encore `processing` cinq
 * minutes plus tard n'a plus d'exécuteur vivant, ou tient un verrou de base si long que le
 * Studio a déjà renoncé.
 *
 * Le bail de `StepState` est quatre fois plus long (`STEP_LEASE_MS`, 20 min) parce qu'une
 * ÉTAPE, elle, attend la passerelle. Reprendre les deux au même rythme aurait été une
 * symétrie de façade : ce qui fixe le seuil est la durée du travail couvert, pas la table.
 */
export const COMMAND_LEASE_MS = 5 * 60_000;

/**
 * Remet `pending` les commandes prises puis abandonnées (docs/06 §5, D-034).
 *
 * **Le défaut réparé.** `prendreCommandeSuivante` passe la ligne `processing` dans une
 * transaction qui lui est propre ; le traitement vient APRÈS. Un `SIGKILL`, une machine qui
 * s'éteint, un conteneur remplacé entre les deux laissait la ligne `processing` pour
 * toujours : `prendreCommandeSuivante` ne regarde que les `pending`, rien d'autre ne lit la
 * table, et le bouton du Studio qui l'avait posée restait sans effet ET sans trace.
 *
 * **La forme est celle de `recoverRun`, délibérément.** Même problème, même remède : une
 * colonne `startedAt`, un bail, et un `UPDATE` conditionnel qui ne reprend que ce qui a
 * dépassé le bail. Inventer une seconde mécanique (un compteur de baux, un identifiant de
 * porteur) aurait donné deux façons de traiter la même panne dans le même worker — et deux
 * façons de la traiter mal.
 *
 * Ce que ce code ne fait PAS, pour la même raison que `recoverRun` : il n'incrémente aucun
 * compteur de tentatives et ne renonce jamais. Une coupure de courant n'est pas une
 * tentative ratée. Le prix de ce choix est nommé : une commande dont l'exécution TUE le
 * processus serait reprise indéfiniment. Elle n'est pas silencieuse pour autant — chaque
 * reprise laisse une ligne `warn` dans `AppEvent`, donc une répétition visible au journal.
 */
export async function reprendreLesCommandesAbandonnees(
  deps: CommandDeps,
  options: { now?: Date; leaseMs?: number } = {},
): Promise<string[]> {
  const maintenant = options.now ?? new Date();
  const seuil = new Date(maintenant.getTime() - (options.leaseMs ?? COMMAND_LEASE_MS));

  /**
   * UN SEUL ÉNONCÉ, comme la prise. Lire les orphelines puis les mettre à jour laisserait la
   * fenêtre exacte où un worker vivant referme sa ligne en `done` entre les deux : on la
   * ressusciterait `pending` et la commande partirait une seconde fois. Le `WHERE status =
   * 'processing'` de l'`UPDATE` referme la course, et `RETURNING` dit ce qui a RÉELLEMENT été
   * repris — pas ce qu'on espérait reprendre.
   *
   * `"startedAt" IS NULL` couvre les lignes prises AVANT l'existence de la colonne : leur
   * exécuteur est un processus qui n'existe plus, elles sont orphelines par construction.
   *
   * La borne est INCLUSIVE (`<=`), et ce n'est pas un détail de style. Un bail de zéro veut
   * dire « expirée tout de suite » ; avec un `<` strict, une ligne prise et reprise dans la
   * MÊME milliseconde n'était jamais reprise. Le défaut ne se voyait que sur machine
   * rapide — dès que la machine était chargée, une milliseconde s'écoulait entre les deux
   * appels et le test passait. C'est un flake inversé : la lenteur le cachait, et le gate
   * vert d'une machine occupée ne prouvait rien.
   */
  const orphelines = await deps.prisma.$queryRaw<{ id: string; command: string }[]>`
    UPDATE "CommandQueue"
       SET status = 'pending', "startedAt" = NULL, "updatedAt" = NOW()
     WHERE status = 'processing'
       AND ("startedAt" IS NULL OR "startedAt" <= ${seuil})
    RETURNING id, command`;
  if (orphelines.length === 0) return [];

  const reprises = orphelines.map((ligne) => ligne.id);
  const message =
    `${reprises.length} commande(s) prise(s) puis abandonnée(s) remise(s) en attente : le worker ` +
    `qui les tenait n'existe plus (docs/06 §5).`;
  await deps.prisma.appEvent.create({
    data: {
      level: "warn",
      scope: "commands",
      message,
      data: appEventDataSchema.parse({
        error: message,
        details: {
          reprises: reprises.length,
          commandes: orphelines.map((ligne) => ligne.command).join(", "),
        },
      }) as never,
    },
  });
  deps.log.warn({ reprises }, message);
  return reprises;
}

/* ================================================================ journalisation */

/**
 * Journalise le sort d'une commande dans `AppEvent` (docs/18 §3).
 *
 * `CommandQueue` ne porte NI colonne d'erreur NI colonne de résultat : la cause d'un échec
 * n'a littéralement aucune place dans la table. Elle va donc au journal, qui est fait pour
 * ça et que le Studio lit déjà. Sans cela, une commande `failed` serait un carré rouge sans
 * explication — exactement le « jamais ignorée en silence » qu'on cherche à éviter.
 */
async function journaliser(
  deps: CommandDeps,
  row: CommandRow,
  outcome: CommandOutcome,
): Promise<void> {
  const level =
    outcome.status === "failed" ? "error" : outcome.status === "partial" ? "warn" : "info";
  const reserves = outcome.reserves ?? [];
  const data = appEventDataSchema.parse({
    ...(outcome.status === "done" ? {} : { error: [outcome.message, ...reserves].join(" | ") }),
    details: {
      commandId: row.id,
      command: row.command,
      resultat: outcome.status,
      ...(outcome.details ?? {}),
    },
  });
  await deps.prisma.appEvent.create({
    data: { level, scope: "commands", message: outcome.message, data: data as never },
  });
  const ligne = { commandId: row.id, command: row.command, reserves };
  if (level === "error") deps.log.error(ligne, outcome.message);
  else if (level === "warn") deps.log.warn(ligne, outcome.message);
  else deps.log.info(ligne, outcome.message);
}

/* =================================================================== exécution */

/**
 * Valide la charge utile, puis exécute.
 *
 * La validation d'abord, TOUJOURS : `commandPayloadSchema` est le contrat que le Studio et
 * le worker partagent (D-032 §1), et une charge utile qui ne le franchit pas ne décrit rien
 * d'exécutable. On rend l'échec avec ses causes plutôt qu'une `ZodError` nue — c'est une
 * ligne écrite par une UI, et le message doit permettre de corriger l'UI.
 */
export async function executerCommande(
  deps: CommandDeps,
  row: CommandRow,
): Promise<CommandOutcome> {
  const parse = commandPayloadSchema.safeParse(row.payload);
  if (!parse.success) {
    return {
      status: "failed",
      message:
        `Charge utile refusée par le contrat partagé (commande « ${row.command} ») : ` +
        parse.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join(".") || "(racine)"} — ${issue.message}`)
          .join(" | "),
    };
  }
  const payload = parse.data;

  // La colonne `command` et le champ `command` de la charge utile doivent coïncider. Le
  // Studio écrit les deux (`apps/studio/src/lib/donnees.ts`) ; s'ils divergent, la file est
  // indexée sur un nom et exécute l'autre — un `cancel-run` rangé sous `resume-run` serait
  // invisible à toute enquête.
  if (row.command !== payload.command) {
    return {
      status: "failed",
      message: `Incohérence de commande : la ligne dit « ${row.command} », la charge utile dit « ${payload.command} ».`,
    };
  }

  return HANDLERS[payload.command]({ ...deps, commandId: row.id }, payload);
}

/**
 * Prend la commande suivante, l'exécute, et referme la ligne.
 *
 * Rien ne reste `processing` du fait du CODE : une commande qui lève est marquée `failed`
 * avec la cause. Ce que ce filet ne peut pas couvrir, c'est la mort du processus lui-même —
 * `reprendreLesCommandesAbandonnees` s'en charge, au bail.
 */
export async function traiterProchaineCommande(
  deps: CommandDeps,
): Promise<{ row: CommandRow; outcome: CommandOutcome } | undefined> {
  const row = await prendreCommandeSuivante(deps.prisma);
  if (row === undefined) return undefined;

  let outcome: CommandOutcome;
  try {
    outcome = await executerCommande(deps, row);
  } catch (error) {
    outcome = {
      status: "failed",
      message: isBookForgeError(error)
        ? `${error.code} — ${error.message}`
        : `La commande « ${row.command} » a échoué : ${errorMessage(error)}`,
    };
  }

  await deps.prisma.commandQueue.update({
    where: { id: row.id },
    data: { status: outcome.status === "failed" ? "failed" : "done" },
  });
  await journaliser(deps, row, outcome);
  return { row, outcome };
}

/**
 * Vide la file, dans la limite d'un plafond.
 *
 * Le plafond n'est pas décoratif : une commande qui en pose une autre (ce qu'aucune ne fait
 * aujourd'hui, mais rien ne l'interdit) ferait tourner la boucle indéfiniment et le worker
 * n'exécuterait plus jamais une seule étape.
 *
 * La reprise des orphelines est faite ICI, en tête, et c'est délibéré. C'est la SEULE porte
 * d'entrée du consommateur : la reprise y est donc branchée par construction, et le test qui
 * vide la file l'exerce sans avoir à savoir qu'elle existe. Le dépôt a payé assez cher la
 * leçon inverse — `rearmerLesPausesQuota` a passé six lots écrit, testé, et appelé par
 * personne. En tête plutôt qu'en queue pour que la commande reprise reparte dans le MÊME
 * tour, et non deux secondes plus tard.
 */
export async function viderLaFileDeCommandes(
  deps: CommandDeps,
  options: { max?: number; leaseMs?: number; arrete?: () => boolean } = {},
): Promise<{ row: CommandRow; outcome: CommandOutcome }[]> {
  const plafond = options.max ?? 50;
  await reprendreLesCommandesAbandonnees(
    deps,
    options.leaseMs === undefined ? {} : { leaseMs: options.leaseMs },
  );
  const traitees: { row: CommandRow; outcome: CommandOutcome }[] = [];
  for (let tour = 0; tour < plafond; tour += 1) {
    // On regarde le signal d'arrêt AVANT chaque prise, jamais au milieu d'un traitement :
    // une commande prise doit être menée à son terme (elle est déjà `processing` en base),
    // mais aucune NOUVELLE ne doit être prise après une demande d'arrêt.
    if (options.arrete?.() === true) break;
    const traitee = await traiterProchaineCommande(deps);
    if (traitee === undefined) break;
    traitees.push(traitee);
  }
  return traitees;
}

/**
 * Le consommateur en marche : un tour de file toutes les `intervalMs`.
 *
 * Pourquoi un sondage plutôt qu'un job BullMQ par commande : la file `commands` transporte
 * déjà des `StepJobData` (les points de contrôle humains y sont planifiés, docs/06 §2), et y
 * mêler une seconde forme de charge utile obligerait chaque consommateur à deviner laquelle
 * il tient. La garantie que docs/02 §3 cherche — une commande exécutée UNE fois — vient de
 * la prise atomique de la ligne, pas du transport.
 *
 * Les tours ne se chevauchent jamais : le suivant est armé APRÈS la fin du précédent. Un
 * `setInterval` nu lancerait un second passage sur une file que le premier vide encore.
 */
export function startCommandConsumer(
  deps: CommandDeps,
  options: { intervalMs?: number; max?: number; aChaqueTour?: () => Promise<void> } = {},
): { close(): Promise<void> } {
  const intervalle = options.intervalMs ?? 2_000;
  let arrete = false;
  let minuterie: NodeJS.Timeout | undefined;
  /** Le tour EN COURS, s'il y en a un — ce que `close` doit attendre. */
  let enCours: Promise<void> | undefined;

  const tour = async (): Promise<void> => {
    if (arrete) return;
    try {
      await viderLaFileDeCommandes(deps, {
        ...(options.max === undefined ? {} : { max: options.max }),
        arrete: () => arrete,
      });
    } catch (error) {
      // Une base momentanément injoignable ne doit pas TUER le consommateur : il repartira
      // au tour suivant. La taire, en revanche, laisserait la file s'accumuler en silence.
      deps.log.error({ err: error }, "tour de file de commandes en échec");
    }
    try {
      // Le battement PÉRIODIQUE du worker, greffé ici parce qu'il en existe un seul.
      // C'est lui qui réveille les pauses de quota : sans lui, `rearmerLesPausesQuota`
      // était écrit, testé, et appelé par PERSONNE — un run pausé restait figé pour
      // toujours, et comme `paused_quota` compte parmi les statuts actifs du verrou
      // « un seul run actif par livre », le livre devenait impossible à relancer.
      await options.aChaqueTour?.();
    } catch (error) {
      deps.log.error({ err: error }, "battement périodique du worker en échec");
    }
    if (!arrete) minuterie = setTimeout(() => lancerUnTour(), intervalle);
  };

  const lancerUnTour = (): void => {
    enCours = tour().finally(() => {
      enCours = undefined;
    });
  };
  minuterie = setTimeout(lancerUnTour, intervalle);
  return {
    /**
     * FERMER, C'EST ATTENDRE LE TOUR EN COURS — pas seulement arrêter le suivant.
     *
     * `close` posait le drapeau et effaçait la minuterie, puis rendait la main. Un tour
     * DÉJÀ PARTI continuait pourtant : il relevait des commandes posées APRÈS la fermeture
     * et les exécutait, sur un worker que l'utilisateur croyait arrêté. Et comme
     * `main.ts` enchaîne sur `prisma.$disconnect()`, ce tour finissait ses requêtes sur un
     * client fermé — une erreur au moment le plus déroutant, l'extinction.
     *
     * Le défaut ne se voyait qu'à la faveur d'une machine chargée : le test qui le
     * surveille l'a fait tomber trois fois sur des exécutions complètes du gate, et
     * passait en isolation. Ce n'était pas de l'instabilité de test, c'était la course
     * elle-même, visible seulement quand le tour en vol dure plus longtemps que d'habitude.
     */
    close: async () => {
      arrete = true;
      if (minuterie !== undefined) clearTimeout(minuterie);
      await enCours;
    },
  };
}

/* ================================================================== utilitaires */

/** Exige un champ de la charge utile, ou rend l'échec qui explique ce qui manque. */
function exiger(
  payload: CommandPayload,
  champ: "bookId" | "runId" | "stepKey" | "verdictId" | "editionId" | "remarqueId",
): string | CommandOutcome {
  const valeur = payload[champ];
  if (typeof valeur === "string" && valeur.length > 0) return valeur;
  return {
    status: "failed",
    message: `La commande « ${payload.command} » exige un ${champ} et n'en porte pas.`,
  };
}

/**
 * Distingue un refus d'un résultat utile, quel que soit ce que le résolveur rend.
 *
 * Le discriminant est `message` et non `status` : un run résolu porte lui aussi un `status`,
 * et s'y fier ferait passer tout run pour un échec — chaque commande aurait alors refusé de
 * s'exécuter en annonçant le statut du run comme cause.
 */
function estEchec<T>(valeur: T | CommandOutcome): valeur is CommandOutcome {
  return typeof valeur === "object" && valeur !== null && "message" in valeur;
}

/** Le run ACTIF d'un livre, s'il y en a un (docs/04 §3 : il ne peut y en avoir qu'un). */
async function runActif(
  prisma: PrismaClient,
  bookId: string,
): Promise<{ id: string; status: RunStatus; kind: string } | null> {
  const run = await prisma.pipelineRun.findFirst({
    where: { bookId, status: { in: [...ACTIVE_RUN_STATUSES] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, kind: true },
  });
  return run === null ? null : { id: run.id, status: run.status as RunStatus, kind: run.kind };
}

/**
 * Le run visé par une commande : celui qu'elle nomme, sinon le run actif du livre.
 *
 * L'UI ne connaît pas toujours l'identifiant du run — le bouton « annuler » de la
 * bibliothèque n'a que le livre sous la main. Résoudre ici évite de faire porter cette
 * arithmétique à chaque écran, et surtout d'en avoir deux versions qui divergent.
 */
async function resoudreRun(
  prisma: PrismaClient,
  payload: CommandPayload,
): Promise<{ id: string; status: RunStatus } | CommandOutcome> {
  if (typeof payload.runId === "string" && payload.runId.length > 0) {
    const run = await prisma.pipelineRun.findUnique({
      where: { id: payload.runId },
      select: { id: true, status: true },
    });
    if (run === null) {
      return { status: "failed", message: `Run introuvable : ${payload.runId}.` };
    }
    return { id: run.id, status: run.status as RunStatus };
  }
  if (typeof payload.bookId === "string" && payload.bookId.length > 0) {
    const actif = await runActif(prisma, payload.bookId);
    if (actif === null) {
      return {
        status: "failed",
        message: `Aucun run actif sur le livre ${payload.bookId} : la commande « ${payload.command} » n'a rien à viser.`,
      };
    }
    return { id: actif.id, status: actif.status };
  }
  return {
    status: "failed",
    message: `La commande « ${payload.command} » exige un runId ou un bookId et n'en porte aucun.`,
  };
}

/**
 * Le LIVRE visé par une commande qui parle d'une édition ou d'un livre.
 *
 * Les écrans de l'onglet « Exports » et de la couverture n'ont qu'un `editionId` sous la
 * main ; la bibliothèque n'a que le livre. Résoudre à un seul endroit évite d'en avoir deux
 * versions qui divergent — c'est le même arbitrage que `resoudreRun` pour les runs.
 */
async function livreVise(
  prisma: PrismaClient,
  payload: CommandPayload,
): Promise<string | CommandOutcome> {
  if (typeof payload.bookId === "string" && payload.bookId.length > 0) return payload.bookId;
  if (typeof payload.editionId === "string" && payload.editionId.length > 0) {
    const edition = await prisma.edition.findUnique({
      where: { id: payload.editionId },
      select: { bookId: true },
    });
    if (edition === null) {
      return { status: "failed", message: `Édition introuvable : ${payload.editionId}.` };
    }
    return edition.bookId;
  }
  return {
    status: "failed",
    message: `La commande « ${payload.command} » exige un bookId ou un editionId et n'en porte aucun.`,
  };
}

/** Refuse une commande qui lancerait un second run sur un livre déjà occupé (docs/04 §3). */
async function refuserSiRunActif(
  prisma: PrismaClient,
  bookId: string,
): Promise<CommandOutcome | undefined> {
  const actif = await runActif(prisma, bookId);
  if (actif === null) return undefined;
  return {
    status: "failed",
    message:
      `Un run est déjà actif sur ce livre (${actif.kind}, ${actif.status}) : un seul run actif ` +
      `par livre (docs/04 §3). Terminez-le ou annulez-le avant d'en lancer un autre.`,
    details: { runId: actif.id, statut: actif.status },
  };
}

/* ============================================ la traduction laissée en arrière */

/**
 * Les `kind` de run qui RÉÉCRIVENT le texte français — donc qui périment sa traduction.
 *
 * `update-visuals` et `refabricate` n'y sont pas : ils ne touchent pas une ligne de texte.
 * `full` non plus — la génération initiale porte ses propres étapes `T1:<locale>` quand le
 * livre est bilingue, la traduction est DANS le plan. `translate-sync`, évidemment, non plus :
 * c'est lui, le geste.
 */
const KINDS_QUI_REECRIVENT_LE_TEXTE_FR: ReadonlySet<string> = new Set<RunKind>([
  "update-chapter",
  "refresh-facts",
  "retest-artifacts",
  "new-edition-full",
]);

/**
 * La réserve à porter quand une mise à jour FRANÇAISE laisse la traduction derrière elle.
 *
 * **Le défaut.** `regenerate-chapter` et `update-chapter` rendaient `done` sans un mot. Sur
 * un livre bilingue, l'édition 1.1 sortait avec le NOUVEAU chapitre en français et l'ANCIEN
 * en anglais, sous le même numéro de version : le « livre incohérent » que docs/15 existe
 * pour éviter, et personne ne le disait.
 *
 * **Pourquoi ne PAS retraduire tout seul.** docs/15 §1 fait de `translate-sync` un `kind` à
 * part entière, et docs/12 §2 en fait un travail à part : la traduction a ses juges, son
 * coût de quota et son édition sœur. L'enchaîner d'office ferait partir un second run — donc
 * une seconde dépense — que personne n'a demandé, sur un texte que l'humain n'a pas encore
 * validé au point de contrôle. Pire : `refuserCheckpoint` relance déjà un run partiel, et
 * traduire à chaque passe traduirait des chapitres refusés.
 *
 * **Ce qu'on fait à la place, et pourquoi c'est le bon geste.** La commande le DIT — statut
 * `partial`, réserve en clair, journal en `warn` (le canal que le Studio lit déjà) — et elle
 * NOMME le geste. Le détail machine part dans `details.chainerTranslateSync`, qui porte les
 * langues concernées : un écran peut en faire un bouton sans qu'on ait à poser une colonne
 * sur `Edition` que rien ne lirait aujourd'hui. Un marqueur en base et personne pour
 * l'afficher serait exactement le défaut que D-034 nomme — du code juste, testé, que rien
 * n'exécute. Une réserve honnête est visible dès aujourd'hui.
 */
async function reserveDeTraductionDesynchronisee(
  prisma: PrismaClient,
  bookId: string,
  kind: string,
): Promise<{ reserve: string; langues: string } | undefined> {
  if (!KINDS_QUI_REECRIVENT_LE_TEXTE_FR.has(kind)) return undefined;

  // La question n'est pas « le livre est-il déclaré bilingue » mais « existe-t-il DÉJÀ du
  // texte traduit ». Un livre dont les `locales` annoncent l'anglais mais qui n'a pas encore
  // un seul chapitre EN n'a rien à désynchroniser : sa traduction viendra après, à jour.
  const traduits = await prisma.chapter.findMany({
    where: { bookId, language: { not: "fr" } },
    distinct: ["language"],
    select: { language: true },
    orderBy: { language: "asc" },
  });
  if (traduits.length === 0) return undefined;

  const langues = traduits.map((chapitre) => chapitre.language).join(", ");
  return {
    langues,
    reserve:
      `ce livre existe aussi en « ${langues} » : le texte français est repris, sa traduction ` +
      `NON. L'édition sortirait avec le nouveau chapitre en français et l'ancien en ${langues} ` +
      `sous le même numéro de version. Lancez une mise à jour « translate-sync » (docs/15 §1) ` +
      `dès que celle-ci est validée — c'est un run à part, rien ne l'enchaîne automatiquement, ` +
      `et il a son propre coût de quota.`,
  };
}

/**
 * Remarques de l'auteur dérivées d'une note libre (3.5-a). Une note de plus de 5 000
 * caractères n'est JAMAIS tronquée : la commande la refuse (`texteTropLong`). L'identifiant
 * dérive de la COMMANDE (`<commande>:<chapitre>`) : rejouée après un arrêt brutal, elle
 * retrouve ses remarques au lieu d'en créer d'autres.
 */
const LIMITE_REMARQUE = 5000;
/** `PipelineRun.scope.remarques` porte 50 remarques au plus (une par chapitre visé). */
const LIMITE_CHAPITRES_PAR_REMARQUE = 50;
/** `runScopeSchema` : 50 remarques au plus par run. */
const LIMITE_REMARQUES_PAR_RUN = 50;
function remarquesDeChapitres(
  note: string | undefined,
  chapitres: readonly number[],
  commandId: string,
): Remarque[] {
  if (note === undefined || note.trim() === "") return [];
  const le = new Date().toISOString();
  return chapitres.map((chapitre) => ({
    id: `${commandId}:${chapitre}`,
    cible: "chapitre" as const,
    chapitre,
    texte: note,
    le,
  }));
}
const REFUS_NOTE_TROP_LONGUE: CommandOutcome = {
  status: "failed",
  message:
    "La remarque dépasse 5 000 caractères : elle n'est pas tronquée, raccourcis-la puis renvoie-la.",
};

/**
 * Le refus d'une remarque qui cite un auteur ou un livre d'inspiration du livre (3.5-b) :
 * la règle de l'essai (`controleInspiration`), partagée, appliquée au texte de l'auteur.
 */
async function refusInspirationDuLivre(
  deps: CommandDeps,
  bookId: string,
  note: string | undefined,
): Promise<CommandOutcome | undefined> {
  if (note === undefined || note.trim() === "") return undefined;
  const livre = await deps.prisma.book.findUnique({
    where: { id: bookId },
    select: { launchBrief: true, narration: { select: { inspiredBy: true } } },
  });
  if (livre === null) return undefined;
  const message = refusInspiration(note, livre);
  return message === undefined ? undefined : { status: "failed", message };
}

/**
 * Tout ce qu'une remarque peut refuser, vu AVANT la moindre écriture (ni run annulé, ni run
 * lancé, ni édition basculée) : longueur de la note, nombre de chapitres, taille du bloc que
 * recevrait chaque chapitre une fois les remarques déjà gardées ajoutées.
 */
async function controlerRemarques(
  deps: CommandDeps,
  bookId: string,
  note: string | undefined,
  positions: readonly number[],
  commandId: string,
): Promise<{ refus: CommandOutcome } | { remarques: Remarque[] }> {
  if ((note?.length ?? 0) > LIMITE_REMARQUE) return { refus: REFUS_NOTE_TROP_LONGUE };
  const inspiration = await refusInspirationDuLivre(deps, bookId, note);
  if (inspiration !== undefined) return { refus: inspiration };
  const remarques = remarquesDeChapitres(note, positions, commandId);
  if (remarques.length > LIMITE_CHAPITRES_PAR_REMARQUE) {
    return {
      refus: {
        status: "failed",
        message:
          `Ta remarque vise ${positions.length} chapitres : au plus ${LIMITE_CHAPITRES_PAR_REMARQUE} ` +
          `par remarque, pour qu'aucune ne soit perdue en silence. Vise moins de chapitres ` +
          `(ou renvoie-la en deux fois), puis recommence.`,
      },
    };
  }
  if (remarques.length > 0) {
    const anciens = await deps.prisma.pipelineRun.findMany({
      where: { bookId },
      select: { kind: true, createdAt: true, scope: true },
      orderBy: { createdAt: "asc" },
    });
    const gardees = collecterRemarques(anciens, (m) => deps.log.warn({ bookId }, m));
    if (tailleMaxBloc([...gardees, ...remarques], positions) > LIMITE_BLOC_REMARQUES) {
      return {
        refus: {
          status: "failed",
          message:
            `Avec les remarques déjà gardées, celles-ci dépasseraient ${LIMITE_BLOC_REMARQUES} ` +
            `caractères pour un même chapitre : raccourcis ta note, puis renvoie-la.`,
        },
      };
    }
  }
  return { remarques };
}

/**
 * La commande a-t-elle déjà posé sa remarque ? Cherche `<commandId>:` dans les remarques de
 * TOUS les runs du livre (PR 47, point 3), pas seulement des `update-chapter`.
 */
async function commandeDejaPrise(
  deps: CommandDeps,
  bookId: string,
): Promise<{ runId: string } | undefined> {
  if (deps.commandId === undefined) return undefined;
  const runs = await deps.prisma.pipelineRun.findMany({
    where: { bookId },
    select: { id: true, scope: true },
  });
  for (const run of runs) {
    const lu = runScopeSchema.safeParse(run.scope);
    if (
      lu.success &&
      (lu.data.remarques ?? []).some((r) => r.id.startsWith(`${deps.commandId}:`))
    ) {
      return { runId: run.id };
    }
  }
  return undefined;
}

/** Le run qu'une exécution précédente de CETTE commande a déjà lancé, s'il existe. */
async function reprisePourCommande(
  deps: CommandDeps,
  bookId: string,
): Promise<{ runId: string } | undefined> {
  if (deps.commandId === undefined) return undefined;
  const runs = await deps.prisma.pipelineRun.findMany({
    where: { bookId, kind: "update-chapter" },
    select: { id: true, scope: true },
  });
  for (const run of runs) {
    const lu = runScopeSchema.safeParse(run.scope);
    if (
      lu.success &&
      (lu.data.remarques ?? []).some((r) => r.id.startsWith(`${deps.commandId}:`))
    ) {
      return { runId: run.id };
    }
  }
  return undefined;
}

/**
 * Seul un run `update-chapter` qui vise des chapitres transforme `scope.reason` en remarque
 * (`collecterRemarques`) : pour tout autre kind, la consigne est archivée et journalisée, rien
 * de plus. La réserve ne le dit que dans ce cas.
 */
const RESERVE_CONSIGNE =
  "la consigne est archivée dans le périmètre du run (`PipelineRun.scope.reason`) et " +
  "journalisée, mais ce type de mise à jour ne la transmet pas aux gabarits : seule une " +
  "reprise de chapitres (update-chapter) la lit comme remarque. La mise à jour aura lieu sans elle.";

/* =================================================================== les neuf */

type CommandHandler = (deps: CommandDeps, payload: CommandPayload) => Promise<CommandOutcome>;

/**
 * Enfile le run qui vient d'être CRÉÉ — ou le déclare mort, mais jamais entre les deux.
 *
 * Le 2026-08-09, l'enfilage BullMQ a levé (jobId à deux-points) APRÈS `launchRun` : la
 * commande est passée `failed`, mais le run restait `running` avec zéro job — un état que
 * rien ne pouvait plus faire bouger, et qui verrouillait le livre entier (« un seul run
 * actif par livre », docs/04 §3 : `running` compte). Un run qu'on n'a pas su mettre en file
 * n'est pas « en cours », il a ÉCHOUÉ — le dire en base rend le bouton « relancer »
 * disponible au lieu d'un 0 % éternel.
 */
async function enfilerLeRunLance(
  deps: CommandDeps,
  runId: string,
): Promise<{ status: "failed"; message: string } | undefined> {
  try {
    await deps.relancer?.(runId);
    return undefined;
  } catch (cause) {
    const message = errorMessage(cause);
    // Par `markRun`, comme toute transition : `running → failed` est légale dans la machine
    // à états, et la raison reste lisible dans `pausedReason` — le seul champ de motif que
    // le run porte.
    await markRun(deps.prisma, runId, "failed", `enfilage impossible : ${message}`);
    return {
      status: "failed",
      message:
        `Le run a été créé puis marqué en échec : impossible de le mettre en file (${message}). ` +
        `Le livre n'est pas verrouillé — corriger la cause puis relancer.`,
    };
  }
}

/**
 * `start-run` — lancer une génération ou une mise à jour (docs/06 §2, docs/15 §1).
 *
 * `runKind` absent vaut `full` : c'est le comportement que le Studio a posé avant que le
 * champ n'existe (D-032 §1), et le changer silencieusement rendrait partiel un run que
 * quelqu'un a lancé complet.
 */
const startRun: CommandHandler = async (deps, payload) => {
  const bookId = exiger(payload, "bookId");
  if (estEchec(bookId)) return bookId;

  const refus = await refuserSiRunActif(deps.prisma, bookId);
  if (refus !== undefined) return refus;

  const kind = payload.runKind ?? "full";

  if (kind === "full") {
    const lance = await launchRun(deps.prisma, {
      bookId,
      kind,
      ...(payload.maxCostUsd === undefined ? {} : { maxCostUsd: payload.maxCostUsd }),
    });
    // L'édition `1.0` naît dans `launchRun` sans code de campagne : on le pose ici, parce
    // que docs/15 §2 bis veut que CHAQUE édition en porte un — la première comprise.
    const run = await deps.prisma.pipelineRun.findUniqueOrThrow({
      where: { id: lance.runId },
      select: { editionId: true },
    });
    if (run.editionId !== null) await assignerCodeCampagne(deps.prisma, run.editionId);
    const echecEnfilage = await enfilerLeRunLance(deps, lance.runId);
    if (echecEnfilage !== undefined) return echecEnfilage;
    return {
      status: "done",
      message: `Run complet lancé : ${lance.plan.steps.length} étapes planifiées (docs/06 §2).`,
      details: { runId: lance.runId, kind, etapes: lance.plan.steps.length },
    };
  }

  // Regardée AVANT le lancement : après, la question « ce livre a-t-il déjà du texte
  // traduit » aurait une réponse polluée par le run qui vient de partir.
  const traduction = await reserveDeTraductionDesynchronisee(deps.prisma, bookId, kind);

  const lance = await launchUpdateRun(deps.prisma, {
    bookId,
    kind,
    ...(payload.scope === undefined ? {} : { scope: payload.scope }),
  });
  const echecEnfilage = await enfilerLeRunLance(deps, lance.runId);
  if (echecEnfilage !== undefined) return echecEnfilage;
  const reserves = [
    ...(payload.scope?.reason === undefined ||
    (kind === "update-chapter" && (payload.scope.chapterPositions?.length ?? 0) > 0)
      ? []
      : [RESERVE_CONSIGNE]),
    ...(traduction === undefined ? [] : [traduction.reserve]),
  ];
  return {
    status: reserves.length === 0 ? "done" : "partial",
    message:
      `Mise à jour « ${kind} » lancée sur l'édition ${lance.versionLabel} : ` +
      `${lance.plan.steps.length} étapes (docs/15 §1). L'édition précédente reste l'édition ` +
      `courante du livre jusqu'à la validation de celle-ci — si ce run échoue, rien n'est perdu.`,
    ...(reserves.length === 0 ? {} : { reserves }),
    details: {
      runId: lance.runId,
      kind,
      etapes: lance.plan.steps.length,
      edition: lance.versionLabel,
      campaignCode: lance.campaignCode,
      ...(traduction === undefined ? {} : { chainerTranslateSync: traduction.langues }),
    },
  };
};

/**
 * `pause-run` — « fin propre de l'étape en cours puis gel ; reprise au clic » (docs/06 §5).
 *
 * Rien n'est interrompu : le moteur relit le statut du run à chaque tour, donc l'étape en
 * vol se termine et la suivante ne part pas. Tuer l'étape en cours perdrait un appel déjà
 * payé au quota.
 */
const pauseRun: CommandHandler = async (deps, payload) => {
  const run = await resoudreRun(deps.prisma, payload);
  if (estEchec(run)) return run;

  if (run.status === "paused_user") {
    return {
      status: "done",
      message: "Le run était déjà en pause : rien à faire.",
      details: { runId: run.id },
    };
  }
  if (run.status === "paused_quota") {
    // `paused_quota → paused_user` n'existe pas dans la machine à états, et c'est juste :
    // les deux pauses ont des reprises différentes (l'une automatique, l'autre au clic).
    return {
      status: "partial",
      message: "Le run est déjà en pause pour quota : la pause utilisateur ne s'y superpose pas.",
      reserves: [
        "il reprendra tout seul à la fin de l'attente de quota (docs/06 §5) ; pour l'arrêter vraiment, annulez-le",
      ],
      details: { runId: run.id },
    };
  }
  if (run.status !== "running") {
    return {
      status: "failed",
      message: `Le run ${run.id} est ${run.status} : un run terminé ne se met pas en pause.`,
    };
  }

  await markRun(
    deps.prisma,
    run.id,
    "paused_user",
    payload.note ?? "Pause demandée depuis le Studio (docs/06 §5).",
  );
  return {
    status: "done",
    message: "Run mis en pause : l'étape en cours se termine, la suivante ne part pas.",
    details: { runId: run.id },
  };
};

/** `resume-run` — la reprise au clic de docs/06 §5. */
const resumeRun: CommandHandler = async (deps, payload) => {
  const run = await resoudreRun(deps.prisma, payload);
  if (estEchec(run)) return run;

  if (run.status === "running") {
    // Idempotent, et volontairement : deux clics sur « reprendre » ne doivent pas produire
    // un échec qui laisse croire que le run ne repart pas.
    await deps.relancer?.(run.id);
    return {
      status: "done",
      message: "Le run tournait déjà : la file a été relancée.",
      details: { runId: run.id },
    };
  }
  if (run.status !== "paused_user" && run.status !== "paused_quota" && run.status !== "failed") {
    return {
      status: "failed",
      message: `Le run ${run.id} est ${run.status} : un run terminé ne repart pas (docs/06 §1). Lancez-en un nouveau.`,
    };
  }

  // REPRISE CHIRURGICALE D'UN RUN `failed` (docs/06 §5).
  //
  // Un run échoue sur une étape, jamais sur les 126 qui l'ont précédée. Refuser le statut
  // `failed` obligeait à relancer un LIVRE NEUF pour une limite d'abonnement atteinte —
  // une cause extérieure au livre, qui se lève d'elle-même. Tout l'état vit dans
  // `StepState` et la reprise relit tout depuis la base : seules les étapes non acquises
  // sont remises à zéro, les autres ne sont pas même touchées.
  //
  // Les compteurs de tentatives repartent à zéro AVEC elles : sans cela, l'étape fautive
  // retombe immédiatement sur son plafond et le run remeurt au premier tour, ce qui ferait
  // passer la reprise pour cassée alors que sa cause, elle, est corrigée.
  if (run.status === "failed") {
    // Le verrou « un seul run actif par livre » (docs/04 §3) tient par un index unique
    // partiel en base, et `failed` ne l'occupe pas — c'est ce qui permet de relancer un
    // livre neuf après un échec. Reprendre l'ancien pendant que le neuf tourne ferait donc
    // DEUX DAG concurrents sur les mêmes chapitres. La base le refuserait par violation
    // d'unicité ; on le refuse ici d'abord, pour que l'utilisateur lise une phrase plutôt
    // qu'une contrainte Postgres.
    const bookId = (
      await deps.prisma.pipelineRun.findUniqueOrThrow({
        where: { id: run.id },
        select: { bookId: true },
      })
    ).bookId;
    const concurrent = await runActif(deps.prisma, bookId);
    if (concurrent !== null && concurrent.id !== run.id) {
      return {
        status: "failed",
        message:
          `Le run ${run.id} ne peut pas reprendre : le livre a déjà un run actif ` +
          `(${concurrent.id}, ${concurrent.status}). Arrêtez-le d'abord, ou continuez avec lui.`,
      };
    }

    const remises = await deps.prisma.stepState.updateMany({
      where: { runId: run.id, status: { in: ["failed", "running"] } },
      data: { status: "pending", attempt: 0, error: null },
    });
    await markRun(deps.prisma, run.id, "running");
    await deps.relancer?.(run.id);
    return {
      status: "done",
      message:
        `Run repris après échec : ${remises.count} étape(s) remise(s) en attente, ` +
        `les étapes acquises sont conservées.`,
      details: { runId: run.id, reprises: remises.count },
    };
  }

  await markRun(deps.prisma, run.id, "running");
  await deps.relancer?.(run.id);
  return { status: "done", message: "Run repris.", details: { runId: run.id } };
};

/** `cancel-run` — l'arrêt définitif. Rien n'est effacé : les artefacts produits restent. */
const cancelRun: CommandHandler = async (deps, payload) => {
  const run = await resoudreRun(deps.prisma, payload);
  if (estEchec(run)) return run;

  if (run.status === "cancelled") {
    return { status: "done", message: "Le run était déjà annulé.", details: { runId: run.id } };
  }
  if (run.status === "completed" || run.status === "failed") {
    return {
      status: "failed",
      message: `Le run ${run.id} est ${run.status} : il est terminé, il n'y a plus rien à annuler.`,
    };
  }

  await markRun(
    deps.prisma,
    run.id,
    "cancelled",
    payload.note ?? "Annulation demandée depuis le Studio.",
  );
  return {
    status: "done",
    message:
      "Run annulé. Les artefacts déjà produits sont conservés — l'annulation libère le verrou " +
      "du livre, elle n'efface rien.",
    details: { runId: run.id },
  };
};

/**
 * `retry-step` — « alerte UI avec bouton "réessayer cette étape" » (docs/06 §5).
 *
 * Le compteur de tentatives est REMIS À ZÉRO. Sans cela, une étape tombée trois fois
 * repartirait avec `attempt = 3` et se déclarerait `failed` au premier accroc : le bouton
 * aurait l'air cassé alors que c'est le seuil qui était déjà franchi.
 */
const retryStep: CommandHandler = async (deps, payload) => {
  const stepKey = exiger(payload, "stepKey");
  if (estEchec(stepKey)) return stepKey;
  const run = await resoudreRun(deps.prisma, payload);
  if (estEchec(run)) return run;

  if (run.status === "completed" || run.status === "failed" || run.status === "cancelled") {
    return {
      status: "failed",
      message:
        `Le run ${run.id} est ${run.status} : un run terminé ne repart pas (docs/06 §1). ` +
        `Relancez une mise à jour ciblée plutôt qu'une étape isolée (docs/15 §1).`,
    };
  }

  const etat = await deps.prisma.stepState.findUnique({
    where: { runId_stepKey: { runId: run.id, stepKey } },
    select: { status: true },
  });
  if (etat === null) {
    return {
      status: "failed",
      message: `L'étape « ${stepKey} » n'appartient pas au run ${run.id} : elle n'a jamais été planifiée.`,
    };
  }
  if (etat.status === "running") {
    return {
      status: "failed",
      message: `L'étape « ${stepKey} » est en cours : la relancer paierait deux fois le même appel (docs/19 R1).`,
    };
  }
  // Une réponse DÉJÀ PAYÉE de cette étape (étape `done`, ou refusée avant) ne doit pas être
  // relue : « réessayer » veut un appel neuf (2.4-b). Avant le changement d'état, pour qu'une
  // panne ici laisse l'étape telle quelle.
  await neutraliserReponses(deps.prisma, run.id, stepKey);
  if (etat.status !== "pending") {
    await markStep(deps.prisma, run.id, stepKey, "pending", { error: null });
  }
  await deps.prisma.stepState.update({
    where: { runId_stepKey: { runId: run.id, stepKey } },
    data: { attempt: 0 },
  });

  if (run.status !== "running") {
    return {
      status: "partial",
      message: `Étape « ${stepKey} » remise en attente.`,
      reserves: [`le run est ${run.status} : l'étape ne repartira qu'à la reprise du run`],
      details: { runId: run.id, stepKey },
    };
  }
  await deps.relancer?.(run.id);
  return {
    status: "done",
    message: `Étape « ${stepKey} » remise en attente et relancée (compteur de tentatives remis à zéro).`,
    details: { runId: run.id, stepKey },
  };
};

/**
 * `regenerate-chapter` — « réécriture ciblée (chapitres choisis + consigne libre) »
 * (docs/15 §1, ligne `update-chapter`).
 *
 * C'est un run PARTIEL du même pipeline, pas un appel isolé : le chapitre réécrit doit
 * repasser par ses juges, l'assemblage et la fabrication, sinon le livre exporté contiendrait
 * l'ancien texte. `buildUpdateRunPlan` s'en charge — on ne lui donne que la racine.
 */
const regenerateChapter: CommandHandler = async (deps, payload) => {
  const bookId = exiger(payload, "bookId");
  if (estEchec(bookId)) return bookId;
  if (payload.chapterPosition === undefined) {
    return {
      status: "failed",
      message:
        "La commande « regenerate-chapter » ne nomme aucun chapitre : sans position, elle " +
        "relancerait le livre entier (docs/15 §2).",
    };
  }

  const chapitre = await deps.prisma.chapter.findFirst({
    where: { bookId, language: "fr", position: payload.chapterPosition },
    select: { kind: true, title: true },
  });
  if (chapitre === null) {
    return {
      status: "failed",
      message: `Aucune pièce en position ${payload.chapterPosition} dans le livre ${bookId}.`,
    };
  }
  if (chapitre.kind !== "chapitre") {
    // Le plan ne connaît que `E3:chapitre:N`. Une intro ou un lexique n'a pas d'étape de
    // rédaction à relancer : le dire vaut mieux que de construire un plan vide.
    return {
      status: "failed",
      message:
        `« ${chapitre.title} » est une pièce de type « ${chapitre.kind} » : seul un chapitre ` +
        `se régénère par ce chemin (docs/15 §1).`,
    };
  }

  const dejaLance = await reprisePourCommande(deps, bookId);
  if (dejaLance !== undefined) {
    return {
      status: "done",
      message: `Cette commande a déjà lancé la réécriture (run ${dejaLance.runId}) : rien n'est relancé.`,
      details: { runId: dejaLance.runId },
    };
  }
  const refus = await refuserSiRunActif(deps.prisma, bookId);
  if (refus !== undefined) return refus;

  const index = indexDuChapitre(payload.chapterPosition);
  const controle = await controlerRemarques(
    deps,
    bookId,
    payload.note,
    [index],
    deps.commandId ?? randomUUID(),
  );
  if ("refus" in controle) return controle.refus;
  const { remarques } = controle;
  const traduction = await reserveDeTraductionDesynchronisee(deps.prisma, bookId, "update-chapter");
  const lance = await launchUpdateRun(deps.prisma, {
    bookId,
    kind: "update-chapter",
    scope: {
      chapterPositions: [index],
      // `reason` reste pour le journal des versions ; l'EFFET passe par `remarques` (3.5-a).
      ...(payload.note === undefined ? {} : { reason: payload.note }),
      ...(remarques.length === 0 ? {} : { remarques }),
    },
  });
  await deps.relancer?.(lance.runId);
  // La réserve « la consigne ne dirige pas » est RETIRÉE ici : la remarque part dans E2, E3
  // et la passe de réécriture du chapitre visé (remarques.test.ts, execute, tribunal).
  const reserves = [...(traduction === undefined ? [] : [traduction.reserve])];
  return {
    status: reserves.length === 0 ? "done" : "partial",
    message:
      `Réécriture du chapitre ${index} (« ${chapitre.title} ») lancée sur l'édition ` +
      `${lance.versionLabel} : ${lance.plan.steps.length} étapes, le reste du livre est réutilisé (docs/15 §2).`,
    ...(reserves.length === 0 ? {} : { reserves }),
    details: {
      runId: lance.runId,
      chapitre: index,
      edition: lance.versionLabel,
      ...(traduction === undefined ? {} : { chainerTranslateSync: traduction.langues }),
    },
  };
};

/**
 * Les points de contrôle humains encore FRANCHISSABLES d'un run : `pending`, marqués
 * `humanGate`, et dont toutes les dépendances sont réglées.
 *
 * Le filtre sur les dépendances n'est pas un raffinement : CHECKPOINT-1 et CHECKPOINT-FINAL
 * cohabitent dans un même plan, et valider « le point de contrôle » sans regarder lequel est
 * réellement atteint franchirait le checkpoint final d'un livre dont les chapitres ne sont
 * pas écrits.
 */
export function portesFranchissables(
  plan: RunPlan,
  etats: readonly { key: string; status: StepStatus }[],
): string[] {
  const statuts = new Map(etats.map((etat) => [etat.key, etat.status]));
  const regle = (key: string): boolean => {
    const statut = statuts.get(key);
    return statut === "done" || statut === "skipped";
  };
  return plan.steps
    .filter(
      (step) =>
        step.humanGate &&
        statuts.get(step.key) === "pending" &&
        step.dependsOn.every((dependance) => regle(dependance)),
    )
    .map((step) => step.key);
}

/**
 * `approve-checkpoint` — la décision de l'écran le plus important (docs/14 §2, ADR-9).
 *
 * ACCEPTER franchit la porte : l'étape passe `done` (par `running`, la machine à états ne
 * saute pas d'état), le run repart, et si c'est le checkpoint FINAL, l'édition passe `ready`
 * — c'est littéralement la dernière flèche de docs/06 §2. Le changelog est alors rafraîchi
 * avec le diff réellement mesuré (docs/15 §2).
 *
 * REFUSER ne franchit rien. La consigne devient une mise à jour ciblée : le run refusé est
 * annulé — il a rendu un livre que l'humain n'accepte pas — et un run `update-chapter` part
 * sur les pièces visées, avec sa propre édition (docs/15 §2). Rien n'est perdu : l'édition
 * refusée reste en base, `superseded`.
 */
const approveCheckpoint: CommandHandler = async (deps, payload) => {
  const editionId = exiger(payload, "editionId");
  if (estEchec(editionId)) return editionId;

  const edition = await deps.prisma.edition.findUnique({
    where: { id: editionId },
    select: { id: true, bookId: true, versionLabel: true, status: true },
  });
  if (edition === null) {
    return { status: "failed", message: `Édition introuvable : ${editionId}.` };
  }
  if (payload.decision === undefined) {
    return {
      status: "failed",
      message:
        "La commande « approve-checkpoint » ne porte aucune décision (accept/reject/rewrite).",
    };
  }

  return payload.decision === "accept"
    ? accepterCheckpoint(deps, payload, edition)
    : refuserCheckpoint(deps, payload, edition);
};

async function accepterCheckpoint(
  deps: CommandDeps,
  payload: CommandPayload,
  edition: { id: string; bookId: string; versionLabel: string },
): Promise<CommandOutcome> {
  const actif = await runActif(deps.prisma, edition.bookId);
  const reserves: string[] = [];
  let porte: string | undefined;

  if (actif !== null) {
    const snapshot = await loadRun(deps.prisma, actif.id);
    const portes = portesFranchissables(snapshot.plan, snapshot.states);
    porte = portes[0];
    if (porte === undefined) {
      reserves.push(
        "aucune étape de point de contrôle n'était en attente dans le run actif : la validation " +
          "porte sur l'édition seule",
      );
    } else {
      // `pending → done` est illégal (docs/06 §1) et doit le rester : une étape aboutie a été
      // exécutée. Le point de contrôle passe donc par `running`, ce qui est la vérité — c'est
      // l'humain qui l'exécute.
      if ((await claimStep(deps.prisma, actif.id, porte)) === "taken") {
        return {
          status: "failed",
          message: `Le point de contrôle « ${porte} » vient d'être pris par un autre exécuteur : rien n'a été validé deux fois.`,
        };
      }
      await markStep(deps.prisma, actif.id, porte, "done", {
        output: { decision: "accept", note: payload.note ?? null } as never,
      });
      if (actif.status === "paused_user" || actif.status === "paused_quota") {
        await markRun(deps.prisma, actif.id, "running");
      }
      await deps.relancer?.(actif.id);
    }
  } else {
    reserves.push("aucun run actif sur ce livre : la validation porte sur l'édition seule");
  }

  /**
   * CHECKPOINT-1 valide le sommaire, pas le livre : l'édition n'est pas prête pour autant.
   *
   * `porte === undefined` couvrait DEUX situations opposées — « c'est le point de contrôle
   * final » et « aucune porte n'était franchissable ». La seconde arrive dès qu'un run
   * tourne encore au chapitre 2, ou vient d'échouer : le commentaire d'origine nommait
   * exactement le danger — « confondre les deux poserait `ready` sur une édition sans un
   * seul chapitre écrit » — et le code le faisait. Chemin réel : l'écran du point de
   * contrôle est ouvert, le run échoue en arrière-plan, l'utilisateur clique « valider »,
   * et le livre passe « prêt à publier » sans un chapitre.
   *
   * Une validation ne pose donc `ready` que sur une porte FINALE réellement franchie.
   * Sans porte, la décision est archivée et le run est laissé tel quel : la commande le
   * DIT en réserve plutôt que de trancher à la place du pipeline.
   */
  const final = porte !== undefined && porte.startsWith("CHECKPOINT-FINAL");
  if (porte === undefined) {
    reserves.push(
      "aucun point de contrôle n'était franchissable : la décision est enregistrée, mais " +
        "l'édition n'a PAS été déclarée prête — le livre n'est peut-être pas terminé.",
    );
  }
  if (final) {
    await deps.prisma.edition.update({ where: { id: edition.id }, data: { status: "ready" } });
    await deps.prisma.book.update({ where: { id: edition.bookId }, data: { status: "ready" } });
    // ICI, et pas au lancement du run : l'édition d'avant ne passe `superseded` qu'une fois
    // qu'il en existe RÉELLEMENT une plus récente (docs/15 §2). Posé au lancement, le statut
    // survivait à l'échec du run et faisait de l'édition publiée une remplacée pour toujours,
    // au profit d'une édition vide (voir `creerEditionSuivante`).
    const remplacees = await supersederLesPrecedentes(deps.prisma, edition.id);
    if (remplacees.length > 0) {
      deps.log.info(
        { editionId: edition.id, remplacees },
        "édition validée : les précédentes passent « superseded » (docs/15 §2)",
      );
    }
    const changelog = await rafraichirChangelog(deps.prisma, edition.id);
    if (!changelog.ecrit && changelog.raison !== undefined) reserves.push(changelog.raison);
  }

  return {
    status: reserves.length === 0 ? "done" : "partial",
    message: final
      ? `Édition ${edition.versionLabel} validée : elle passe « ready » (docs/06 §2, ADR-9).`
      : `Point de contrôle « ${porte ?? "?"} » franchi : le run repart.`,
    ...(reserves.length === 0 ? {} : { reserves }),
    details: { editionId: edition.id, porte: porte ?? null, edition: edition.versionLabel },
  };
}

async function refuserCheckpoint(
  deps: CommandDeps,
  payload: CommandPayload,
  edition: { id: string; bookId: string; versionLabel: string },
): Promise<CommandOutcome> {
  // Avant de choisir la porte (PR 47, point 3) : la remarque de CETTE commande est cherchée dans
  // les runs de TOUT le livre, quel que soit leur `kind`. Rejouée après sa transaction, avec ou
  // sans `targets`, elle ne refait rien.
  const dejaPris = await commandeDejaPrise(deps, edition.bookId);
  if (dejaPris !== undefined) {
    return {
      status: "done",
      message: "Ce refus a déjà été pris en compte : rien n'est rejoué une seconde fois.",
      details: { runId: dejaPris.runId },
    };
  }
  // Un refus à CHECKPOINT-1 (sommaire, promesse) ou à CHECKPOINT-DEBUT (chapitre 1) reprend
  // dans le MÊME run, sans annuler ni remplacer l'édition (3.5-b).
  const actifAuPoint = await runActif(deps.prisma, edition.bookId);
  if (actifAuPoint !== null) {
    const snapshot = await loadRun(deps.prisma, actifAuPoint.id);
    const porte = portesFranchissables(snapshot.plan, snapshot.states)[0];
    // Hors porte finale, un run complet actif (réécriture en cours, second clic) n'est ni annulé
    // ni remplacé par un `update-chapter` (PR 47, point 3).
    const surPorteFinale = porte === "CHECKPOINT-FINAL";
    const surPorteReprise = porte === "CHECKPOINT-1" || porte === "CHECKPOINT-DEBUT";
    if (!surPorteFinale && !surPorteReprise) {
      return {
        status: "failed",
        message:
          `Un run est déjà en cours sur ce livre (${actifAuPoint.kind}) : ce refus n'a rien ` +
          `annulé ni relancé. Attends qu'il s'arrête à un point de contrôle, puis renvoie-le.`,
        details: { runId: actifAuPoint.id },
      };
    }
    const duRun = await deps.prisma.pipelineRun.findUniqueOrThrow({
      where: { id: actifAuPoint.id },
      select: { editionId: true },
    });
    if (surPorteReprise && duRun.editionId !== edition.id) {
      // Le run attend à CHECKPOINT-1 ou CHECKPOINT-DEBUT, mais ce refus vise une AUTRE édition
      // du livre : continuer annulerait ce run et lancerait un `update-chapter` payant (PR 47,
      // second passage, point 1). Rien n'est changé.
      return {
        status: "failed",
        message:
          "Ce refus vise une autre édition du livre que celle dont le run attend ta décision : " +
          "rien n'a été annulé ni relancé. Réponds depuis l'édition en cours.",
        details: { runId: actifAuPoint.id },
      };
    }
    if (surPorteReprise) {
      return refuserAuPoint(deps, payload, edition, actifAuPoint, snapshot.plan, porte);
    }
  }
  // Au livre fini, un refus nomme les chapitres à reprendre : sans choix, tout le livre serait
  // réécrit — et payé — sur une simple impression (3.5-b).
  if (payload.targets === undefined) {
    return {
      status: "failed",
      message:
        "Choisis les chapitres à reprendre : sans choix, tout le livre serait réécrit et payé.",
    };
  }
  // Les cibles sont des identifiants de `Chapter` (le Studio les coche depuis la liste des
  // pièces). Sans cible, docs/14 §2 dit que la consigne porte sur l'ensemble — ce qui, pour
  // un run partiel, veut dire tous les CHAPITRES : les pièces liminaires sont réécrites par
  // la chaîne, pas par une racine à elles.
  const chapitres = await deps.prisma.chapter.findMany({
    where: {
      bookId: edition.bookId,
      language: "fr",
      kind: "chapitre",
      ...(payload.targets === undefined ? {} : { id: { in: payload.targets } }),
    },
    select: { id: true, position: true },
    orderBy: { position: "asc" },
  });
  if (chapitres.length === 0) {
    return {
      status: "failed",
      message:
        payload.targets === undefined
          ? `Le livre ${edition.bookId} n'a aucun chapitre à reprendre : il n'y a rien à réécrire.`
          : "Aucune des pièces visées n'est un chapitre de ce livre : la réécriture n'aurait pas de cible.",
    };
  }
  if (payload.targets !== undefined && chapitres.length !== payload.targets.length) {
    // Une cible qui n'appartient pas au livre est un identifiant forgé ou périmé : réécrire
    // « ce qu'on a reconnu » ferait payer du quota sur un périmètre que personne n'a demandé.
    return {
      status: "failed",
      message:
        `${payload.targets.length} pièce(s) visée(s), ${chapitres.length} reconnue(s) comme chapitre de ce livre : ` +
        `le périmètre de la réécriture n'est pas celui qui a été demandé.`,
    };
  }

  // Tout ce qui peut refuser est contrôlé AVANT d'annuler le run actif : un refus de note ne
  // doit jamais laisser un livre sans run, ni une édition basculée, ni rien d'écrit.
  const positions = chapitres.map((chapitre) => indexDuChapitre(chapitre.position));
  const controle = await controlerRemarques(
    deps,
    edition.bookId,
    payload.note,
    positions,
    deps.commandId ?? randomUUID(),
  );
  if ("refus" in controle) return controle.refus;
  const { remarques } = controle;

  const actif = await runActif(deps.prisma, edition.bookId);
  if (actif !== null) {
    // Le run refusé s'arrête : son produit n'est pas accepté, et il tient le verrou « un seul
    // run actif par livre ». Rien de ce qu'il a produit n'est effacé.
    await markRun(
      deps.prisma,
      actif.id,
      "cancelled",
      `Point de contrôle refusé : ${payload.note ?? "sans note"}`,
    );
  }

  const traduction = await reserveDeTraductionDesynchronisee(
    deps.prisma,
    edition.bookId,
    "update-chapter",
  );

  const lance = await launchUpdateRun(deps.prisma, {
    bookId: edition.bookId,
    kind: "update-chapter",
    scope: {
      chapterPositions: positions,
      ...(payload.note === undefined ? {} : { reason: payload.note }),
      ...(remarques.length === 0 ? {} : { remarques }),
    },
  });
  // L'édition REFUSÉE bascule ici, tout de suite, et c'est la seule autre bascule immédiate
  // du produit : un refus est une décision HUMAINE sur cette édition-là, pas un pari sur un
  // run qui reste à faire. Rien n'est effacé — elle garde ses fichiers et son rapport
  // qualité (docs/15 §2). L'ordre compte : la reprise est lancée d'abord, pour que son
  // numéro se déduise de l'édition refusée plutôt que de l'avant-dernière.
  await deps.prisma.edition.update({
    where: { id: edition.id },
    data: { status: "superseded" },
  });
  await deps.relancer?.(lance.runId);

  return {
    status: "partial",
    message:
      `Point de contrôle refusé : ${positions.length} chapitre(s) repris dans l'édition ` +
      `${lance.versionLabel}. L'édition ${edition.versionLabel} est conservée en « superseded » (docs/15 §2).`,
    reserves: [...(traduction === undefined ? [] : [traduction.reserve])],
    details: {
      runId: lance.runId,
      chapitres: positions.length,
      edition: lance.versionLabel,
      ...(actif === null ? {} : { runAnnule: actif.id }),
      ...(traduction === undefined ? {} : { chainerTranslateSync: traduction.langues }),
    },
  };
}

/** Les étapes du sommaire : A1 (les trois candidats), A2, A3, A4, A5, E1 et I1 (le sommaire retenu vient de A1 et A2). */
function etapesDuSommaire(plan: RunPlan, avecPromesse: boolean): string[] {
  const cles = new Set(plan.steps.map((etape) => etape.key));
  return [
    ...(avecPromesse ? ["S5"] : []),
    ...plan.steps.map((e) => e.key).filter((cle) => cle.startsWith("A1:candidat:")),
    "A2",
    "A3",
    "A4",
    "A5",
    "E1",
    // Le directeur artistique lit le sommaire (A5) : un sommaire refait périme son travail
    // (PR 47, point 4).
    "I1",
  ].filter((cle) => cles.has(cle));
}

/** Toute la chaîne du chapitre 1 (écriture, résumé, tribunal, gabarits du moule…). */
function etapesDuChapitreUn(plan: RunPlan): string[] {
  return plan.steps.filter((etape) => etape.chapterIndex === 1).map((etape) => etape.key);
}

/**
 * Refus à un point de contrôle qui n'est PAS le dernier : CHECKPOINT-1 (le sommaire ou la
 * promesse) et CHECKPOINT-DEBUT (le chapitre 1). Dans le MÊME run et UNE transaction : la
 * remarque est ajoutée au périmètre du run, les étapes concernées sont remises en attente
 * (`rejouerEtapes`), le run repart. L'édition n'est pas remplacée, aucun run n'est annulé.
 * La recherche (R1 à R6) n'est jamais refaite : c'est dit dans le message.
 */
async function refuserAuPoint(
  deps: CommandDeps,
  payload: CommandPayload,
  edition: { id: string; bookId: string; versionLabel: string },
  actif: { id: string; status: RunStatus },
  plan: RunPlan,
  porte: "CHECKPOINT-1" | "CHECKPOINT-DEBUT",
): Promise<CommandOutcome> {
  const note = payload.note?.trim() ?? "";
  if (note === "") {
    return {
      status: "failed",
      message:
        "Dis ce que tu veux changer : sans remarque, la reprise redonnerait la même chose " +
        "et ferait payer pour rien.",
    };
  }
  if (note.length > LIMITE_REMARQUE) return REFUS_NOTE_TROP_LONGUE;
  const inspiration = await refusInspirationDuLivre(deps, edition.bookId, note);
  if (inspiration !== undefined) return inspiration;

  const cible: Remarque["cible"] =
    porte === "CHECKPOINT-DEBUT" ? "chapitre" : (payload.partie ?? "sommaire");
  const cles =
    porte === "CHECKPOINT-DEBUT"
      ? etapesDuChapitreUn(plan)
      : etapesDuSommaire(plan, cible === "promesse");
  const remarque: Remarque = {
    id: `${deps.commandId ?? randomUUID()}:${cible}`,
    cible,
    ...(cible === "chapitre" ? { chapitre: 1 } : {}),
    texte: note,
    le: new Date().toISOString(),
  };

  const runs = await deps.prisma.pipelineRun.findMany({
    where: { bookId: edition.bookId },
    select: { kind: true, createdAt: true, scope: true },
    orderBy: { createdAt: "asc" },
  });
  const gardees = collecterRemarques(runs, (m) => deps.log.warn({ bookId: edition.bookId }, m));
  if (gardees.some((r) => r.id === remarque.id)) {
    return {
      status: "done",
      message: "Ce refus a déjà été pris en compte : rien n'est rejoué une seconde fois.",
      details: { runId: actif.id },
    };
  }
  // Même garde que pour un chapitre : refuser AVANT d'écrire si une étape recevrait un bloc hors borne.
  const toutes = [...gardees, remarque];
  const pire = Math.max(
    ...cles.map((cle) => blocRemarques(remarquesPour(cle, toutes), "passe").length),
  );
  if (pire > LIMITE_BLOC_REMARQUES) {
    return {
      status: "failed",
      message:
        `Avec les remarques déjà gardées, celles-ci dépasseraient ${LIMITE_BLOC_REMARQUES} ` +
        `caractères pour une même étape : raccourcis ta note, puis renvoie-la.`,
    };
  }

  const issue = await deps.prisma.$transaction(async (tx) => {
    const remises = await rejouerEtapes(tx, actif.id, cles);
    if (!remises.ok) return { tag: "encours" as const, enCours: remises.enCours };
    if (porte === "CHECKPOINT-DEBUT") await ecarterChapitreUn(tx, actif.id);
    const run = await tx.pipelineRun.findUniqueOrThrow({
      where: { id: actif.id },
      select: { scope: true, status: true },
    });
    const scope = runScopeSchema.parse(run.scope ?? {});
    const existantes = scope.remarques ?? [];
    if (existantes.length >= LIMITE_REMARQUES_PAR_RUN) return { tag: "plein" as const };
    await tx.pipelineRun.update({
      where: { id: actif.id },
      data: { scope: { ...scope, remarques: [...existantes, remarque] } as never },
    });
    if (run.status === "paused_user" || run.status === "paused_quota") {
      transitionRun(run.status, "running", actif.id);
      await tx.pipelineRun.update({
        where: { id: actif.id },
        data: { status: "running", pausedReason: null },
      });
    }
    return { tag: "ok" as const, remises: remises.remises };
  });

  if (issue.tag === "encours") {
    return {
      status: "failed",
      message:
        `Une étape est en cours (${issue.enCours.join(", ")}) : rien n'a été changé. ` +
        `Attends sa fin, puis renvoie ton refus.`,
    };
  }
  if (issue.tag === "plein") {
    return {
      status: "failed",
      message: `Ce run porte déjà ${LIMITE_REMARQUES_PAR_RUN} remarques : retire-en une avant d'en ajouter.`,
    };
  }
  await deps.relancer?.(actif.id);

  const quoi =
    porte === "CHECKPOINT-DEBUT"
      ? "Le chapitre 1 est réécrit avec ta remarque."
      : cible === "promesse"
        ? "La promesse est refaite, puis le sommaire."
        : "Le sommaire est refait avec ta remarque.";
  return {
    status: "done",
    message:
      `${quoi} La recherche (R1 à R6) n'est pas refaite. L'édition ${edition.versionLabel} ` +
      `n'est pas remplacée : le travail reprend dans le même run.`,
    details: { runId: actif.id, remises: issue.remises.length, cible },
  };
}

/**
 * `remove-remark` — l'auteur retire une remarque (3.5-b). Elle sort du périmètre du run qui la
 * porte : les demandes SUIVANTES ne la contiennent plus. Rien n'est rejoué, rien n'est payé ;
 * ce qui a déjà été écrit avec elle reste écrit (une nouvelle reprise le changerait).
 *
 * Refusée : pendant qu'une étape tourne (la demande en cours ne doit pas changer en route),
 * et pour une remarque dérivée d'un ancien motif (`reason:…`), qui n'est portée par aucune
 * entrée de `remarques` que l'on puisse enlever.
 */
const removeRemark: CommandHandler = async (deps, payload) => {
  const bookId = exiger(payload, "bookId");
  if (estEchec(bookId)) return bookId;
  const remarqueId = exiger(payload, "remarqueId");
  if (estEchec(remarqueId)) return remarqueId;

  if (remarqueId.startsWith("reason:")) {
    return {
      status: "failed",
      message:
        "Cette remarque vient d'une ancienne reprise : elle ne peut pas être retirée. " +
        "Une nouvelle remarque la remplace.",
    };
  }
  const runs = await deps.prisma.pipelineRun.findMany({
    where: { bookId },
    select: { id: true, scope: true },
  });
  const porteuse = runs.find((run) => {
    const lu = runScopeSchema.safeParse(run.scope);
    return lu.success && (lu.data.remarques ?? []).some((r) => r.id === remarqueId);
  });
  if (porteuse === undefined) {
    return {
      status: "failed",
      message: "Cette remarque n'existe pas (ou plus) dans ce livre : rien n'a été retiré.",
    };
  }
  // PR 47, point 8 : le contrôle « étape en cours » est fait DANS la transaction, sous le même
  // verrou de run que le refus (`rejouerEtapes`) : une étape prise entre-temps est vue.
  const issue = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM "PipelineRun"
       WHERE "bookId" = ${bookId}
         AND (id = ${porteuse.id} OR "status"::text = ANY(${[...ACTIVE_RUN_STATUSES]}::text[]))
       ORDER BY id FOR UPDATE`;
    const enCours = await tx.stepState.count({
      where: { status: "running", run: { bookId } },
    });
    if (enCours > 0) return "encours" as const;
    const run = await tx.pipelineRun.findUniqueOrThrow({
      where: { id: porteuse.id },
      select: { scope: true },
    });
    const scope = runScopeSchema.parse(run.scope ?? {});
    const restantes = (scope.remarques ?? []).filter((r) => r.id !== remarqueId);
    const { remarques: _retirees, ...autres } = scope;
    await tx.pipelineRun.update({
      where: { id: porteuse.id },
      data: {
        scope: (restantes.length === 0 ? autres : { ...autres, remarques: restantes }) as never,
      },
    });
    return "ok" as const;
  });
  if (issue === "encours") {
    return {
      status: "failed",
      message:
        "Une étape est en cours : sa demande est déjà partie avec cette remarque. " +
        "Attends sa fin, puis retire-la.",
    };
  }
  return {
    status: "done",
    message:
      "Remarque retirée : les prochaines demandes ne la contiennent plus. Ce qui a déjà été " +
      "écrit avec elle n'est pas réécrit ; demande une reprise pour le changer.",
    details: { runId: porteuse.id },
  };
};

/**
 * `arbitrate-verdict` — « l'UI montre le désaccord et vous tranchez (`humanOverride`).
 * AUCUN abaissement automatique de seuil, jamais » (docs/08 §2.3).
 *
 * REFUSER ne fait rien, et c'est le comportement voulu : le juge garde raison, le run reste
 * gelé tant qu'un humain n'a pas tranché POUR le texte. Forcer un déblocage « par défaut »
 * viderait le Tribunal de son sens.
 */
const arbitrateVerdict: CommandHandler = async (deps, payload) => {
  const verdictId = exiger(payload, "verdictId");
  if (estEchec(verdictId)) return verdictId;

  const verdict = await deps.prisma.verdict.findUnique({
    where: { id: verdictId },
    select: { id: true, runId: true, targetId: true, judgeKey: true, passed: true },
  });
  if (verdict === null) {
    return { status: "failed", message: `Verdict introuvable : ${verdictId}.` };
  }
  if (payload.decision === undefined) {
    return {
      status: "failed",
      message:
        "La commande « arbitrate-verdict » ne porte aucune décision (accept/reject/rewrite).",
    };
  }

  if (payload.decision !== "accept") {
    return {
      status: "done",
      message:
        `Arbitrage enregistré : le juge ${verdict.judgeKey} garde raison. Le run reste bloqué ` +
        `tant que le texte n'a pas été repris (docs/08 §2.3 — aucun abaissement de seuil).`,
      details: { verdictId: verdict.id, runId: verdict.runId, judge: verdict.judgeKey },
    };
  }

  let overridden: number;
  try {
    ({ overridden } = await arbitrateVerdicts(deps.prisma, {
      runId: verdict.runId,
      targetId: verdict.targetId,
      judgeKeys: [verdict.judgeKey],
      verdictId: verdict.id,
      accept: true,
    }));
  } catch (error) {
    // Un accord visant un verdict qui n'est plus décisif : refus clair, rien n'est posé.
    if (isBookForgeError(error) && error.code === "ILLEGAL_TRANSITION") {
      return { status: "failed", message: error.message };
    }
    throw error;
  }

  const run = await deps.prisma.pipelineRun.findUniqueOrThrow({
    where: { id: verdict.runId },
    select: { status: true },
  });
  if (run.status === "paused_user") {
    await markRun(deps.prisma, verdict.runId, "running");
    await deps.relancer?.(verdict.runId);
  }

  return {
    status: "done",
    message:
      `Arbitrage humain posé sur ${overridden} verdict(s) du juge ${verdict.judgeKey} : le run repart ` +
      `et relira les verdicts arbitrés sans repayer les boucles (docs/08 §2.3).`,
    details: { verdictId: verdict.id, runId: verdict.runId, overrides: overridden },
  };
};

/**
 * `rebuild-exports` — la re-fabrication de docs/15 §1 : « fabrication seule (couverture
 * changée, thème, correction typo manuelle) — 2 minutes, zéro LLM ».
 *
 * C'est un `kind` de run à part entière, pas un raccourci : `buildUpdateRunPlan` retire
 * toutes les étapes qui appellent le modèle, ce qui rend la promesse « zéro LLM »
 * vérifiable plutôt que promise.
 */
const rebuildExports: CommandHandler = async (deps, payload) => {
  const bookId = await livreVise(deps.prisma, payload);
  if (estEchec(bookId)) return bookId;

  const refus = await refuserSiRunActif(deps.prisma, bookId);
  if (refus !== undefined) return refus;

  const lance = await launchUpdateRun(deps.prisma, {
    bookId,
    kind: "refabricate",
    ...(payload.note === undefined ? {} : { scope: { reason: payload.note } }),
  });
  await deps.relancer?.(lance.runId);

  const llm = lance.plan.steps.filter((step) => step.queue === "llm");
  if (llm.length > 0) {
    // Garde-fou : une re-fabrication qui appellerait le modèle contredirait la promesse
    // chiffrée de docs/15 §1, et le quota serait dépensé là où l'utilisateur attend deux
    // minutes de rendu. Le dire plutôt que le taire.
    return {
      status: "partial",
      message: `Re-fabrication lancée sur l'édition ${lance.versionLabel} (${lance.plan.steps.length} étapes).`,
      reserves: [
        `le plan contient ${llm.length} étape(s) sur la file « llm » alors que docs/15 §1 promet « zéro LLM »`,
      ],
      details: { runId: lance.runId, edition: lance.versionLabel },
    };
  }
  return {
    status: "done",
    message:
      `Re-fabrication lancée sur l'édition ${lance.versionLabel} : ${lance.plan.steps.length} étapes, ` +
      `aucun appel au modèle (docs/15 §1).`,
    details: { runId: lance.runId, edition: lance.versionLabel, etapes: lance.plan.steps.length },
  };
};

/**
 * La réserve que porte TOUTE recomposition de couverture sans regard humain ni multimodal.
 *
 * `J11-COUVERTURE` est sur la file `llm` : la coupe « zéro LLM » du `refabricate` l'écarte,
 * et c'est le bon arbitrage (docs/15 §1 chiffre la promesse en minutes). Mais une couverture
 * qui part en fabrication sans avoir été regardée est précisément ce que docs/11 §4.5 veut
 * éviter, et le taire ferait croire au contrôle complet. Les sept invariants mécaniques de
 * docs/11 §4.4, eux, sont bien passés — ils sont bloquants et ne coûtent rien.
 */
const RESERVE_COUVERTURE_NON_REJUGEE =
  "la couverture est recomposée et repasse les sept invariants mécaniques bloquants " +
  "(zone code-barres, marges de sécurité, texte de dos, accroche, budget de mots, contraste, " +
  "non-duplication — docs/11 §4.4), mais le regard multimodal J11 du full-wrap déplié " +
  "(docs/11 §4.5) N'A PAS lieu : il appelle le modèle, et docs/15 §1 promet une " +
  "re-fabrication « 2 minutes, zéro LLM ». Regardez la vignette avant de publier.";

/**
 * `import-cover-background` — « import manuel drag & drop » d'un fond de couverture
 * (docs/11 §3).
 *
 * **Le partage des rôles.** Le Studio a déjà fait sa moitié : écrire le fichier, créer
 * l'`Asset`, poser `CoverDesign.chosenBgAssetId`. Il ne reste à la commande qu'à déclencher
 * ce qu'aucune écriture en base ne fait toute seule — RECOMPOSER la couverture avec ce fond,
 * puis refabriquer les fichiers qui la portent.
 *
 * **Pourquoi `refabricate` et non un `kind` nouveau, et c'est l'arbitrage de ce
 * gestionnaire.** docs/15 §1 énumère sept types de mise à jour et nomme le cas mot pour
 * mot : « `refabricate` — fabrication seule (COUVERTURE CHANGÉE, thème, correction typo
 * manuelle) — 2 minutes, zéro LLM » ; docs/11 §3 le confirme depuis l'autre bout (« la
 * re-fabrication ebook après changement de couverture est un run partiel de 2 minutes »).
 * Le cas d'usage a donc déjà son `kind` : ce qui manquait n'était pas un huitième type,
 * c'était l'étape `COUVERTURE` dans le plan de celui-là (voir `plan-partiel.ts`). Ajouter un
 * `kind` aurait demandé une valeur de plus dans `RUN_KINDS` — donc dans une colonne `String`
 * sans contrainte (DT-43), dans le menu du Studio et dans les sept branches de
 * `etapesCibles` — pour décrire exactement le run que le document décrit déjà.
 *
 * La conséquence est que `rebuild-exports` recompose désormais lui aussi : c'est voulu, et
 * c'est la moitié de la correction. Une re-fabrication qui réécrivait l'EPUB avec la
 * couverture d'avant tenait sa promesse de durée et pas sa promesse de contenu.
 */
const importCoverBackground: CommandHandler = async (deps, payload) => {
  const bookId = await livreVise(deps.prisma, payload);
  if (estEchec(bookId)) return bookId;

  /**
   * Le fond retenu se lit sur `CoverDesign`, pas sur la charge utile.
   *
   * `assetId` est un RECOUPEMENT, pas la source : c'est le Studio qui a posé
   * `chosenBgAssetId`, et lancer une recomposition sur un dessin de couverture qui n'a
   * retenu aucun fond produirait un run de deux minutes qui recompose la couverture
   * PRÉCÉDENTE — le geste de l'utilisateur perdu, et un « c'est fait » pour le dire.
   */
  const design = await deps.prisma.coverDesign.findFirst({
    where: { edition: { bookId } },
    orderBy: { createdAt: "desc" },
    select: { id: true, chosenBgAssetId: true, editionId: true },
  });
  if (design === null) {
    return {
      status: "failed",
      message:
        `Ce livre n'a aucun dessin de couverture (${bookId}) : il n'y a rien à recomposer. ` +
        `L'import de fond suppose une couverture déjà composée par le pipeline (docs/11 §3).`,
    };
  }
  if (design.chosenBgAssetId === null) {
    return {
      status: "failed",
      message:
        "Aucun fond n'est retenu sur la couverture de ce livre (`CoverDesign.chosenBgAssetId` " +
        "est vide) : la recomposition repartirait du fond précédent et l'import serait perdu " +
        "sans un message. Enregistrez le fond importé avant de demander la recomposition.",
      details: { coverDesignId: design.id },
    };
  }
  if (payload.assetId !== undefined && payload.assetId !== design.chosenBgAssetId) {
    // Deux vérités qui divergent : l'écran a posé la commande pour une image, la base en
    // retient une autre. Recomposer avec « celle de la base » donnerait un livre dont la
    // couverture n'est pas celle qu'on a vue à l'écran.
    return {
      status: "failed",
      message:
        `Le fond nommé par la commande (${payload.assetId}) n'est pas celui que la couverture ` +
        `retient (${design.chosenBgAssetId}) : l'import n'est pas allé à son terme, et ` +
        `recomposer maintenant poserait un fond que personne n'a vu à l'écran.`,
      details: { coverDesignId: design.id, chosenBgAssetId: design.chosenBgAssetId },
    };
  }

  const fond = await deps.prisma.asset.findUnique({
    where: { id: design.chosenBgAssetId },
    select: { id: true, bookId: true, filePath: true },
  });
  if (fond === null || fond.bookId !== bookId) {
    return {
      status: "failed",
      message:
        `Le fond retenu (${design.chosenBgAssetId}) n'est pas un asset de ce livre : la ` +
        `couverture pointe vers une image qui n'existe pas ou qui appartient à un autre livre.`,
    };
  }

  const refus = await refuserSiRunActif(deps.prisma, bookId);
  if (refus !== undefined) return refus;

  const lance = await launchUpdateRun(deps.prisma, {
    bookId,
    kind: "refabricate",
    scope: { reason: payload.note ?? "Fond de couverture importé (docs/11 §3)." },
  });
  const echecEnfilage = await enfilerLeRunLance(deps, lance.runId);
  if (echecEnfilage !== undefined) return echecEnfilage;

  // Le garde-fou de `rebuild-exports`, pour la même raison : un plan qui appellerait le
  // modèle contredirait la promesse chiffrée, et le quota partirait là où l'utilisateur
  // attend deux minutes de rendu.
  const llm = lance.plan.steps.filter((step) => step.queue === "llm");
  const recompose = lance.plan.steps.some(
    (step) => step.key === "COUVERTURE" || /^COUVERTURE:[a-z]{2}$/.test(step.key),
  );
  const reserves = [
    RESERVE_COUVERTURE_NON_REJUGEE,
    ...(llm.length === 0
      ? []
      : [
          `le plan contient ${llm.length} étape(s) « llm » alors que docs/15 §1 promet « zéro LLM »`,
        ]),
    ...(recompose
      ? []
      : [
          "ce plan ne porte AUCUNE étape COUVERTURE : les exports repartiraient sur la " +
            "couverture précédente et le fond importé n'entrerait pas dans le livre",
        ]),
  ];
  return {
    status: "partial",
    message:
      `Fond de couverture importé : recomposition et re-fabrication lancées sur l'édition ` +
      `${lance.versionLabel} (${lance.plan.steps.length} étapes, aucun appel au modèle — ` +
      `docs/11 §3, docs/15 §1).`,
    reserves,
    details: {
      runId: lance.runId,
      edition: lance.versionLabel,
      etapes: lance.plan.steps.length,
      coverDesignId: design.id,
      assetId: fond.id,
    },
  };
};

/**
 * Les DOUZE commandes de `COMMAND_NAMES`, et exactement elles.
 *
 * Le type `Record<CommandName, …>` est ce qui rend la couverture obligatoire : ajouter un
 * nom au contrat partagé sans écrire son gestionnaire ne compile pas. Un `switch` avec
 * `default` aurait laissé passer la commande silencieusement — la panne exacte que ce
 * fichier existe pour supprimer.
 */
export const HANDLERS: Readonly<Record<CommandName, CommandHandler>> = Object.freeze({
  "start-run": startRun,
  "pause-run": pauseRun,
  "resume-run": resumeRun,
  "cancel-run": cancelRun,
  "retry-step": retryStep,
  "regenerate-chapter": regenerateChapter,
  "approve-checkpoint": approveCheckpoint,
  "arbitrate-verdict": arbitrateVerdict,
  "rebuild-exports": rebuildExports,
  "import-cover-background": importCoverBackground,
  "remove-remark": removeRemark,
  "set-cap": setCap,
});
