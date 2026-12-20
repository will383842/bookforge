"use server";

/**
 * Anciennes commandes sur un livre (réécriture, corbeille, correction).
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Chaque action rend le refus
 * unique, sans toucher la base ni la file, SAUF `restaurerCeLivre` (sortir un livre de la
 * corbeille, qui ne relance rien). Aucune donnée n'a été supprimée.
 */

import { revalidatePath } from "next/cache";
import { restaurerLivre } from "@bookforge/db";
import { prisma } from "../../../lib/donnees";
import { restaurerUnAncienLivre } from "../../../lib/source/gestes-anciens";
import { refuserEcritureAncienne } from "../../../lib/source/local";

export type ResultatRegeneration = { erreur?: string; message?: string };
export async function regenererChapitre(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRegeneration> {
  return refuserEcritureAncienne();
}

export async function archiverCeLivre(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRegeneration> {
  return refuserEcritureAncienne();
}

/** Seule exception de ce fichier (D-178) : sortir un livre de la corbeille. Ne relance rien. */
export async function restaurerCeLivre(
  _precedent?: unknown,
  donnees?: FormData,
): Promise<ResultatRegeneration> {
  const resultat = await restaurerUnAncienLivre(
    {
      lireRun: () => Promise.resolve(null),
      poserCommande: () => Promise.reject(new Error("non applicable")),
      restaurer: (bookId) => restaurerLivre(prisma(), bookId),
    },
    { bookId: donnees?.get("bookId") },
  );
  if (resultat.message !== undefined) {
    const bookId = donnees?.get("bookId");
    revalidatePath("/");
    if (typeof bookId === "string") revalidatePath(`/livre/${bookId}`);
  }
  return resultat;
}

export async function enregistrerCorrection(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRegeneration> {
  return refuserEcritureAncienne();
}
