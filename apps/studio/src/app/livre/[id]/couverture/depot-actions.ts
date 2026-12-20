"use server";

import { revalidatePath } from "next/cache";
import { chargerDemande, chargerEtat } from "@/lib/couverture-console/donnees";
import { garderImage } from "@/lib/couverture-console/depot-image";
import { traiterDepot, type ResultatDepot } from "@/lib/couverture-console/depot";

/**
 * Dépôt de l'image de couverture d'un livre de la console (tâche 3.8g, point 5) : l'image
 * est CONTRÔLÉE puis GARDÉE SUR CE PC. Son envoi à GitHub n'est pas fait ici. L'ancien
 * import (`import-actions.ts`) reste celui des anciens livres. Toute la logique est dans
 * `lib/couverture-console/depot.ts` (testée) ; ici, seulement les vraies lectures.
 *
 * Après un dépôt réussi, la page est invalidée : les vues se mettent à jour sans rechargement.
 */
export type { ResultatDepot };

export async function deposerImage(
  _precedent: ResultatDepot | null,
  donnees: FormData,
): Promise<ResultatDepot> {
  const livre = donnees.get("livre");
  const resultat = await traiterDepot(livre, donnees.get("image"), {
    async lireLivre(id) {
      const lecture = await chargerEtat(id);
      if (lecture.statut === "erreur") {
        return lecture.code === "introuvable" || lecture.code === "identifiant"
          ? { statut: "introuvable" }
          : { statut: "illisible" };
      }
      if (lecture.statut !== "ok") return { statut: "introuvable" };
      // Les cotes attendues viennent de la demande du livre, relue ici : le navigateur n'en envoie aucune.
      const demande = await chargerDemande(lecture.etat);
      return { statut: "ok", cotes: demande.statut === "ok" ? demande.cotes : null };
    },
    garder: garderImage,
  });
  if (resultat.etat === "gardee" && typeof livre === "string") {
    revalidatePath(`/livre/${livre}/couverture`);
  }
  return resultat;
}
