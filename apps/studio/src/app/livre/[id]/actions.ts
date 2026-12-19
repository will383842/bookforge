"use server";

/**
 * Anciennes commandes sur un livre (réécriture, corbeille, correction).
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Cette action ne touche ni la
 * base ni la file de commandes ; elle rend le refus unique. Le nom et le type de retour restent
 * pour ne rien casser ailleurs. Aucune donnée n'a été supprimée.
 */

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

export async function restaurerCeLivre(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRegeneration> {
  return refuserEcritureAncienne();
}

export async function enregistrerCorrection(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRegeneration> {
  return refuserEcritureAncienne();
}
