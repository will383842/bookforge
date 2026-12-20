// 3.8k (D-178) : règle partagée par l'écran et le serveur ; à part pour ne pas charger zod au navigateur.

/**
 * La pause ne vaut que pour une écriture qui tourne. L'arrêt vaut aussi pour une écriture en
 * pause : sans lui, et sans « Reprendre », un ancien livre en pause ne pourrait plus être clos.
 */
const STATUTS_PERMIS: Record<"pause" | "arret", readonly string[]> = {
  pause: ["running"],
  arret: ["running", "paused_user", "paused_quota"],
};

export function gestePermis(geste: "pause" | "arret", statut: string): boolean {
  return STATUTS_PERMIS[geste].includes(statut);
}
