/**
 * Le passage sélectionné par Will : ce qui part dans la commande est le texte EXACT lu à
 * l'écran (accents, guillemets, espaces insécables conservés). Seules les ruptures de ligne
 * et les suites d'espaces ordinaires sont ramenées à une espace, des deux côtés, pour qu'une
 * sélection sur deux paragraphes retrouve son texte.
 */
export const MAX_PASSAGE = 2000;

/** Espaces ordinaires, tabulations et retours à la ligne ; PAS l'insécable ni l'insécable fine. */
const BLANCS = /[ \t\r\n]+/g;

export const normaliser = (t: string): string => t.replace(BLANCS, " ").trim();

export type Evaluation =
  | { statut: "ok"; passage: string }
  | { statut: "vide" }
  | { statut: "trop_long"; depasse: number }
  | { statut: "absent" }
  | { statut: "repete"; nombre: number };

export function compterOccurrences(texte: string, aiguille: string): number {
  if (aiguille.length === 0) return 0;
  let n = 0;
  let i = texte.indexOf(aiguille);
  while (i !== -1) {
    n += 1;
    i = texte.indexOf(aiguille, i + aiguille.length);
  }
  return n;
}

export function evaluerSelection(texteChapitre: string, selection: string): Evaluation {
  const passage = normaliser(selection);
  if (passage.length === 0) return { statut: "vide" };
  if (passage.length > MAX_PASSAGE)
    return { statut: "trop_long", depasse: passage.length - MAX_PASSAGE };
  const n = compterOccurrences(normaliser(texteChapitre), passage);
  if (n === 0) return { statut: "absent" };
  if (n > 1) return { statut: "repete", nombre: n };
  return { statut: "ok", passage };
}
