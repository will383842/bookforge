"use server";

/**
 * Ancien enregistrement de publication.
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Cette action ne touche ni la
 * base ni la file de commandes ; elle rend le refus unique. Le nom et le type de retour restent
 * pour ne rien casser ailleurs. Aucune donnée n'a été supprimée.
 */

import { refuserEcritureAncienne } from "../../../../lib/source/local";

export type ResultatPublication = { erreur?: string; message?: string };
export async function enregistrerPublication(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatPublication> {
  return refuserEcritureAncienne();
}
