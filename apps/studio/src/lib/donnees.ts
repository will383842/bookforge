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
import {
  commandPayloadSchema,
  runPlanSchema,
  runProgress,
  type CommandName,
  type CommandPayload,
} from "@bookforge/shared";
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
 * Les commandes que l'UI peut poser (docs/02 §3, docs/06 §4).
 *
 * La liste et la forme de la charge utile viennent de `@bookforge/shared`, PAS d'ici. Le
 * Studio a longtemps porté son propre vocabulaire (`run.start`, `checkpoint.validate`…) :
 * aucun de ces noms n'existait dans `COMMAND_NAMES`, et `commandPayloadSchema` étant
 * `.strict()`, chaque ligne posée était une ligne que le worker aurait refusée. Une
 * commande inconnue n'est pas une commande : c'est une ligne que personne ne vient
 * prendre, et un bouton qui ne fait rien sans le dire.
 */
export { COMMAND_NAMES as COMMANDES } from "@bookforge/shared";
export type Commande = CommandName;

/**
 * Pose une commande en base. Le Studio s'arrête LÀ : il ne lance rien, n'attend rien.
 * C'est ce qui rend l'exigence UX 3 vraie — fermer l'app pendant une génération est sans
 * conséquence, parce que l'app n'exécutait rien.
 *
 * La charge utile est validée contre le schéma PARTAGÉ avant l'écriture : ce qui entre en
 * base est exactement ce que le worker relira, ou rien.
 */
export async function poserCommande(input: CommandPayload): Promise<string> {
  const commande = commandPayloadSchema.parse(input);
  const db = prisma();
  // `CommandQueue` ne porte que (command, payload, status) — le nom de la commande vit
  // DANS la charge utile aussi, parce que c'est le schéma partagé qui l'y met.
  const ligne = await db.commandQueue.create({
    data: {
      command: commande.command,
      payload: commande as never,
      status: "pending",
    },
    select: { id: true },
  });
  return ligne.id;
}

/* ========================================================= reprise au retour */

export interface RepriseEnCours {
  runId: string;
  bookId: string;
  titre: string;
  statut: string;
  progression: number;
  /** L'heure de reprise annoncée, quand la pause est une pause quota. */
  reprise: Date | null;
}

/**
 * Les générations qui tournent ou attendent leur fenêtre de quota (exigence UX 3 :
 * « fermer l'app pendant une génération est SANS CONSÉQUENCE — bannière de reprise au
 * retour »).
 *
 * C'est la contrepartie visible de docs/02 §2 : le worker travaille sans le Studio. Sans
 * cette bannière, l'utilisateur qui rouvre l'application n'a aucune preuve que sa
 * génération a survécu à la fermeture — et l'exigence resterait vraie techniquement mais
 * invérifiable pour lui.
 */
