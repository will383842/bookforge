/**
 * Le RÉFÉRENTIEL des gabarits de prompts, et leur RÉSOLUTION depuis le disque.
 *
 * Deux choses vivent ici, et il faut les distinguer pour ne pas se tromper de source de
 * vérité :
 *
 *  1. **Le référentiel** (`PROMPT_TEMPLATE_SEEDS`, `MOLD_PROMPT_TEMPLATE_SEEDS`) : la
 *     LISTE des clés qui doivent exister en base, avec leur rôle. « Le chiffre 57 est LE
 *     référentiel unique du projet (seeds, tests de comptage, linter) » (docs/07 §1),
 *     auquel s'ajoutent « les gabarits de moule […] déclarés par la config du moule qui
 *     les possède » (docs/10 §4).
 *  2. **Le contenu** : le texte, la phase, le modèle et le schéma de sortie viennent du
 *     FICHIER `packages/prompts/templates/<phase>/<key>.md`, « le seed les charge en
 *     base » (docs/07 §1). Le fichier prime : le référentiel ci-dessous ne sert qu'à
 *     savoir CE QU'ON ATTEND, et de repli explicite quand un fichier manque encore.
 *
 * Décompte cœur : 54 de l'annexe 99 PARTIE C (S1-S6, R1-R6, A1-A5, E1-E8, W1-W6, I1-I6,
 * U1-U5, T1-T4, Z1-Z8) + E0 préambule + E9 essentiel-du-livre + E10 phrases-choc.
 * A1 est UN gabarit paramétré par `{{philosophie}}`, exécuté trois fois : le comptage
 * n'est pas affecté (docs/06 §2).
 *
 * Modèles : « opus pour stratégie/architecture/juges de fond/traduction finale, sonnet
 * pour rédaction/passes mécaniques » (docs/05 §3).
 */

