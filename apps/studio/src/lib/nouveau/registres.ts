/**
 * LES CHOIX PROPOSÉS PAR L'ASSISTANT « NOUVEAU LIVRE » (tâche 3.8d).
 *
 * CE MODULE EST PUR et sans dépendance : le navigateur l'importe. Les bornes de longueur et
 * les moules sont GARDÉS par `registres.test.ts` contre `@bookforge/shared` (la source de
 * vérité) : si le moteur change une borne, le test devient rouge au lieu de laisser l'écran
 * proposer une valeur que le moteur refuserait.
 *
 * Les six types et les cinq styles prêts viennent de CORRECTIONS.md (remarque de Will du
 * 19/12). Le registre partagé des types et des styles appartient aux tâches 4a.1 et 4a.3 et
 * n'existe pas encore : ce fichier est le SEUL endroit à remplacer quand il sera livré
 * (voir DECISIONS.md). Les noms de livres ne servent qu'à l'écran de Will : la commande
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

export interface StylePret {
  readonly cle: string;
  readonly libelle: string;
  readonly description: string;
  /** Exemple court, écrit pour l'outil : aucun extrait d'un livre protégé. */
  readonly exemple: string;
}

export const STYLES_PRETS: readonly StylePret[] = [
  {
    cle: "williams-jullin",
    libelle: "Williams Jullin",
    description: "Facile à lire, direct, des histoires, une leçon claire.",
    exemple:
      "J'ai frappé à sa porte un mardi. Il n'a pas ouvert. Ce jour-là, j'ai compris une chose : on ne vend pas à une porte, on vend à quelqu'un.",
  },
  {
    cle: "direct-et-chiffre",
    libelle: "Direct et chiffré",
    description: "Dans l'esprit d'Alex Hormozi. Phrases courtes, calculs simples.",
    exemple:
      "Dix appels. Trois réponses. Un client. Tu veux deux clients ? Passe vingt appels. Le reste, on l'améliore après.",
  },
  {
    cle: "dialogue-qui-enseigne",
    libelle: "Dialogue qui enseigne",
    description: "Dans l'esprit de « Père riche, père pauvre ».",
    exemple:
      "« Pourquoi tu travailles ? » me demanda-t-il. « Pour l'argent. » Il sourit. « Alors on va commencer par là. »",
  },
  {
    cle: "chaleureux",
    libelle: "Chaleureux",
    description: "Dans l'esprit de « Comment se faire des amis ».",
    exemple:
      "Elle connaissait le prénom de chaque client. Pas par méthode. Parce que ça lui faisait plaisir, et que ça se voyait.",
  },
  {
    cle: "franc-qui-bouscule",
    libelle: "Franc, qui bouscule",
    description: "Dans l'esprit de « L'autoroute du millionnaire ».",
    exemple:
      "On t'a dit d'attendre. Attendre quoi ? Personne ne viendra te donner la permission de commencer.",
  },
];

/** Style « d'après un livre » : le titre et l'auteur saisis ne seront jamais cités. */
export const CLE_STYLE_MODELE = "d-apres-un-livre";

export const FORMATS_PAPIER: readonly { cle: string; libelle: string }[] = [
  { cle: "5x8", libelle: "5 × 8 pouces (12,7 × 20,3 cm), petit livre" },
  { cle: "5.5x8.5", libelle: "5,5 × 8,5 pouces (14 × 21,6 cm), le plus courant" },
  { cle: "6x9", libelle: "6 × 9 pouces (15,2 × 22,9 cm), grand format" },
];
export const FORMAT_PAPIER_DEFAUT = "5.5x8.5";

export const PLACES_AXION: readonly { cle: string; libelle: string }[] = [
  { cle: "fin", libelle: "À la fin, dans la page de l'auteur" },
  { cle: "introduction", libelle: "Dans l'introduction" },
  { cle: "au-fil-du-livre", libelle: "Au fil du livre, dans deux exemples au plus" },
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
