/**
 * Échéances d'un passage (tâche 3.1), comptées depuis le DÉBUT DU JOB. `stopBefore` seul ne
 * suffit pas : il n'agit qu'entre deux étapes, et une étape TRIBUNAL dure des heures.
 */
const MINUTE = 60_000;
const HEURE = 60 * MINUTE;

/** 4 h 45 : plus aucun nouvel appel payant (l'appel en cours a 45 min au plus). */
export const ECHEANCE_GARDE_MS = 4 * HEURE + 45 * MINUTE;
/** 5 h : plus aucune nouvelle étape. */
export const ECHEANCE_ETAPE_MS = 5 * HEURE;
/** 5 h 35 : arrêt forcé, sauvegarde, relais (`timeout-minutes: 350` en filet). */
export const ECHEANCE_FORCE_MS = 5 * HEURE + 35 * MINUTE;
/** Nombre maximal de passages d'un même livre (le premier compris). */
export const PASSAGES_MAX = 6;
/** Une lecture de « un passage attend » par minute, au plus. */
export const DELAI_ATTENTE_MS = MINUTE;
/** Échecs de lecture de suite avant d'avertir. */
export const ECHECS_LECTURE_AVANT_AVIS = 5;

export interface Echeances {
  /** Instants absolus, en millisecondes. */
  garde: number;
  etape: number;
  force: number;
}

export function echeancesDepuis(debutMs: number): Echeances {
  return {
    garde: debutMs + ECHEANCE_GARDE_MS,
    etape: debutMs + ECHEANCE_ETAPE_MS,
    force: debutMs + ECHEANCE_FORCE_MS,
  };
}
