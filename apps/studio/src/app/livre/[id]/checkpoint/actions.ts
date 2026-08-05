"use server";

/**
 * LES DEUX ISSUES DU CHECKPOINT (docs/14 §2, « l'écran le plus important »).
 *
 * Elles ne font qu'une chose chacune : poser une commande. Le Studio ne publie rien et ne
 * réécrit rien lui-même (docs/02 §2) — il enregistre une DÉCISION que le worker exécutera.
 *
 * Le renvoi exige des notes NON VIDES, et c'est volontaire : « renvoyer sans rien dire »
 * relance une réécriture sans consigne, c'est-à-dire un tirage au sort payé en quota. Le
 * dossier est clair — « vos notes deviennent des consignes de réécriture ciblée » : sans
 * notes, il n'y a pas de consigne.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { poserCommande } from "@/lib/donnees";

const validerSchema = z
  .object({ bookId: z.string().min(1), editionId: z.string().min(1) })
  .strict();

const renvoyerSchema = z
  .object({
    bookId: z.string().min(1),
    editionId: z.string().min(1),
    notes: z.string().trim().min(10, "Décrivez ce qui doit être repris — au moins une phrase."),
    cibles: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type ResultatDecision = { erreur?: string; message?: string };

export async function validerLivre(
  _precedent: ResultatDecision | undefined,
  donnees: FormData,
): Promise<ResultatDecision> {
  const parse = validerSchema.safeParse({
    bookId: donnees.get("bookId"),
    editionId: donnees.get("editionId"),
  });
  if (!parse.success) {
    return { erreur: "La décision n'a pas pu être enregistrée : édition introuvable." };
  }
  try {
    await poserCommande({
      type: "checkpoint.validate",
      bookId: parse.data.bookId,
      payload: { editionId: parse.data.editionId },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La décision n'a pas pu être enregistrée : ${erreur.message}`
          : "La décision n'a pas pu être enregistrée.",
    };
  }
  revalidatePath(`/livre/${parse.data.bookId}/checkpoint`);
  return { message: "Livre validé. Le kit de publication s'ouvre dans l'onglet Éditions." };
}

export async function renvoyerAvecNotes(
  _precedent: ResultatDecision | undefined,
  donnees: FormData,
): Promise<ResultatDecision> {
  const parse = renvoyerSchema.safeParse({
    bookId: donnees.get("bookId"),
    editionId: donnees.get("editionId"),
    notes: donnees.get("notes") ?? "",
    cibles: donnees.getAll("cibles"),
  });
  if (!parse.success) {
    return {
      erreur: parse.error.issues[0]?.message ?? "La décision n'a pas pu être enregistrée.",
    };
  }
  try {
    await poserCommande({
      type: "checkpoint.reject",
      bookId: parse.data.bookId,
      payload: {
        editionId: parse.data.editionId,
        notes: parse.data.notes,
        cibles: parse.data.cibles,
      },
    });
  } catch (erreur) {
    return {
      erreur:
        erreur instanceof Error
          ? `La décision n'a pas pu être enregistrée : ${erreur.message}`
          : "La décision n'a pas pu être enregistrée.",
    };
  }
  revalidatePath(`/livre/${parse.data.bookId}/checkpoint`);
  return {
    message: "Notes transmises. Elles deviennent les consignes de la réécriture ciblée.",
  };
}
