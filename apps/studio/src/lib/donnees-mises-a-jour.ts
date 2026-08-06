import "server-only";

/**
 * LES LECTURES des mises à jour et des rappels (docs/15 §1 et §3).
 *
 * Ce fichier est la porte base de données du chantier « mises à jour ». Il vit à côté de
 * `donnees.ts` plutôt que dedans parce que la couche de données est en écrivain unique
 * (docs/17 §4 bis) : deux escouades qui écrivent le même fichier produisent un conflit à
 * l'intégration, pas une fonctionnalité.
 *
 * `server-only` en tête, pour la même raison qu'ailleurs : une importation accidentelle
 * depuis un composant client doit échouer À LA COMPILATION, pas exposer une connexion.
 *
 * Les DÉCISIONS ne sont pas ici : elles vivent dans `mises-a-jour.ts` et `rappels.ts`, sans
 * `server-only`, pour être testables sans PostgreSQL (D-032 §3).
 */

import { prisma } from "./donnees";
import type { PerimetreDisponible } from "./mises-a-jour";
import { etatDuRappel, type EtatRappel } from "./rappels";

/**
 * Du numéro de chapitre du PLAN à la position en base, et retour.
 *
 * `buildUpdateRunPlan` cible `E3:chapitre:N` à partir de `scope.chapterPositions`, et le
 * worker résout ce N en base par `position === chapterIndex + 1`
 * (apps/worker/src/tribunal.ts, `pieceDuChapitre`). Le nom du champ dit « position », la
 * valeur attendue est un NUMÉRO DE CHAPITRE : les deux ne coïncident que sur un livre sans
 * préambule ni introduction.
 *
 * L'écran mirroir donc la convention du worker plutôt que d'en inventer une seconde. C'est
 * la leçon de D-032 §5 : deux analyseurs pour une même donnée, et l'écran finit par
 * contredire le moteur — ici, en faisant réécrire l'introduction à la place du chapitre 1.
 */
export const numeroDeChapitre = (position: number): number => position - 1;

export interface ContexteMiseAJour {
  titre: string;
  /** Ce qu'il est légal de désigner (validé ensuite par `analyserPerimetre`). */
  disponible: PerimetreDisponible;
  rappel: EtatRappel;
}

/**
 * Tout ce dont l'écran « Mettre à jour » a besoin, en une lecture.
 *
 * Rend `null` quand le livre n'existe pas (ou est supprimé) : l'écran fait alors un 404,
 * plutôt que d'afficher un menu de runs sur un livre fantôme.
 */
export async function chargerContexteMiseAJour(
  bookId: string,
  maintenant = new Date(),
): Promise<ContexteMiseAJour | null> {
  const db = prisma();
  const livre = await db.book.findFirst({
    where: { id: bookId, deletedAt: null },
    select: {
      title: true,
      locales: true,
      updateReminderMonths: true,
      chapters: {
        where: { language: "fr", kind: "chapitre" },
        orderBy: { position: "asc" },
        select: { position: true, title: true },
      },
      assets: {
        where: { figKey: { not: null } },
        orderBy: { figKey: "asc" },
        select: { figKey: true, type: true },
      },
      artifacts: { orderBy: { title: "asc" }, select: { id: true, title: true } },
      runs: {
        where: { status: "completed" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });
  if (livre === null) return null;

  const chapitres = livre.chapters.map((chapitre) => ({
    position: numeroDeChapitre(chapitre.position),
    titre: chapitre.title,
  }));

  return {
    titre: livre.title,
    disponible: {
      chapitres,
      // Les fonds et les couvertures finales ne sont pas des figures du manuscrit : elles
      // ne portent pas d'étape `I2:visuel:N` et n'ont rien à faire dans ce menu — c'est le
      // studio de couverture qui les refait.
      figures: livre.assets
        .filter(
          (asset) =>
            asset.figKey !== null && !asset.type.startsWith("cover_") && asset.type !== "aplus",
        )
        .map((asset) => ({ figKey: asset.figKey as string, type: asset.type })),
      // Le français est la langue SOURCE : on ne resynchronise pas ce dont tout part.
      langues: livre.locales.filter((locale) => locale !== "fr"),
      artefacts: livre.artifacts.map((artefact) => ({ id: artefact.id, titre: artefact.title })),
    },
    rappel: etatDuRappel({
      mois: livre.updateReminderMonths,
      depuis: livre.runs[0]?.createdAt ?? null,
      aDesArtefacts: livre.artifacts.length > 0,
      maintenant,
    }),
  };
}

/**
 * Les rappels ÉCHUS de toute la bibliothèque (docs/15 §3 : « à l'échéance, le livre affiche
 * le badge "mise à jour disponible" en bibliothèque »).
 *
 * Une seule requête pour toute la grille : la bibliothèque est l'écran d'accueil, et une
 * lecture par carte y coûterait N+1 allers-retours à chaque ouverture de l'application.
 *
 * Seuls les livres qui ont RÉELLEMENT un rappel programmé sont interrogés : le filtre est
 * dans le `where`, pas dans une boucle après coup.
 */
export async function rappelsDeLaBibliotheque(
  maintenant = new Date(),
): Promise<Map<string, EtatRappel>> {
  const db = prisma();
  const livres = await db.book.findMany({
    where: { deletedAt: null, updateReminderMonths: { not: null } },
    select: {
      id: true,
      updateReminderMonths: true,
      _count: { select: { artifacts: true } },
      runs: {
        where: { status: "completed" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { createdAt: true },
      },
    },
  });

  return new Map(
    livres.map((livre) => [
      livre.id,
      etatDuRappel({
        mois: livre.updateReminderMonths,
        depuis: livre.runs[0]?.createdAt ?? null,
        aDesArtefacts: livre._count.artifacts > 0,
        maintenant,
      }),
    ]),
  );
}
