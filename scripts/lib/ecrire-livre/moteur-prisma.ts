/**
 * Le `Moteur` réel : base PostgreSQL et boucle `driveRun` (tâche 3.1, D-184).
 *
 * Pas de BullMQ ici : `executerCommande` est appelé directement, sans `relancer`, et `driveRun`
 * ne lit pas la file. Commandes branchées : « lancer », « accord », « refaire_chapitre »,
 * « changer_plafond », « arrêter » et « reprendre » (3.3-b b1, D-203). Toutes passent par
 * `versCommandeMoteur`, avec l'état RECALCULÉ depuis la base ; les autres répondent « pas encore
 * disponible » au lieu de dépenser.
 */
import type { Commande } from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import { createLogger } from "@bookforge/shared";
import { journalFiltre } from "./journal";
import { runSeeds } from "@bookforge/db";
import { MESSAGE_BIOGRAPHIE_MANQUE } from "../livre-github/commun";
import { briefDepuisLancer } from "../livre-github/lancer";
import { etatPourDecision, positionDuChapitre } from "../livre-github/etat-base";
import { versCommandeMoteur } from "../livre-github/moteur";
import { RefusCreation, creerLivre, entreeDepuisLancement } from "../livre-github/creer-livre";
import { driveRun } from "../../../apps/worker/src/drive";
import { executerCommande, type CommandDeps } from "../../../apps/worker/src/commands";
import type { ExecutorDeps } from "../../../apps/worker/src/execute";
import { recoverRun } from "../../../apps/worker/src/run";
import type { Moteur } from "./ecrire-livre";

const MESSAGE_PAS_ENCORE = "Cette action n'est pas encore disponible.";
const MESSAGE_LIVRE_EXISTE = "Ce livre existe déjà.";
const MESSAGE_LIVRE_INTROUVABLE = "Ce livre est introuvable.";
const MESSAGE_PAS_D_EDITION = "Aucune écriture n'a encore été lancée pour ce livre.";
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

  async function dernierRunComplet(
    livre: string,
  ): Promise<{ id: string; editionId: string | null } | null> {
    return prisma.pipelineRun.findFirst({
      where: { bookId: livre },
      orderBy: { createdAt: "desc" },
      select: { id: true, editionId: true },
    });
  }

  async function dernierRun(livre: string): Promise<string | null> {
    return (await dernierRunComplet(livre))?.id ?? null;
  }

  /**
   * Une commande branchée (hors `lancer`) : l'état est recalculé depuis la base, `versCommandeMoteur`
   * décide (état permis, empreinte non périmée, plafonds), puis l'ordre devient le payload du worker.
   */
  async function ordreDuMoteur(
    commande: Commande,
    dernier: { id: string; editionId: string | null } | null,
  ): Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false; message: string }> {
    if (!("livre" in commande)) return { ok: false, message: MESSAGE_PAS_ENCORE };
    const existe = await prisma.book.findUnique({
      where: { id: commande.livre },
      select: { id: true },
    });
    if (existe === null) return { ok: false, message: MESSAGE_LIVRE_INTROUVABLE };
    const etat = await etatPourDecision(prisma, commande.livre, { enPassage: true });
    const r = versCommandeMoteur(commande, { etat });
    if (!r.ok) return { ok: false, message: r.message };
    const c = r.commande;
    const run = dernier === null ? {} : { runId: dernier.id };
    switch (c.commande) {
      case "pause-run":
      case "resume-run":
        return { ok: true, payload: { command: c.commande, bookId: c.livre, ...run } };
      case "changer-plafond":
        return {
          ok: true,
          payload: {
            command: "set-cap",
            bookId: c.livre,
            ...run,
            ...(c.langue !== null && c.langue !== "fr"
              ? { langue: c.langue, capUsd: c.plafondUsd }
              : { totalUsd: c.plafondUsd }),
          },
        };
      case "approve-checkpoint": {
        if (dernier?.editionId == null) return { ok: false, message: MESSAGE_PAS_D_EDITION };
        const partie =
          c.accord === "sommaire" && (c.partie === "promesse" || c.partie === "sommaire")
            ? { partie: c.partie }
            : {};
        return {
          ok: true,
          payload: {
            command: "approve-checkpoint",
            bookId: c.livre,
            editionId: dernier.editionId,
            decision: c.decision === "continuer" ? "accept" : "reject",
            ...(c.remarque === null ? {} : { note: c.remarque }),
            ...partie,
          },
        };
      }
      case "regenerate-chapter":
        return {
          ok: true,
          payload: {
            command: "regenerate-chapter",
            bookId: c.livre,
            chapterPosition: positionDuChapitre(c.numeroChapitre),
            note: c.remarque,
          },
        };
    }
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
      const dernier = await dernierRunComplet(commande.livre);
      const runId = dernier?.id ?? null;

      // L'ordre pour le worker, décidé AVANT la ligne de file : `lancer` a son chemin ; toute autre
      // commande branchée traverse `versCommandeMoteur` avec l'état RECALCULÉ depuis la base (jamais
      // la branche de lecture). Un refus est gardé dans la ligne, pour être rejoué à l'identique.
      let payload: Record<string, unknown>;
      let refusInitial: string | null = null;
      if (commande.type === "lancer") {
        payload = { command: "start-run", bookId: commande.livre, runKind: "full" };
      } else {
        const ordre = await ordreDuMoteur(commande, dernier);
        if (ordre.ok) payload = ordre.payload;
        else {
          payload = { command: commande.type, bookId: commande.livre };
          refusInitial = ordre.message;
        }
      }
      let neuve = true;
      try {
        await prisma.commandQueue.create({
          data: {
            id: commande.id,
            command: String(payload.command),
            payload: payload as never,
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
        // Rejeu : l'ordre ENREGISTRÉ fait foi. L'état a pu bouger depuis (la porte est peut-être
        // déjà franchie) : une seconde lecture ne doit pas refuser ce qui a déjà été accepté.
        payload = ligne.payload as Record<string, unknown>;
        refusInitial = null;
      }

      // « Arrêter » : `paused_quota → paused_user` n'existe pas dans la machine à états ; l'arrêt
      // demandé par l'auteur passe pourtant devant une attente de quota (sinon le battement la
      // réveillerait). Un livre déjà arrêté ou terminé : rien à faire, et ce n'est pas un refus.
      if (commande.type === "arreter" && runId !== null) {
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

      if (refusInitial !== null) {
        await refuserCommande(commande.id, payload, refusInitial);
        return { deja: false, message: refusInitial, runId, refusee: true };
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
      const sortie = await executerCommande(
        { ...deps, commandId: commande.id },
        { id: commande.id, command: String(payload.command), payload: payloadExecute },
      );
      if (sortie.status === "failed") await refuserCommande(commande.id, payload, sortie.message);
      else
        await prisma.commandQueue.update({ where: { id: commande.id }, data: { status: "done" } });
      // Un livre qui vient d'être lancé n'avait aucun run ; « refaire un chapitre » ou un refus de
      // sommaire en ouvre un nouveau : c'est le DERNIER run qu'il faut piloter, relu après l'ordre.
      const runFinal = await dernierRun(commande.livre);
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
