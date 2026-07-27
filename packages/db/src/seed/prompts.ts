/**
 * Les 57 gabarits maîtres — **gabarits VIDES** au lot 1 (docs/17 lot 1 :
 * « seeds idempotents (moules, juges, profils, gabarits vides) »).
 *
 * Le texte des 57 prompts et leurs schémas de sortie sont rédigés au lot 3
 * (docs/07 §3). Ce fichier fixe le RÉFÉRENTIEL : les clés, les phases et le modèle
 * visé — « le chiffre 57 est LE référentiel unique du projet (seeds, tests de comptage,
 * linter) » (docs/07 §1).
 *
 * Décompte : 54 de l'annexe 99 PARTIE C (S1-S6, R1-R6, A1-A5, E1-E8, W1-W6, I1-I6,
 * U1-U5, T1-T4, Z1-Z8) + E0 préambule + E9 essentiel-du-livre + E10 phrases-choc.
 * A1 est UN gabarit paramétré par `{{philosophie}}`, exécuté trois fois : le comptage
 * n'est pas affecté (docs/06 §2).
 *
 * Modèles : « opus pour stratégie/architecture/juges de fond/traduction finale, sonnet
 * pour rédaction/passes mécaniques » (docs/05 §3).
 */

import type { ModelIntent, PromptPhase } from "./types";

export interface PromptTemplateSeed {
  key: string;
  phase: PromptPhase;
  model: ModelIntent;
  /** Rôle du prompt, tel que défini par l'annexe 99 PARTIE C — son contrat. */
  role: string;
}

