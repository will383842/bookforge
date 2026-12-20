/**
 * Garde d'un passage : enveloppe la garde d'argent de 2.4 (D-184).
 *
 * Elle ajoute deux refus AVANT tout appel : l'échéance de 4 h 45 et « un passage attend ».
 * `MotifGarde` vit dans `packages/llm` (interdit à 3.1) : le motif local `commande_en_attente`
 * est donc tenu ici, et l'erreur levée porte le motif `echeance` du paquet (même voie « quota »,
 * le livre se met en pause sans perdre de tentative). C'est `dernierMotif()` qui dit la vérité.
 */
import {
  ErreurGarde,
  erreurMotif,
  type DemandeReserve,
  type GardeDepense,
  type MotifGarde,
} from "@bookforge/llm";
import type { SondeAttente } from "./attente";
import type { Echeances } from "./echeances";

export type MotifLivre = MotifGarde | "commande_en_attente";

export interface GardeLivre extends GardeDepense {
  dernierMotif(): MotifLivre | null;
}

export function creerGardeLivre(
  interne: GardeDepense,
  options: { echeance: Echeances; maintenant: () => number; sonde: SondeAttente },
): GardeLivre {
  let motif: MotifLivre | null = null;
  return {
    get dernierRefus() {
      return interne.dernierRefus;
    },
    dernierMotif: () => motif,
    async reserver(demande: DemandeReserve): Promise<string> {
      if (options.maintenant() > options.echeance.garde) {
        motif = "echeance";
        throw erreurMotif("echeance");
      }
      if (await options.sonde.verifier()) {
        motif = "commande_en_attente";
        throw new ErreurGarde(
          "echeance",
          "Une demande attend pour ce livre : ce passage s'arrête, aucun appel envoyé.",
        );
      }
      try {
        return await interne.reserver(demande);
      } catch (erreur) {
        motif = erreur instanceof ErreurGarde ? erreur.motifGarde : (interne.dernierRefus ?? null);
        throw erreur;
      }
    },
    solder: (id, solde) => interne.solder(id, solde),
  };
}
