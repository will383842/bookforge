/** Montants saisis en dollars, convertis en centimes ENTIERS sans passer par un flottant. */

const SAISIE = /^(\d{1,6})(?:[.,](\d{1,2}))?$/;

/** « 60 » → 6000 ; « 12,50 » → 1250. Saisie invalide : `null`. */
export function dollarsVersCentimes(saisie: string): number | null {
  const m = SAISIE.exec(saisie.trim());
  if (m === null) return null;
  const entier = Number(m[1]);
  const reste = (m[2] ?? "").padEnd(2, "0");
  const centimes = entier * 100 + Number(reste);
  return centimes <= 100_000_000 ? centimes : null;
}
