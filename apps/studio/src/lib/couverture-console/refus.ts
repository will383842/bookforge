/** Le texte du refus de la source quand le texte lu n'est plus le bon (`lib/source/commandes.ts`). */
export function estEmpreintePerimee(raison: string): boolean {
  return /a changé depuis ta lecture/.test(raison);
}
