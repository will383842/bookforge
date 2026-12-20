/**
 * LES ARRÊTS D'ARGENT : un run arrêté par la garde pour `plafond`, `plafond_absent`,
 * ou `modele_sans_prix` ne repart JAMAIS seul.
 *
 * Une fenêtre Claude fermée se rouvre toute seule : le run attend (`paused_quota`) et le battement
 * le réveille. Un plafond ne se rouvre pas : le réveiller ne ferait que redemander une réserve
 * refusée, et le jour où le plafond change, repayer sans que personne l'ait décidé. Ces trois
 * motifs mettent donc le run en `paused_user` (aucun réveil), avec le motif écrit dans la raison
 * de pause. `reserve_impossible` (base en panne), `echeance` et `commande_en_attente` (un passage GitHub
 * s'arrête pour le suivant, D-184) restent des attentes réveillables : le relais reprend.
 */

import { BookForgeError } from "@bookforge/shared";
import type { MotifGarde } from "@bookforge/llm";

export const MOTIFS_ARRET_DUR: ReadonlySet<MotifGarde> = new Set<MotifGarde>([
  "plafond",
  "plafond_absent",
  "modele_sans_prix",
]);

export function estArretDur(motif: unknown): motif is MotifGarde {
  return typeof motif === "string" && MOTIFS_ARRET_DUR.has(motif as MotifGarde);
}

export function statutDePause(motif: unknown): "paused_quota" | "paused_user" {
  return estArretDur(motif) ? "paused_user" : "paused_quota";
}

/** La raison de pause enregistrée : le motif, le message, et le fait qu'il faut agir à la main. */
export function phraseArretArgent(motif: MotifGarde, message: string): string {
  return `Arrêt d'argent (${motif}) : ${message} Pas de reprise automatique : reprends à la main une fois le réglage fait.`;
}

/** Erreur de quota qui GARDE le motif de la garde (sans lui, l'arrêt dur passerait pour une attente). */
export function erreurQuota(
  message: string,
  details: Record<string, unknown>,
  failure: { kind?: string; motif?: string | undefined },
): BookForgeError {
  return new BookForgeError("LLM_QUOTA_REACHED", message, {
    ...details,
    ...(failure.motif === undefined ? {} : { motifGarde: failure.motif }),
  });
}

/** Le motif porté par une erreur de quota, s'il y en a un. */
export function motifDeLErreur(erreur: unknown): MotifGarde | undefined {
  if (!(erreur instanceof BookForgeError)) return undefined;
  const motif = erreur.details["motifGarde"];
  return typeof motif === "string" ? (motif as MotifGarde) : undefined;
}
