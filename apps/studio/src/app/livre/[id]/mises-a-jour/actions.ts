"use server";

/**
 * LES ACTIONS DU MENU « METTRE À JOUR » (docs/15 §1) et du RAPPEL PROGRAMMÉ (docs/15 §3).
 *
 * Comme partout dans le Studio : on n'exécute rien. Lancer une mise à jour, c'est poser une
 * ligne `start-run` dans `CommandQueue` avec son `runKind` et son `scope` — le worker
 * viendra la prendre, construira le plan partiel (`buildUpdateRunPlan`) et l'exécutera.
 *
 * Deux champs du contrat partagé rendent cela possible depuis le lot 9 : `runKind` et
 * `scope` (docs/02 §3). Avant eux, `start-run` ne portait aucun type de run et les sept
 * mises à jour de docs/15 §1 n'avaient aucun moyen d'être déclenchées (D-032 §1).
 *
 * Le réglage du rappel, lui, est une ÉCRITURE DIRECTE — comme le retour de publication : ce
 * n'est pas une commande au worker mais une préférence de l'utilisateur sur son propre
 * livre, et personne d'autre n'a à la valider.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande, prisma } from "@/lib/donnees";
import { chargerContexteMiseAJour } from "@/lib/donnees-mises-a-jour";
import { analyserPerimetre, typeDeMiseAJour } from "@/lib/mises-a-jour";
import { analyserRythme } from "@/lib/rappels";

export type ResultatMiseAJour = { erreur?: string; message?: string };

/** Les états qui occupent le verrou « un seul run actif par livre » (docs/04 §3). */
const RUNS_ACTIFS = ["running", "paused_quota", "paused_user"];

const identifiantSchema = z.string().min(1);

/** Les valeurs cochées d'un même nom, nettoyées — une case vide n'est pas une valeur. */
function cochees(donnees: FormData, nom: string): string[] {
  return donnees
    .getAll(nom)
    .filter((valeur): valeur is string => typeof valeur === "string")
    .map((valeur) => valeur.trim())
    .filter((valeur) => valeur !== "");
}

export async function lancerMiseAJour(
  _precedent: ResultatMiseAJour | undefined,
  donnees: FormData,
): Promise<ResultatMiseAJour> {
  const bookId = identifiantSchema.safeParse(donnees.get("bookId"));
  const kind = z.string().safeParse(donnees.get("kind"));
  if (!bookId.success || !kind.success) {
    return { erreur: "La demande est incomplète : le livre ou le type de mise à jour manque." };
  }

  try {
    const contexte = await chargerContexteMiseAJour(bookId.data);
    if (contexte === null) {
      return { erreur: "Ce livre n'existe pas (ou plus)." };
    }

    // Le périmètre est validé contre ce que le livre porte RÉELLEMENT. Les cases à cocher
    // sont des valeurs postées, pas des vérités : en forger une ferait partir un run sur une
    // pièce d'un autre livre — c'est-à-dire dépenser du quota sur un texte que personne n'a
    // soumis.
    const analyse = analyserPerimetre(
      {
        kind: kind.data,
        chapitres: cochees(donnees, "chapitres"),
        figures: cochees(donnees, "figures"),
        langues: cochees(donnees, "langues"),
        artefacts: cochees(donnees, "artefacts"),
        motif: typeof donnees.get("motif") === "string" ? String(donnees.get("motif")) : "",
      },
      contexte.disponible,
    );
    if (!analyse.ok) return { erreur: analyse.erreur };

    // Un seul run actif par livre (docs/04 §3 : c'est un index unique partiel en base). Sans
    // ce refus, l'écran annoncerait « demande enregistrée » pour une commande que le worker
    // ne pourrait pas honorer, et l'utilisateur attendrait un run qui ne démarre jamais.
    const actif = await prisma().pipelineRun.findFirst({
      where: { bookId: bookId.data, status: { in: RUNS_ACTIFS } },
      select: { id: true, kind: true },
    });
    if (actif !== null) {
      return {
        erreur:
          "Une génération est déjà en cours sur ce livre. Attendez qu'elle se termine, ou arrêtez-la depuis son tableau de bord, avant de lancer une mise à jour.",
      };
    }

    await poserCommande({
      command: "start-run",
      bookId: bookId.data,
      runKind: analyse.kind,
      scope: analyse.scope,
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La mise à jour n'a pas pu être demandée : ${erreur.message}`
          : "La mise à jour n'a pas pu être demandée.",
    };
  }

  revalidatePath(`/livre/${bookId.data}/mises-a-jour`);
  revalidatePath("/");
  const type = typeDeMiseAJour(kind.data);
  return {
    // « Le worker la prendra », pas « c'est fait » : le Studio n'exécute rien, et le message
    // ne doit pas laisser croire le contraire (D-032, point 2 de reviews/lot-8.md).
    message: `Mise à jour « ${type?.libelle ?? kind.data} » demandée. Le worker la prendra à son prochain passage ; la nouvelle édition apparaîtra dans l'onglet Éditions.`,
  };
}

export type ResultatRappel = { erreur?: string; message?: string };

/**
 * Règle le rappel programmé du livre (docs/15 §3). Écriture directe : c'est une préférence,
 * pas un travail. Et surtout : poser un rappel ne lance RIEN — ni maintenant, ni à
 * l'échéance. À l'échéance, la bibliothèque proposera un bouton, et c'est tout.
 */
export async function reglerRappel(
  _precedent: ResultatRappel | undefined,
  donnees: FormData,
): Promise<ResultatRappel> {
  const bookId = identifiantSchema.safeParse(donnees.get("bookId"));
  if (!bookId.success) return { erreur: "La demande est incomplète : le livre manque." };

  const rythme = analyserRythme(
    typeof donnees.get("mois") === "string" ? String(donnees.get("mois")) : "",
  );
  if (!rythme.ok) return { erreur: rythme.erreur };

  try {
    const db = prisma();
    const livre = await db.book.findFirst({
      where: { id: bookId.data, deletedAt: null },
      select: { id: true },
    });
    if (livre === null) return { erreur: "Ce livre n'existe pas (ou plus)." };
    await db.book.update({
      where: { id: livre.id },
      data: { updateReminderMonths: rythme.mois },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `Le rappel n'a pas pu être enregistré : ${erreur.message}`
          : "Le rappel n'a pas pu être enregistré.",
    };
  }

  revalidatePath(`/livre/${bookId.data}/mises-a-jour`);
  revalidatePath("/");
  return {
    message:
      rythme.mois === null
        ? "Rappel retiré : ce livre ne vous proposera plus de mise à jour."
        : `Rappel réglé : une mise à jour vous sera proposée tous les ${rythme.mois} mois. Rien ne sera lancé sans vous.`,
  };
}
