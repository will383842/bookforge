"use server";

import { identifiantSchema } from "@bookforge/shared";
import { chargerDemande, chargerEtat } from "@/lib/couverture-console/donnees";
import { controlerImage, type VerdictImage } from "@/lib/couverture-console/controle-image";
import { garderImage } from "@/lib/couverture-console/depot-image";
import { estAncienLivre } from "@/lib/couverture-console/origine";

/**
 * Dépôt de l'image de couverture d'un livre de la console (tâche 3.8g, point 5) : l'image
 * est CONTRÔLÉE puis GARDÉE SUR CE PC. Son envoi à GitHub n'est pas fait ici. L'ancien
 * import (`import-actions.ts`) reste celui des anciens livres.
 */
export type ResultatDepot =
  | { etat: "refusee"; raison: string }
  | {
      etat: "gardee";
      format: "png" | "jpeg";
      largeurPx: number;
      hauteurPx: number;
      poidsOctets: number;
      proportions: "fait" | "non fait";
    };

export async function deposerImage(
  _precedent: ResultatDepot | null,
  donnees: FormData,
): Promise<ResultatDepot> {
  const livre = identifiantSchema.safeParse(donnees.get("livre"));
  if (!livre.success || estAncienLivre(livre.data)) {
    return { etat: "refusee", raison: "Livre introuvable : recharge la page." };
  }
  const fichier = donnees.get("image");
  if (!(fichier instanceof File)) {
    return { etat: "refusee", raison: "Choisis une image à déposer." };
  }
  const octets = new Uint8Array(await fichier.arrayBuffer());

  // Les cotes attendues viennent de la demande du livre, relue ici : le navigateur n'en envoie aucune.
  let cotes = null;
  const lecture = await chargerEtat(livre.data);
  if (lecture.statut === "ok") {
    const demande = await chargerDemande(lecture.etat);
    if (demande.statut === "ok") cotes = demande.cotes;
  }

  const verdict: VerdictImage = controlerImage(octets, cotes);
  if (!verdict.accepte) return { etat: "refusee", raison: verdict.raison };
  try {
    await garderImage(livre.data, octets, verdict.format);
  } catch {
    return { etat: "refusee", raison: "L'image n'a pas pu être gardée sur ce PC. Réessaie." };
  }
  return {
    etat: "gardee",
    format: verdict.format,
    largeurPx: verdict.largeurPx,
    hauteurPx: verdict.hauteurPx,
    poidsOctets: verdict.poidsOctets,
    proportions: verdict.proportions,
  };
}
