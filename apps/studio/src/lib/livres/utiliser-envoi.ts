"use client";
import { useCallback, useRef, useState } from "react";
import type { Commande } from "@bookforge/shared";
import { envoyerLaCommande } from "./actions";
import { appliquerResultat, commencerEnvoi, etatInitial, type EtatEnvoi } from "./envoi";

/**
 * Envoi d'une commande par une intention. L'identifiant vient du serveur et est gardé tel
 * quel : double clic et nouvel essai envoient la MÊME commande, que la source reconnaît
 * (règle 9). Le verrou est une référence, lue de façon synchrone : deux clics dans la même
 * image ne passent pas.
 */
export function useEnvoi(identifiant: string): {
  etat: EtatEnvoi;
  identifiant: string;
  envoyer: (fabriquer: (id: string) => Commande) => Promise<void>;
} {
  const id = useRef(identifiant);
  const verrou = useRef(false);
  const [etat, setEtat] = useState<EtatEnvoi>(etatInitial);
  const courant = useRef<EtatEnvoi>(etatInitial);

  const envoyer = useCallback(async (fabriquer: (id: string) => Commande): Promise<void> => {
    if (verrou.current) return;
    const suivant = commencerEnvoi(courant.current);
    if (suivant === null) return;
    verrou.current = true;
    courant.current = suivant;
    setEtat(suivant);
    try {
      const resultat = await envoyerLaCommande(fabriquer(id.current));
      courant.current = appliquerResultat(suivant, resultat);
    } catch {
      // Réponse perdue : on ne sait pas si la commande est partie.
      courant.current = { phase: "incertaine", id: id.current };
    } finally {
      verrou.current = false;
    }
    setEtat(courant.current);
  }, []);

  return { etat, identifiant: id.current, envoyer };
}
