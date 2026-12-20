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

import { existsSync, readdirSync, statfsSync } from "node:fs";
import { getPrisma, listerLaCorbeille, type PrismaClient } from "@bookforge/db";
import { alertesDuSysteme, type AlerteSysteme } from "./alertes";
import { parseBackupId } from "@bookforge/db/backup";
import { z } from "zod";
import {
  backCoverCopySchema,
  commandPayloadSchema,
  getRuntime,
  getPaths,
  PHRASE_ARBITRAGE,
  empreinteTexte,
  naturePause,
  type CommandName,
  type CommandPayload,
  type NaturePause,
} from "@bookforge/shared";
import type { QuatriemeLue } from "@/app/livre/[id]/couverture/vues";
import {
  progressionDuRun,
  statutDuLivre,
  heureDeReprise,
  enCoursDeFabrication,
  type StatutLivre,
} from "./etat";
import { synthetiserQualite, verdictActuel, type CibleJugee } from "./verdicts";

/**
 * Les décisions PURES vivent dans `etat.ts` et `verdicts.ts`, sans `server-only`, pour
 * être testables sans PostgreSQL. Elles sont réexportées ici parce que les écrans les
 * connaissent par cette porte depuis le début du lot.
 */
export { progressionDuRun, statutDuLivre, heureDeReprise, enCoursDeFabrication };
export type { StatutLivre, CibleJugee };

export function prisma(): PrismaClient {
  return getPrisma();
}

/* ============================================================== bibliothèque */

export interface CarteLivre {
  id: string;
  title: string;
  subtitle: string | null;
  auteur: string;
  moule: string;
  couverture: string | null;
  /** La couverture de chaque langue, quand elle est composée. Clé = code langue. */
  couvertureParLangue: Record<string, string>;
  motsEcrits: number;
  motsObjectif: number;
  statut: StatutLivre;
  majLe: Date;
  /**
   * Les langues dont ce livre porte une édition, ordonnées (la source d'abord).
   *
   * La bibliothèque n'en disait rien : un livre bilingue et un livre français seul
   * s'affichaient exactement pareil, et rien ne permettait de ne voir que l'un ou
   * l'autre (D-100).
   */
  langues: string[];
  /**
   * L'édition COURANTE de chaque langue — sa version, son statut et son TITRE DE VENTE
   * (D-103, complété par D-106).
   *
   * Une version française « prête à publier » et une anglaise « en fabrication » sont
   * deux états distincts que la bibliothèque montrait sous un seul badge, celui du
   * livre. Or ce sont deux PRODUITS : deux fiches Amazon, deux ASIN, deux prix — et deux
   * titres, ce qui manquait : `titre` est `null` tant que le Bureau du Buzz de la langue
   * n'a pas tourné, et la carte retombe alors sur le titre du livre.
   */
  editionParLangue: Record<
    string,
    { versionLabel: string; statut: string; titre: string | null; sousTitre: string | null }
  >;
}

/**
 * Les livres de la bibliothèque, avec leur statut VIVANT. Une seule requête par famille
 * d'information : la grille d'accueil ne doit pas coûter N+1 lectures.
 */
/**
 * Les livres à la corbeille (docs/18 §4). Séparés de `listerLivres` plutôt qu'ajoutés
 * avec un drapeau : la bibliothèque ne doit jamais mélanger un livre vivant et un livre
 * archivé dans la même grille, sous peine qu'on en publie un par erreur.
 */
export async function listerLaCorbeilleDuStudio(): Promise<
  { id: string; title: string; deletedAt: Date }[]
