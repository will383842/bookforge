/**
 * Garde d'un passage : enveloppe la garde d'argent de 2.4 (D-184).
 *
 * Elle ajoute deux refus AVANT tout appel : l'échéance de 4 h 45 et « un passage attend ».
 * les deux motifs (`echeance`, `commande_en_attente`) sont dans `MotifGarde` : même voie « quota »
 * que les autres, le livre se met en pause réveillable sans perdre de tentative.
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

export type MotifLivre = MotifGarde;

export interface GardeLivre extends GardeDepense {
  dernierMotif(): MotifLivre | null;
  /** Remet le motif mémorisé à zéro : appelé au début de chaque étape. */
  reinitialiser(): void;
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
    reinitialiser: () => {
      motif = null;
    },
    async reserver(demande: DemandeReserve): Promise<string> {
      if (options.maintenant() > options.echeance.garde) {
        motif = "echeance";
        throw erreurMotif("echeance");
      }
      if (await options.sonde.verifier()) {
        motif = "commande_en_attente";
        throw erreurMotif("commande_en_attente");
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
