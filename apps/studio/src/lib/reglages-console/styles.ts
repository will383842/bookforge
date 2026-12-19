/**
 * LES CARTES DE STYLES de l'écran « Styles d'écriture » (tâche 3.8i, point 3).
 *
 * Le registre central des profils de narration viendra de la tâche 4a.3 ; en attendant, ce
 * fichier est la seule liste de l'écran (DECISIONS.md). Les noms servent UNIQUEMENT à
 * l'écran de Will : ni les descriptions ni les exemples ne les citent, et aucun exemple
 * n'est un extrait de livre : chacun est écrit pour l'outil, sur un sujet inventé.
 */
export interface CarteStyle {
  id: string;
  /** Nom affiché à Will seulement. */
  nom: string;
  description: string;
  /** Exemple court, écrit pour l'outil. */
  exemple: string;
  origineExemple: "ecrit-pour-l-outil";
}

export const STYLES: readonly CarteStyle[] = [
  {
    id: "williams-jullin",
    nom: "Williams Jullin",
    description:
      "Ta propre voix : phrases courtes, tutoiement, une histoire vécue avant chaque leçon, ton chaleureux et direct.",
    exemple:
      "Un soir, j'ai fermé l'ordinateur sans rien avoir fini. Ce n'était pas de la paresse : je ne savais plus par où commencer. Alors j'ai écrit une seule ligne sur un papier. Le lendemain, c'est elle qui m'a remis au travail.",
    origineExemple: "ecrit-pour-l-outil",
  },
  {
    id: "offre-directe",
    nom: "Alex Hormozi",
    description:
      "Direct et chiffré : une promesse nette, des exemples de calcul, des listes courtes, aucune formule pour adoucir.",
    exemple:
      "Tu veux plus de clients ? Compte d'abord ceux que tu perds. Si dix personnes demandent un prix et que deux disent oui, ton problème n'est pas la visibilité. C'est ce que tu réponds à la question « combien ça coûte ».",
    origineExemple: "ecrit-pour-l-outil",
  },
  {
    id: "parabole-argent",
    nom: "Père riche père pauvre",
    description:
      "Deux façons de voir la même situation, racontées par un récit simple, puis une règle à retenir.",
    exemple:
      "Deux voisins reçoivent la même somme un matin. Le premier change de voiture. Le second achète un petit outil qui lui rapporte chaque mois. Dix ans plus tard, la question n'est plus combien ils ont reçu, mais ce que chaque euro a fait ensuite.",
    origineExemple: "ecrit-pour-l-outil",
  },
  {
    id: "relations-humaines",
    nom: "Comment se faire des amis",
    description:
      "Des principes très courts, chacun prouvé par une petite scène du quotidien, avec un conseil à essayer dès aujourd'hui.",
    exemple:
      "À la boulangerie, la vendeuse sert quarante personnes par heure. Un matin, un client lui demande comment se passe sa journée, et attend la réponse. Elle sourit pour la première fois. Essaie demain : pose une question, puis écoute vraiment.",
    origineExemple: "ecrit-pour-l-outil",
  },
  {
    id: "methode-lente",
    nom: "L'autoroute du millionnaire",
    description:
      "Un raisonnement en étapes, qui démonte une croyance courante avant de proposer un autre chemin, avec des mots de tous les jours.",
    exemple:
      "On t'a dit : travaille dur et patiente. Regarde le chemin qu'on te montre. Il est long, bondé, et chacun y avance à la même vitesse. Demande-toi plutôt : quelle route personne ne prend, et pourquoi ?",
    origineExemple: "ecrit-pour-l-outil",
  },
];

/**
 * « Ajouter un livre modèle » reste masqué : le moteur ne sait pas encore lire un livre
 * modèle (aucun bouton factice, consigne 3.8i point 3).
 */
export const AJOUT_LIVRE_MODELE_DISPONIBLE = false as boolean;
