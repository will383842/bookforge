/**
 * Lecture de la fiche Amazon d'un livre (fichier Markdown écrit par le moteur).
 *
 * FORMAT DE LA FICHE (le moteur s'y aligne ; il n'était défini nulle part avant) :
 *   - un fichier Markdown, une section par champ : `## Nom du champ`, puis le texte du champ
 *     jusqu'à la section suivante ;
 *   - noms reconnus : Titre, Sous-titre, Auteur, Description, Mots-clés (ou « 7 mots-clés »),
 *     Catégories (ou « 3 catégories »), Prix conseillé ; casse et accents sans importance ;
 *   - seuls ces noms ouvrent une section : toute autre ligne `## …` reste DANS le texte du
 *     champ en cours (rien n'est coupé) et déclenche un avertissement visible ;
 *   - mots-clés et catégories : une ligne par élément (puces `-` ou `*` permises), ou une
 *     seule ligne séparée par `·` ou `|`. La virgule et le point-virgule NE séparent PAS :
 *     une catégorie d'Amazon en contient souvent (« Santé, forme et diététique »).
 * Les champs sortent dans l'ordre du formulaire d'Amazon, quel que soit l'ordre du fichier. Le texte est rendu AU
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
  /** Phrases à montrer : ce qui, dans la fiche, n'est pas au format attendu. */
  avertissements: string[];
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
      : (lignes[0] ?? "").split(/\s*[·•|]\s*/);
  return brut.map((x) => x.trim()).filter((x) => x !== "");
}

const NOMS_CONNUS = new Set(MODELES.flatMap((m) => m.alias));

interface Section {
  nom: string;
  corps: string;
  /** Lignes `## …` inconnues restées dans le texte de cette section. */
  inconnues: string[];
}

function sections(texte: string): { sections: Section[]; avant: string[] } {
  const lignes = texte.replace(/\r\n?/g, "\n").split("\n");
  const sortie: { nom: string; lignes: string[]; inconnues: string[] }[] = [];
  const avant: string[] = [];
  for (const ligne of lignes) {
    const m = /^##\s+(.+?)\s*#*\s*$/.exec(ligne);
    const titre = m !== null && !ligne.startsWith("###") ? m[1]! : null;
    if (titre !== null && NOMS_CONNUS.has(sansAccents(titre))) {
      sortie.push({ nom: titre, lignes: [], inconnues: [] });
    } else if (sortie.length > 0) {
      const courante = sortie[sortie.length - 1]!;
      courante.lignes.push(ligne);
      if (titre !== null) courante.inconnues.push(titre);
    } else if (titre !== null) {
      avant.push(titre);
    }
  }
  return {
    avant,
    sections: sortie.map((s) => ({
      nom: s.nom,
      inconnues: s.inconnues,
      corps: s.lignes.join("\n").replace(/^\n+/, "").replace(/\n+$/, ""),
    })),
  };
}

export function analyserFiche(texte: string): FicheLue {
  const { sections: lues, avant } = sections(texte);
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
  if (champs.length === 0) return { champs: [], manquants: [], avertissements: [] };

  const avertissements: string[] = [];
  for (const nom of avant) {
    avertissements.push(
      `La section « ${nom} » n'est pas un champ connu et n'est pas copiable : elle est ignorée.`,
    );
  }
  lues.forEach((s) => {
    for (const nom of s.inconnues) {
      avertissements.push(
        `Le champ « ${s.nom} » contient une ligne « ## ${nom} » : elle est gardée dans le texte copié. Vérifie qu'elle en fait bien partie.`,
      );
    }
  });
  return { champs, manquants, avertissements };
}
