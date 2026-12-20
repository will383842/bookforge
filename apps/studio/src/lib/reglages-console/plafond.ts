/**
 * Un plafond saisi en dollars → centimes ENTIERS, ou `null` si la saisie n'est pas un
 * montant. Règle stricte : chiffres, puis au plus deux décimales après « , » ou « . ».
 * Jamais « 1e3 », « 0x10 », « +5 », « 1 000 » : `Number()` les accepterait.
 */
export function centimesDepuisTexte(texte: string): number | null {
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(texte.trim());
  if (m === null) return null;
  const decimales = (m[2] ?? "").padEnd(2, "0");
  return Number(m[1]) * 100 + Number(decimales);
}
