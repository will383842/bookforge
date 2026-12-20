"use server";

/**
 * Ancienne décision sur un fait.
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Cette action ne touche ni la
 * base ni la file de commandes ; elle rend le refus unique. Le nom et le type de retour restent
 * pour ne rien casser ailleurs. Aucune donnée n'a été supprimée.
 */

import { refuserEcritureAncienne } from "../../../../lib/source/local";

export type ResultatFait = { erreur?: string; message?: string };
export async function deciderDuFait(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatFait> {
  return refuserEcritureAncienne();
}
