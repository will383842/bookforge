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

/** Ce que le serveur sait du chapitre : voir `correspondance.ts` (ici, types seulement). */
export interface Analyse {
  rendu: string;
  paragraphes: ReadonlyArray<{ source: string; rendu: string }>;
}

export type Evaluation =
  | { statut: "ok"; passage: string }
  | { statut: "vide" }
  | { statut: "trop_long"; depasse: number }
  | { statut: "absent" }
  /** Vu à l'écran, mais absent de la source : la sélection traverse du gras, un lien, un terme de lexique. */
  | { statut: "balisage" }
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

/**
 * Le passage est cherché dans la SOURCE du chapitre : c'est elle que le moteur relira. Une
 * sélection qui n'y existe pas telle quelle mais qui est un bloc entier envoie le texte
 * source exact de ce bloc ; une sélection qui coupe du balisage est refusée (`balisage`).
 */
export function evaluerSelection(source: string, selection: string, analyse?: Analyse): Evaluation {
  const passage = normaliser(selection);
  if (passage.length === 0) return { statut: "vide" };
  if (passage.length > MAX_PASSAGE)
    return { statut: "trop_long", depasse: passage.length - MAX_PASSAGE };
  const texte = normaliser(source);
  const n = compterOccurrences(texte, passage);
  if (n > 1) return { statut: "repete", nombre: n };
  if (n === 1) return { statut: "ok", passage };
  if (analyse === undefined) return { statut: "absent" };
  const blocs = analyse.paragraphes.filter((p) => normaliser(p.rendu) === passage);
  const bloc = blocs[0];
  if (bloc !== undefined) {
    const brut = normaliser(bloc.source);
    const m = compterOccurrences(texte, brut);
    if (m === 1 && brut.length <= MAX_PASSAGE) return { statut: "ok", passage: brut };
    if (m > 1) return { statut: "repete", nombre: m };
    if (brut.length > MAX_PASSAGE)
      return { statut: "trop_long", depasse: brut.length - MAX_PASSAGE };
  }
  return compterOccurrences(normaliser(analyse.rendu), passage) > 0
    ? { statut: "balisage" }
    : { statut: "absent" };
}

const trop = (n: number): string => `${n} caractère${n > 1 ? "s" : ""} de trop`;

/** La phrase française qui dit à Will pourquoi sa sélection ne convient pas (`null` si elle convient). */
export function raisonSelection(
  e: ReturnType<typeof evaluerSelection>,
  nomChamp: string,
): string | null {
  switch (e.statut) {
    case "ok":
      return null;
    case "vide":
      return `Sélectionne d'abord ${nomChamp} dans le texte.`;
    case "trop_long":
      return `Le passage est trop long : ${trop(e.depasse)}. Sélectionne un passage plus court.`;
    case "absent":
      return "Ce passage n'est pas dans le chapitre affiché. Sélectionne-le à nouveau.";
    case "balisage":
      return "Ta sélection traverse de la mise en forme (gras, lien, terme du lexique). Choisis une phrase plus courte sans mise en forme, ou sélectionne le paragraphe entier.";
    case "repete":
      return `Ce passage apparaît ${e.nombre} fois dans le chapitre. Élargis ta sélection pour qu'il soit unique.`;
  }
}
