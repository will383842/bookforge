/**
 * REGISTRE DES LANGUES (tâche L1, docs/chantiers/2026-12-19/LANGUES.md).
 *
 * Une seule table dit, pour chaque langue qu'un livre peut avoir : comment elle s'écrit
 * (guillemets, espaces avant la ponctuation, tiret de dialogue, nombres, capitales des
 * titres), comment s'appellent les parties fixes d'un livre, de combien le texte s'allonge
 * ou se raccourcit par rapport au français, et ce qu'on sait de son accueil par Amazon.
 *
 * RÈGLES DE LA TABLE
 * - Une langue valide mais ABSENTE de la table n'hérite JAMAIS des règles d'une autre :
 *   `chercherLangue` répond « règles à préparer ». Deviner les règles anglaises pour un
 *   texte norvégien, c'est publier des fautes que personne ne relira.
 * - Aucune exception brute : un code mal formé donne aussi un résultat typé.
 * - L'état de preuve est honnête. « vérifié » exige une source et une date. Les supports
 *   Amazon ne sont confirmés par aucune page lue dans ce dépôt : tout est « à confirmer ».
 * - Les règles typographiques et les libellés sont des usages courants des éditeurs de
 *   chaque langue ; ils ne remplacent pas la lecture d'un natif (LANGUES.md, L10).
 */

/** Espace insécable pleine. */
const NBSP = "\u00A0";
/** Espace fine insécable. */
const FINE = "\u202F";

export type SensEcriture = "ltr" | "rtl";

/** Capitales des titres : phrase = seule la première lettre ; titre = chaque mot plein ;
 * phrase-noms = la première lettre et tous les noms (allemand). */
export type CapitalesTitres = "phrase" | "titre" | "phrase-noms";

export type PreuveLangue =
  | { readonly etat: "verifie"; readonly source: string; readonly date: string }
  | { readonly etat: "a-confirmer" };

export interface GuillemetsLangue {
  readonly ouvrant: string;
  readonly fermant: string;
  readonly ouvrantImbrique: string;
  readonly fermantImbrique: string;
  /** Espace posée DANS les guillemets (après l'ouvrant, avant le fermant) ; vide si aucune. */
  readonly espaceInterne: string;
}

export interface ReglesTypographie {
  readonly guillemets: GuillemetsLangue;
  /** Espace posée devant `;` `!` `?` ; vide = aucune (celles qui traînent sont retirées). */
  readonly espaceAvantPonctuationHaute: string;
  /** Espace posée devant `:` ; vide = aucune. */
  readonly espaceAvantDeuxPoints: string;
  /** Tiret qui ouvre une réplique, ou null si la langue met les répliques entre guillemets. */
  readonly tiretDialogue: string | null;
  readonly separateursNombres: { readonly decimal: string; readonly milliers: string };
  readonly capitalesTitres: CapitalesTitres;
}

export interface LibellesLangue {
  readonly sommaire: string;
  readonly chapitre: string;
  readonly aPropos: string;
  readonly sources: string;
  readonly resume: string;
}

export interface SupportsAmazon {
  readonly ebook: boolean;
  readonly broche: boolean;
  readonly preuve: PreuveLangue;
}

export interface LangueRegistre {
  /** Code BCP 47, tel qu'il est écrit dans `Book.locales`. */
  readonly code: string;
  readonly nomFrancais: string;
  readonly nomDansLaLangue: string;
  readonly sensEcriture: SensEcriture;
  readonly typographie: ReglesTypographie;
  readonly libelles: LibellesLangue;
  /** Longueur habituelle du texte par rapport au français (1 = pareil). Estimation à
   * mesurer sur de vrais livres : elle sert à prévoir un coût, pas à juger une traduction. */
  readonly allongement: { readonly facteur: number; readonly estime: true };
  readonly amazon: SupportsAmazon;
}

const A_CONFIRMER: PreuveLangue = { etat: "a-confirmer" };

function guillemets(
  ouvrant: string,
  fermant: string,
  ouvrantImbrique: string,
  fermantImbrique: string,
  espaceInterne = "",
): GuillemetsLangue {
  return { ouvrant, fermant, ouvrantImbrique, fermantImbrique, espaceInterne };
}

const SANS_ESPACE = { espaceAvantPonctuationHaute: "", espaceAvantDeuxPoints: "" } as const;

