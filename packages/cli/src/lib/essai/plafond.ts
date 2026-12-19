/**
 * Plafond de dépense de l'essai, en dollars. Le contrôle se fait AVANT chaque appel, sur une
 * ESTIMATION : l'appel qui dépasserait n'est pas lancé. Les tarifs sont approximatifs, par
 * intention de modèle (voir DECISIONS.md) ; quand l'appel rend ses jetons mesurés, la mesure
 * remplace l'estimation.
 */

export type Intention = "sonnet" | "opus";

/** Dollars par million de jetons : [entrée, sortie]. Valeurs prudentes (plutôt hautes). */
const TARIFS: Record<Intention, readonly [number, number]> = {
  sonnet: [3, 15],
  opus: [15, 75],
};

export function estimerCout(
  intention: Intention,
  caracteresPrompt: number,
  jetonsSortieEstimes: number,
): number {
  const [entree, sortie] = TARIFS[intention];
  const jetonsEntree = Math.ceil(caracteresPrompt / 3.5);
  return (jetonsEntree * entree + jetonsSortieEstimes * sortie) / 1_000_000;
}

export class Budget {
  #depense = 0;
  constructor(readonly plafond: number | undefined) {}

  get depense(): number {
    return this.#depense;
  }

  /** Vrai si l'appel estimé tient sous le plafond (toujours vrai sans plafond). */
  tient(estimation: number): boolean {
    return this.plafond === undefined || this.#depense + estimation <= this.plafond;
  }

  ajouter(montant: number): void {
    this.#depense += montant;
  }
}
