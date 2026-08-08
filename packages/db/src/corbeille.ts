/**
 * LA CORBEILLE — suppression douce, restauration, purge (docs/18 §4).
 *
 * « `Book.deletedAt` : la suppression d'un livre est douce + purge explicite séparée
 * (« vider la corbeille ») qui exige confirmation et fait une sauvegarde préalable. »
 *
 * `deletedAt` existait depuis le lot 1 — colonne, index, et filtres `where: { deletedAt:
 * null }` dans tout le Studio. Personne ne l'écrivait. Le dépôt avait donc l'APPARENCE
 * d'une suppression douce implémentée, ce qui est la forme la plus coûteuse d'absence :
 * elle ne se voit pas à la lecture du schéma. Le danger n'était pas seulement qu'il
 * manquât un bouton — c'est que la moitié irréversible, la purge, aurait fini par être
 * écrite en croyant le reste en place, donc sans la confirmation ni la sauvegarde que le
 * document exige.
 *
 * Deux gestes séparés, et la séparation EST la sécurité :
 *
 * - **Archiver** est réversible et sans effet de bord. Un livre archivé garde tout : ses
 *   chapitres, ses verdicts, ses fichiers. Il sort des listes, rien de plus.
 * - **Purger** est irréversible et touche le disque. Elle exige une confirmation explicite,
 *   sauvegarde AVANT de toucher à quoi que ce soit, et ne s'applique QU'À ce qui est déjà
 *   dans la corbeille — jamais à un livre vivant.
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { BookForgeError, assertInsideRoot, type BookForgePaths } from "@bookforge/shared";
import type { PrismaClient } from "./client";

/** Statuts de run qui interdisent d'archiver : quelqu'un écrit encore dans ce livre. */
const RUNS_ACTIFS = ["running", "paused_quota", "paused_user"] as const;

/**
 * Met un livre à la corbeille. Réversible, et sans aucun effet sur son contenu.
 *
 * La date n'est POSÉE QU'UNE FOIS : archiver deux fois ne la déplace pas. L'ancienneté dans
 * la corbeille est ce qui permettra un jour d'en proposer la purge, et la réécrire à chaque
 * clic remettrait le compteur à zéro sans que personne le voie.
 */
export async function archiverLivre(
  prisma: PrismaClient,
  bookId: string,
  maintenant: Date = new Date(),
): Promise<void> {
  const livre = await prisma.book.findUnique({
    where: { id: bookId },
    select: { id: true, deletedAt: true },
  });
  if (livre === null) {
    throw new BookForgeError("CONFIG_INVALID", `Livre introuvable : ${bookId}.`, { bookId });
  }
  if (livre.deletedAt !== null) return;

  /**
   * Un run actif interdit l'archivage. Sans ce refus, le worker continuerait d'écrire dans
   * un livre que l'UI n'affiche plus : la panne serait invisible des deux côtés — l'écran
   * n'a plus le livre, et le journal parle d'un livre qu'on ne peut plus ouvrir.
   */
  const actifs = await prisma.pipelineRun.count({
    where: { bookId, status: { in: [...RUNS_ACTIFS] } },
  });
  if (actifs > 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Ce livre a un run en cours : mettez-le en pause et arrêtez-le avant de l'archiver. ` +
        `Archiver sous les pieds du worker laisserait une fabrication qui écrit dans un ` +
        `livre que plus aucun écran n'affiche.`,
      { bookId, actifs },
    );
  }

  await prisma.book.update({ where: { id: bookId }, data: { deletedAt: maintenant } });
}

/** Sort un livre de la corbeille. */
export async function restaurerLivre(prisma: PrismaClient, bookId: string): Promise<void> {
  await prisma.book.update({ where: { id: bookId }, data: { deletedAt: null } });
}

export interface LivreEnCorbeille {
  id: string;
  title: string;
  deletedAt: Date;
}

/** Le contenu de la corbeille, du plus ancien au plus récent. */
export async function listerLaCorbeille(prisma: PrismaClient): Promise<LivreEnCorbeille[]> {
  const livres = await prisma.book.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "asc" },
    select: { id: true, title: true, deletedAt: true },
  });
  return livres.map((livre) => ({
    id: livre.id,
    title: livre.title,
    // `deletedAt` ne peut pas être nul ici — le `where` l'exclut.
    deletedAt: livre.deletedAt as Date,
  }));
}

export interface PurgeOptions {
  prisma: PrismaClient;
  paths: BookForgePaths;
  /**
   * La sauvegarde préalable. INJECTÉE : `packages/db` sait sauvegarder (`createBackup`),
   * mais l'appelant seul connaît l'URL de la base et la racine du dépôt — et un test ne
   * doit jamais lancer un `pg_dump`.
   */
  sauvegarde: () => Promise<{ id: string }>;
  /**
   * La confirmation explicite exigée par docs/18 §4. Un booléen, et non un défaut à `true` :
   * l'appelant doit l'écrire, donc y penser.
   */
  confirme: boolean;
}

export interface PurgeReport {
  /** Les livres réellement effacés. */
  livres: { id: string; title: string }[];
  /** Identifiant de la sauvegarde faite avant la purge — absent si la corbeille était vide. */
  sauvegardeId?: string;
  /** Répertoires effacés, pour que le journal dise ce qui a disparu du disque. */
  dossiers: string[];
}

