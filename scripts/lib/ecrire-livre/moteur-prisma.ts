/**
 * Le `Moteur` réel : base PostgreSQL et boucle `driveRun` (tâche 3.1, D-184).
 *
 * Pas de BullMQ ici : `executerCommande` est appelé directement, sans `relancer`, et `driveRun`
 * ne lit pas la file. Les commandes de la console branchées à ce jour : « arrêter » et
 * « reprendre » (les autres, dont « lancer », sont branchées par 3.3-b : elles répondent
 * « pas encore disponible » au lieu de dépenser).
 */
import type { Commande } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import { createLogger } from "@bookforge/shared";
import { journalFiltre } from "./journal";
import { runSeeds } from "@bookforge/db";
import { MESSAGE_BIOGRAPHIE_MANQUE, centimesVersUsd } from "../livre-github/commun";
import { briefDepuisLancer } from "../livre-github/lancer";
import { RefusCreation, creerLivre, entreeDepuisLancement } from "../livre-github/creer-livre";
import { driveRun } from "../../../apps/worker/src/drive";
import { executerCommande, type CommandDeps } from "../../../apps/worker/src/commands";
import type { ExecutorDeps } from "../../../apps/worker/src/execute";
import { recoverRun } from "../../../apps/worker/src/run";
import type { Moteur } from "./ecrire-livre";

const MESSAGE_PAS_ENCORE = "Cette action n'est pas encore disponible.";
const MESSAGE_LIVRE_EXISTE = "Ce livre existe déjà.";
const MESSAGE_REFUS_PERDU = "Cette demande a été refusée.";

/** Le message du refus gardé dans la ligne de file (sinon un message fixe : jamais du texte libre). */
function refusEnregistre(payload: unknown): string {
  const refus = (payload as { refus?: unknown } | null)?.refus;
  return typeof refus === "string" && refus.length > 0 ? refus : MESSAGE_REFUS_PERDU;
}

