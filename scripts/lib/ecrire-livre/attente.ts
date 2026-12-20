/**
 * Sonde « un passage attend pour ce livre » (arbitrage 5). `queue: max` met en file l'arrêt ou
 * la baisse de plafond ; le passage en cours la cherche (`gh run list`, par `run-name`) entre
 * deux étapes ET avant chaque appel payant, au plus une fois par minute. Une erreur de lecture
 * ne bloque jamais l'écriture ; après 5 échecs de suite on avertit (sans citer l'erreur).
 */
import { DELAI_ATTENTE_MS, ECHECS_LECTURE_AVANT_AVIS } from "./echeances";

export interface SondeAttente {
  /** Valeur en mémoire, synchrone (pour `stopBefore`). */
  signal(): boolean;
  /** Relit au plus une fois par minute ; rend la valeur courante. */
  verifier(): Promise<boolean>;
}

export function creerSondeAttente(options: {
  lister: () => Promise<boolean>;
  maintenant: () => number;
  avertir?: (message: string) => void;
}): SondeAttente {
  let derniere: number | null = null;
  let attend = false;
  let echecs = 0;
  let enCours: Promise<boolean> | null = null;

  const lire = async (): Promise<boolean> => {
    derniere = options.maintenant();
    try {
      attend = await options.lister();
      echecs = 0;
    } catch {
      echecs += 1;
      if (echecs === ECHECS_LECTURE_AVANT_AVIS) {
        options.avertir?.(
          "La recherche d'une demande en attente échoue depuis plusieurs minutes : un arrêt demandé peut tarder.",
        );
      }
    }
    return attend;
  };

  return {
    signal: () => attend,
    async verifier() {
      if (attend) return true;
      if (enCours !== null) return enCours;
      if (derniere !== null && options.maintenant() - derniere < DELAI_ATTENTE_MS) return attend;
      enCours = lire().finally(() => {
        enCours = null;
      });
      return enCours;
    },
  };
}
