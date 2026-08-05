import "server-only";

/**
 * LA COUCHE DE DONNÉES DU STUDIO — partagée par tous les écrans (docs/17 §4 bis : « les
 * écrans partagent la couche, pas leurs composants »).
 *
 * Deux règles la gouvernent, et elles viennent de docs/02 §2-3 :
 *
 * 1. **La vérité vit en base.** Le worker écrit l'état, l'UI le lit. Aucun état partagé
 *    en mémoire, aucun cache maison : une lecture ici est une lecture Postgres.
 * 2. **Le Studio n'exécute rien.** Pas d'appel LLM, pas d'écriture d'artefact. Une
 *    commande de l'UI est une LIGNE dans `CommandQueue` que le worker viendra prendre —
 *    l'UI n'attend jamais une réponse longue.
 *
 * `server-only` en tête : ce module touche la base, et une importation accidentelle
 * depuis un composant client doit échouer À LA COMPILATION, pas exposer une connexion.
 */

import { getPrisma, type PrismaClient } from "@bookforge/db";
import { runPlanSchema, runProgress } from "@bookforge/shared";
import { z } from "zod";

export function prisma(): PrismaClient {
  return getPrisma();
}

/* ============================================================== bibliothèque */

/** Statut affiché sur une carte de la bibliothèque (docs/14 §2, « statut vivant »). */
export type StatutLivre =
  | { kind: "brouillon" }
  | { kind: "generation"; progression: number; etape: string }
  | { kind: "pause-quota"; reprise: Date | null }
  | { kind: "pause-utilisateur" }
  | { kind: "a-valider" }
  | { kind: "pret" }
  | { kind: "publie" }
  | { kind: "echec"; message: string };

export interface CarteLivre {
  id: string;
  title: string;
  subtitle: string | null;
  auteur: string;
  moule: string;
  couverture: string | null;
  motsEcrits: number;
  motsObjectif: number;
  statut: StatutLivre;
  majLe: Date;
}

/**
 * Les livres de la bibliothèque, avec leur statut VIVANT. Une seule requête par famille
 * d'information : la grille d'accueil ne doit pas coûter N+1 lectures.
 */
export async function listerLivres(): Promise<CarteLivre[]> {
  const db = prisma();
  const livres = await db.book.findMany({
    where: { deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      subtitle: true,
      targetWords: true,
      status: true,
      updatedAt: true,
      persona: { select: { penName: true } },
      mold: { select: { name: true } },
      runs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          pausedReason: true,
          plan: true,
          steps: { select: { stepKey: true, status: true } },
        },
      },
      chapters: {
        where: { language: "fr" },
        select: { currentVersion: { select: { wordCount: true } } },
      },
      editions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          status: true,
          covers: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { finalAsset: { select: { filePath: true } } },
          },
        },
      },
    },
  });

  return livres.map((livre) => {
    const run = livre.runs[0];
    const edition = livre.editions[0];
    const motsEcrits = livre.chapters.reduce(
      (total, chapitre) => total + (chapitre.currentVersion?.wordCount ?? 0),
      0,
    );
    return {
      id: livre.id,
      title: livre.title,
      subtitle: livre.subtitle,
      auteur: livre.persona.penName,
      moule: livre.mold.name,
      couverture: edition?.covers[0]?.finalAsset?.filePath ?? null,
      motsEcrits,
      motsObjectif: livre.targetWords,
      statut: statutDuLivre({
        statutLivre: livre.status,
        run:
          run === undefined ? null : { ...run, progression: progressionDuRun(run.plan, run.steps) },
        statutEdition: edition?.status ?? null,
      }),
      majLe: livre.updatedAt,
    };
  });
}

/** La règle d'affichage du statut — une seule fois, pour que la grille ne mente jamais. */
export function statutDuLivre(input: {
  statutLivre: string;
  run: {
    status: string;
    pausedReason: string | null;
    progression: number;
    steps: { stepKey: string; status: string }[];
  } | null;
  statutEdition: string | null;
}): StatutLivre {
  const { run } = input;
  if (run !== null) {
    if (run.status === "running") {
      return {
        kind: "generation",
        progression: run.progression,
        etape: run.steps.find((etape) => etape.status === "running")?.stepKey ?? "démarrage",
      };
    }
    // L'heure de reprise vit dans `pausedReason` (docs/05 §3) : la base ne porte pas de
    // colonne dédiée, et inventer une heure serait pire que n'en afficher aucune.
    if (run.status === "paused_quota") {
      return { kind: "pause-quota", reprise: heureDeReprise(run.pausedReason) };
    }
    if (run.status === "paused_user") return { kind: "pause-utilisateur" };
    if (run.status === "failed") {
      return { kind: "echec", message: run.pausedReason ?? "cause inconnue" };
    }
  }
  if (input.statutLivre === "published") return { kind: "publie" };
  if (input.statutEdition === "ready" || input.statutLivre === "ready") return { kind: "pret" };
  if (input.statutEdition === "awaiting_review") return { kind: "a-valider" };
  return { kind: "brouillon" };
}

/**
 * Progression PONDÉRÉE d'un run — `runProgress` du DAG partagé (docs/06 §6), jamais un
 * ratio d'étapes maison : « pas de 99 % qui dure une heure ». Un plan illisible rend 0
 * plutôt qu'un chiffre inventé.
 */
