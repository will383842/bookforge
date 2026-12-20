/**
 * Correspondance entre ce que Will VOIT (texte rendu) et ce que le moteur LIT (source du
 * chapitre). Réservé au serveur : il lit le pivot par `@bookforge/shared`, qui n'a rien à
 * faire dans le navigateur. Le résultat est sérialisable et part en propriété au lecteur.
 */
import { construireBlocs, texteBrut } from "./blocs";

/** Un bloc de la source (séparé par une ligne vide) et le texte qu'il donne à l'écran. */
export interface Correspondance {
  source: string;
  rendu: string;
}

export interface AnalyseSource {
  /** Texte rendu de tout le chapitre (ce que la sélection du navigateur peut contenir). */
  rendu: string;
  paragraphes: Correspondance[];
}

export function analyserSource(source: string): AnalyseSource {
  const paragraphes: Correspondance[] = [];
  for (const brut of source.split(/\n{2,}/)) {
    const morceau = brut.trim();
    if (morceau.length === 0) continue;
    paragraphes.push({ source: morceau, rendu: texteBrut(construireBlocs(morceau).blocs) });
  }
  return { rendu: texteBrut(construireBlocs(source).blocs), paragraphes };
}
