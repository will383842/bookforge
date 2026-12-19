"use server";

/**
 * Anciennes mises à jour d'un livre et rappels.
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Cette action ne touche ni la
 * base ni la file de commandes ; elle rend le refus unique. Le nom et le type de retour restent
 * pour ne rien casser ailleurs. Aucune donnée n'a été supprimée.
 */

import { refuserEcritureAncienne } from "../../../../lib/source/local";

export type ResultatMiseAJour = { erreur?: string; message?: string };
export type ResultatRappel = { erreur?: string; message?: string };
export async function lancerMiseAJour(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatMiseAJour> {
  return refuserEcritureAncienne();
}

export async function reglerRappel(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatRappel> {
  return refuserEcritureAncienne();
}