/**
 * Vide la corbeille : efface définitivement les livres archivés, leurs lignes et leurs
 * fichiers.
 *
 * L'ORDRE DES TROIS GESTES EST LE CŒUR DE CETTE FONCTION.
 *
 * 1. **Refuser** sans confirmation, avant tout le reste — un refus ne doit rien faire du
 *    tout, pas même une sauvegarde inutile.
 * 2. **Sauvegarder**, et RENONCER si la sauvegarde échoue. Une purge qui efface puis tente
 *    de sauvegarder a déjà détruit ce qu'elle devait protéger.
 * 3. **Effacer** : les lignes d'abord, dans une transaction, les fichiers ensuite. Si la
 *    transaction échoue, les fichiers sont encore là et la base est intacte ; l'inverse
 *    laisserait des lignes qui désignent des fichiers disparus.
 */
export async function purgerLaCorbeille(options: PurgeOptions): Promise<PurgeReport> {
  const { prisma, paths } = options;

  if (!options.confirme) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Purge refusée : elle efface DÉFINITIVEMENT les livres de la corbeille, leurs ` +
        `chapitres, leurs verdicts et leurs fichiers. Confirmez explicitement pour ` +
        `continuer (docs/18 §4).`,
      {},
    );
  }

  const corbeille = await listerLaCorbeille(prisma);
  if (corbeille.length === 0) {
    // Rien à effacer : pas de sauvegarde, pas de bruit. Une sauvegarde complète déclenchée
    // par une purge à vide serait un dump de plusieurs minutes pour rien.
    return { livres: [], dossiers: [] };
  }

  let sauvegardeId: string;
  try {
    sauvegardeId = (await options.sauvegarde()).id;
  } catch (cause) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Purge annulée : la sauvegarde préalable a échoué, et rien n'a été effacé. ` +
        `docs/18 §4 exige une sauvegarde AVANT la purge — sans elle, une erreur de ` +
        `corbeille serait sans retour.`,
      { sauvegardeId: null },
      { cause: cause instanceof Error ? cause : undefined },
    );
  }

  const dossiers: string[] = [];
  for (const livre of corbeille) {
    await effacerLesLignes(prisma, livre.id);
    // Les chemins passent par `paths`, qui valide le segment et refuse toute évasion — un
    // `rm -rf` composé à la main sur un identifiant venu de la base est la faute qu'on ne
    // commet qu'une fois (docs/18 §4, intégrité).
    for (const dossier of [paths.bookAssets(livre.id), join(paths.exports, livre.id)]) {
      assertInsideRoot(paths.root, dossier);
      rmSync(dossier, { recursive: true, force: true });
      dossiers.push(dossier);
    }
  }

  return {
    livres: corbeille.map((livre) => ({ id: livre.id, title: livre.title })),
    sauvegardeId,
    dossiers,
  };
}

/**
 * Efface toutes les lignes d'un livre, enfants d'abord, dans UNE transaction.
 *
 * Les suppressions sont ÉCRITES une à une plutôt que confiées à des cascades SQL, et c'est
 * délibéré : pour une opération irréversible, la liste de ce qui est détruit doit se lire.
 * Une cascade fait la même chose en la rendant invisible — et le jour où une table s'ajoute
 * au schéma, une cascade oubliée ne se voit nulle part alors qu'un test de purge, lui,
 * compte les lignes restantes dans chaque table.
 */
async function effacerLesLignes(prisma: PrismaClient, bookId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const runs = await tx.pipelineRun.findMany({ where: { bookId }, select: { id: true } });
    const runIds = runs.map((run) => run.id);
    const editions = await tx.edition.findMany({ where: { bookId }, select: { id: true } });
    const editionIds = editions.map((edition) => edition.id);
    const chapitres = await tx.chapter.findMany({ where: { bookId }, select: { id: true } });
    const artefacts = await tx.bookArtifact.findMany({ where: { bookId }, select: { id: true } });

    // Petits-enfants d'abord. `StepState`, `LlmCall`, `PromptSnapshot` et `Verdict` sont en
    // cascade depuis `PipelineRun` (schema.prisma) — le reste ne l'est pas.
    await tx.artifactTest.deleteMany({ where: { artifactId: { in: artefacts.map((a) => a.id) } } });
    await tx.chapterVersion.deleteMany({
      where: { chapterId: { in: chapitres.map((c) => c.id) } },
    });
    await tx.export.deleteMany({ where: { editionId: { in: editionIds } } });
    await tx.coverDesign.deleteMany({ where: { editionId: { in: editionIds } } });
    /**
     * `CommandQueue` ne porte ni `bookId` ni `runId` en colonne : ils vivent dans le JSON
     * `payload`. On filtre donc par chemin JSON plutôt que de laisser derrière soi des
     * commandes qui désignent un livre effacé — elles échoueraient une à une au prochain
     * tour du consommateur, en journalisant des erreurs sur un identifiant introuvable.
     */
    for (const runId of runIds) {
      await tx.commandQueue.deleteMany({ where: { payload: { path: ["runId"], equals: runId } } });
    }
    await tx.commandQueue.deleteMany({ where: { payload: { path: ["bookId"], equals: bookId } } });

    // Les runs AVANT les éditions : `PipelineRun.editionId` les référence.
    await tx.pipelineRun.deleteMany({ where: { bookId } });
    await tx.edition.deleteMany({ where: { bookId } });

    await tx.chapter.deleteMany({ where: { bookId } });
    await tx.bookArtifact.deleteMany({ where: { bookId } });
    await tx.asset.deleteMany({ where: { bookId } });
    await tx.fact.deleteMany({ where: { bookId } });
    await tx.glossaryEntry.deleteMany({ where: { bookId } });
    await tx.compiledPrompt.deleteMany({ where: { bookId } });

    await tx.book.delete({ where: { id: bookId } });
  });
}
