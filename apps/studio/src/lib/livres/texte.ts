/**
 * Un texte de livre s'affiche toujours comme du texte (cadre commun, point 14). Cette
 * fonction découpe en blocs que React rend en nœuds de texte : jamais de HTML inséré.
 * Titres (« # »), listes (« - ») et paragraphes seulement.
 */
export type BlocTexte =
  | { type: "titre"; texte: string }
  | { type: "paragraphe"; texte: string }
  | { type: "liste"; elements: string[] };

export function blocsDeTexte(texte: string): BlocTexte[] {
  const blocs: BlocTexte[] = [];
  for (const brut of texte.replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const bloc = brut.trim();
    if (bloc === "") continue;
    const lignes = bloc.split("\n");
    if (lignes.every((l) => /^[-*] /.test(l))) {
      blocs.push({ type: "liste", elements: lignes.map((l) => l.slice(2).trim()) });
    } else if (lignes.length === 1 && /^#{1,3} /.test(bloc)) {
      blocs.push({ type: "titre", texte: bloc.replace(/^#{1,3} /, "").trim() });
    } else {
      blocs.push({ type: "paragraphe", texte: bloc });
    }
  }
  return blocs;
}
