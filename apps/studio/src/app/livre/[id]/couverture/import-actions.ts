"use server";

/**
 * Ancien import du fond de couverture.
 *
 * FERMÉ par 3.8k (D-178) : les anciens livres sont en lecture seule. Cette action ne touche ni la
 * base ni la file de commandes ; elle rend le refus unique. Le nom et le type de retour restent
 * pour ne rien casser ailleurs. Aucune donnée n'a été supprimée.
 */

import { refuserEcritureAncienne } from "../../../../lib/source/local";

export type ResultatImportFond = { erreur?: string; message?: string; avertissement?: string };
export async function importerFondCouverture(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<ResultatImportFond> {
  return refuserEcritureAncienne();
}
