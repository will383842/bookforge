/**
 * Les profils de narration de démonstration (docs/03 §3, docs/10 §3).
 *
 * N.7 / docs/10 §3 : « descriptions analytiques, zéro extrait protégé ». Ces profils
 * décrivent des MÉCANIQUES d'écriture ; aucun ne cite ni ne reproduit le texte d'un
 * auteur réel, et `inspiredBy` reste une indication non contractuelle.
 */

import type { NarrationMechanics } from "@bookforge/shared";
import { narrationMechanicsSchema } from "@bookforge/shared";

export interface NarrationSeed {
  name: string;
  inspiredBy?: string;
  mechanics: NarrationMechanics;
}

export const NARRATION_SEEDS: readonly NarrationSeed[] = [
  {
    name: "Fable à deux mentors",
    mechanics: narrationMechanicsSchema.parse({
      structure:
        "Chaque chapitre s'ouvre sur une scène courte où un apprenant pose une question naïve à deux mentors qui ne sont pas d'accord ; l'exposé naît de leur désaccord, et se referme sur la synthèse que l'apprenant formule lui-même.",
      rhythm:
        "Alternance serrée : 150 à 250 mots de scène, puis 600 à 900 mots d'exposé, puis un retour de scène de 100 mots. Jamais deux exposés consécutifs sans scène.",
      readerRelation:
        "Le lecteur est l'apprenant : on ne lui explique pas, on répond à sa question. Adresse directe rare mais assumée aux moments de bascule.",
      devices: [
        "Désaccord fondé entre les deux mentors : chacun a raison sur un aspect",
        "La question naïve est toujours celle que le lecteur n'ose pas poser",
        "La synthèse est formulée par l'apprenant, jamais par le narrateur",
      ],
      avoids: [
        "Le mentor qui a toujours raison",
        "La scène décorative qui n'apporte pas l'objection du chapitre",
        "Le tutoiement du lecteur",
      ],
      analysisSources: ["Analyses publiques du dialogue socratique en vulgarisation"],
      recette: {
        ouverture:
          "Une courte scène où l'apprenant pose la question du chapitre à deux mentors en désaccord.",
        moteur:
          "Le désaccord entre les deux mentors : chacun a raison sur un aspect, et la réponse naît de ce désaccord.",
        histoiresParChapitre: { min: 1, max: 2 },
        placeDuPrincipe:
          "Le principe est nommé dès la première réponse d'un mentor, avant le développement.",
        fin: "L'apprenant redit la leçon avec ses mots, puis une action simple à faire.",
      },
    }),
  },
  {
    name: "Frontal provocateur",
    mechanics: narrationMechanicsSchema.parse({
      structure:
        "Chaque chapitre commence par une affirmation qui contredit le sens commun, puis démonte l'objection la plus forte avant de construire la démonstration. La nuance arrive en dernier, jamais en préambule.",
      rhythm:
        "Phrases courtes en ouverture (moins de 12 mots), amplitude croissante à mesure que l'argument se construit, retour au court pour la chute.",
      readerRelation:
        "Frontal et respectueux : on prête au lecteur l'objection, on ne la lui impose pas. Le « vous » est fréquent, jamais condescendant.",
      devices: [
        "Affirmation contre-intuitive en première ligne",
        "L'objection la plus forte est traitée avant les faciles",
        "Chute d'une seule phrase, sans reformulation",
      ],
      avoids: [
        "La provocation gratuite sans démonstration derrière",
        "Le sarcasme envers le lecteur ou une profession",
        "La nuance placée trop tôt, qui désamorce l'argument",
      ],
      analysisSources: ["Analyses publiques de l'essai polémique argumenté"],
      recette: {
        ouverture: "Une affirmation qui contredit le sens commun, en une phrase courte.",
        moteur:
          "L'objection la plus forte, démontée pas à pas, puis la démonstration qui s'en déduit.",
        histoiresParChapitre: { min: 0, max: 1 },
        placeDuPrincipe:
          "Le principe est posé dans la toute première phrase, la nuance vient en dernier.",
        fin: "Une chute d'une seule phrase, puis une action à faire dès aujourd'hui.",
      },
    }),
  },
  {
    name: "Anecdotes en rafale bienveillantes",
    mechanics: narrationMechanicsSchema.parse({
      structure:
        "Trois à cinq histoires courtes par chapitre, apparemment sans lien, dont le point commun n'apparaît qu'à la fin. Le concept est nommé après avoir été vécu trois fois.",
      rhythm:
        "Séquences de 200 à 400 mots par histoire, transitions d'une seule phrase, accélération sur les deux dernières.",
      readerRelation:
        "Chaleureux et complice : le narrateur se met en scène avec ses propres erreurs avant d'évoquer celles des autres.",
      devices: [
        "Le point commun révélé après coup, jamais annoncé",
        "Le narrateur s'inclut dans les erreurs racontées",
        "Une histoire par type de lecteur visé, pour que chacun s'y reconnaisse",
      ],
      avoids: [
        "L'anecdote invérifiable présentée comme un fait",
        "La morale explicite à la fin de chaque histoire",
        "L'accumulation sans révélation du fil conducteur",
      ],
      analysisSources: ["Analyses publiques du récit d'expérience en non-fiction grand public"],
      recette: {
        ouverture: "Une première histoire vécue, racontée avec une erreur du narrateur.",
        moteur: "Trois histoires courtes qui se répondent, dont le point commun est dit à la fin.",
        histoiresParChapitre: { min: 3, max: 5 },
        placeDuPrincipe:
          "Le principe est nommé après la troisième histoire, mais le sujet est annoncé tout de suite.",
        fin: "Le point commun des histoires, puis un petit geste à essayer cette semaine.",
      },
    }),
  },
  {
    name: "Williams Jullin",
    mechanics: narrationMechanicsSchema.parse({
      structure:
        "Une petite histoire ou un contraste entre deux façons de faire, puis la règle simple qu'on en tire, puis l'action à faire.",
      rhythm:
        "Phrases courtes, parfois très courtes. Une phrase un peu plus longue pour expliquer. Un paragraphe, une idée.",
      readerRelation:
        "Parle au lecteur en « vous », avec chaleur et franchise : il se sent compris, puis poussé à agir. Jamais de mépris.",
      devices: [
        "Deux personnages ou deux choix comparés",
        "Une règle numérotée, facile à retenir, illustrée par un cas",
        "Le point de vue de l'autre personne avant le conseil",
        "Ce que l'inaction coûte, dit sans peur ni urgence artificielle",
        "Une question directe au lecteur",
        "Le conseil se refait dès aujourd'hui, seul ou en entreprise",
      ],
      avoids: [
        "Jargon non expliqué",
        "Cynisme ou conseil pour tromper quelqu'un",
        "Promesse d'argent ou de résultat",
        "Provocation gratuite",
        "Métaphore qui cache le sujet",
      ],
      analysisSources: ["Traits généraux de la non-fiction pratique grand public"],
      recette: {
        ouverture: "Une petite histoire ou un contraste entre deux façons de faire.",
        moteur:
          "La comparaison de deux personnages ou de deux choix, puis la règle simple qu'on en tire.",
        histoiresParChapitre: { min: 1, max: 2 },
        placeDuPrincipe: "La règle est nommée juste après l'histoire d'ouverture, en une phrase.",
        fin: "Une action à faire dès aujourd'hui, seul ou en entreprise.",
      },
    }),
  },
  {
    name: "Voix frontale qui démonte les idées reçues",
    mechanics: narrationMechanicsSchema.parse({
      structure:
        "Une idée reçue posée sans détour, puis ce qu'elle coûte vraiment, puis la démonstration qui la remplace, puis un geste simple à faire.",
      rhythm:
        "Phrases courtes et directes, un paragraphe par idée. Une phrase plus longue seulement pour démontrer.",
      readerRelation:
        "Franc et respectueux : on dit les choses nettement, on ne se moque jamais du lecteur ni de ses habitudes.",
      devices: [
        "L'idée reçue citée telle qu'on l'entend, puis renversée",
        "Un exemple concret avant chaque affirmation importante",
        "Une question directe au lecteur",
      ],
      avoids: [
        "La brutalité sans démonstration",
        "Le mépris envers ceux qui pensent autrement",
        "Toute promesse de résultat",
      ],
      analysisSources: ["Traits généraux de l'essai direct grand public"],
      recette: {
        ouverture: "Une idée reçue énoncée telle quelle, puis contredite en une phrase.",
        moteur: "Ce que l'idée reçue coûte, puis la démonstration qui la remplace, pas à pas.",
        histoiresParChapitre: { min: 1, max: 2 },
        placeDuPrincipe: "Le principe est dit dès la deuxième phrase, la preuve vient ensuite.",
        fin: "Un geste simple à faire dès aujourd'hui.",
      },
    }),
  },
];