export const LANGUES: readonly LangueRegistre[] = [
  {
    code: "fr",
    nomFrancais: "français",
    nomDansLaLangue: "français",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("«", "»", "“", "”", NBSP),
      espaceAvantPonctuationHaute: FINE,
      espaceAvantDeuxPoints: NBSP,
      tiretDialogue: "—",
      separateursNombres: { decimal: ",", milliers: FINE },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Sommaire",
      chapitre: "Chapitre",
      aPropos: "À propos de l’auteur",
      sources: "Sources",
      resume: "Résumé",
    },
    allongement: { facteur: 1, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "en",
    nomFrancais: "anglais",
    nomDansLaLangue: "English",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("“", "”", "‘", "’"),
      ...SANS_ESPACE,
      tiretDialogue: null,
      separateursNombres: { decimal: ".", milliers: "," },
      capitalesTitres: "titre",
    },
    libelles: {
      sommaire: "Contents",
      chapitre: "Chapter",
      aPropos: "About the Author",
      sources: "Sources",
      resume: "Summary",
    },
    allongement: { facteur: 0.9, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "de",
    nomFrancais: "allemand",
    nomDansLaLangue: "Deutsch",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("„", "“", "‚", "‘"),
      ...SANS_ESPACE,
      tiretDialogue: null,
      separateursNombres: { decimal: ",", milliers: "." },
      capitalesTitres: "phrase-noms",
    },
    libelles: {
      sommaire: "Inhaltsverzeichnis",
      chapitre: "Kapitel",
      // Forme neutre à l'écran ; le genre de l'auteur est une décision de la traduction.
      aPropos: "Über den Autor",
      sources: "Quellen",
      resume: "Zusammenfassung",
    },
    allongement: { facteur: 1.05, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "es",
    nomFrancais: "espagnol",
    nomDansLaLangue: "español",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("«", "»", "“", "”"),
      ...SANS_ESPACE,
      tiretDialogue: "—",
      separateursNombres: { decimal: ",", milliers: FINE },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Índice",
      chapitre: "Capítulo",
      aPropos: "Sobre el autor",
      sources: "Fuentes",
      resume: "Resumen",
    },
    allongement: { facteur: 1.05, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "it",
    nomFrancais: "italien",
    nomDansLaLangue: "italiano",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("«", "»", "“", "”"),
      ...SANS_ESPACE,
      tiretDialogue: "—",
      separateursNombres: { decimal: ",", milliers: "." },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Indice",
      chapitre: "Capitolo",
      aPropos: "Sull’autore",
      sources: "Fonti",
      resume: "Riassunto",
    },
    allongement: { facteur: 1, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "nl",
    nomFrancais: "néerlandais",
    nomDansLaLangue: "Nederlands",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("“", "”", "‘", "’"),
      ...SANS_ESPACE,
      tiretDialogue: null,
      separateursNombres: { decimal: ",", milliers: "." },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Inhoud",
      chapitre: "Hoofdstuk",
      aPropos: "Over de auteur",
      sources: "Bronnen",
      resume: "Samenvatting",
    },
    allongement: { facteur: 1.05, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    code: "pt-BR",
    nomFrancais: "portugais du Brésil",
    nomDansLaLangue: "português do Brasil",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("“", "”", "‘", "’"),
      ...SANS_ESPACE,
      tiretDialogue: "—",
      separateursNombres: { decimal: ",", milliers: "." },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Sumário",
      chapitre: "Capítulo",
      aPropos: "Sobre o autor",
      sources: "Fontes",
      resume: "Resumo",
    },
    allongement: { facteur: 1, estime: true },
    amazon: { ebook: true, broche: true, preuve: A_CONFIRMER },
  },
  {
    // Bokmål : « norvégien » dans les consignes. `no` est accepté comme alias.
    code: "nb",
    nomFrancais: "norvégien",
    nomDansLaLangue: "norsk bokmål",
    sensEcriture: "ltr",
    typographie: {
      guillemets: guillemets("«", "»", "‘", "’"),
      ...SANS_ESPACE,
      tiretDialogue: "–",
      separateursNombres: { decimal: ",", milliers: NBSP },
      capitalesTitres: "phrase",
    },
    libelles: {
      sommaire: "Innhold",
      chapitre: "Kapittel",
      aPropos: "Om forfatteren",
      sources: "Kilder",
      resume: "Sammendrag",
    },
    allongement: { facteur: 0.95, estime: true },
    // Ebook seulement : annoncé dans LANGUES.md, pas confirmé par une page Amazon lue.
    amazon: { ebook: true, broche: false, preuve: A_CONFIRMER },
  },
];

/** Codes que l'on accepte à la place du code du registre. */
const ALIAS: Readonly<Record<string, string>> = { no: "nb" };

/** BCP 47 simplifié : langue, puis sous-étiquettes alphanumériques de 1 à 8 caractères. */
const FORME_BCP47 = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,4}$/;

export type ResultatLangue =
  | { readonly statut: "trouvee"; readonly langue: LangueRegistre }
  | { readonly statut: "a-preparer"; readonly code: string; readonly message: string }
  | { readonly statut: "invalide"; readonly code: string; readonly message: string };

export function codeLangueValide(code: unknown): code is string {
  return typeof code === "string" && code.length <= 35 && FORME_BCP47.test(code);
}

/**
 * Cherche une langue dans le registre, sans jamais lever d'exception ni retomber sur une
 * autre langue. La casse est ignorée (`pt-br` = `pt-BR`).
 */
export function chercherLangue(code: unknown): ResultatLangue {
  if (!codeLangueValide(code)) {
    return {
      statut: "invalide",
      code: typeof code === "string" ? code.slice(0, 35) : "",
      message: "Ce code de langue n’est pas valide.",
    };
  }
  const minuscule = code.toLowerCase();
  const voulu = ALIAS[minuscule] ?? minuscule;
  const langue = LANGUES.find((l) => l.code.toLowerCase() === voulu);
  if (langue) return { statut: "trouvee", langue };
  return {
    statut: "a-preparer",
    code,
    message: `Les règles de cette langue (${code}) sont à préparer avant de l’utiliser.`,
  };
}

/** Les langues proposées, dans l'ordre du registre. */
export function codesLanguesConnues(): readonly string[] {
  return LANGUES.map((l) => l.code);
}
