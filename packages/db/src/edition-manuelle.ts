/**
 * L'ÉDITION MANUELLE D'UN CHAPITRE (docs/06 §5, docs/14 §2).
 *
 * Le tableau des comportements contractuels de docs/06 §5 porte cinq lignes. Quatre étaient
 * tenues. La cinquième — « Édition manuelle d'un chapitre pendant pause → nouvelle
 * `ChapterVersion` `producedBy:"user"` ; à la reprise, re-jugement ciblé du chapitre
 * modifié » — n'avait AUCUN support : `producedBy` n'apparaissait nulle part dans le Studio.
 * C'est la plus vieille dette du projet (D-032, reportée depuis le lot 8).
 *
 * DEUX EXIGENCES, ET ELLES SE TIENNENT.
 *
 * **Rien n'est écrasé** (docs/04, ADR-7). Ce n'est pas une commodité d'historique : c'est ce
 * qui permet de revenir en arrière après une correction malheureuse, et ce qui donne au
 * Tribunal un diff à juger plutôt qu'un texte sorti de nulle part.
 *
 * **Le chapitre repasse devant les juges.** Le mécanisme est celui que le pipeline a DÉJÀ :
 * l'étape `TRIBUNAL:chapitre:N` repasse en `pending`, et l'ordonnanceur la relance à la
 * reprise. Inventer une commande nouvelle aurait demandé un consommateur nouveau —
 * c'est-à-dire exactement la façon dont ce dépôt a produit six lots de code appelé par
 * personne.
 */

import { BookForgeError } from "@bookforge/shared";
import type { PrismaClient } from "./client";

/** Statuts de run pendant lesquels une édition manuelle est SÛRE (docs/06 §5). */
const PAUSES = ["paused_user", "paused_quota"] as const;
/** Statuts pendant lesquels le worker écrit encore : toute édition serait écrasée. */
const EN_MARCHE = ["running"] as const;

export interface EditionManuelleInput {
  chapterId: string;
  content: string;
}

export interface EditionManuelleResult {
  versionId: string;
  /** Numéro de la version créée — le versionnage est continu et sans trou. */
  numero: number;
  /** Étapes remises en attente pour re-jugement. Vide s'il n'y a pas de run à reprendre. */
  etapesARejuger: string[];
}

/**
 * Enregistre une correction humaine sur un chapitre.
 *
 * Tout se passe dans UNE transaction : une version créée sans que le chapitre la désigne
 * comme courante serait une correction invisible — la fabrication continuerait de composer
 * l'ancien texte, et l'utilisateur croirait avoir corrigé son livre.
 */
export async function enregistrerEditionManuelle(
  prisma: PrismaClient,
  input: EditionManuelleInput,
): Promise<EditionManuelleResult> {
  const contenu = input.content.trim();
  if (contenu === "") {
    throw new BookForgeError("CONFIG_INVALID", "Un chapitre vide n'est pas une correction.", {
      chapterId: input.chapterId,
    });
  }

  const chapitre = await prisma.chapter.findUnique({
    where: { id: input.chapterId },
    select: {
      id: true,
      bookId: true,
      position: true,
      language: true,
      currentVersion: { select: { id: true, number: true, content: true } },
    },
  });
  if (chapitre === null) {
    throw new BookForgeError("CONFIG_INVALID", `Chapitre introuvable : ${input.chapterId}.`, {
      chapterId: input.chapterId,
    });
  }

  /**
   * docs/06 §5 dit « pendant pause », et ce n'est pas une nuance de vocabulaire : le worker
   * relit le chapitre depuis la base à chaque étape (docs/06 §4). Une correction posée
   * pendant qu'il écrit serait écrasée par l'étape suivante — l'utilisateur verrait son
   * texte disparaître sans qu'aucune erreur ne s'affiche, ce qui est la pire façon de
   * perdre du travail.
   */
  const enMarche = await prisma.pipelineRun.count({
    where: { bookId: chapitre.bookId, status: { in: [...EN_MARCHE] } },
  });
  if (enMarche > 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Une fabrication est EN COURS sur ce livre : mettez-la en pause avant de corriger. ` +
        `Sinon l'étape suivante réécrirait ce chapitre par-dessus votre texte, sans le dire.`,
      { chapterId: input.chapterId },
    );
  }

  // Un texte identique ferait croire à une correction, déclencherait un re-jugement payé en
  // quota, et polluerait la vue diff d'une entrée sans différence.
  if ((chapitre.currentVersion?.content ?? "").trim() === contenu) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Le texte est identique à la version courante : rien n'a été enregistré.",
      { chapterId: input.chapterId },
    );
  }

  const numero = (chapitre.currentVersion?.number ?? 0) + 1;
  // Le compte de mots décide du nombre de pages, donc de l'épaisseur du dos imprimé
  // (docs/11 §4) : un compte périmé se voit sur la couverture d'un livre déjà tiré.
  const wordCount = contenu.split(/\s+/).filter((mot) => mot.length > 0).length;

  const etapesARejuger = await etapesDeJugement(prisma, chapitre.bookId, chapitre.position);

  const versionId = await prisma.$transaction(async (tx) => {
    const version = await tx.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: numero,
        content: contenu,
        wordCount,
        producedBy: "user",
        // Le diff pointe la version d'où l'on vient : c'est ce qui rend la vue diff de
        // docs/14 §2 possible sans recalculer un ancêtre à chaque affichage.
        ...(chapitre.currentVersion === null ? {} : { diffFromId: chapitre.currentVersion.id }),
      },
      select: { id: true },
    });
    await tx.chapter.update({
      where: { id: chapitre.id },
      data: { currentVersionId: version.id },
    });

    for (const stepKey of etapesARejuger) {
      await tx.stepState.updateMany({
        where: { stepKey, run: { bookId: chapitre.bookId, status: { in: [...PAUSES] } } },
        data: {
          status: "pending",
          // L'empreinte d'idempotence est EFFACÉE : sans cela, l'étape se croirait déjà
          // faite pour les mêmes entrées et se sauterait elle-même (docs/04, `inputHash`).
          inputHash: null,
          error: null,
          startedAt: null,
          endedAt: null,
        },
      });
    }
    return version.id;
  });

  return { versionId, numero, etapesARejuger };
}

/**
 * Les étapes de Tribunal à relancer pour ce chapitre.
 *
 * ATTENTION AU NUMÉRO. Les clés d'étape comptent les CHAPITRES — `TRIBUNAL:chapitre:1` est
 * le premier chapitre — alors que `Chapter.position` compte les PIÈCES, où 0 est le
 * préambule et 1 l'introduction (docs/04). Le décalage est le piège nommé en D-034, retrouvé
 * indépendamment par deux escouades ; s'y tromper ferait rejuger le mauvais chapitre, ou
 * aucun.
 *
 * Rien n'est remis en attente s'il n'y a pas de run en pause : un livre terminé se corrige
 * encore, et sa relecture viendra d'une mise à jour ciblée (docs/15), pas d'un run qui
 * n'existe plus.
 */
async function etapesDeJugement(
  prisma: PrismaClient,
  bookId: string,
  position: number,
): Promise<string[]> {
  const index = position - 1;
  if (index < 1) return [];
  const stepKey = `TRIBUNAL:chapitre:${index}`;
  const existe = await prisma.stepState.count({
    where: { stepKey, run: { bookId, status: { in: [...PAUSES] } } },
  });
  return existe > 0 ? [stepKey] : [];
}
