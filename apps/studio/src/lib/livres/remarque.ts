/**
 * Une remarque écrite n'est jamais perdue : gardée localement tant que l'envoi n'a pas réussi
 * (règle 5). La clé porte l'empreinte lue, pour qu'une remarque ne revienne pas sur un texte
 * qui a changé. Le stockage peut manquer ou lever : on ne casse jamais l'écran pour cela.
 */
type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;

export function cleRemarque(livre: string, cible: string, empreinte: string): string {
  return `bookforge:remarque:${livre}:${cible}:${empreinte.slice(0, 16)}`;
}

export function garderRemarque(s: Stockage, cle: string, texte: string): void {
  try {
    s?.setItem(cle, texte);
  } catch {
    // Pas de stockage : la remarque reste à l'écran, c'est tout.
  }
}

export function lireRemarque(s: Stockage, cle: string): string | null {
  try {
    return s?.getItem(cle) ?? null;
  } catch {
    return null;
  }
}

export function effacerRemarque(s: Stockage, cle: string): void {
  try {
    s?.removeItem(cle);
  } catch {
    // Rien à faire.
  }
}