import { loadTemplates, templatesRoot, type PromptTemplate } from "@bookforge/prompts";
import { jsonSchemaDocumentSchema, knownOutputSchemaNames } from "@bookforge/shared";
import { MOLD_SEEDS } from "./molds";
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
    model: "opus",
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
    model: "opus",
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
    key: "J18-juge-maquette",
    phase: "images",
    model: "opus",
    role: "Agent VISION maquette : gris typo, hiérarchie, ouvertures, sommaire (J18, D-090)",
  },
  {
    key: "I6-prompteur-couverture",
    phase: "images",
    model: "opus",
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
    // `opus` depuis D-108 : réécriture longue SOUS contrainte de balises, où sonnet a échoué
    // six fois de suite sur le chapitre le plus dense du livre pilote.
    model: "opus",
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
  {
    key: "T5-buzz-en",
    phase: "traduction",
    model: "sonnet",
    role: "Bureau du Buzz EN : titre, description et mots-clés PENSÉS pour le marché (D-031)",
  },

  // ------------------------------- C.9 Phase buzz (8)
  {
    key: "Z1-optimiseur-titre",
    phase: "buzz",
    model: "opus",
    role: "10 variantes de titre/sous-titre notées sur 6 critères de marché",
  },
  {
    key: "Z2-hook-premiere-page",
    phase: "buzz",
    model: "opus",
    role: "Première page partageable en capture d'écran",
  },
  {
    key: "Z3-description-amazon",
    phase: "buzz",
    model: "opus",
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
// 58 depuis D-090 : J18-juge-maquette rejoint la famille I (le « 57 » de docs/07 §1 date d'avant le juge de maquette — écart consigné).
// 59 depuis D-106 : T5-buzz-en, le Bureau du Buzz de la langue traduite — il ferme la dette
// D-031 (kit anglais sans description, EPUB anglais sous titre français).
export const CORE_PROMPT_COUNT = 59;

/* ------------------------------------------------- gabarits de moule (docs/10 §4) */

/**
 * Un gabarit APPARTENANT à un moule. docs/10 §4 : « les gabarits de moule sont des
 * `PromptTemplate` supplémentaires de phase `moule`, déclarés par la config du moule qui
 * les possède ».
 *
 * Cette liste n'est donc PAS écrite à la main : elle est DÉRIVÉE de `MOLD_SEEDS`. C'est la
 * condition littérale de « ajouter un moule = ajouter un fichier de config + ses gabarits
 * + seeds, AUCUN code nouveau » — un tableau recopié ici serait précisément le code
 * nouveau que docs/10 §4 interdit, et il divergerait au premier moule ajouté.
 */
export interface MoldPromptTemplateSeed {
  key: string;
  phase: PromptPhase;
  /**
   * Intention de modèle de REPLI, utilisée seulement tant que le fichier `.md` du gabarit
   * n'existe pas. Dès qu'il existe, c'est son en-tête qui fait foi (docs/07 §1).
   * `sonnet` : un gabarit de moule produit une fiche structurée, donc « rédaction/passe
   * mécanique » au sens de docs/05 §3.
   */
  model: ModelIntent;
  role: string;
  /** Moule propriétaire — sert aux messages d'erreur, jamais à un `if` (docs/10 §4). */
  moldKey: string;
}

/** Modèle de repli d'un gabarit de moule non encore rédigé (docs/05 §3). */
const MOLD_TEMPLATE_FALLBACK_MODEL: ModelIntent = "sonnet";

export const MOLD_PROMPT_TEMPLATE_SEEDS: readonly MoldPromptTemplateSeed[] = MOLD_SEEDS.flatMap(
  (mold) =>
    mold.config.templates.map((template) => ({
      key: template.key,
      phase: template.phase,
      model: MOLD_TEMPLATE_FALLBACK_MODEL,
      role: template.description,
      moldKey: mold.key,
    })),
);

/**
 * Le nombre de `PromptTemplate` que le seed doit écrire : « 57 + somme des gabarits
 * déclarés par les moules seedés » (docs/10 §4), CALCULÉ et jamais constant.
 */
export function expectedPromptTemplateCount(): number {
  return CORE_PROMPT_COUNT + MOLD_PROMPT_TEMPLATE_SEEDS.length;
}

/* ------------------------------------------------------ résolution depuis le disque */

/** D'où vient un gabarit : du catalogue cœur des 57, ou de la config d'un moule. */
export type PromptTemplateOrigin = "coeur" | "moule";

/** Un gabarit ATTENDU en base, quelle que soit son origine. */
export interface DeclaredPromptTemplate {
  key: string;
  phase: PromptPhase;
  model: ModelIntent;
  role: string;
  origin: PromptTemplateOrigin;
  /** Renseigné pour `origin === "moule"` uniquement. */
  moldKey?: string;
}

/**
 * Tous les gabarits attendus : les 57 du catalogue cœur, puis ceux des moules.
 * Une seule liste, pour qu'aucune boucle du seed ne puisse en oublier une moitié.
 */
export function declaredPromptTemplates(): readonly DeclaredPromptTemplate[] {
  return [
    ...PROMPT_TEMPLATE_SEEDS.map((seed) => ({
      key: seed.key,
      phase: seed.phase,
      model: seed.model,
      role: seed.role,
      origin: "coeur" as const,
    })),
    ...MOLD_PROMPT_TEMPLATE_SEEDS.map((seed) => ({
      key: seed.key,
      phase: seed.phase,
      model: seed.model,
      role: seed.role,
      origin: "moule" as const,
      moldKey: seed.moldKey,
    })),
  ];
}

/** Version des gabarits écrite par le seed : celle du DÉPÔT (voir `runSeeds`, docs/07 §5). */
export const SEEDED_TEMPLATE_VERSION = 1;

/** Placeholder explicite d'un gabarit dont le fichier `.md` n'existe pas encore. */
export const EMPTY_TEMPLATE_MARKER =
  "<!-- gabarit non rédigé : fichier packages/prompts/templates/<phase>/<clé>.md absent -->";

/**
 * Contenu de la colonne `PromptTemplate.outputSchema`.
 *
 * ARBITRAGE, à lire avant de « corriger » ce type. La colonne est un `Json` dont le miroir
 * zod est `jsonSchemaDocumentSchema` (packages/shared/schemas/common.ts), c'est-à-dire un
 * JSON Schema. Or un gabarit ne déclare PAS un JSON Schema : son en-tête porte le NOM d'un
 * schéma zod (`outputSchema: voiceGuideSchema`, docs/07 §1 « réf zod »), et la vérité de la
 * structure vit dans `packages/shared/schemas/prompts/` — « un par prompt, testés »
 * (docs/07 §2). Les deux ne sont pas contradictoires mais ils ne sont pas non plus la même
 * chose : convertir un schéma zod en JSON Schema ici produirait une SECONDE définition,
 * silencieusement périmée dès la première évolution du zod.
 *
 * On stocke donc une RÉFÉRENCE, pas une copie : `{ $ref: "<nom du schéma zod>" }`. C'est un
 * document JSON Schema valide (un schéma réduit à un `$ref` est la forme canonique du
 * renvoi), il passe `jsonSchemaDocumentSchema`, et il ne peut pas mentir sur une structure
 * puisqu'il n'en décrit aucune : il désigne celle qui fait foi. Le nom est vérifié contre
 * `knownOutputSchemaNames()` par `checkSeedInvariants` — un `$ref` mort est un défaut,
 * jamais un détail.
 */
export type PromptOutputSchemaRef = {
  /** Nom du schéma zod de `packages/shared/schemas/prompts/`, absent si le gabarit manque. */
  $ref?: string;
  $comment: string;
  /** Marqueur d'absence : ce gabarit n'a pas encore de fichier sur disque. */
  "x-bookforge-template-missing"?: boolean;
};

/**
 * Valide le document contre le miroir zod de la colonne avant de le rendre.
 *
 * Le résultat de `parse` est volontairement jeté : on ne veut pas la valeur convertie (le
 * type `passthrough` de zod n'est pas assignable à l'entrée `Json` de Prisma), on veut le
 * REFUS. Si le miroir de la colonne évolue et n'accepte plus cette forme, on l'apprend à
 * l'écriture du seed et pas six mois plus tard dans un `Json` illisible.
 */
function checkedOutputSchema(document: PromptOutputSchemaRef): PromptOutputSchemaRef {
  jsonSchemaDocumentSchema.parse(document);
  return document;
}

function outputSchemaRef(schemaName: string): PromptOutputSchemaRef {
  return checkedOutputSchema({
    $ref: schemaName,
    $comment:
      "Renvoi vers le schéma zod de packages/shared/schemas/prompts/ — source de vérité " +
      "de la sortie de ce prompt (docs/07 §2).",
  });
}

function missingOutputSchema(key: string): PromptOutputSchemaRef {
  return checkedOutputSchema({
    $comment: `Schéma de sortie inconnu : le gabarit « ${key} » n'a pas encore de fichier .md.`,
    "x-bookforge-template-missing": true,
  });
}

/** Un gabarit prêt à être écrit en base, contenu réel ou placeholder ASSUMÉ. */
export interface ResolvedPromptTemplate {
  key: string;
  version: number;
  phase: PromptPhase;
  model: ModelIntent;
  template: string;
  outputSchema: PromptOutputSchemaRef;
  origin: PromptTemplateOrigin;
  moldKey?: string;
  /**
   * `true` quand AUCUN fichier `.md` ne porte cette clé : `template` est un placeholder.
   * Ce booléen est la raison d'être de ce module — sans lui, un gabarit absent serait
   * indiscernable d'un gabarit rédigé, et le seed rendrait « tout est là » en mentant.
   */
  missing: boolean;
}

/** Ce que la résolution a trouvé, et surtout ce qu'elle n'a PAS trouvé. */
export interface ResolvedPromptCatalogue {
  templates: readonly ResolvedPromptTemplate[];
  /** Clés déclarées SANS fichier sur disque, triées. Jamais tues. */
  missingKeys: readonly string[];
  /** Fichiers présents sur disque que personne ne déclare — un gabarit jamais seedé. */
  orphanKeys: readonly string[];
  /**
   * En-têtes qui contredisent le référentiel (phase ou modèle). Non bloquant — le fichier
   * fait foi (docs/07 §1) — mais SIGNALÉ : deux sources qui se contredisent, c'est une
   * décision à prendre, pas un silence à garder.
   */
  divergences: readonly string[];
}

/**
 * Confronte le référentiel au disque et produit les lignes à écrire.
 *
 * `loadTemplates` LÈVE sur un gabarit illisible (en-tête cassé, phase inconnue) : on laisse
 * remonter. Un fichier à demi compris produirait un gabarit à demi valide en base, ce qui
 * se paierait bien plus tard, loin de la cause.
 *
 * @param root racine des gabarits ; paramétrable pour les tests, jamais en production
 */
export function resolvePromptTemplates(root: string = templatesRoot()): ResolvedPromptCatalogue {
  const onDisk = new Map<string, PromptTemplate>(
    loadTemplates(root).map((template) => [template.key, template]),
  );

  const templates: ResolvedPromptTemplate[] = [];
  const missingKeys: string[] = [];
  const divergences: string[] = [];

  for (const declared of declaredPromptTemplates()) {
    const file = onDisk.get(declared.key);

    if (!file) {
      missingKeys.push(declared.key);
      templates.push({
        key: declared.key,
        version: SEEDED_TEMPLATE_VERSION,
        phase: declared.phase,
        model: declared.model,
        template: `${EMPTY_TEMPLATE_MARKER}\n\nRôle : ${declared.role}\n`,
        outputSchema: missingOutputSchema(declared.key),
        origin: declared.origin,
        ...(declared.moldKey === undefined ? {} : { moldKey: declared.moldKey }),
        missing: true,
      });
      continue;
    }

    // Le fichier fait foi (docs/07 §1) ; le référentiel sert de contrôle croisé. Une
    // divergence n'est pas arbitrée ici — elle est REMONTÉE, pour que quelqu'un tranche.
    if (file.phase !== declared.phase) {
      divergences.push(
        `${declared.key} : phase « ${file.phase} » dans le gabarit, « ${declared.phase} » au référentiel.`,
      );
    }
    if (declared.origin === "coeur" && file.model !== declared.model) {
      divergences.push(
        `${declared.key} : modèle « ${file.model} » dans le gabarit, « ${declared.model} » au référentiel.`,
      );
    }

    templates.push({
      key: declared.key,
      version: SEEDED_TEMPLATE_VERSION,
      phase: file.phase,
      model: file.model,
      // Le texte complet, en-tête YAML exclu : la base stocke le PROMPT, pas ses
      // métadonnées — celles-ci ont déjà leurs colonnes (`phase`, `model`, `outputSchema`).
      template: file.body,
      outputSchema: outputSchemaRef(file.outputSchema),
      origin: declared.origin,
      ...(declared.moldKey === undefined ? {} : { moldKey: declared.moldKey }),
      missing: false,
    });
  }

  const declaredKeys = new Set(templates.map((template) => template.key));
  const orphanKeys = [...onDisk.keys()].filter((key) => !declaredKeys.has(key)).sort();

  return { templates, missingKeys, orphanKeys, divergences };
}

/**
 * Noms de schémas de sortie référencés par les gabarits résolus mais INEXISTANTS dans
 * `packages/shared/schemas/prompts/`. Un `$ref` mort ferait échouer VÉRIF-PROMPTS niveau 1
 * (docs/07 §4) au pire moment : juste avant une génération. Autant l'apprendre au seed.
 */
export function unknownOutputSchemaRefs(catalogue: ResolvedPromptCatalogue): string[] {
  const known = new Set(knownOutputSchemaNames());
  return catalogue.templates
    .filter((template) => template.outputSchema.$ref !== undefined)
    .filter((template) => !known.has(template.outputSchema.$ref as string))
    .map((template) => `${template.key} → « ${template.outputSchema.$ref as string} »`)
    .sort();
}