> {
  // DÉLÉGATION, pas de seconde requête : `listerLaCorbeille` vit dans `@bookforge/db` et y
  // est testée contre une vraie base. En réécrire une variante ici aurait donné deux
  // définitions de « ce qui est à la corbeille » — et c'est toujours celle qu'on oublie de
  // corriger qui finit devant l'utilisateur.
  return listerLaCorbeille(prisma());
}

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
      /**
       * PAS de `take: 1` ici, et c'est la correction d'un défaut visible : le statut vient
       * bien de l'édition la PLUS RÉCENTE, mais la couverture, elle, doit être cherchée dans
       * TOUTES les éditions. Une traduction crée une édition EN plus récente que la FR et
       * sans couverture composée — avec `take: 1`, la vignette retombait sur le dégradé de
       * repli alors que le livre a une vraie couverture. Autrement dit, traduire un livre
       * lui faisait perdre sa couverture dans la bibliothèque.
       */
      editions: {
        orderBy: { createdAt: "desc" },
        select: {
          status: true,
          language: true,
          versionLabel: true,
          // Le kit porte le titre DE VENTE de l'édition dans sa langue (T5, D-106) : la
          // carte anglaise affichait le titre français, faute de l'avoir en base.
          kdpKit: true,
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
      // La première édition (de la plus récente à la plus ancienne) qui porte réellement une
      // couverture composée — et non celle de l'édition la plus récente, qui peut ne pas en
      // avoir encore.
      couverture:
        livre.editions.find((e) => e.covers[0]?.finalAsset != null)?.covers[0]?.finalAsset
          ?.filePath ?? null,
      /**
       * La couverture PAR LANGUE (D-100) — pour que la bibliothèque montre la bonne quand
       * on filtre sur l'anglais. Elle en affichait une seule, celle de l'édition la plus
       * récemment couverte : filtrer sur « Anglais » rendait la vignette FRANÇAISE, et
       * rien ne le disait.
       */
      couvertureParLangue: Object.fromEntries(
        [...new Set(livre.editions.map((e) => e.language))].flatMap((langue) => {
          const chemin = livre.editions.find(
            (e) => e.language === langue && e.covers[0]?.finalAsset != null,
          )?.covers[0]?.finalAsset?.filePath;
          return chemin === undefined ? [] : [[langue, chemin] as const];
        }),
      ),
      motsEcrits,
      motsObjectif: livre.targetWords,
      // Dédoublonnées, source en tête : un livre porte une édition par langue ET par
      // version (1.0, 1.1, 1.2…), donc « fr » revient autant de fois qu'il y a de
      // versions françaises. Ce qui intéresse la bibliothèque est la LISTE des langues.
      langues: [...new Set(livre.editions.map((e) => e.language))].sort((a, b) =>
        a === "fr" ? -1 : b === "fr" ? 1 : a.localeCompare(b),
      ),
      // `editions` est déjà trié du plus récent au plus ancien : la PREMIÈRE de chaque
      // langue est donc son édition courante — celle dont l'état intéresse l'auteur.
      editionParLangue: Object.fromEntries(
        [...new Set(livre.editions.map((e) => e.language))].map((langue) => {
          const courante = livre.editions.find((e) => e.language === langue);
          /**
           * Le TITRE DE VENTE de cette langue, quand le kit en porte un (D-106). Un livre
           * traduit n'a pas le même titre que sa source — « AI for Selling and
           * Prospecting » n'est pas « L'IA pour vendre et prospecter » — et la carte
           * anglaise affichait le titre FRANÇAIS, faute de l'avoir en base. La lecture est
           * tolérante : un kit d'avant T5 n'a pas ce champ, la carte retombe alors sur le
           * titre du livre plutôt que de rester vide.
           */
          const kit = courante?.kdpKit as { title?: unknown; subtitle?: unknown } | null;
          const titre = typeof kit?.title === "string" && kit.title !== "" ? kit.title : null;
          const sousTitre =
            typeof kit?.subtitle === "string" && kit.subtitle !== "" ? kit.subtitle : null;
          return [
            langue,
            {
              versionLabel: courante?.versionLabel ?? "",
              statut: courante?.status ?? "",
              titre,
              sousTitre,
            },
          ] as const;
        }),
      ),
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

/* ================================================================== un livre */

/** Le livre et tout ce que l'atelier affiche — une seule lecture, tous les onglets. */
export async function chargerLivre(bookId: string) {
  const db = prisma();
  /**
   * Un livre ARCHIVÉ s'ouvre encore, et c'est délibéré. Filtrer `deletedAt: null` ici
   * rendait le bouton « Restaurer » inatteignable : la seule page qui le porte aurait
   * répondu 404 pour tous les livres qui en ont besoin. Un lien vers un livre à la
   * corbeille ne doit pas disparaître, il doit dire où est le livre et comment le
   * reprendre. La bibliothèque, elle, continue de les masquer (`listerLivres`).
   */
  return db.book.findFirst({
    where: { id: bookId },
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
    where: { runId, NOT: { targetId: { contains: ":refus:" } } },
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

export interface CompteursDuLivre {
  motsEcrits: number;
  motsObjectif: number;
  chapitres: number;
  chapitresValides: number;
  /** Boucles de réécriture engagées, toutes cibles confondues (docs/06 §2 : max 3). */
  boucles: number;
}

/**
 * Les compteurs du tableau de bord, dans les mots de docs/14 §2 : « mots écrits/objectif,
 * chapitres validés, boucles ».
 *
 * L'écran affichait des compteurs d'ÉTAPES : ils décrivent le moteur, pas le livre. Devant
 * une génération qui dure, ce qu'on veut savoir n'est pas « 31 étapes sur 47 » mais
 * « 12 400 mots sur 25 000, six chapitres validés, deux boucles ».
 */
export async function compteursDuLivre(bookId: string): Promise<CompteursDuLivre> {
  const db = prisma();
  const [livre, chapitres, boucles] = await Promise.all([
    db.book.findUnique({ where: { id: bookId }, select: { targetWords: true } }),
    db.chapter.findMany({
      where: { bookId, language: "fr" },
      select: {
        id: true,
        kind: true,
        position: true,
        currentVersionId: true,
        currentVersion: { select: { wordCount: true, content: true } },
      },
    }),
    db.verdict.aggregate({
      where: { run: { bookId }, NOT: { targetId: { contains: ":refus:" } } },
      _max: { loop: true },
    }),
  ]);

  const chapitresSeuls = chapitres.filter((piece) => piece.kind === "chapitre");
  const versionsCourantes = chapitresSeuls
    .map((piece) => piece.currentVersionId)
    .filter((identifiant): identifiant is string => identifiant !== null);

  // « Validé » = toutes les notes de sa dernière boucle passent. C'est la même règle que
  // l'onglet Qualité : deux définitions du mot « validé » sur deux écrans, et l'un des
  // deux ment forcément.
  //
  // `clarte-1` : la cible du Tribunal est `chapitre:<position - 1>` et chaque verdict porte
  // l'empreinte du texte jugé. Un verdict d'un autre texte ne valide pas le chapitre (PR 64,
  // point 8). L'ancienne chaîne garde sa lecture d'avant.
  const enClarte = await livreEnClarte(db, bookId);
  const empreintes = new Map<string, string>();
  if (enClarte) {
    for (const piece of chapitresSeuls) {
      const contenu = piece.currentVersion?.content;
      if (contenu !== undefined)
        empreintes.set(`chapitre:${piece.position - 1}`, empreinteTexte(contenu));
    }
  }
  const cibles = [...versionsCourantes, ...empreintes.keys()];
  const lus =
    cibles.length === 0
      ? []
      : await db.verdict.findMany({
          where: { targetId: { in: cibles }, targetType: "chapter_version" },
          select: { targetId: true, judgeKey: true, loop: true, passed: true, textHash: true },
        });
  const verdicts = lus.filter((verdict) =>
    verdictActuel(verdict, empreintes.get(verdict.targetId)),
  );

  const parCible = new Map<string, Map<string, { loop: number; passed: boolean }>>();
  for (const verdict of verdicts) {
    const juges = parCible.get(verdict.targetId) ?? new Map();
    const connu = juges.get(verdict.judgeKey);
    if (connu === undefined || verdict.loop > connu.loop) {
      juges.set(verdict.judgeKey, { loop: verdict.loop, passed: verdict.passed });
    }
    parCible.set(verdict.targetId, juges);
  }
  const chapitresValides = [...parCible.values()].filter(
    (juges) => juges.size > 0 && [...juges.values()].every((verdict) => verdict.passed),
  ).length;

  return {
    motsEcrits: chapitres.reduce(
      (total, piece) => total + (piece.currentVersion?.wordCount ?? 0),
      0,
    ),
    motsObjectif: livre?.targetWords ?? 0,
    chapitres: chapitresSeuls.length,
    chapitresValides,
    // Une seule boucle veut dire « premier jugement » : ce n'est pas une réécriture.
    boucles: Math.max(0, (boucles._max.loop ?? 1) - 1),
  };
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
  /**
   * CE QUE la pause attend vraiment. `paused_user` recouvre trois situations aux gestes
   * opposés (cf. `naturePause`) : la bannière disait « en pause — vous l'avez demandée »
   * sur un livre TERMINÉ arrêté au point de contrôle, c'est-à-dire sur un livre que
   * personne n'avait mis en pause et qui attendait son auteur.
   */
  nature: NaturePause;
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
    nature: naturePause(run.pausedReason),
  }));
}

/* ============================================================ barre système */

export interface EtatSysteme {
  base: boolean;
  dernierRun: { id: string; status: string } | null;
  livres: number;
  derniereSauvegarde: Date | null;
  /** Les alertes de docs/18 §3, déjà décidées — la barre n'a plus qu'à les rendre. */
  alertes: AlerteSysteme[];
}

/**
 * L'état de la barre système (docs/14 §2 : « vert = invisible, problème = bandeau clair
 * avec le bouton qui répare »). Les sondes coûteuses (docker, disque) appartiennent à
 * `bookforge doctor` : l'UI affiche ce qu'elle peut lire sans bloquer le rendu.
 */
export async function chargerEtatSysteme(): Promise<EtatSysteme> {
  try {
    // `prisma()` est DANS le `try`, et cette ligne compte : sans `DATABASE_URL`, il ne
    // rend pas un client en panne, il LÈVE. Comme la barre système est rendue par la coque
    // racine, la levée traversait tous les écrans du Studio et affichait l'erreur générique
    // de Next — sans cause en français, sans geste de réparation, sur exactement le cas que
    // l'exigence UX 4 vise et qui est le plus probable au premier lancement.
    const db = prisma();
    const [livres, dernierRun, runsEnEchec, arbitragesEnAttente] = await Promise.all([
      db.book.count({ where: { deletedAt: null } }),
      db.pipelineRun.findFirst({
        where: { book: { deletedAt: null } },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      }),
      /**
       * `book: { deletedAt: null }` — les runs des livres ARCHIVÉS ne comptent pas.
       *
       * Sans ce filtre, sept livres d'essai mis à la corbeille tenaient un bandeau
       * « 7 run(s) en échec » en permanence, avec un lien « voir les livres concernés »
       * qui ne menait à aucun d'eux : ils ne sont plus dans la bibliothèque. Un problème
       * qu'on ne peut ni voir ni résoudre n'est pas une alerte, c'est du bruit — et la
       * règle de la barre système est « vert = invisible » précisément pour que le rouge
       * garde son sens. Archiver un livre, c'est dire qu'on ne veut plus en entendre
       * parler ; son échec part avec lui.
       */
      db.pipelineRun.count({ where: { status: "failed", book: { deletedAt: null } } }),
      // « Arbitrage requis » (docs/18 §3) : le Tribunal gèle le run en `paused_user` et écrit
      // la raison. C'est elle qui distingue un arbitrage d'une pause demandée par
      // l'utilisateur — les deux gestes n'ont rien à voir. La phrase vient de `shared`,
      // celle-là même que le worker écrit.
      db.pipelineRun.count({
        where: {
          status: "paused_user",
          pausedReason: { contains: PHRASE_ARBITRAGE },
          book: { deletedAt: null },
        },
      }),
    ]);
    const sauvegarde = derniereSauvegarde();
    return {
      base: true,
      livres,
      dernierRun,
      derniereSauvegarde: sauvegarde,
      alertes: alertesDuSysteme({
        base: true,
        disqueLibreGo: disqueLibreGo(),
        derniereSauvegarde: sauvegarde,
        runsEnEchec,
        arbitragesEnAttente,
        maintenant: new Date(),
      }),
    };
  } catch {
    return {
      base: false,
      livres: 0,
      dernierRun: null,
      derniereSauvegarde: null,
      alertes: alertesDuSysteme({
        base: false,
        // Sans base, on ne sait rien du reste : le dire plutôt que de compter des runs
        // qu'on n'a pas pu lire.
        disqueLibreGo: undefined,
        derniereSauvegarde: null,
        runsEnEchec: 0,
        arbitragesEnAttente: 0,
        maintenant: new Date(),
      }).filter((alerte) => alerte.cle === "base"),
    };
  }
}

/**
 * L'espace libre de la racine de données, en gigaoctets (docs/18 §3, seuil 5 Go).
 *
 * `statfsSync` et non la version asynchrone : la barre système est rendue par la coque
 * racine, et une mesure qui prend une milliseconde n'a pas besoin d'un aller-retour
 * d'ordonnanceur. `undefined` quand la mesure échoue — un chiffre inventé déclencherait une
 * alerte au hasard, ce qui apprend à ne plus lire le bandeau.
 */
function disqueLibreGo(): number | undefined {
  try {
    const info = statfsSync(getPaths().root);
    return (Number(info.bavail) * Number(info.bsize)) / 1024 ** 3;
  } catch {
    return undefined;
  }
}

/**
 * La date de la sauvegarde la plus récente, lue sur le DISQUE (docs/18 §2). Le nom d'une
 * sauvegarde porte sa date (`backupId`) : la lire évite d'ouvrir chaque manifeste pour un
 * chiffre affiché dans une barre discrète. Aucune sauvegarde, ou dossier absent : `null`,
 * jamais une date inventée.
 */
function derniereSauvegarde(): Date | null {
  try {
    const dossier = getPaths().backups;
    if (!existsSync(dossier)) return null;
    const dates = readdirSync(dossier)
      .map((nom) => parseBackupId(nom.replace(/\.[^.]+$/, "")))
      .filter((date): date is Date => date !== undefined)
      .sort((a, b) => b.getTime() - a.getTime());
    return dates[0] ?? null;
  } catch {
    return null;
  }
}

/* ================================================================= réglages */

export interface ReglagesLus {
  fichierConfig: string;
  llm: { mode: string; concurrency: number };
  clesPosees: string[];
  dossiers: {
    racine: string;
    assets: string;
    exports: string;
    backups: string;
    logs: string;
    secrets: string;
  };
  backups: { autoDaily: boolean; keepDaily: number; keepWeekly: number; keepMonthly: number };
  limits: { maxMinutesPerBook: number; maxLoopsPerChapter: number };
  defaults: {
    moldSlug: string;
    audienceSlug: string;
    wordCount: number;
    locales: string[];
    formats: string[];
    coverMode: string;
  };
  derniereSauvegarde: Date | null;
  nombreSauvegardes: number;
}

/**
 * Ce qui est RÉELLEMENT actif sur cette machine (écran Réglages, docs/14 §2).
 *
 * Les secrets ne sont jamais lus : on liste les NOMS des fichiers présents dans
 * `~/BookForge/secrets/`, pas leur contenu. Un écran qui affiche une clé la met dans une
 * capture d'écran, dans un partage d'écran, et un jour dans un ticket.
 */
export async function chargerReglages(): Promise<ReglagesLus> {
  const { paths, config } = getRuntime({ reload: true });
  let clesPosees: string[] = [];
  let nombreSauvegardes = 0;
  try {
    clesPosees = existsSync(paths.secrets)
      ? readdirSync(paths.secrets).filter((nom) => !nom.startsWith("."))
      : [];
  } catch {
    clesPosees = [];
  }
  try {
    nombreSauvegardes = existsSync(paths.backups) ? readdirSync(paths.backups).length : 0;
  } catch {
    nombreSauvegardes = 0;
  }

  return {
    fichierConfig: paths.configFile,
    llm: { mode: config.llm.mode, concurrency: config.llm.concurrency },
    clesPosees,
    dossiers: {
      racine: paths.root,
      assets: paths.assets,
      exports: paths.exports,
      backups: paths.backups,
      logs: paths.logs,
      secrets: paths.secrets,
    },
    backups: config.backups,
    limits: config.limits,
    defaults: {
      moldSlug: config.defaults.moldSlug,
      audienceSlug: config.defaults.audienceSlug,
      wordCount: config.defaults.wordCount,
      locales: [...config.defaults.locales],
      formats: [...config.defaults.formats],
      coverMode: config.defaults.coverMode,
    },
    derniereSauvegarde: derniereSauvegarde(),
    nombreSauvegardes,
  };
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

/**
 * Les pièces d'une langue, dans l'ordre du livre — l'onglet Manuscrit et son miroir EN.
 *
 * Le COMPTE de versions vient d'un `_count`, pas de la longueur du tableau ramené : un
 * chapitre passé par les six passes d'écriture et trois boucles de Tribunal en a plus que
 * les cinq dernières, et l'écran annonçait « 5 version(s) » sans jamais dire qu'il
 * tronquait.
 */
export async function chargerPieces(bookId: string, language: string) {
  const db = prisma();
  return db.chapter.findMany({
    where: { bookId, language },
    orderBy: { position: "asc" },
    include: {
      currentVersion: true,
      versions: { orderBy: { createdAt: "desc" }, take: 5 },
      _count: { select: { versions: true } },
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

/**
 * Le jeu de prompts GELÉ (onglet Prompts, docs/07 §4).
 *
 * Le dernier run qui EN PORTE UN, pas le dernier run tout court : un run partiel de
 * docs/15, ou un run en échec avant le gel, n'a pas de `PromptSnapshot`, et l'écran
 * affichait alors « aucun jeu gelé » alors que celui du run complet est en base.
 */
export async function chargerPromptSet(bookId: string) {
  const db = prisma();
  const run = await db.pipelineRun.findFirst({
    where: { bookId, snapshot: { isNot: null } },
    orderBy: { createdAt: "desc" },
    select: { snapshot: true },
  });
  return run?.snapshot ?? null;
}

/** Les éditions et leurs exports (onglets Exports et Éditions). */
export async function chargerEditions(bookId: string) {
  const db = prisma();
  return db.edition.findMany({
    where: { bookId },
    orderBy: [{ language: "asc" }, { createdAt: "desc" }],
    include: {
      exports: { orderBy: { type: "asc" } },
      // La couverture la PLUS RÉCENTE d'abord. Sans ordre explicite, une édition
      // re-composée après changement de pagination pouvait afficher la géométrie périmée
      // — « composée pour 148 pages » alors que le dos réel avait changé, c'est-à-dire
      // très exactement l'erreur que cet écran sert à prévenir.
      covers: {
        orderBy: { createdAt: "desc" },
        // Le fichier final est joint : c'est lui que la vignette 80 px et l'aperçu Amazon
        // affichent. Sans lui, l'onglet Couverture parlait de la couverture sans la montrer.
        include: { finalAsset: { select: { filePath: true } } },
      },
    },
  });
}

/**
 * Le livre suit-il la chaîne `clarte-1` ? Seule cette chaîne date ses verdicts par le texte
 * (D-196) : l'ancienne chaîne écrit une empreinte aussi, mais elle ne s'y fie pas, et l'écran
 * ne doit pas non plus (PR 64, point 8).
 */
async function livreEnClarte(db: PrismaClient, bookId: string): Promise<boolean> {
  const livre = await db.book.findUnique({ where: { id: bookId }, select: { launchBrief: true } });
  const brief = livre?.launchBrief as { chaine?: unknown } | null | undefined;
  return brief?.chaine === "clarte-1";
}

/**
 * Le rapport qualité d'un livre (onglet Qualité, exigence UX 5).
 *
 * On lit les verdicts du dernier run QUI EN A RENDU. Prendre le dernier run tout court
 * rendait une liste vide dès qu'un run postérieur n'avait pas jugé — run en échec, run
 * partiel de docs/15, relance après coupure — et l'écran annonçait alors « aucune cible
 * sous le seuil » pour un livre dont deux chapitres étaient recalés. Une phrase verte, sur
 * l'écran qui décide de publier.
 */
export async function chargerQualite(bookId: string): Promise<CibleJugee[]> {
  const db = prisma();
  const run = await db.pipelineRun.findFirst({
    // Les cibles « :refus: » (verdicts écartés par un refus du début) ne comptent pas : un run
    // qui n'en porte que de telles lignes ne doit pas masquer le run qui a vraiment jugé.
    where: { bookId, verdicts: { some: { NOT: { targetId: { contains: ":refus:" } } } } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (run === null) return [];

  const [verdicts, chapitres] = await Promise.all([
    db.verdict.findMany({
      where: { runId: run.id, NOT: { targetId: { contains: ":refus:" } } },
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
        currentVersion: { select: { content: true } },
      },
    }),
  ]);

  // L'empreinte du texte ACTUEL de chaque chapitre : un verdict d'un autre texte n'est pas
  // affiché comme actuel (PR 64, point 8). Cible du Tribunal : `chapitre:<position - 1>`.
  const empreintes = new Map<string, string>();
  const enClarte = await livreEnClarte(db, bookId);
  for (const chapitre of enClarte ? chapitres : []) {
    const contenu = chapitre.currentVersion?.content;
    if (chapitre.kind !== "chapitre" || contenu === undefined) continue;
    empreintes.set(
      `${chapitre.language}:chapitre:${chapitre.position - 1}`,
      empreinteTexte(contenu),
    );
  }

  return synthetiserQualite(
    verdicts,
    chapitres.map((chapitre) => ({
      id: chapitre.id,
      position: chapitre.position,
      kind: chapitre.kind,
      title: chapitre.title,
      language: chapitre.language,
    })),
    chapitres.flatMap((chapitre) =>
      chapitre.versions.map((version) => ({ id: version.id, chapterId: chapitre.id })),
    ),
    empreintes,
    await jugesDeLaChaine(db, enClarte),
  );
}

/** Les cinq juges du chapitre en `clarte-1` (les mêmes que `JUGES_CHAPITRE_CLARTE` du worker). */
const JUGES_CLARTE = ["L12-clarte", "H-harmonie", "X-exactitude", "V-voix", "L-lecteur"];

/** Clé → bloquant, lu dans les définitions de juges ; vide hors `clarte-1` (règle d'avant). */
async function jugesDeLaChaine(db: PrismaClient, enClarte: boolean): Promise<Map<string, boolean>> {
  if (!enClarte) return new Map();
  const definitions = await db.judgeDefinition.findMany({
    where: { key: { in: JUGES_CLARTE } },
    select: { key: true, blocking: true },
  });
  return new Map(definitions.map((juge) => [juge.key, juge.blocking]));
}

/**
 * Le TEXTE de 4e de couverture (docs/11 §4.3, docs/14 §2 : « la 4e se relit là »).
 *
 * Il est lu dans la sortie de l'étape I6, et non dans `CoverDesign.layers` : la composition
 * enregistrée ne le porte pas. Les écrans inventaient un champ `quatrieme` que rien
 * n'écrit — la section « 4e de couverture » du point de contrôle était donc vide sur tout
 * livre réel, et pleine en test parce que la fixture inventait le même champ. Le vert
 * menteur parfait : deux erreurs qui se confirment l'une l'autre.
 */
export async function chargerQuatrieme(bookId: string): Promise<QuatriemeLue | null> {
  const db = prisma();
  const etape = await db.stepState.findFirst({
    where: { run: { bookId }, stepKey: "I6", status: "done" },
    orderBy: { createdAt: "desc" },
    select: { output: true },
  });
  const parse = z.object({ backCover: backCoverCopySchema }).passthrough().safeParse(etape?.output);
  if (!parse.success) return null;
  const quatrieme = parse.data.backCover;
  return {
    hook: quatrieme.hook,
    bullets: [...quatrieme.bullets],
    pitch: quatrieme.pitch,
    proof: { quote: quatrieme.proof.quote, attribution: quatrieme.proof.attribution },
    bio: quatrieme.bio,
    footer: quatrieme.footer,
    // Le compte ANNONCÉ par le modèle n'est pas une source : docs/11 §4.4 fait recompter le
    // texte, et c'est le compte réel qui décide de l'invariant de surface.
    motsReels: [
      quatrieme.hook,
      ...quatrieme.bullets,
      quatrieme.pitch,
      quatrieme.proof.quote,
      quatrieme.bio,
      quatrieme.footer,
    ]
      .join(" ")
      .split(/\s+/u)
      .filter(Boolean).length,
  };
}

/**
 * L'édition qui attend une décision humaine (écran Point de contrôle, docs/14 §3).
 *
 * L'ÉDITION DU RUN ACTIF d'abord : quand un run est en pause sur son point de contrôle,
 * c'est SON édition que la décision engage — `validerLivre` postera cet `editionId`, et
 * `accepterCheckpoint` posera « prêt » dessus. L'écran prenait « la plus récente », et sur
 * un livre bilingue c'est la traduction qui naît en dernier : le run attendait sur
 * l'édition FR 1.2, l'écran affichait EN 1.2, et valider aurait déclaré « prêt à publier »
 * une édition que personne ne relisait — pendant que celle qu'on venait de relire restait
 * « en fabrication » pour toujours. Vu sur le livre pilote (D-099).
 *
 * `awaiting_review` ensuite, puis la plus récente — pour que l'écran puisse montrer ce
 * qui a DÉJÀ été décidé quand plus rien n'attend.
 */
export async function chargerPointDeControle(bookId: string) {
  const inclusions = {
    exports: { orderBy: { type: "asc" } },
    covers: {
      orderBy: { createdAt: "desc" },
      include: { finalAsset: { select: { filePath: true } } },
    },
  } as const;
  const db = prisma();
  const runActif = await db.pipelineRun.findFirst({
    where: {
      bookId,
      status: { in: ["running", "paused_user", "paused_quota"] },
      editionId: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: { editionId: true },
  });
  if (runActif?.editionId != null) {
    const duRun = await db.edition.findFirst({
      where: { id: runActif.editionId, bookId },
      include: inclusions,
    });
    if (duRun !== null) return duRun;
  }
  const enAttente = await db.edition.findFirst({
    where: { bookId, status: "awaiting_review" },
    orderBy: { createdAt: "desc" },
    include: inclusions,
  });
  if (enAttente !== null) return enAttente;
  return db.edition.findFirst({
    where: { bookId },
    orderBy: { createdAt: "desc" },
    include: inclusions,
  });
}

/**
 * L'état d'archivage d'un livre, et rien d'autre (docs/18 §4).
 *
 * Une requête d'un seul booléen plutôt qu'un `chargerLivre` complet : l'atelier n'a besoin
 * que de savoir s'il doit proposer « mettre à la corbeille » ou « restaurer », et recharger
 * le livre entier avec ses chapitres et ses verdicts pour cela serait un coût absurde sur
 * l'écran le plus consulté.
 */
export async function etatDArchivage(bookId: string): Promise<{ archive: boolean }> {
  const livre = await prisma().book.findUnique({
    where: { id: bookId },
    select: { deletedAt: true },
  });
  return { archive: livre?.deletedAt != null };
}
