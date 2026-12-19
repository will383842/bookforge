/**
 * LA PRÉSENTATION DES STYLES pour le studio (tâche 3.8i) : nom affiché, description et
 * exemple court. UNE seule liste, lue par l'écran « Styles » ET par l'assistant « Nouveau
 * livre ».
 *
 * Les clés sont celles du registre commun `packages/shared/src/questionnaire/styles.ts`.
 * Ce module est importé par le navigateur : il n'importe pas `@bookforge/shared` (son index
 * tire le journal et d'autres modules serveur). Il garde donc ses clés en local, et
 * `styles-presentation.test.ts` devient ROUGE si une clé du registre n'a pas de présentation
 * ou si une présentation n'a plus de clé.
 *
 * Les noms ne servent qu'à l'écran de Will. Ni les descriptions ni les exemples ne citent un
 * auteur ou un titre ; aucun exemple n'est un extrait de livre. La commande ne porte que la
 * clé.
 */

export const CLE_STYLE_MODELE = "d-apres-un-livre" as const;

export interface PresentationStyle {
  readonly cle: string;
  /** Nom affiché à Will seulement. */
  readonly nom: string;
  readonly description: string;
  /** Exemple court, écrit pour l'outil. */
  readonly exemple: string;
}

export const STYLES_PRESENTES: readonly PresentationStyle[] = [
  {
    cle: "voix-de-l-auteur",
    nom: "Williams Jullin",
    description:
      "Ta propre voix : phrases courtes, tutoiement, une histoire vécue avant chaque leçon, ton chaleureux et direct.",
    exemple:
      "Un soir, j'ai fermé l'ordinateur sans rien avoir fini. Ce n'était pas de la paresse : je ne savais plus par où commencer. Alors j'ai écrit une seule ligne sur un papier. Le lendemain, c'est elle qui m'a remis au travail.",
  },
  {
    cle: "frontal-provocateur",
    nom: "Alex Hormozi",
    description:
      "Direct et chiffré : une promesse nette, des exemples de calcul, des listes courtes, aucune formule pour adoucir.",
    exemple:
      "Tu veux plus de clients ? Compte d'abord ceux que tu perds. Si dix personnes demandent un prix et que deux disent oui, ton problème n'est pas la visibilité. C'est ce que tu réponds à la question « combien ça coûte ».",
  },
  {
    cle: "fable-a-deux-mentors",
    nom: "Père riche, père pauvre",
    description:
      "Deux façons de voir la même situation, racontées par un récit simple, puis une règle à retenir.",
    exemple:
      "Deux voisins reçoivent la même somme un matin. Le premier change de voiture. Le second achète un petit outil qui lui rapporte chaque mois. Dix ans plus tard, la question n'est plus combien ils ont reçu, mais ce que chaque euro a fait ensuite.",
  },
  {
    cle: "anecdotes-bienveillantes",
    nom: "Comment se faire des amis",
    description:
      "Des principes très courts, chacun prouvé par une petite scène du quotidien, avec un conseil à essayer dès aujourd'hui.",
    exemple:
      "À la boulangerie, la vendeuse sert quarante personnes par heure. Un matin, un client lui demande comment se passe sa journée, et attend la réponse. Elle sourit pour la première fois. Essaie demain : pose une question, puis écoute vraiment.",
  },
  {
    cle: CLE_STYLE_MODELE,
    nom: "D'après un livre que tu donnes",
    description:
      "Tu donnes le titre et l'auteur d'un livre dont tu aimes le ton. Ils servent seulement à trouver le ton : ils ne sont jamais cités.",
    exemple:
      "On t'a dit : travaille dur et patiente. Regarde le chemin qu'on te montre. Il est long, bondé, et chacun y avance à la même vitesse. Demande-toi plutôt : quelle route personne ne prend, et pourquoi ?",
  },
];

export function presentationStyle(cle: string): PresentationStyle | undefined {
  return STYLES_PRESENTES.find((s) => s.cle === cle);
}

/** Les anciennes clés des deux listes d'avant, et la clé du registre commun qui les remplace. */
const ANCIENNES_CLES = new Map<string, string>([
  ["williams-jullin", "voix-de-l-auteur"],
  ["direct-et-chiffre", "frontal-provocateur"],
  ["dialogue-qui-enseigne", "fable-a-deux-mentors"],
  ["chaleureux", "anecdotes-bienveillantes"],
]);
/** Cette ancienne clé n'a plus d'équivalent : le choix est redemandé. */
const CLE_SANS_EQUIVALENT = "franc-qui-bouscule";

export interface CleStyleMigree {
  readonly cle: string | null;
  /** Vrai : l'ancien choix n'existe plus, l'écran demande de choisir à nouveau. */
  readonly aRechoisir: boolean;
}

/** Ne plante jamais : une clé actuelle, nulle ou inconnue est rendue telle quelle. */
export function migrerCleStyle(cle: string | null): CleStyleMigree {
  if (cle === null) return { cle, aRechoisir: false };
  if (cle === CLE_SANS_EQUIVALENT) return { cle: null, aRechoisir: true };
  return { cle: ANCIENNES_CLES.get(cle) ?? cle, aRechoisir: false };
}

/**
 * « Ajouter un livre modèle » reste masqué : le moteur ne sait pas encore lire un livre
 * modèle (aucun bouton factice, consigne 3.8i point 3).
 */
export const AJOUT_LIVRE_MODELE_DISPONIBLE = false as boolean;
