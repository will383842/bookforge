/**
 * Le suivi d'un « À refaire » jusqu'à son issue (règle 7 : une commande envoyée n'est PAS un
 * résultat). Logique pure du formulaire des schémas ; testée sans navigateur.
 */
import { estEmpreintePerimee } from "./refus";

export type PhaseRefaire =
  | { phase: "repos" }
  | { phase: "envoi" }
  | { phase: "attente"; id: string }
  | { phase: "incertaine"; id: string }
  | { phase: "acceptee"; id: string }
  | { phase: "refusee_moteur"; id: string; raison: string }
  | { phase: "erreur"; raison: string; perimee: boolean };

export type RetourEnvoi =
  | { statut: "attente"; id: string }
  | { statut: "incertaine"; id: string }
  | { statut: "refusee"; raison: string };

export type RetourSuivi =
  | { statut: "en_attente" }
  | { statut: "acceptee" }
  | { statut: "refusee"; raison: string }
  | { statut: "inconnue" };

export function phaseApresEnvoi(r: RetourEnvoi): PhaseRefaire {
  switch (r.statut) {
    case "attente":
      return { phase: "attente", id: r.id };
    case "incertaine":
      return { phase: "incertaine", id: r.id };
    case "refusee":
      return { phase: "erreur", raison: r.raison, perimee: estEmpreintePerimee(r.raison) };
  }
}

/** Seule l'attente évolue : les phases finales ne bougent plus. */
export function phaseApresSuivi(courante: PhaseRefaire, suivi: RetourSuivi): PhaseRefaire {
  if (courante.phase !== "attente") return courante;
  if (suivi.statut === "acceptee") return { phase: "acceptee", id: courante.id };
  if (suivi.statut === "refusee") {
    return { phase: "refusee_moteur", id: courante.id, raison: suivi.raison };
  }
  return courante;
}

export const DELAI_MAX_MS = 30_000;
/** Au-delà, on arrête de lire : l'écran dit de revenir plus tard (pas de sondage sans fin). */
export const MAX_VERIFICATIONS = 60;

/** 4 s au début, puis de plus en plus espacé, jamais plus de 30 s. */
export function delaiSuivi(essai: number): number {
  return Math.min(DELAI_MAX_MS, 4_000 + Math.max(0, essai) * 2_000);
}
