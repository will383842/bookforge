/**
 * Machine d'envoi d'une commande (cadre commun, points 7 et 9). Une commande envoyée n'est
 * PAS un résultat : « en attente de prise en compte » tant que le moteur ne l'a pas traitée.
 * Pure ; le composant garde l'identifiant de la commande, créé une seule fois par intention.
 */
import type { ResultatEnvoi } from "../source/types";

export type EtatEnvoi =
  | { phase: "repos" }
  | { phase: "envoi" }
  | { phase: "en_attente"; id: string }
  | { phase: "incertaine"; id: string }
  | { phase: "refusee"; raison: string; perimee?: boolean };

export const etatInitial: EtatEnvoi = { phase: "repos" };

/** Passe à « envoi », ou `null` si un envoi ou une attente est déjà en cours (double clic). */
export function commencerEnvoi(e: EtatEnvoi): EtatEnvoi | null {
  if (e.phase === "envoi" || e.phase === "en_attente") return null;
  return { phase: "envoi" };
}

const PERIME = /texte a changé/i;

export function appliquerResultat(_: EtatEnvoi, r: ResultatEnvoi): EtatEnvoi {
  switch (r.statut) {
    case "envoyee":
    case "deja_envoyee":
      return { phase: "en_attente", id: r.id };
    case "incertaine":
      return { phase: "incertaine", id: r.id };
    case "refusee":
      return PERIME.test(r.raison)
        ? { phase: "refusee", raison: r.raison, perimee: true }
        : { phase: "refusee", raison: r.raison };
  }
}

export function libelleEnvoi(e: EtatEnvoi): string {
  switch (e.phase) {
    case "repos":
      return "";
    case "envoi":
      return "Envoi en cours…";
    case "en_attente":
      return "En attente de prise en compte. Le moteur n'a pas encore répondu.";
    case "incertaine":
      return "L'envoi est incertain : on ne sait pas s'il est arrivé. Tu peux réessayer, rien ne sera envoyé deux fois.";
    case "refusee":
      return `Refusé : ${e.raison}`;
  }
}
