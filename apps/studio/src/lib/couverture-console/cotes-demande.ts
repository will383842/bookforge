import type { Cotes } from "./controle-image";

/**
 * Lit les dimensions en PIXELS dans le texte de la demande d'image (« 3 900 × 2 850 px »).
 * Les millimètres sont ignorés. Rien de plausible : `null` — l'écran dit alors que les
 * proportions ne sont « pas vérifiées », il n'invente pas de cotes.
 */
const MOTIF =
  /(\d{1,3}(?:[\s\u00a0\u202f.]\d{3})+|\d{2,6})\s*[×xX]\s*(\d{1,3}(?:[\s\u00a0\u202f.]\d{3})+|\d{2,6})\s*(?:px|pixels)\b/i;

const nombre = (s: string): number => Number(s.replace(/[\s\u00a0\u202f.]/g, ""));

export function lireCotesDemande(texte: string): Cotes | null {
  const m = MOTIF.exec(texte);
  if (m === null) return null;
  const largeurPx = nombre(m[1] ?? "");
  const hauteurPx = nombre(m[2] ?? "");
  if (![largeurPx, hauteurPx].every((n) => Number.isInteger(n) && n >= 300 && n <= 20_000)) {
    return null;
  }
  return { largeurPx, hauteurPx };
}
