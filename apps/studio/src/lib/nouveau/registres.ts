/**
 * LES CHOIX PROPOSÉS PAR L'ASSISTANT « NOUVEAU LIVRE » (tâche 3.8d).
 *
 * CE MODULE EST PUR et sans dépendance : le navigateur l'importe. Les bornes de longueur et
 * les moules sont GARDÉS par `registres.test.ts` contre `@bookforge/shared` (la source de
 * vérité) : si le moteur change une borne, le test devient rouge au lieu de laisser l'écran
 * proposer une valeur que le moteur refuserait.
 *
 * Les six types viennent de CORRECTIONS.md (remarque de Will du 19/12). Les styles viennent
 * du registre commun (`packages/shared/src/questionnaire/styles.ts`) par
 * `styles-presentation.ts`. Les noms de livres ne servent qu'à l'écran de Will : la commande
 * porte seulement des clés.
 */

/** Bornes du nombre de mots, identiques à `TARGET_WORDS_MIN/MAX` du moteur (test de garde). */
export const BORNES_LONGUEUR = { min: 5_000, max: 50_000 } as const;
export const LONGUEUR_DEFAUT = 25_000;
/** Plafond proposé par défaut pour le livre (CONSOLE.md, question 6) : 60 $. */
export const PLAFOND_DEFAUT_CENTIMES = 6000;
export const PLAFOND_MIN_CENTIMES = 100;

export interface TypeLivre {
  readonly cle: string;
  readonly libelle: string;
  readonly description: string;
  readonly exemple: string;
  /** Clé du moule existant qui règle la construction (`MOLD_KEYS` du moteur). */
  readonly moule: string;
}

export const TYPES_LIVRE: readonly TypeLivre[] = [
  {
    cle: "histoires-et-lecons",
    libelle: "Histoires et leçons",
    description: "Une histoire simple, puis ce qu'elle apprend.",
    exemple: "Comme « Père riche, père pauvre »",
    moule: "essai",
  },
  {
    cle: "principes-de-vie",
    libelle: "Principes de vie",
    description: "Des règles claires, prouvées par des exemples vrais.",
    exemple: "Comme « Comment se faire des amis »",
    moule: "essai",
  },
  {
    cle: "business-direct",
    libelle: "Business direct",
    description: "Des méthodes concrètes pour vendre et grandir.",
    exemple: "Comme les livres d'Alex Hormozi",
    moule: "guide",
  },
  {
    cle: "changer-sa-facon-de-voir",
    libelle: "Changer sa façon de voir",
    description: "Casser une idée reçue, montrer un autre chemin.",
    exemple: "Comme « L'autoroute du millionnaire »",
    moule: "essai",
  },
  {
    cle: "guide-pratique",
    libelle: "Guide pratique",
    description: "Apprendre à faire, pas à pas.",
    exemple: "Des exercices à chaque chapitre",
    moule: "guide",
  },
  {
    cle: "histoire-vraie",
    libelle: "Histoire vraie",
    description: "Ton parcours, ou celui de quelqu'un.",
    exemple: "Racontée dans l'ordre",
    moule: "essai",
  },
];

/**
 * Styles et formats de papier : UNE liste chacun, hors de ce fichier (`../styles-presentation`
 * et `../papiers`), partagée avec la page Réglages et la page Styles.
 */
export { CLE_STYLE_MODELE } from "../styles-presentation";
export { FORMATS_PAPIER, FORMAT_PAPIER_DEFAUT } from "../papiers";

/**
 * Les places d'Axion-IA.com sont celles du bref (`BRIEF_PLACES_MARQUE`, D-189) : l'assistant
 * envoie la clé choisie telle quelle. « aucune » n'est pas une place : c'est la case éteinte.
 */
export const PLACES_AXION: readonly { cle: "fin" | "livre"; libelle: string }[] = [
  { cle: "fin", libelle: "À la fin, dans la page de l'auteur" },
  { cle: "livre", libelle: "Dans tout le livre, au fil des chapitres" },
];

export const PAIEMENTS: readonly {
  cle: "credits_api" | "forfait_max";
  libelle: string;
  aide: string;
}[] = [
  {
    cle: "credits_api",
    libelle: "Crédits API",
    aide: "Tu paies ce que le livre consomme, jamais plus que ton plafond.",
  },
  {
    cle: "forfait_max",
    libelle: "Forfait Max",
    aide: "Le livre utilise ton forfait. Il peut s'arrêter quand ta limite est atteinte.",
  },
];