export function creerMoteurPrisma(
  prisma: PrismaClient,
  /** Nul pour « arrêter » : cette tâche n'écrit rien et n'a ni passerelle ni clé. */
  executeur: ExecutorDeps | null,
  options: { maintenant?: () => Date; onProgress?: (cle: string, statut: string) => void } = {},
): Moteur {
  const log = journalFiltre(createLogger({ name: "ecrire-livre", level: "info" }));
  const deps: CommandDeps = { prisma, log };

  async function dernierRun(livre: string): Promise<string | null> {
    const run = await prisma.pipelineRun.findFirst({
      where: { bookId: livre },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return run?.id ?? null;
  }

  /** La demande est refusée : `failed`, avec le message du refus pour le rejouer à l'identique. */
  async function refuserCommande(
    id: string,
    payload: Record<string, unknown>,
    message: string,
  ): Promise<void> {
    await prisma.commandQueue.update({
      where: { id },
      data: { status: "failed", payload: { ...payload, refus: message } as never },
    });
  }

  /**
   * `lancer` : tout ce qui précède l'ordre `start-run` (D-203 §3). Refuse sans biographie, lit la
   * demande, pose les graines sur une base SANS livre (jamais sinon), puis crée le livre dans UNE
   * transaction. Rejeu : le livre présent n'est pas recréé ; son run, s'il existe, est repris.
   */
  async function preparerLancement(
    commande: Extract<Commande, { type: "lancer" }>,
    neuve: boolean,
  ): Promise<{ refus: string } | { runExistant: string | null; maxCostUsd: string }> {
    if (commande.biographie === undefined) return { refus: MESSAGE_BIOGRAPHIE_MANQUE };
    const lue = briefDepuisLancer(commande, { biographie: commande.biographie });
    if (!lue.ok) return { refus: lue.erreurs.join(" ") };
    const existe = await prisma.book.findUnique({
      where: { id: commande.livre },
      select: { id: true },
    });
    if (existe !== null) {
      if (neuve) return { refus: MESSAGE_LIVRE_EXISTE };
      return { runExistant: await dernierRun(commande.livre), maxCostUsd: lue.options.plafondUsd };
    }
    // Base neuve (première écriture sur une machine vide) : le référentiel d'abord. Jamais sur une
    // base qui contient déjà un livre : les graines remettraient à zéro ce qui a été réglé à la main.
    if ((await prisma.book.count()) === 0) {
      await runSeeds(prisma, { onWarning: () => {} });
    }
    try {
      await prisma.$transaction((tx) =>
        creerLivre(tx, {
          bookId: commande.livre,
          ...entreeDepuisLancement(lue.options),
          brief: lue.brief,
          auteur: commande.auteur,
        }),
      );
    } catch (erreur) {
      if (erreur instanceof RefusCreation) return { refus: erreur.message };
      throw erreur;
    }
    return { runExistant: null, maxCostUsd: lue.options.plafondUsd };
  }

  return {
    async appliquer(commande: Commande) {
      if (!("livre" in commande)) {
        return { deja: false, message: MESSAGE_PAS_ENCORE, runId: null, refusee: true };
      }
      const runId = await dernierRun(commande.livre);
      // Une ligne par commande : l'identifiant de la commande EST la clé primaire. Un doublon
      // (même identifiant) viole la clé : il est ignoré, jamais rejoué.
      // « Arrêter » est une PAUSE, pas une fin : `pause-run` (le run finit en `paused_user`, et
      // « reprendre » le continue, sans repayer). Le `runId` du DERNIER run du livre est transmis
      // dans les deux cas : un run `failed` n'est plus « actif » et ne se retrouverait pas par le livre.
      // « Changer le plafond » : `set-cap`, sous le verrou du livre (D-203 §4). Sans langue, le
      // montant est le nouveau TOTAL ; avec une langue, celui de cette langue seulement.
      const nom =
        commande.type === "arreter"
          ? "pause-run"
          : commande.type === "reprendre"
            ? "resume-run"
            : commande.type === "changer_plafond"
              ? "set-cap"
              : commande.type === "lancer"
                ? "start-run"
                : null;
      const montantUsd =
        commande.type === "changer_plafond" ? centimesVersUsd(commande.plafondCentimes) : null;
      const parLangue =
        commande.type === "changer_plafond" &&
        commande.langue !== undefined &&
        commande.langue !== "fr";
      const payload = {
        command: nom ?? "resume-run",
        bookId: commande.livre,
        ...(commande.type === "lancer" ? { runKind: "full" as const } : {}),
        ...(runId === null ? {} : { runId }),
        ...(montantUsd === null
          ? {}
          : parLangue && commande.type === "changer_plafond"
            ? { langue: commande.langue, capUsd: montantUsd }
            : { totalUsd: montantUsd }),
      };
      let neuve = true;
      try {
        await prisma.commandQueue.create({
          data: {
            id: commande.id,
            command: payload.command,
            payload,
            status: "processing",
            startedAt: new Date(),
          },
        });
      } catch (erreur) {
        if ((erreur as { code?: string }).code !== "P2002") throw erreur;
        neuve = false;
        // Les passages d'un même livre sont EN SÉRIE : une ligne restée `processing` est celle
        // d'un passage mort en route. Elle est rejouée ; `done` et `failed` sont définitifs.
        const ligne = await prisma.commandQueue.findUnique({
          where: { id: commande.id },
          select: { status: true, payload: true },
        });
        if (ligne?.status === "failed") {
          // Une demande REFUSÉE reste refusée : le même message, la même issue (le job échoue
          // encore). La base est conservée d'un passage à l'autre, la ligne est donc retrouvée.
          return { deja: false, message: refusEnregistre(ligne.payload), runId, refusee: true };
        }
        if (ligne?.status !== "processing") {
          return { deja: true, message: "Cette demande a déjà été traitée.", runId };
        }
      }
      if (nom === null) {
        await refuserCommande(commande.id, payload, MESSAGE_PAS_ENCORE);
        return { deja: false, message: MESSAGE_PAS_ENCORE, runId, refusee: true };
      }
      let payloadExecute: Record<string, unknown> = payload;
      if (commande.type === "lancer") {
        const prepare = await preparerLancement(commande, neuve);
        if ("refus" in prepare) {
          await refuserCommande(commande.id, payload, prepare.refus);
          return { deja: false, message: prepare.refus, runId: null, refusee: true };
        }
        if (prepare.runExistant !== null) {
          // Rejeu : le livre et son run existent déjà, rien n'est recréé ; le pilotage reprend.
          await prisma.commandQueue.update({
            where: { id: commande.id },
            data: { status: "done" },
          });
          return {
            deja: false,
            message: "Le livre est déjà lancé : l'écriture reprend.",
            runId: prepare.runExistant,
          };
        }
        payloadExecute = { ...payload, maxCostUsd: prepare.maxCostUsd };
      }
      if (commande.type === "arreter" && runId !== null) {
        // `paused_quota → paused_user` n'existe pas dans la machine à états : l'arrêt demandé par
        // l'auteur passe pourtant devant une attente de quota (sinon le battement la réveillerait).
        const posee = await prisma.pipelineRun.updateMany({
          where: { id: runId, status: "paused_quota" },
          data: { status: "paused_user", pausedReason: "Arrêt demandé par l'auteur." },
        });
        if (posee.count > 0) {
          await prisma.commandQueue.update({
            where: { id: commande.id },
            data: { status: "done" },
          });
          return { deja: false, message: "Run mis en pause à ta demande.", runId };
        }
      }
      if (commande.type === "arreter" && runId !== null) {
        // Un livre déjà arrêté ou terminé : « arrêter » n'a rien à faire, et ce n'est pas un refus.
        const run = await prisma.pipelineRun.findUnique({
          where: { id: runId },
          select: { status: true },
        });
        if (
          run !== null &&
          ["paused_user", "completed", "cancelled", "failed"].includes(run.status)
        ) {
          await prisma.commandQueue.update({
            where: { id: commande.id },
            data: { status: "done" },
          });
          return { deja: false, message: "Ce livre est déjà arrêté ou terminé.", runId };
        }
      }
      const sortie = await executerCommande(
        { ...deps, commandId: commande.id },
        { id: commande.id, command: payload.command, payload: payloadExecute },
      );
      if (sortie.status === "failed") await refuserCommande(commande.id, payload, sortie.message);
      else
        await prisma.commandQueue.update({ where: { id: commande.id }, data: { status: "done" } });
      // Un livre qui vient d'être lancé n'avait aucun run au début de l'appel : on relit le dernier.
      const runFinal = commande.type === "lancer" ? await dernierRun(commande.livre) : runId;
      if (sortie.status === "failed") {
        return { deja: false, message: sortie.message, runId: runFinal, refusee: true };
      }
      return { deja: false, message: sortie.message, runId: runFinal };
    },

    async recuperer(runId) {
      // Bail 0 : un seul passage existe par livre, donc toute étape `running` est orpheline.
      await recoverRun(prisma, runId, { leaseMs: 0 });
    },

    async piloter(runId, o) {
      if (executeur === null) throw new Error("Ce moteur ne pilote pas.");
      const r = await driveRun(executeur, runId, {
        stopBefore: (step) => o.stopBefore(step.key),
        ...(options.maintenant === undefined ? {} : { now: options.maintenant }),
        onProgress: (e) => options.onProgress?.(e.stepKey, e.status),
      });
      return { status: r.status, interrupted: r.interrupted, failed: r.failed };
    },

    async lireRun(runId) {
      const run = await prisma.pipelineRun.findUniqueOrThrow({
        where: { id: runId },
        select: { status: true, pausedReason: true },
      });
      return { status: run.status, pausedReason: run.pausedReason };
    },

    async poserRaison(runId, raison) {
      // `paused_quota` (attentes) ou `paused_user` posé par la garde pour un arrêt d'argent
      // (`phraseArretArgent`) : dans les deux cas le CODE est écrit. Un arrêt demandé par
      // l'auteur n'est jamais réécrit.
      await prisma.pipelineRun.updateMany({
        where: {
          id: runId,
          OR: [
            { status: "paused_quota" },
            { status: "paused_user", pausedReason: { startsWith: "Arrêt d'argent" } },
          ],
        },
        data: { pausedReason: raison },
      });
    },

    async mettreEnPause(runId, raison) {
      await prisma.pipelineRun.updateMany({
        where: { id: runId, status: "running" },
        data: { status: "paused_quota", pausedReason: raison },
      });
    },

    async compterProgres(runId) {
      const [etapes, verdicts] = await Promise.all([
        prisma.stepState.count({ where: { runId, status: "done" } }),
        prisma.verdict.count({ where: { runId } }),
      ]);
      return etapes + verdicts;
    },
  };
}
