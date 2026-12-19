/**
 * Lecture de la fiche Amazon d'un livre (fichier Markdown écrit par le moteur).
 *
 * Format lu : une section `## Nom du champ`, puis le texte du champ jusqu'à la section
 * suivante. Les noms reconnus (« Titre », « 7 mots-clés », « 3 catégories »…) sortent dans
 * l'ordre du formulaire d'Amazon, quel que soit l'ordre du fichier. Le texte est rendu AU
 * CARACTÈRE PRÈS : seuls les retours à la ligne Windows sont ramenés à `\n`, et les lignes
 * vides au début et à la fin du champ sont retirées.
 *
 * Limites : seul ce que le dépôt affirme est donné comme confirmé (titre et sous-titre,
 * 200 signes : `packages/fabrication/src/kit/kdp-kit.ts`). Toutes les autres restent
 * « à confirmer » : aucun chiffre n'est inventé.
 */

export type Limite = { statut: "confirmee"; max: number } | { statut: "a_confirmer" };

export interface ChampFiche {
  cle: string;
  nom: string;
  valeur: string;
  /** Mots-clés et catégories : un élément par case du formulaire, sinon `null`. */
  elements: string[] | null;
  /** Nombre d'éléments attendus par Amazon (7 mots-clés, 3 catégories), sinon `null`. */
  attendu: number | null;
  nombre: number;
  limite: Limite;
  depasse: boolean;
}

export interface FicheLue {
  champs: ChampFiche[];
  /** Noms (en français) des champs du formulaire absents de la fiche. */
  manquants: string[];
}

interface Modele {
  cle: string;
  nom: string;
  limite: Limite;
  attendu: number | null;
  /** Noms de section reconnus, sans accents ni majuscules. */
  alias: string[];
}

const A_CONFIRMER: Limite = { statut: "a_confirmer" };

/** L'ordre du formulaire de KDP : détails du livre, puis mots-clés et catégories, puis prix. */
const MODELES: Modele[] = [
  {
    cle: "titre",
    nom: "Titre",
    limite: { statut: "confirmee", max: 200 },
    attendu: null,
    alias: ["titre"],
  },
  {
    cle: "sous-titre",
    nom: "Sous-titre",
    limite: { statut: "confirmee", max: 200 },
    attendu: null,
    alias: ["sous-titre", "sous titre"],
  },
  { cle: "auteur", nom: "Auteur", limite: A_CONFIRMER, attendu: null, alias: ["auteur"] },
  {
    cle: "description",
    nom: "Description",
    limite: A_CONFIRMER,
    attendu: null,
    alias: ["description"],
  },
  {
    cle: "mots-cles",
    nom: "Mots-clés",
    limite: A_CONFIRMER,
    attendu: 7,
    alias: ["mots-cles", "mots cles", "7 mots-cles", "7 mots cles"],
  },
  {
    cle: "categories",
    nom: "Catégories",
    limite: A_CONFIRMER,
    attendu: 3,
    alias: ["categories", "3 categories"],
  },
  {
    cle: "prix",
    nom: "Prix conseillé",
    limite: A_CONFIRMER,
    attendu: null,
    alias: ["prix", "prix conseille", "prix conseilles"],
  },
];

const sansAccents = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Nombre de caractères tels que l'œil les compte : un caractère Unicode = 1. */
export function compterCaracteres(texte: string): number {
  return Array.from(texte).length;
}

function decouperElements(valeur: string): string[] {
  const lignes = valeur
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
  const brut =
    lignes.length > 1
      ? lignes.map((l) => l.replace(/^[-*•]\s+/, ""))
      : (lignes[0] ?? "").split(/\s+[·•|]\s+|\s*;\s*|\s*,\s*/);
  return brut.map((x) => x.trim()).filter((x) => x !== "");
}

function sections(texte: string): { nom: string; corps: string }[] {
  const lignes = texte.replace(/\r\n?/g, "\n").split("\n");
  const sortie: { nom: string; lignes: string[] }[] = [];
  for (const ligne of lignes) {
    const m = /^##\s+(.+?)\s*#*\s*$/.exec(ligne);
    if (m !== null && !ligne.startsWith("###")) sortie.push({ nom: m[1]!, lignes: [] });
    else if (sortie.length > 0) sortie[sortie.length - 1]!.lignes.push(ligne);
  }
  return sortie.map((s) => ({
    nom: s.nom,
    corps: s.lignes.join("\n").replace(/^\n+/, "").replace(/\n+$/, ""),
  }));
}

export function analyserFiche(texte: string): FicheLue {
  const lues = sections(texte);
  const pris = new Set<number>();
  const champs: ChampFiche[] = [];
  const manquants: string[] = [];

  const construire = (cle: string, nom: string, valeur: string, m: Modele | null): ChampFiche => {
    const limite = m?.limite ?? A_CONFIRMER;
    const nombre = compterCaracteres(valeur);
    const elements = m !== null && m.attendu !== null ? decouperElements(valeur) : null;
    return {
      cle,
      nom,
      valeur,
      elements,
      attendu: m?.attendu ?? null,
      nombre,
      limite,
      depasse: limite.statut === "confirmee" && nombre > limite.max,
    };
  };

  for (const m of MODELES) {
    const i = lues.findIndex((s, idx) => !pris.has(idx) && m.alias.includes(sansAccents(s.nom)));
    if (i < 0) {
      manquants.push(m.nom);
      continue;
    }
    pris.add(i);
    champs.push(construire(m.cle, m.nom, lues[i]!.corps, m));
  }
  // Un livre sans aucune section reconnue n'a pas de fiche : pas de liste de « manquants ».
  if (champs.length === 0 && lues.length === 0) return { champs: [], manquants: [] };

  let n = 0;
  lues.forEach((s, idx) => {
    if (pris.has(idx)) return;
    n += 1;
    champs.push(construire(`autre-${n}`, s.nom, s.corps, null));
  });
  return { champs, manquants };
}
