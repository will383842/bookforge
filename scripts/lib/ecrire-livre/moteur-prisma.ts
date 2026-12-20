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
import { driveRun } from "../../../apps/worker/src/drive";
import { executerCommande, type CommandDeps } from "../../../apps/worker/src/commands";
import type { ExecutorDeps } from "../../../apps/worker/src/execute";
import { recoverRun } from "../../../apps/worker/src/run";
import type { Moteur } from "./ecrire-livre";

const MESSAGE_PAS_ENCORE = "Cette action n'est pas encore disponible.";

export function creerMoteurPrisma(
  prisma: PrismaClient,
  executeur: ExecutorDeps,
  options: { maintenant?: () => Date; onProgress?: (cle: string, statut: string) => void } = {},
): Moteur {
  const log = createLogger({ name: "ecrire-livre", level: "info" });
  const deps: CommandDeps = { prisma, log };

  async function dernierRun(livre: string): Promise<string | null> {
    const run = await prisma.pipelineRun.findFirst({
      where: { bookId: livre },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return run?.id ?? null;
  }

  return {
    async appliquer(commande: Commande) {
      if (!("livre" in commande)) {
        return { deja: false, message: MESSAGE_PAS_ENCORE, runId: null, refusee: true };
      }
      const runId = await dernierRun(commande.livre);
      // Une ligne par commande : l'identifiant de la commande EST la clé primaire. Un doublon
      // (même identifiant) viole la clé : il est ignoré, jamais rejoué.
      const nom =
        commande.type === "arreter"
          ? "cancel-run"
          : commande.type === "reprendre"
            ? "resume-run"
            : null;
      const payload = { command: nom ?? "resume-run", bookId: commande.livre };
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
        if ((erreur as { code?: string }).code === "P2002") {
          return { deja: true, message: "Cette demande a déjà été traitée.", runId };
        }
        throw erreur;
      }
      if (nom === null) {
        await prisma.commandQueue.update({
          where: { id: commande.id },
          data: { status: "failed" },
        });
        return { deja: false, message: MESSAGE_PAS_ENCORE, runId, refusee: true };
      }
      const sortie = await executerCommande(
        { ...deps, commandId: commande.id },
        { id: commande.id, command: payload.command, payload },
      );
      await prisma.commandQueue.update({
        where: { id: commande.id },
        data: { status: sortie.status === "failed" ? "failed" : "done" },
      });
      if (sortie.status === "failed") {
        return { deja: false, message: sortie.message, runId, refusee: true };
      }
      return { deja: false, message: sortie.message, runId };
    },

    async recuperer(runId) {
      // Bail 0 : un seul passage existe par livre, donc toute étape `running` est orpheline.
      await recoverRun(prisma, runId, { leaseMs: 0 });
    },

    async piloter(runId, o) {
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
      await prisma.pipelineRun.updateMany({
        where: { id: runId, status: "paused_quota" },
        data: { pausedReason: raison },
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
