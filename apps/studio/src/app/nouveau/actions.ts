"use server";

/**
 * Ancien lancement d'un livre (formulaire en trois écrans, `/nouveau/ancien`).
 *
 * FERMÉ par 3.8k (D-178) : il créait le livre en base et posait `start-run`, sans anti-doublon.
 * Le lancement passe désormais par l'assistant de `/nouveau` et la commande `lancer` validée par
 * `commandeSchema`. Cette action ne touche ni la base ni la file de commandes ; elle rend le refus
 * unique. Aucune donnée n'a été supprimée.
 */

import { refuserEcritureAncienne } from "../../lib/source/local";

export async function creerLivre(
  _precedent?: unknown,
  _donnees?: FormData,
): Promise<{ erreur?: string }> {
  return refuserEcritureAncienne();
}
