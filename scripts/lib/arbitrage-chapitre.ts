/**
 * La sélection des verdicts que `scripts/arbitrer-chapitre.ts` propose d'arbitrer.
 *
 * Pure, donc testable : en `clarte-1` (verdicts porteurs d'une empreinte) elle appelle LA MÊME
 * fonction que le tribunal et la page qualité du Studio (`verdictsArbitrables`, PR 64, deuxième
 * passage) ; sans empreinte, c'est la règle d'avant, au caractère près.
 */
import { verdictsArbitrables } from "@bookforge/shared";

export interface VerdictAArbitrer {
  id: string;
  judgeKey: string;
  loop: number;
  score: number;
  passed: boolean;
  humanOverride: boolean;
  textHash: string | null;
  createdAt?: Date;
}

/**
 * @param definitions clé de juge → bloquant (la définition du juge, pas le verdict)
 * @param empreinte empreinte du texte PRÉSENT de la cible (clarte-1) ; `undefined` si inconnue
 */
export function selectionnerArbitrables(
  verdicts: readonly VerdictAArbitrer[],
  definitions: ReadonlyMap<string, boolean>,
  empreinte: string | undefined,
): VerdictAArbitrer[] {
  const enClarte = verdicts.some((verdict) => verdict.textHash !== null);
  if (enClarte) {
    if (empreinte === undefined) return [];
    const bloquants = [...definitions].filter(([, bloquant]) => bloquant).map(([cle]) => cle);
    return verdictsArbitrables(verdicts, empreinte, bloquants);
  }
  // Règle d'avant : les refus d'un juge bloquant, non arbitrés, sur la DERNIÈRE boucle ; le plus
  // récent verdict de chaque juge.
  const derniereBoucle = verdicts.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  const retenus = new Map<string, VerdictAArbitrer>();
  for (const verdict of verdicts) {
    if (verdict.loop !== derniereBoucle || verdict.passed || verdict.humanOverride) continue;
    if (definitions.get(verdict.judgeKey) !== true) continue;
    if (!retenus.has(verdict.judgeKey)) retenus.set(verdict.judgeKey, verdict);
  }
  return [...retenus.values()];
}
