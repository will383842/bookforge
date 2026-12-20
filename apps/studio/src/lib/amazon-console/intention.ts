/**
 * Que montrer pour « C'est publié » ? Le dernier envoi connu de cette langue, avec son état
 * lu dans `commandesTraitees`. Le formulaire ne revient qu'après un refus du moteur.
 */
import { statutCommande, type StatutCommande } from "./etat-commande";
import type { EnvoiLocal } from "./envoi-local";

export type Affichage =
  | { forme: "formulaire"; envoi: null; statut: null }
  | { forme: "resultat"; envoi: EnvoiLocal; statut: StatutCommande }
  | { forme: "refus"; envoi: EnvoiLocal; statut: Extract<StatutCommande, { statut: "refusee" }> };

export function choisirAffichage(envoi: EnvoiLocal | null, etat: unknown): Affichage {
  if (envoi === null) return { forme: "formulaire", envoi: null, statut: null };
  const statut = statutCommande(etat, envoi.id);
  if (statut.statut === "refusee") return { forme: "refus", envoi, statut };
  return { forme: "resultat", envoi, statut };
}