export function progressionDuRun(
  plan: unknown,
  steps: readonly { stepKey: string; status: string }[],
): number {
  const parse = runPlanSchema.safeParse(plan);
  if (!parse.success) return 0;
  return runProgress(
    parse.data.steps,
    steps.map((etape) => ({ key: etape.stepKey, status: etape.status as never })),
  );
}

/** L'heure de reprise annoncée par la pause quota, quand le motif en porte une. */
export function heureDeReprise(pausedReason: string | null): Date | null {
  if (pausedReason === null) return null;
  const trouve = /\d{4}-\d{2}-\d{2}T[\d:.]+Z?/.exec(pausedReason);
  if (trouve === null) return null;
  const date = new Date(trouve[0]);
  return Number.isNaN(date.getTime()) ? null : date;
}

/* ================================================================== un livre */

/** Le livre et tout ce que l'atelier affiche — une seule lecture, tous les onglets. */
export async function chargerLivre(bookId: string) {
  const db = prisma();
  return db.book.findFirst({
    where: { id: bookId, deletedAt: null },
    include: {
      persona: true,
      mold: true,
      narration: true,
      chapters: {
        orderBy: [{ language: "asc" }, { position: "asc" }],
        include: { currentVersion: true },
      },
      glossary: { orderBy: { term: "asc" } },
      facts: { orderBy: { createdAt: "asc" } },
      assets: { orderBy: { figKey: "asc" } },
      artifacts: { include: { tests: true } },
      editions: {
        orderBy: { createdAt: "desc" },
        include: { exports: true, covers: true },
      },
      runs: {
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, kind: true, status: true, createdAt: true },
      },
    },
  });
}

/** L'état d'un run pour le tableau de bord : le plan archivé + l'état de chaque étape. */
export async function chargerRun(runId: string) {
  const db = prisma();
  return db.pipelineRun.findUnique({
    where: { id: runId },
    include: {
      book: { select: { id: true, title: true } },
      steps: { orderBy: { stepKey: "asc" } },
    },
  });
}

/** Les verdicts d'un livre, groupés par cible — le rapport qualité cliquable (UX 5). */
export async function chargerVerdicts(runId: string) {
  const db = prisma();
  return db.verdict.findMany({
    where: { runId },
    orderBy: [{ targetId: "asc" }, { loop: "asc" }, { judgeKey: "asc" }],
  });
}

/** Le journal (docs/14 §2, « AppEvents filtrables »). */
export async function chargerJournal(filtre: { level?: string; limite?: number } = {}) {
  const db = prisma();
  return db.appEvent.findMany({
    where: filtre.level === undefined ? {} : { level: filtre.level },
    orderBy: { createdAt: "desc" },
    take: filtre.limite ?? 200,
  });
}

/* ================================================================ commandes */

/**
 * Les commandes que l'UI peut poser (docs/02 §3, docs/06 §4). La liste est FERMÉE :
 * une commande inconnue serait une ligne que personne ne viendra jamais prendre.
 */
export const COMMANDES = [
  "run.start",
  "run.pause",
  "run.resume",
  "run.cancel",
  "step.retry",
  "checkpoint.validate",
  "checkpoint.reject",
  "chapter.regenerate",
] as const;
export type Commande = (typeof COMMANDES)[number];

const commandeSchema = z
  .object({
    type: z.enum(COMMANDES),
    bookId: z.string().min(1),
    runId: z.string().min(1).optional(),
    payload: z.record(z.unknown()).default({}),
  })
  .strict();

/**
 * Pose une commande en base. Le Studio s'arrête LÀ : il ne lance rien, n'attend rien.
 * C'est ce qui rend l'exigence UX 3 vraie — fermer l'app pendant une génération est sans
 * conséquence, parce que l'app n'exécutait rien.
 */
export async function poserCommande(input: z.input<typeof commandeSchema>): Promise<string> {
  const commande = commandeSchema.parse(input);
  const db = prisma();
  // `CommandQueue` ne porte que (command, payload, status) — le livre et le run visés
  // vivent dans la charge utile, comme le worker les y lira.
  const ligne = await db.commandQueue.create({
    data: {
      command: commande.type,
      payload: {
        bookId: commande.bookId,
        ...(commande.runId === undefined ? {} : { runId: commande.runId }),
        ...commande.payload,
      } as never,
      status: "pending",
    },
    select: { id: true },
  });
  return ligne.id;
}

/* ============================================================ barre système */

export interface EtatSysteme {
  base: boolean;
  dernierRun: { id: string; status: string } | null;
  livres: number;
  derniereSauvegarde: Date | null;
}

/**
 * L'état de la barre système (docs/14 §2 : « vert = invisible, problème = bandeau clair
 * avec le bouton qui répare »). Les sondes coûteuses (docker, disque) appartiennent à
 * `bookforge doctor` : l'UI affiche ce qu'elle peut lire sans bloquer le rendu.
 */
export async function chargerEtatSysteme(): Promise<EtatSysteme> {
  const db = prisma();
  try {
    const [livres, dernierRun] = await Promise.all([
      db.book.count({ where: { deletedAt: null } }),
      db.pipelineRun.findFirst({
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      }),
    ]);
    return { base: true, livres, dernierRun, derniereSauvegarde: null };
  } catch {
    // Base injoignable : c'est LE cas que l'exigence UX 4 vise — l'écran doit le dire en
    // français et proposer le geste, pas afficher une trace de pile.
    return { base: false, livres: 0, dernierRun: null, derniereSauvegarde: null };
  }
}
