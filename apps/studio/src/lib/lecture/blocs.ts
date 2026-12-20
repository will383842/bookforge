/**
 * Du texte pivot d'un chapitre (Markdown + balises maison) vers des blocs SÉRIALISABLES, que
 * les composants rendent en éléments React. Aucun HTML n'est jamais construit : tout texte
 * du livre reste du texte (règle 14), y compris le HTML qu'un modèle aurait glissé.
 *
 * Les balises du moteur (`{{aretenir}}`, `{{encadre:…}}`, `{{action}}`, `{{lexique:…}}`,
 * `{{fig:…}}`) sont lues par `parsePivot` (strict). S'il refuse le texte, on retombe sur un
 * rendu simplifié : les balises sont retirées, le texte reste lisible, et `simplifie` le dit.
 */
import { parsePivot, type PivotNode } from "@bookforge/shared";

export type Enligne =
  | { t: "texte"; v: string }
  | { t: "fort"; v: string }
  | { t: "emph"; v: string }
  | { t: "code"; v: string }
  | { t: "lien"; v: string; href: string };

export type Bloc =
  | { type: "titre"; niveau: 1 | 2 | 3; enligne: Enligne[] }
  | { type: "paragraphe"; enligne: Enligne[] }
  | { type: "liste"; ordonnee: boolean; items: Enligne[][] }
  | { type: "citation"; enligne: Enligne[] }
  | { type: "separation" }
  | { type: "schema"; cle: string }
  | { type: "encadre"; titre: string; enfants: Bloc[] };

export interface ResultatBlocs {
  blocs: Bloc[];
  /** Vrai si le texte a été lu sans ses balises (balise cassée). */
  simplifie: boolean;
}

const TITRES_ENCADRE: Record<string, string> = {
  exemple: "Exemple",
  attention: "Attention",
  action: "À faire",
  citation: "Citation",
  exercice: "Exercice",
};

/** Liens : `https:` seulement, sans identifiant dans l'adresse. */
function lienSur(href: string): boolean {
  try {
    const u = new URL(href);
    return u.protocol === "https:" && u.username === "" && u.password === "";
  } catch {
    return false;
  }
}

/** Mise en forme en ligne : **gras**, *italique*, `code`, [texte](https://…). */
export function enligne(texte: string): Enligne[] {
  const sortie: Enligne[] = [];
  const motif = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let curseur = 0;
  let m: RegExpExecArray | null;
  const pousser = (v: string): void => {
    if (v.length > 0) sortie.push({ t: "texte", v });
  };
  while ((m = motif.exec(texte)) !== null) {
    pousser(texte.slice(curseur, m.index));
    curseur = m.index + m[0].length;
    if (m[1] !== undefined) sortie.push({ t: "fort", v: m[1] });
    else if (m[2] !== undefined) sortie.push({ t: "emph", v: m[2] });
    else if (m[3] !== undefined) sortie.push({ t: "code", v: m[3] });
    else if (m[4] !== undefined && m[5] !== undefined) {
      if (lienSur(m[5])) sortie.push({ t: "lien", v: m[4], href: m[5] });
      else pousser(m[0]);
    }
  }
  pousser(texte.slice(curseur));
  return sortie;
}

/** Markdown de blocs : titres, listes, citations, séparations, paragraphes. */
function markdown(source: string): Bloc[] {
  const blocs: Bloc[] = [];
  const lignes = source.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let liste: { ordonnee: boolean; items: string[] } | null = null;
  let citation: string[] = [];

  const fermer = (): void => {
    if (para.length > 0) blocs.push({ type: "paragraphe", enligne: enligne(para.join(" ")) });
    if (liste !== null)
      blocs.push({ type: "liste", ordonnee: liste.ordonnee, items: liste.items.map(enligne) });
    if (citation.length > 0) blocs.push({ type: "citation", enligne: enligne(citation.join(" ")) });
    para = [];
    liste = null;
    citation = [];
  };

  for (const brute of lignes) {
    const ligne = brute.trim();
    if (ligne === "") {
      fermer();
      continue;
    }
    const titre = /^(#{1,6})\s+(.+)$/.exec(ligne);
    if (titre?.[1] !== undefined && titre[2] !== undefined) {
      fermer();
      const niveau = Math.min(titre[1].length, 3) as 1 | 2 | 3;
      blocs.push({ type: "titre", niveau, enligne: enligne(titre[2]) });
      continue;
    }
    if (/^([-*_])(\s*\1){2,}$/.test(ligne)) {
      fermer();
      blocs.push({ type: "separation" });
      continue;
    }
    const puce = /^[-*+]\s+(.+)$/.exec(ligne);
    const num = /^\d+[.)]\s+(.+)$/.exec(ligne);
    const item = puce?.[1] ?? num?.[1];
    if (item !== undefined) {
      const ordonnee = num !== null;
      if (liste === null || liste.ordonnee !== ordonnee) {
        fermer();
        liste = { ordonnee, items: [] };
      }
      liste.items.push(item);
      continue;
    }
    const cite = /^>\s?(.*)$/.exec(ligne);
    if (cite?.[1] !== undefined) {
      if (para.length > 0 || liste !== null) fermer();
      citation.push(cite[1]);
      continue;
    }
    if (liste !== null || citation.length > 0) fermer();
    para.push(ligne);
  }
  fermer();
  return blocs;
}

/** Les nœuds texte voisins (et `lexique`, rendu comme son terme) forment un seul texte. */
function versBlocs(noeuds: PivotNode[]): Bloc[] {
  const blocs: Bloc[] = [];
  let tampon = "";
  const vider = (): void => {
    if (tampon.trim().length > 0) blocs.push(...markdown(tampon));
    tampon = "";
  };
  for (const n of noeuds) {
    if (n.type === "text") tampon += n.value;
    else if (n.type === "lexique") tampon += n.term;
    else {
      vider();
      if (n.type === "fig") blocs.push({ type: "schema", cle: n.figKey });
      else {
        const titre =
          n.type === "encadre"
            ? (TITRES_ENCADRE[n.variant] ?? "Encadré")
            : n.type === "aretenir"
              ? "À retenir"
              : "À faire";
        blocs.push({ type: "encadre", titre, enfants: versBlocs(n.children) });
      }
    }
  }
  vider();
  return blocs;
}

/** Retire toute balise `{{…}}` : dernier recours, jamais une balise visible. */
function sansBalises(texte: string): string {
  return texte.replace(/\{\{[^}]*\}\}/g, "").replace(/\{\{|\}\}/g, "");
}

export function construireBlocs(texte: string): ResultatBlocs {
  try {
    return { blocs: versBlocs(parsePivot(texte)), simplifie: false };
  } catch {
    return { blocs: markdown(sansBalises(texte)), simplifie: true };
  }
}

function brutEnligne(e: Enligne[]): string {
  return e.map((x) => x.v).join("");
}

/** Texte lisible d'une suite de blocs (ce que Will voit), paragraphes séparés par une ligne vide. */
export function texteBrut(blocs: readonly Bloc[]): string {
  const morceaux: string[] = [];
  for (const b of blocs) {
    switch (b.type) {
      case "titre":
      case "paragraphe":
      case "citation":
        morceaux.push(brutEnligne(b.enligne));
        break;
      case "liste":
        morceaux.push(b.items.map(brutEnligne).join("\n"));
        break;
      case "encadre":
        morceaux.push(texteBrut(b.enfants));
        break;
      default:
        break;
    }
  }
  return morceaux.join("\n\n");
}