export async function reprisesEnCours(): Promise<RepriseEnCours[]> {
  const db = prisma();
  const runs = await db.pipelineRun.findMany({
    where: { status: { in: ["running", "paused_quota", "paused_user"] } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      pausedReason: true,
      plan: true,
      book: { select: { id: true, title: true } },
      steps: { select: { stepKey: true, status: true } },
    },
  });
  return runs.map((run) => ({
    runId: run.id,
    bookId: run.book.id,
    titre: run.book.title,
    statut: run.status,
    progression: progressionDuRun(run.plan, run.steps),
    reprise: heureDeReprise(run.pausedReason),
  }));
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

/* ============================================================ atelier du livre */

export interface EnteteLivre {
  id: string;
  title: string;
  subtitle: string | null;
  auteur: string;
  moule: string;
  statut: string;
  /** Le run en cours, s'il y en a un — le bouton « suivre la génération ». */
  runEnCours: string | null;
}

/** L'en-tête de l'atelier : ce que la coque affiche pour les neuf onglets. */
export async function enteteLivre(bookId: string): Promise<EnteteLivre | null> {
  const db = prisma();
  const livre = await db.book.findFirst({
    where: { id: bookId, deletedAt: null },
    select: {
      id: true,
      title: true,
      subtitle: true,
      status: true,
      persona: { select: { penName: true } },
      mold: { select: { name: true } },
      runs: {
        where: { status: { in: ["running", "paused_quota", "paused_user"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (livre === null) return null;
  return {
    id: livre.id,
    title: livre.title,
    subtitle: livre.subtitle,
    auteur: livre.persona.penName,
    moule: livre.mold.name,
    statut: livre.status,
    runEnCours: livre.runs[0]?.id ?? null,
  };
}

/** Les pièces d'une langue, dans l'ordre du livre — l'onglet Manuscrit et son miroir EN. */
export async function chargerPieces(bookId: string, language: string) {
  const db = prisma();
  return db.chapter.findMany({
    where: { bookId, language },
    orderBy: { position: "asc" },
    include: {
      currentVersion: true,
      versions: { orderBy: { createdAt: "desc" }, take: 5 },
    },
  });
}

/** Les visuels du livre (onglet Visuels). */
export async function chargerVisuels(bookId: string) {
  const db = prisma();
  return db.asset.findMany({ where: { bookId }, orderBy: [{ type: "asc" }, { figKey: "asc" }] });
}

/** Les faits, critiques d'abord (onglet Faits — N.1 : la validation humaine). */
export async function chargerFaits(bookId: string) {
  const db = prisma();
  return db.fact.findMany({
    where: { bookId },
    orderBy: [{ critical: "desc" }, { createdAt: "asc" }],
  });
}

/** Le jeu de prompts GELÉ du dernier run (onglet Prompts, docs/07 §4). */
export async function chargerPromptSet(bookId: string) {
  const db = prisma();
  const run = await db.pipelineRun.findFirst({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    select: { id: true, snapshot: true },
  });
  return run?.snapshot ?? null;
}

/** Les éditions et leurs exports (onglets Exports et Éditions). */
export async function chargerEditions(bookId: string) {
  const db = prisma();
  return db.edition.findMany({
    where: { bookId },
    orderBy: [{ language: "asc" }, { createdAt: "desc" }],
    include: { exports: { orderBy: { type: "asc" } }, covers: true },
  });
}

/** Une charge d'un juge — le reproche AVEC sa citation localisée (N.12). */
export interface ChargeLue {
  quote: string | null;
  problem: string | null;
  fix: string | null;
}

export interface CibleJugee {
  targetId: string;
  targetType: string;
  /** Le nom lisible de la cible : « Chapitre 3 — … » plutôt qu'un cuid. */
  libelle: string;
  /** La pièce visée, quand la cible est une version de chapitre — sinon `null`. */
  piece: { id: string; position: number; kind: string } | null;
  language: string;
  /** La dernière boucle jugée : c'est elle qui décide, pas la moyenne des boucles. */
  boucle: number;
  score: number;
  passed: boolean;
  verdicts: {
    id: string;
    judgeKey: string;
    score: number;
    passed: boolean;
    loop: number;
    humanOverride: boolean;
    charges: ChargeLue[];
  }[];
}

/**
 * Le rapport qualité d'un livre (onglet Qualité, exigence UX 5 : « chaque note est
 * cliquable vers le reproche cité »).
 *
 * Deux partis pris qui évitent un vert menteur :
 *
 * 1. On lit les verdicts du DERNIER run, et pour chaque cible on ne retient que la
 *    DERNIÈRE boucle. Un chapitre recalé en boucle 1 puis accepté en boucle 3 est accepté ;
 *    afficher la moyenne des trois donnerait une note que personne n'a jamais prononcée.
 * 2. Les charges sont lues défensivement : un juge qui n'a rien cité produit une liste
 *    vide, pas une charge fantôme.
 */
export async function chargerQualite(bookId: string): Promise<CibleJugee[]> {
  const db = prisma();
  const run = await db.pipelineRun.findFirst({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (run === undefined || run === null) return [];

  const [verdicts, chapitres] = await Promise.all([
    db.verdict.findMany({
      where: { runId: run.id },
      orderBy: [{ targetId: "asc" }, { loop: "asc" }, { judgeKey: "asc" }],
    }),
    db.chapter.findMany({
      where: { bookId },
      select: {
        id: true,
        title: true,
        position: true,
        kind: true,
        language: true,
        versions: { select: { id: true } },
      },
    }),
  ]);

  // Un verdict vise une VERSION de chapitre, pas le chapitre : sans cette table, l'écran
  // afficherait des identifiants opaques là où l'utilisateur cherche « Chapitre 3 ».
  const pieceDeVersion = new Map<
    string,
    { libelle: string; id: string; position: number; kind: string }
  >();
  for (const chapitre of chapitres) {
    for (const version of chapitre.versions) {
      pieceDeVersion.set(version.id, {
        libelle: `${chapitre.title} (${chapitre.kind}, ${chapitre.language})`,
        id: chapitre.id,
        position: chapitre.position,
        kind: chapitre.kind,
      });
    }
  }

  const parCible = new Map<string, CibleJugee>();
  for (const verdict of verdicts) {
    const cle = `${verdict.targetType}:${verdict.targetId}`;
    let cible = parCible.get(cle);
    if (cible === undefined) {
      const piece = pieceDeVersion.get(verdict.targetId);
      cible = {
        targetId: verdict.targetId,
        targetType: verdict.targetType,
        libelle: piece?.libelle ?? verdict.targetId,
        piece:
          piece === undefined ? null : { id: piece.id, position: piece.position, kind: piece.kind },
        language: verdict.language,
        boucle: verdict.loop,
        score: 0,
        passed: false,
        verdicts: [],
      };
      parCible.set(cle, cible);
    }
    cible.boucle = Math.max(cible.boucle, verdict.loop);
    cible.verdicts.push({
      id: verdict.id,
      judgeKey: verdict.judgeKey,
      score: verdict.score,
      passed: verdict.passed,
      loop: verdict.loop,
      humanOverride: verdict.humanOverride,
      charges: lireCharges(verdict.charges),
    });
  }

  for (const cible of parCible.values()) {
    const derniers = cible.verdicts.filter((verdict) => verdict.loop === cible.boucle);
    cible.verdicts = derniers;
    cible.score =
      derniers.length === 0
        ? 0
        : derniers.reduce((total, verdict) => total + verdict.score, 0) / derniers.length;
    cible.passed = derniers.every((verdict) => verdict.passed);
  }

  return [...parCible.values()].sort((a, b) => a.libelle.localeCompare(b.libelle, "fr"));
}

const chargeSchema = z
  .object({
    quote: z.string().nullish(),
    problem: z.string().nullish(),
    fix: z.string().nullish(),
  })
  .passthrough();

function lireCharges(brut: unknown): ChargeLue[] {
  if (!Array.isArray(brut)) return [];
  return brut.flatMap((element) => {
    const parse = chargeSchema.safeParse(element);
    if (!parse.success) return [];
    return [
      {
        quote: parse.data.quote ?? null,
        problem: parse.data.problem ?? null,
        fix: parse.data.fix ?? null,
      },
    ];
  });
}

/**
 * L'édition qui attend une décision humaine (écran Point de contrôle, docs/14 §3).
 * `awaiting_review` d'abord : c'est l'édition sur laquelle porte la décision. À défaut,
 * la plus récente — pour que l'écran puisse montrer ce qui a DÉJÀ été décidé.
 */
export async function chargerPointDeControle(bookId: string) {
  const db = prisma();
  const enAttente = await db.edition.findFirst({
    where: { bookId, status: "awaiting_review" },
    orderBy: { createdAt: "desc" },
    include: { exports: { orderBy: { type: "asc" } }, covers: true },
  });
  if (enAttente !== null) return enAttente;
  return db.edition.findFirst({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    include: { exports: { orderBy: { type: "asc" } }, covers: true },
  });
}