export const PROMPT_TEMPLATE_SEEDS: readonly PromptTemplateSeed[] = [
  // ---------------------------------------- C.1 Phase stratégie (6 — Opus)
  {
    key: "S1-carte-identite-livre",
    phase: "strategie",
    model: "opus",
    role: "Titre → Carte d'Identité du Livre",
  },
  {
    key: "S2-compilateur-de-prompts",
    phase: "strategie",
    model: "opus",
    role: "Spécialise les 57 gabarits pour ce livre",
  },
  {
    key: "S3-etude-de-marche",
    phase: "strategie",
    model: "opus",
    role: "Analyse des livres comparables (recherche web)",
  },
  {
    key: "S4-positionnement-buzz",
    phase: "strategie",
    model: "opus",
    role: "Promesse, ennemi commun, idée contre-intuitive",
  },
  {
    key: "S5-contrat-de-lecture",
    phase: "strategie",
    model: "opus",
    role: "Ce que le lecteur saura faire à la fin, chapitre par chapitre",
  },
  {
    key: "S6-mecaniques-bestseller",
    phase: "strategie",
    model: "opus",
    role: "Concept-signature, mantra central, structure de transformation",
  },

  // ------------------------------- C.2 Phase recherche (6 — Sonnet + web)
  {
    key: "R1-plan-de-recherche",
    phase: "recherche",
    model: "sonnet",
    role: "20-40 requêtes couvrant le sujet sous tous les angles",
  },
  {
    key: "R2-extracteur-de-faits",
    phase: "recherche",
    model: "sonnet",
    role: "Page web → faits atomiques sourcés et datés",
  },
  {
    key: "R3-verificateur-croise",
    phase: "recherche",
    model: "sonnet",
    role: "Confirmation de chaque fait important par 2 sources indépendantes",
  },
  {
    key: "R4-chasseur-histoires",
    phase: "recherche",
    model: "sonnet",
    role: "Histoires vraies, anecdotes et exemples humains",
  },
  {
    key: "R5-banque-analogies",
    phase: "recherche",
    model: "sonnet",
    role: "30+ analogies du quotidien testées sur le critère « enfant de 10 ans »",
  },
  {
    key: "R6-corpus-marque",
    phase: "recherche",
    model: "sonnet",
    role: "Corpus Axion-IA : méthode, cas, positionnement, ton",
  },

  // ------------------------------- C.3 Phase architecture (5 — Opus)
  {
    key: "A1-architecte",
    phase: "architecture",
    model: "opus",
    role: "Architecture de sommaire candidate, paramétrée par {{philosophie}} (exécuté 3 fois)",
  },
  {
    key: "A2-juge-architectures",
    phase: "architecture",
    model: "opus",
    role: "Compare les 3 architectures sur 10 critères, sélectionne et fusionne",
  },
  {
    key: "A3-bible-du-livre",
    phase: "architecture",
    model: "opus",
    role: "Glossaire imposé, exemples fil rouge, arcs, règles de style",
  },
  {
    key: "A4-briefs-chapitres",
    phase: "architecture",
    model: "opus",
    role: "Brief par chapitre : objectif, faits, visuels, transition, mots cibles",
  },
  {
    key: "A5-plan-des-visuels",
    phase: "architecture",
    model: "opus",
    role: "Où un schéma vaut mieux que 500 mots : type, message, données",
  },

  // ------------------------------- C.4 Phase écriture (8 + E0/E9/E10 = 11)
  {
    key: "E0-preambule",
    phase: "ecriture",
    model: "sonnet",
    role: "Pourquoi ce livre existe, à qui il s'adresse, comment le lire (docs/09)",
  },
  {
    key: "E1-voix-auteur",
    phase: "ecriture",
    model: "opus",
    role: "Compile persona + narration en instructions d'écriture opérationnelles",
  },
  {
    key: "E2-ouverture-chapitre",
    phase: "ecriture",
    model: "sonnet",
    role: "Les 300 premiers mots : une histoire ou une question qui accroche",
  },
  {
    key: "E3-redacteur-chapitre",
    phase: "ecriture",
    model: "sonnet",
    role: "Écrit le chapitre depuis brief + bible + résumés + faits + analogies",
  },
  {
    key: "E4-resumeur-continuite",
    phase: "ecriture",
    model: "sonnet",
    role: "Résumé de 200 mots + état du glossaire + promesses faites",
  },
  {
    key: "E5-intro-magistrale",
    phase: "ecriture",
    model: "sonnet",
    role: "Introduction écrite en dernier, traitée comme une page de vente",
  },
  {
    key: "E6-conclusion-envol",
    phase: "ecriture",
    model: "sonnet",
    role: "Récapitulation émotionnelle + premier pas concret + ouverture",
  },
  {
    key: "E7-titres-internes",
    phase: "ecriture",
    model: "sonnet",
    role: "Réécrit tous les titres pour qu'ils donnent envie, sans jargon",
  },
  {
    key: "E8-tension-narrative",
    phase: "ecriture",
    model: "sonnet",
    role: "Boucles ouvertes, fins de chapitre en tremplin, promesses d'avance",
  },
  {
    key: "E9-essentiel-du-livre",
    phase: "ecriture",
    model: "sonnet",
    role: "LA synthèse relisible en 10 min, depuis les « À retenir » + bible (docs/09)",
  },
  {
    key: "E10-phrases-choc",
    phase: "ecriture",
    model: "sonnet",
    role: "2-3 phrases marquantes par chapitre, intégrées naturellement (docs/07 §1)",
  },

  // ------------------------------- C.5 Phase réécriture (6 — Sonnet)
  {
    key: "W1-chirurgien-du-fond",
    phase: "reecriture",
    model: "sonnet",
    role: "Applique les verdicts des juges de fond",
  },
  {
    key: "W2-styliste",
    phase: "reecriture",
    model: "sonnet",
    role: "Rythme, musicalité, variété — élimine les tics IA",
  },
  {
    key: "W3-simplificateur-radical",
    phase: "reecriture",
    model: "sonnet",
    role: "Réécrit ce que le Juge Enfant a signalé, sans appauvrir le fond",
  },
  {
    key: "W4-harmonisateur",
    phase: "reecriture",
    model: "sonnet",
    role: "Passe globale : terminologie, répétitions inter-chapitres, transitions",
  },
  {
    key: "W5-verificateur-final-faits",
    phase: "reecriture",
    model: "sonnet",
    role: "Re-croise chaque affirmation du texte final avec la FactBase",
  },
  {
    key: "W6-polisseur-typographique",
    phase: "reecriture",
    model: "sonnet",
    role: "Typographie française parfaite, puis équivalent anglais",
  },

  // ------------------------------- C.6 Phase images (6)
  {
    key: "I1-directeur-artistique",
    phase: "images",
    model: "sonnet",
    role: "Charte visuelle du livre depuis la Carte d'Identité",
  },
  {
    key: "I2-concepteur-schema",
    phase: "images",
    model: "sonnet",
    role: "Concept → code Mermaid/SVG épuré, 7 éléments max",
  },
  {
    key: "I3-concepteur-graphique",
    phase: "images",
    model: "sonnet",
    role: "Données sourcées → spécification Chart.js",
  },
  {
    key: "I4-prompteur-illustration",
    phase: "images",
    model: "sonnet",
    role: "Brief d'illustration → prompt image optimisé, cohérent avec la charte",
  },
  {
    key: "I5-juge-visuel",
    phase: "images",
    model: "opus",
    role: "Agent VISION : lisibilité, charte, texte déformé, message en 3 s (J11)",
  },
  {
    key: "I6-prompteur-couverture",
    phase: "images",
    model: "sonnet",
    role: "4 directions créatives de couverture argumentées",
  },

  // ------------------------------- C.7 Phase audio (5)
  {
    key: "U1-adaptateur-oral",
    phase: "audio",
    model: "sonnet",
    role: "Réécrit le livre POUR L'OREILLE",
  },
  {
    key: "U2-didascalies-voix",
    phase: "audio",
    model: "sonnet",
    role: "Balisage prosodique au format du moteur TTS",
  },
  {
    key: "U3-decoupeur-audio",
    phase: "audio",
    model: "sonnet",
    role: "Chapitrage, intro/outro, crédits, annonce légale de narration numérique",
  },
  {
    key: "U4-juge-ecoute",
    phase: "audio",
    model: "opus",
    role: "Analyse la transcription STT : mots écorchés, nombres, sigles (J12)",
  },
  {
    key: "U5-lexique-prononciation",
    phase: "audio",
    model: "sonnet",
    role: "Dictionnaire de prononciation du livre",
  },

  // ------------------------------- C.8 Phase traduction (4)
  {
    key: "T1-bible-traduction",
    phase: "traduction",
    model: "sonnet",
    role: "Glossaire FR→EN figé, analogies adaptées à la culture anglophone",
  },
  {
    key: "T2-traducteur-chapitre",
    phase: "traduction",
    model: "sonnet",
    role: "« Réécris comme un auteur natif, ne traduis pas »",
  },
  {
    key: "T3-harmonisateur-en",
    phase: "traduction",
    model: "sonnet",
    role: "Passe globale sur la version anglaise",
  },
  {
    key: "T4-juge-natif",
    phase: "traduction",
    model: "opus",
    role: "Juge « lecteur américain » : tout ce qui sent la traduction est signalé",
  },

  // ------------------------------- C.9 Phase buzz (8)
  {
    key: "Z1-optimiseur-titre",
    phase: "buzz",
    model: "sonnet",
    role: "10 variantes de titre/sous-titre notées sur 6 critères de marché",
  },
  {
    key: "Z2-hook-premiere-page",
    phase: "buzz",
    model: "sonnet",
    role: "Première page partageable en capture d'écran",
  },
  {
    key: "Z3-description-amazon",
    phase: "buzz",
    model: "sonnet",
    role: "Description HTML Amazon en copywriting (AIDA)",
  },
  {
    key: "Z4-mots-cles-categories",
    phase: "buzz",
    model: "sonnet",
    role: "7 mots-clés + 3 catégories depuis l'étude de marché",
  },
  {
    key: "Z5-citations-partageables",
    phase: "buzz",
    model: "sonnet",
    role: "20 phrases citables ; les 10 meilleures réinjectées dans le livre",
  },
  {
    key: "Z6-plan-de-lancement",
    phase: "buzz",
    model: "sonnet",
    role: "Checklist de lancement : prix, séquence 7 jours, avis, posts",
  },
  {
    key: "Z7-page-auteur",
    phase: "buzz",
    model: "sonnet",
    role: "Bio d'auteur crédible (règles N.14 : rien d'inventé vérifiable)",
  },
  {
    key: "Z8-juge-buzz",
    phase: "buzz",
    model: "opus",
    role: "Verdict de marketabilité final, bloquant (J13)",
  },
];

/**
 * LE référentiel du projet (docs/07 §1). Toute dérive de ce nombre casse le gate :
 * c'est voulu — le catalogue est un contrat, pas une suggestion.
 */
export const CORE_PROMPT_COUNT = 57;
