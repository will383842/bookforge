"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Commande } from "@bookforge/shared";
import { envoyerLaCommande, nouvelIdentifiantDeCommande, suivreLaCommande } from "./actions";
import { appliquerResultat, commencerEnvoi, etatInitial, type EtatEnvoi } from "./envoi";
import {
  delaiSuivi,
  cleContenu,
  doitChangerIdentifiant,
  etatApresVerification,
  intentionApresEnvoi,
  intentionInitiale,
} from "./intention";

/**
 * Envoi d'une commande par une intention, suivi jusqu'à son issue (règles 7 et 9).
 * - L'identifiant vient du serveur. Il ne sert qu'à UNE intention : un nouvel essai
 *   strictement identique après « incertaine » le garde, tout le reste en reçoit un neuf.
 * - Le verrou est une référence lue de façon synchrone : deux clics dans la même image ne
 *   passent pas.
 * - Tant que la commande est « en attente », l'état du livre est relu (au plus toutes les
 *   20 s, 12 fois) pour montrer acceptée ou refusée avec sa raison ; l'onglet caché ne lit rien.
 */
export function useEnvoi(identifiant: string): {
  etat: EtatEnvoi;
  identifiant: string;
  envoyer: (fabriquer: (id: string) => Commande) => Promise<void>;
} {
  const routeur = useRouter();
  const id = useRef(identifiant);
  const intention = useRef(intentionInitiale());
  const livre = useRef<string | null>(null);
  const verrou = useRef(false);
  const [etat, setEtat] = useState<EtatEnvoi>(etatInitial);
  const courant = useRef<EtatEnvoi>(etatInitial);
  const [identifiantAffiche, setIdentifiantAffiche] = useState(identifiant);

  const poser = useCallback((e: EtatEnvoi): void => {
    courant.current = e;
    setEtat(e);
  }, []);

  const envoyer = useCallback(
    async (fabriquer: (id: string) => Commande): Promise<void> => {
      if (verrou.current) return;
      const suivant = commencerEnvoi(courant.current);
      if (suivant === null) return;
      verrou.current = true;
      poser(suivant);
      try {
        let commande = fabriquer(id.current);
        const cle = cleContenu(commande);
        if (doitChangerIdentifiant(intention.current, cle)) {
          id.current = await nouvelIdentifiantDeCommande();
          setIdentifiantAffiche(id.current);
          commande = fabriquer(id.current);
        }
        livre.current = "livre" in commande ? commande.livre : null;
        try {
          const resultat = await envoyerLaCommande(commande);
          intention.current = intentionApresEnvoi(intention.current, cle, resultat.statut);
          poser(appliquerResultat(suivant, resultat));
        } catch {
          // Réponse perdue : on ne sait pas si la commande est partie.
          intention.current = intentionApresEnvoi(intention.current, cle, "incertaine");
          poser({ phase: "incertaine", id: id.current });
        }
      } catch {
        poser({ phase: "incertaine", id: id.current });
      } finally {
        verrou.current = false;
      }
    },
    [poser],
  );

  // Suivi jusqu'à l'issue : une lecture au plus toutes les 20 s, jamais onglet caché.
  const enAttente = etat.phase === "en_attente" ? etat.id : null;
  useEffect(() => {
    if (enAttente === null) return;
    let arrete = false;
    let tentative = 0;
    let minuteur: ReturnType<typeof setTimeout> | null = null;
    const planifier = (): void => {
      if (arrete) return;
      minuteur = setTimeout(() => void verifier(), delaiSuivi(tentative));
    };
    const verifier = async (): Promise<void> => {
      if (arrete) return;
      if (document.visibilityState !== "visible") return planifier();
      tentative += 1;
      let issue;
      try {
        issue = await suivreLaCommande(livre.current, enAttente);
      } catch {
        issue = { statut: "en_attente" as const };
      }
      if (arrete) return;
      const apres = etatApresVerification(courant.current, issue, tentative);
      if (apres === courant.current) return planifier();
      poser(apres);
      if (apres.phase === "acceptee") routeur.refresh();
    };
    planifier();
    return () => {
      arrete = true;
      if (minuteur !== null) clearTimeout(minuteur);
    };
  }, [enAttente, poser, routeur]);

  return { etat, identifiant: identifiantAffiche, envoyer };
}
