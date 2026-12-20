/**
 * Le CONTEXTE injecté dans les prompts (docs/07 §2, point 2).
 *
 * « Un prompt n'est jamais utilisé en gabarit brut : il est compilé par livre (S2) avec la
 * Carte d'Identité, le moule, le persona/narration, le public, la langue et `targetWords`. »
 *
 * Ce module répond à UNE question : d'où vient la valeur de `{{maVariable}}` ? La réponse est
 * une TABLE, pas du code — une ligne par variable, lisible d'un coup d'œil et vérifiable
 * contre les en-têtes des gabarits. Un `switch` de soixante-seize branches aurait caché la
 * même information dans du contrôle de flux.
 *
 * La règle qui gouverne tout le fichier : **une variable sans source connue LÈVE**. Elle ne
 * vaut jamais la chaîne vide. Un prompt compilé avec un contexte manquant part au modèle avec
 * un trou silencieux, et ce qu'il rend est plausible — donc indétectable. VÉRIF-PROMPTS
 * attraperait le `{{…}}` résiduel, mais pas un `""` injecté à sa place : c'est exactement le
 * vice « une absence traitée comme une valeur » que ce projet traque.
 */

import type { OptionsDessin } from "@bookforge/visuals";
import {
  PHRASE_SANS_MARQUE,
  chapitresSansMarque,
  nomAuteurAffiche,
} from "./clarte/controles-marque";
import { memeFigureEcartee, optionsDessinDuLivre } from "./clarte/schemas-livre";
import {
  BookForgeError,
  chapterBodyWords,
  ficheClarteSchema,
  DEFAULT_JUDGE_THRESHOLD,
  pieceWordBudget,
  TARGET_WORDS_DEFAULT,
  countWords,
  parsePivot,
  pivotToPlainText,
  visualPlanSchema,
  walkPivot,
  wordsPerChapter,
  type LaunchBrief,
  type LaunchOptions,
  type MoldConfig,
  type PlannedVisual,
  type RunPlan,
  type RunPlanStep,
  plafondDeMentions,
  type RecetteStyle,
  type Remarque,
} from "@bookforge/shared";
import { faitsUtilisables, type FaitR2, type FaitR3 } from "./clarte/faits";
import { histoiresDuLivre, type HistoireR4, type RecitAuteur } from "./clarte/histoires";
import { DEFAULT_TRIM, estimatePageCount } from "@bookforge/fabrication";
import { expectedCoverGeometryForFormat } from "@bookforge/visuals";

/* ================================================================= le contexte */

/** Une pièce du manuscrit déjà écrite, telle qu'elle est en base. */
export interface PieceEcrite {
  position: number;
  kind: string;
  title: string;
  content: string;
  wordCount: number;
  /** Résumé de continuité (E4), quand la pièce en a un. */
  summary: string | null;
}

export interface RunContext {
  step: RunPlanStep;
  /** Livre auquel appartient le run — plusieurs résolutions et persisteurs en ont besoin. */
  bookId: string;
  plan: RunPlan;
  options: LaunchOptions;
  /** `Book.trimFormat` : absent = livre d'avant = 6×9 (tâche 6.3). */
  trimFormat?: string | null;
  mold: MoldConfig;
  /** Date de LANCEMENT du run — jamais `new Date()` : deux étapes du même run doivent
   *  déclarer la même date, sinon la fraîcheur des faits change en cours de route. */
  runDate: Date;
  persona: {
    penName: string;
    bio: string | null;
    styleGuide: unknown;
    sampleTexts: unknown;
    /** Page d'autorité de l'auteur sur le site — gouverne le `@id` du `Person` (docs/13 §3 ter). */
    pageUrl?: string | null;
    /** Profils publics de la même personne, repris en `sameAs`. */
    sameAs?: readonly string[];
  };
  narration: { name: string; mechanics: unknown } | null;
  /** Bible partagée de la série, quand le livre appartient à une série. */
  sharedBible: unknown;
  /** Sorties des étapes déjà terminées, par clé d'étape. */
  outputs: ReadonlyMap<string, unknown>;
  /**
   * Figures écartées du livre (« clarte-1 », 6.2-B2) avec le message qu'elles portaient, `null` si
   * inconnu. Absent = aucune. Une figure écartée n'est plus proposée aux rédacteurs.
   */
  figuresEcartees?: ReadonlyMap<string, string | null>;
  /** Pièces du manuscrit déjà écrites, dans l'ordre du livre. */
  pieces: readonly PieceEcrite[];
  /**
   * TOUS les termes du glossaire du livre, approuvés ou non.
   *
   * C'est cette liste que le contrôle de structure utilise : un {{lexique:terme}} pointe
   * vers une entrée du glossaire, et le lien est mort si le terme n'existe nulle part.
   * L'APPROBATION est une autre question — elle appartient au Tribunal et à l'humain
   * (ADR-9) et décide si la pièce « Lexique » est produite, pas si le terme existe. Les
   * confondre faisait échouer chaque chapitre au motif que le Tribunal n'avait pas encore
   * tourné.
   */
  glossary: readonly string[];
  /** Termes réellement APPROUVÉS — ce depuis quoi la pièce « Lexique » est générée. */
  approvedGlossary: readonly string[];
  /**
   * Entrées de glossaire COMPLÈTES (terme + définition + langue) : T1 fige le glossaire
   * FR→EN depuis les définitions, pas depuis une liste de mots (docs/12 §1.1).
   */
  glossaryEntries: readonly { term: string; definition: string; language: string }[];
  /**
   * Pièces SOURCES (langue d'origine, `fr`) quand l'étape travaille dans une autre
   * langue : T2 réécrit DEPUIS le français, et `ctx.pieces` est alors la version EN en
   * cours de construction — deux manuscrits, deux champs, jamais confondus.
   */
  piecesSource: readonly PieceEcrite[];
  /**
   * Remarques de l'auteur de TOUS les runs du livre, des plus anciennes aux plus récentes
   * (3.5-a). Vide pour un livre sans remarque — et alors rien ne change nulle part.
   */
  remarques?: readonly Remarque[];
  /**
   * Bref de lancement VALIDÉ (4a.4-B), ou `null` : livre lancé avant le bref, ou bref illisible.
   * Absent du contexte = non lu (tests). Jamais une raison de changer de chaîne : seule
   * `options.chaine` en décide.
   */
  launchBrief?: LaunchBrief | null;
  /** Type de livre choisi à l'écran de lancement (`Book.bookType`), `null` = ancien livre. */
  bookType?: string | null;
  /**
   * Recette de style du profil de narration, lue dans `mechanics.recette` (4a.4-B). Elle n'est
   * PAS dans `CHAMPS_DE_NARRATION` : sa transmission aux demandes est l'affaire de 4a.3-B.
   */
  recette?: RecetteStyle | null;
  /**
   * Journal facultatif pour les défauts de correspondance. Jamais de texte du livre dedans :
   * des compteurs et des clés d'étape seulement.
   */
  journal?: (evenement: string, details: Record<string, unknown>) => void;
}

/**
 * Trois philosophies d'architecture — docs/06 §2 : « A1×3 architectures candidates (UN
 * gabarit A1 paramétré par `{{philosophie}}`, exécuté 3 fois) ».
 *
 * Elles sont FIXES et nommées ici parce que leur intérêt est d'être différentes : trois
 * exécutions du même gabarit avec la même consigne rendraient trois variantes du même plan,
 * et A2 arbitrerait entre des jumeaux. Les trois angles retenus sont ceux qui produisent
 * réellement des sommaires distincts pour un même sujet.
 */
export const ARCHITECTURE_PHILOSOPHIES: readonly string[] = Object.freeze([
  "Progression pédagogique : du problème vécu vers la maîtrise, chaque chapitre rendant le suivant possible.",
  "Progression par questions : chaque chapitre répond à la question que le lecteur se pose à ce moment-là, et lui apprend une chose qu'il peut faire aussitôt.",
  "Progression par cas : chaque chapitre part d'une situation concrète et en extrait la règle générale.",
]);

/* ==================================================== constantes de configuration */

/**
 * Largeur des fenêtres de texte servies aux passes qui travaillent « aux frontières ».
 *
 * Assez large pour porter une phrase entière et son contexte — un modèle qui doit recopier
 * une ancre mot pour mot a besoin de voir où elle commence et où elle finit. Assez étroite
 * pour que dix chapitres tiennent dans la borne du gabarit : c'est tout l'intérêt de ne pas
 * servir le manuscrit. Les deux valeurs sont distinctes parce que E10 prend trois fenêtres
 * par chapitre là où E8 en prend deux.
 */
const LARGEUR_FRONTIERE = 800;
const LARGEUR_EXTRAIT = 1_200;

/**
 * L'éditeur — UNE source (N.13 : « éditeur SAS AXION-IA »), jamais une chaîne recopiée.
 *
 * Les livres au toggle « aucune » portent l'éditeur légal sans référence commerciale : la
 * mention d'éditeur au copyright est une OBLIGATION, pas une promotion (docs/10 §1 interdit
 * axion-ia.com, pas la raison sociale de l'éditeur responsable — GPSR, K.5). C'est pourquoi
 * `imprint` ne dépend pas de `options.brand` : les crédits d'un livre audio créditent le même
 * éditeur que la page de copyright du papier, sinon les deux éditions du même livre
 * déclareraient deux éditeurs différents.
 *
 * La constante vit ICI, et non dans `fabrication.ts` d'où elle vient : `fabrication.ts` lit
 * déjà `context.ts`, l'inverse ferait un cycle, et la recopier aurait fait exactement les
 * deux chaînes divergentes que son commentaire d'origine interdisait.
 */
export const EDITEUR = "SAS AXION-IA";

/** Ce que Z5 reçoit à la place des phrases-choc d'E10 dans la chaîne « clarte-1 ». */
export const PHRASES_CHOC_SANS_LISTE = "aucune liste fournie : choisis les phrases dans le texte";

/**
 * Débit de narration retenu pour toutes les durées estimées du plan de pistes (U3).
 *
 * 150 mots/minute est le débit d'une lecture posée en français — la fourchette usuelle d'un
 * livre audio non-fiction va de 140 à 160. Le nombre est FIXE et injecté, jamais laissé au
 * modèle : `audioTrackSchema.estimatedMinutes` est une estimation calculée (« mots ÷ débit »)
 * et deux pistes calculées avec deux débits différents ne s'additionnent pas.
 *
 * Aucune durée réelle n'existe : la synthèse vocale est différée (docs/01 §2). Le jour où un
 * moteur est branché, c'est cette constante que la mesure remplacera.
 */
export const MOTS_PAR_MINUTE_NARRATION = 150;

/**
 * La NOTATION des didascalies de voix (U2) — la liste FERMÉE des marques et leur syntaxe.
 *
 * Elle est maison, et c'est assumé : aucun moteur de synthèse n'est choisi (docs/01 §2), donc
 * aucune syntaxe externe (SSML, notation propriétaire) ne peut faire autorité aujourd'hui.
 * Ce qu'on fige est ce dont la suite a besoin : quatre familles de marques — exactement celles
 * que `voiceMarkerCountsSchema` compte —, une syntaxe RETIRABLE mécaniquement (une expression
 * régulière rend le texte source mot pour mot), et l'interdiction d'en inventer une cinquième.
 *
 * Le jour où le moteur est choisi, cette constante est le SEUL endroit à changer — et U2
 * n'aura pas rendu, entre-temps, des marques que rien ne sait relire.
 */
export const NOTATION_DIDASCALIES =
  "Quatre marques, et aucune autre. Toute marque hors de cette liste sera rejetée.\n" +
  "- Pause : [[pause:court]], [[pause:moyen]] ou [[pause:long]] — marque ISOLÉE, sans " +
  "fermante, posée entre deux mots.\n" +
  "- Emphase : [[emphase]]le mot[[/emphase]] — encadre UN mot, jamais une phrase.\n" +
  "- Ton : [[ton:<intention en un mot>]]le passage[[/ton]] — par exemple " +
  "[[ton:confidentiel]], [[ton:vif]], [[ton:grave]].\n" +
  "- Épellation : [[epellation]]SIGLE[[/epellation]] — le sigle sera dit lettre à lettre.\n" +
  "Toute marque ouvrante a sa fermante, aucune ne chevauche une autre, aucune ne coupe un " +
  "mot. Retirer toutes les marques doit rendre le texte reçu, caractère pour caractère.";

/**
 * Le PROFIL DE VOIX du narrateur par défaut (U2).
 *
 * Aucun narrateur n'est choisi et aucune voix n'est synthétisée (docs/01 §2) : ce profil est
 * donc une DÉCISION éditoriale explicite, pas la description d'une voix existante. Il est
 * volontairement sobre — une voix posée demande peu de marques —, parce que la densité de
 * didascalies est ce que ce profil pilote : le sur-marquage s'entend immédiatement et ne se
 * corrige qu'en régénérant tout le livre.
 */
export const PROFIL_DE_VOIX =
  "Voix neutre de narration documentaire, en français : débit posé (~150 mots/minute), " +
  "registre médium, articulation nette, chaleur retenue. Elle ne joue pas les personnages et " +
  "ne dramatise pas : elle EXPLIQUE. Une telle voix demande PEU de marques — elle porte déjà " +
  "le rythme. Aucun narrateur réel n'est engagé et aucune voix n'est encore synthétisée " +
  "(docs/01 §2) : ce profil est le contrat que le moteur devra tenir, pas la description " +
  "d'une voix existante.";

/**
 * Les RÈGLES DU CANAL de distribution audio (U3).
 *
 * Aucun canal n'est choisi — la synthèse et la mise en ligne sont différées (docs/01 §2). Ce
 * qu'on injecte n'est donc PAS « les règles d'ACX » : ce serait une contrainte inventée, et
 * la première conséquence en serait un plan de pistes calibré pour une plateforme dont
 * personne n'a signé les conditions. On injecte le DÉNOMINATEUR COMMUN vérifiable des
 * plateformes grand public, et on dit explicitement ce qui reste ouvert.
 *
 * Le point sensible est la mention de narration numérique : `audioTrackPlanSchema` porte un
 * champ `disclosureVerbatim` précisément pour distinguer une formulation IMPOSÉE d'une
 * formulation rédigée. Aucun canal n'imposant la sienne à ce jour, la réponse attendue est
 * `false` — annoncer `true` ferait passer une phrase maison pour une mention légale.
 */
export const REGLES_CANAL_AUDIO =
  "AUCUN canal de distribution n'est encore retenu (la mise en ligne audio est différée, " +
  "docs/01 §2). Applique le dénominateur commun des plateformes grand public :\n" +
  "- une piste dure entre 2 et 120 minutes ; vise des pistes de durée comparable ;\n" +
  "- la première piste est une ouverture, la dernière une clôture suivie des crédits ;\n" +
  "- les titres de pistes sont courts et numérotés, sans sous-titre à rallonge ;\n" +
  "- la narration produite par une voix de synthèse DOIT être annoncée à l'auditeur.\n" +
  "AUCUNE formulation légale n'est imposée : rédige une phrase simple et honnête, et " +
  "déclare `disclosureVerbatim: false`. N'invente ni loi, ni article, ni numéro de référence.";

/**
 * Les CONDITIONS D'ÉCOUTE visées (U4) — ce qui rend un défaut audible grave ou véniel.
 *
 * Le public réel du livre (`options.audience`) est injecté avec elles : un texte technique
 * écouté en voiture et un texte grand public écouté au calme n'ont pas les mêmes seuils de
 * tolérance sur la longueur de phrase et les énumérations.
 */
function conditionsDEcoute(ctx: RunContext): string {
  return (
    `Public du livre : ${ctx.options.audience}. Écoute mobile supposée — trajet, marche, ` +
    `tâches domestiques —, souvent en écouteurs, avec un bruit de fond et des interruptions. ` +
    `L'auditeur ne peut ni revenir en arrière facilement, ni relire une phrase : ce qui n'est ` +
    `pas compris au premier passage est perdu. Aucun enregistrement n'existe encore ` +
    `(docs/01 §2) : tu juges le texte tel qu'il SERAIT lu dans ces conditions.`
  );
}

/**
 * Les CIBLES DU BANC D'ESSAI (K1, K2, P1, P2, P3) — les familles d'exécuteurs sur lesquelles
 * les artefacts du livre seront réellement lancés (docs/10 §5, annexe 99 L.3).
 *
 * Les libellés sont ceux que le banc emploie (`packages/tribunal/src/runners.ts`, colonne
 * `ArtifactTest.targetModel`) : les nommer autrement ici ferait écrire au livre des cibles que
 * le rapport de test ne reconnaîtrait pas.
 *
 * La phrase dit ce qui est GARANTI et ce qui ne l'est pas. docs/10 §5 : « sans clés, les
 * artefacts sont testés sur Claude uniquement et le livre l'affiche honnêtement ». Promettre
 * ici les trois cibles ferait écrire un artefact calibré pour un banc qui n'aura pas eu lieu.
 */
export const CIBLES_DU_BANC =
  "claude (TOUJOURS disponible — passerelle Claude Max), chatgpt et gemini (optionnels : " +
  "testés seulement si une clé du fournisseur a été déposée dans les réglages, docs/10 §5). " +
  "Écris pour qu'un artefact tienne sur claude seul ; ce qui suppose une capacité propre à un " +
  "fournisseur doit être dit comme tel. Le périmètre RÉELLEMENT testé sera affiché par le " +
  "livre, jamais supposé.";

/**
 * Les RÈGLES DE FORMAT D'UN SKILL (K1) — la structure qu'un skill doit avoir pour être
 * chargeable tel quel par le banc d'essai.
 *
 * C'est une constante et non une donnée du livre : le format d'un skill appartient à
 * l'outillage, pas au sujet traité. Elle est délibérément indépendante d'un numéro de version
 * de modèle — le gabarit K1 interdit lui-même d'en écrire un dans le texte du skill.
 */
export const REGLES_FORMAT_SKILL =
  "Un skill est un document autonome, chargeable tel quel, composé dans cet ordre :\n" +
  "1. un NOM en minuscules avec des tirets (ex. `relecture-de-contrat`), unique et parlant ;\n" +
  "2. une DESCRIPTION d'une à trois phrases qui dit QUAND l'employer — c'est elle qui sert de " +
  "déclencheur ;\n" +
  "3. le CORPS : rôle assigné, procédure numérotée de 1 à N sans trou, chaque étape portant sa " +
  "condition préalable et son résultat observable ;\n" +
  "4. les LIMITES : ce que le skill ne fait pas, et les cas où il ne doit PAS se déclencher.\n" +
  "Interdits de format : aucun nom de modèle suivi d'un numéro de version, aucune étape " +
  "implicite, aucun renvoi à un document que le lecteur n'a pas.";

/**
 * La GRILLE du Juge Écoute (U4), alignée sur `J12-ecoute` (docs/08 §1, seeds de juges).
 *
 * Pourquoi une constante et non la ligne `JudgeDefinition` de la base : `context.ts` est PUR
 * — il ne lit ni base ni disque —, et c'est déjà le parti pris de `threshold`, qui résout le
 * seuil du juge depuis le moule et le défaut de docs/08 §1 sans jamais ouvrir la table des
 * juges. U4 est par ailleurs planifié comme un appel LLM ordinaire, pas comme une salve du
 * Tribunal : personne ne lui charge de grille. DETTE ASSUMÉE : le jour où U4 rejoindra le
 * Tribunal, la grille viendra de `JudgeDefinition.rubric` et cette constante disparaîtra.
 *
 * `minCharges` vient de la grille, et non d'un littéral posé à côté : docs/08 §2 fait de
 * l'obligation de charge un attribut DU JUGE (`judgeRubricSchema.minCharges`, 3 par défaut),
 * et deux constantes séparées auraient fini par se contredire.
 */
export const GRILLE_JUGE_ECOUTE = Object.freeze({
  mission:
    "Juger ce qui s'ENTEND dans un texte destiné à être dit : souffle, ambiguïtés sonores, " +
    "répétitions à l'oreille, rythme, nombres et sigles. Ni le fond, ni le style, ni " +
    "l'exactitude — d'autres juges s'en chargent.",
  criteria: [
    {
      key: "prononciation",
      label: "Prononciation",
      weight: 1,
      anchors: [
        { score: 3, meaning: "Plusieurs noms propres ou sigles écorchés." },
        { score: 6, meaning: "Un sigle mal prononcé." },
        { score: 9, meaning: "Tout est dicible, lexique de prononciation appliqué." },
      ],
    },
    {
      key: "rythme",
      label: "Naturel et rythme",
      weight: 1,
      anchors: [
        { score: 3, meaning: "Débit monotone, pauses au mauvais endroit." },
        { score: 6, meaning: "Rythme correct mais sans respiration." },
        { score: 9, meaning: "On croit entendre un narrateur humain." },
      ],
    },
    {
      key: "intelligibilite",
      label: "Intelligibilité à l'oreille",
      weight: 1,
      anchors: [
        { score: 3, meaning: "Le sens dépend de l'orthographe : l'auditeur est perdu." },
        { score: 6, meaning: "Une ou deux ambiguïtés sonores isolées." },
        { score: 9, meaning: "Chaque phrase s'entend sans être vue." },
      ],
    },
  ],
  minCharges: 3,
});

/** Les grilles que ce module sait servir, par clé de gabarit. */
const GRILLES: Readonly<Record<string, typeof GRILLE_JUGE_ECOUTE>> = Object.freeze({
  "U4-juge-ecoute": GRILLE_JUGE_ECOUTE,
});

/**
 * La grille du juge de l'étape courante. Un gabarit qui demanderait `{{rubric}}` sans que
 * personne n'ait écrit sa grille LÈVE : une grille improvisée ferait noter sur des critères
 * que le rapport qualité ne connaît pas, et « 8,2/10 » sur une grille inventée est le genre
 * de chiffre auquel on finit par croire.
 */
function grilleDuJuge(ctx: RunContext): typeof GRILLE_JUGE_ECOUTE {
  const grille = ctx.step.promptKey === undefined ? undefined : GRILLES[ctx.step.promptKey];
  if (grille === undefined) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `L'étape ${ctx.step.key} demande une grille de notation, mais aucune grille n'est ` +
        `déclarée pour le gabarit « ${ctx.step.promptKey ?? "(sans gabarit)"} » (docs/08 §1).`,
      { step: ctx.step.key, promptKey: ctx.step.promptKey },
    );
  }
  return grille;
}

/* ============================================================ table des sources */

type Resolver = (ctx: RunContext) => unknown;

/**
 * LES PIÈCES JUSTIFICATIVES DE L'ÉTUDE DE MARCHÉ NE VOYAGENT PAS.
 *
 * S3 et S4 doivent PROUVER ce qu'ils avancent : les URL réellement ouvertes, les citations qui
 * fondent le positionnement, et la liste de ce qu'ils ont trouvé puis écarté. C'est une
 * exigence de docs/04 §3 — un comparable non sourcé n'est pas un comparable — et cette matière
 * reste archivée intégralement dans `StepState`, consultable, opposable.
 *
 * Mais elle n'a rien à faire dans le prompt de l'étape SUIVANTE. On n'écrit pas un titre, une
 * accroche ou un contrat de lecture avec une bibliographie sous les yeux. Mesuré sur le premier
 * livre réel : 5 582 caractères pour S3, 3 115 pour S4, près de 9 000 de justificatif recopié
 * dans chaque prompt qui lit l'une ou l'autre.
 *
 * ET CE N'EST PAS UNE RÈGLE GÉNÉRALE — j'ai commencé par en faire une, dans `fromStep`, ce qui
 * l'aurait appliquée à TOUTES les sorties d'étape. Les sources de la recherche, elles, sont
 * PORTEUSES : `facts` vient de R2 avec ses sources, et E3 a pour règle qu'« un chiffre sans
 * source dans FAITS est une faute — soit tu cites, soit tu n'avances pas le chiffre ». Les
 * effacer aurait laissé le rédacteur sans aucun chiffre citable, ou avec des chiffres
 * inventés, dans un livre dont tous les contrôles seraient restés verts.
 *
 * La différence n'est pas de forme mais d'emploi : chez S3 et S4 la source PROUVE une analyse
 * que le lecteur suivant prend pour acquise ; chez R2 elle ACCOMPAGNE une donnée que le
 * lecteur suivant doit citer. Le même nom de champ, deux rôles opposés. C'est pourquoi
 * l'allègement se déclare consommateur par consommateur, et jamais au passage.
 */
const PIECES_JUSTIFICATIVES: readonly string[] = ["sources", "notEvaluated"];

function fromStepAllege(stepKey: string): Resolver {
  return (ctx) => {
    const sortie = fromStep(stepKey)(ctx);
    if (sortie === null || typeof sortie !== "object" || Array.isArray(sortie)) return sortie;
    const reste: Record<string, unknown> = {};
    for (const [cle, valeur] of Object.entries(sortie as Record<string, unknown>)) {
      if (!PIECES_JUSTIFICATIVES.includes(cle)) reste[cle] = valeur;
    }
    return reste;
  };
}

/**
 * Sortie d'une étape déjà terminée. Absente ⇒ ERREUR : l'étape dépendait d'elle, donc le DAG
 * l'a forcément fait passer `done` avant. Une valeur manquante n'est jamais une donnée
 * optionnelle.
 *
 * DEUX causes, et le message doit nommer les deux (D-148). L'ancienne version n'en donnait
 * qu'une — « il manque une arête dans le plan » — et c'est la moins fréquente. La seconde est
 * un `retry-step` : remettre une étape en attente ne remet PAS ses dépendantes, qui restent
 * `done`. Si leurs autres dépendances sont satisfaites, elles repartent et cherchent une
 * sortie qui n'existe plus.
 *
 * Vécu le 2026-08-16 : `retry-step Z5` pour refaire les citations, et Z8 est parti aussitôt —
 * ses dépendances DIRECTES (Z3, Z6, Z2, Z7) étaient toutes `done`, et sa dépendance à Z5
 * n'était que TRANSITIVE, par Z3. Le message m'a fait diagnostiquer une arête manquante ;
 * j'ai vérifié le plan, il était juste. Un message qui ne nomme qu'une cause fait chercher au
 * mauvais endroit — et celui-ci le faisait avec l'autorité d'un numéro de document.
 */
function fromStep(stepKey: string): Resolver {
  return (ctx) => {
    if (!ctx.outputs.has(stepKey)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `L'étape ${ctx.step.key} attend la sortie de ${stepKey}, qui n'a pas été produite. ` +
          `Deux causes : ${stepKey} vient d'être remise en attente par un \`retry-step\` sans ` +
          `que ${ctx.step.key} le soit — leur dépendance est alors peut-être TRANSITIVE, et ` +
          `rien ne la protège — ou il manque une arête dans le plan (docs/06 §2). Vérifier ` +
          `l'état de ${stepKey} avant d'accuser le plan.`,
        { step: ctx.step.key, missing: stepKey },
      );
    }
    return ctx.outputs.get(stepKey);
  };
}

/** Sortie d'une étape OPTIONNELLE du plan (R6 n'existe que si une marque est demandée). */
function fromOptionalStep(stepKey: string, absent: string): Resolver {
  return (ctx) => (ctx.outputs.has(stepKey) ? ctx.outputs.get(stepKey) : absent);
}

/** Manuscrit complet assemblé, dans l'ordre du livre. */
function manuscript(ctx: RunContext): string {
  if (ctx.pieces.length === 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} travaille sur le manuscrit, qui est vide : aucune pièce écrite.`,
      { step: ctx.step.key },
    );
  }
  return [...ctx.pieces]
    .sort((a, b) => a.position - b.position)
    .map((piece) => `## ${piece.title}\n\n${piece.content}`)
    .join("\n\n");
}

/** Chapitres au sens strict — sans le préambule, l'introduction, la conclusion ni l'essentiel. */
function chapitres(ctx: RunContext): PieceEcrite[] {
  return [...ctx.pieces]
    .filter((p) => p.kind === "chapitre")
    .sort((a, b) => a.position - b.position);
}

/**
 * LA PREMIÈRE PAGE DU LIVRE, telle qu'elle est écrite à cet instant.
 *
 * Découpée sur des frontières de PARAGRAPHE, jamais au milieu d'une phrase : cette chaîne
 * sert à la fois de contexte à Z2 et d'ancre à son persisteur, qui la remplacera par la page
 * réécrite. Une coupe arbitraire donnerait à Z2 une demi-phrase à reprendre et laisserait
 * l'autre moitié orpheline dans le livre.
 *
 * Exportée parce que `persist.ts` doit calculer EXACTEMENT le même préfixe : deux découpes
 * séparées divergeraient au premier changement de budget, et le persisteur remplacerait un
 * texte que Z2 n'a jamais vu.
 */
export function budgetDOuverture(ctx: RunContext): number {
  const chapitre = wordsPerChapter(ctx.mold, ctx.options.targetWords, ctx.plan.chapterCount);
  return Math.max(120, Math.min(350, Math.round(chapitre / 8)));
}

export function premierePage(pieces: readonly PieceEcrite[], budgetMots: number): string {
  const premier = [...pieces]
    .filter((p) => p.kind === "chapitre")
    .sort((a, b) => a.position - b.position)[0];
  if (premier === undefined) return "";

  const paragraphes = premier.content.split(/\n{2,}/);
  const retenus: string[] = [];
  let mots = 0;
  for (const paragraphe of paragraphes) {
    retenus.push(paragraphe);
    mots += paragraphe.split(/\s+/).filter((mot) => mot.length > 0).length;
    if (mots >= budgetMots) break;
  }
  return retenus.join("\n\n");
}

/** Encadrés « À retenir » réellement posés dans le manuscrit (docs/09 §1). */
function pointsARetenir(ctx: RunContext): string[] {
  const points: string[] = [];
  for (const piece of chapitres(ctx)) {
    // `walkPivot` descend dans les blocs : un « À retenir » peut contenir de la mise en
    // forme, et se contenter des nœuds de premier niveau en manquerait le contenu.
    walkPivot(parsePivot(piece.content), (noeud) => {
      if (noeud.type !== "aretenir") return;
      points.push(`${piece.title} — ${pivotToPlainText(noeud.children).trim()}`);
    });
  }
  return points;
}

/**
 * Variables dont la source réelle n'arrive qu'à un lot ultérieur.
 *
 * Elles ne sont PAS inventées : la valeur injectée dit explicitement au modèle que la donnée
 * n'est pas disponible, exactement comme docs/07 §4 bis l'exige pour les mots-clés attestés
 * (« le comportement en cas d'indisponibilité est explicite et non silencieux […] un livre
 * publié en CROYANT qu'ils l'étaient est un mensonge de l'outil à son utilisateur »). Une
 * valeur plausible mise là « pour que ça passe » serait ce mensonge.
 */
const EN_ATTENTE: Readonly<Record<string, string>> = Object.freeze({
  attestationStatus:
    "INDISPONIBLE — aucune moisson d'autocomplétion Amazon n'a eu lieu. Tous les mots-clés " +
    "doivent être déclarés « proposés », aucun « attesté » (docs/07 §4 bis).",
  attestedPhrases: "[] — aucune expression attestée disponible (docs/07 §4 bis).",
  priceGrid:
    "INDISPONIBLE — la table de prix KDP versionnée arrive avec la fabrication (docs/13, lot 6). " +
    "Ne proposez aucun prix chiffré ; raisonnez en positionnement relatif.",
  publishedBooks:
    "AUCUN — ce persona n'a pas encore de livre publié référencé. N'inventez aucune " +
    "bibliographie (contrôle N.14 : aucun titre, diplôme ni distinction inventés).",
  pageContent:
    "RÉCUPÉRÉ PAR LA RECHERCHE WEB de la passerelle : utilisez l'outil de recherche pour lire " +
    "les pages listées dans sourceUrl. N'extrayez aucun fait d'une page que vous n'avez pas lue.",
  calibrationSamples:
    "INDISPONIBLE — aucun corpus d'étalonnage anglophone n'a encore été mesuré " +
    "(`bookforge calibrate --lang en`, docs/12 §2). Jugez sur la grille seule, sans " +
    "prétendre à une comparaison chiffrée avec des références.",
  // La seule variable du chemin audio qui ne se câble PAS : il n'y a rien à câbler. La
  // synthèse vocale est différée en V1.1 (docs/01 §2, docs/06 §2 : « texte audio-ready
  // ARCHIVÉ — synthèse en V1.1 »), donc aucun son n'existe, donc aucune transcription ne
  // peut en être tirée. Le gabarit U4 prévoit lui-même ce cas et interdit au juge de faire
  // semblant d'avoir entendu — c'est cette phrase qui le lui dit.
  sttTranscript:
    "AUCUNE — la synthèse vocale est différée (docs/01 §2) : aucun enregistrement n'existe, " +
    "donc aucune transcription n'a pu en être obtenue. Juge le texte tel qu'il SERAIT lu et " +
    "n'affirme RIEN avoir entendu ; ne produis aucun reproche de type « mot-ecorche », qui " +
    "n'a de sens que face à une transcription réelle.",
});

/**
 * LA table. Une ligne par variable de gabarit, dans l'ordre alphabétique pour qu'elle se
 * relise contre la liste des en-têtes.
 */
const SOURCES: Readonly<Record<string, Resolver>> = Object.freeze({
  // Seule la liste retenue : `rejected` peut contenir des images signature d'auteurs et leurs noms.
  analogies: (ctx) => (fromStep("R5")(ctx) as { analogies?: unknown } | null)?.analogies ?? [],
  artDirection: fromStep("I1"),
  /* --- gabarits de moule (docs/10 §4) : la fiche mère du chapitre et ses reprises ---
     `artifactCard`, `skillCard`, `ideaCard` et `exerciseStatement` désignent la MÊME chose
     vue par quatre moules : la fiche que le premier gabarit du moule a produite pour ce
     chapitre, et que les suivants reprennent. Quatre lignes plutôt qu'une seule variable
     partagée parce que chaque gabarit nomme son objet — et qu'un `{{artifactCard}}` servi à
     un cahier d'exercices serait un contresens qu'aucun schéma n'attraperait. */
  artifactCard: ficheDuMoule,
  audience: (ctx) => ctx.options.audience,
  backCopySources: (ctx) => sourcesDeQuatrieme(ctx),
  chapterExcerpt: (ctx) => extraitPourVisuel(ctx),
  coverGeometry: (ctx) => geometrieCouvertureEstimee(ctx),
  authorName: (ctx) => nomAuteurAffiche(ctx),
  authorPersona: (ctx) => ({
    penName: nomAuteurAffiche(ctx),
    bio: ctx.persona.bio,
    styleGuide: ctx.persona.styleGuide,
  }),
  // Le banc d'essai tourne APRÈS le manuscrit complet (docs/10 §5) alors que les gabarits de
  // moule s'écrivent chapitre par chapitre : au premier passage, P4 n'a donc aucun résultat
  // réel, et le lui dire est la seule réponse honnête — inventer des « échecs constatés »
  // mettrait dans le livre des observations que personne n'a faites. Sur une régénération
  // ciblée d'après-banc (docs/15), la sortie existe et c'est elle qui part.
  benchResults: fromOptionalStep(
    "BANC-ESSAI",
    "AUCUN — le banc d'essai n'a pas encore exécuté cet artefact à ce stade du pipeline " +
      "(docs/10 §5). N'invente AUCUN échec « constaté » : écris uniquement des erreurs " +
      "prévisibles, et dis-le en tant que telles.",
  ),
  benchTargets: () => CIBLES_DU_BANC,
  bestsellerMechanics: fromStep("S6"),
  bible: fromStep("A3"),
  bookEssentials: fromStep("E9"),
  // Sans cette ligne, TOUT livre lancé avec une marque plantait à R6 — la seule étape qui
  // demande la variable, et la seule qui n'existe que dans ce cas. La valeur était pourtant
  // là, lue trois lignes plus bas par `interdits()`.
  brandLevel: (ctx) => ctx.options.brand,
  bookTitle: (ctx) =>
    ctx.options.subtitle === undefined
      ? ctx.options.title
      : `${ctx.options.title} — ${ctx.options.subtitle}`,
  brandCorpus: fromOptionalStep(
    "R6",
    "AUCUN — le livre est lancé sans marque (docs/10 §1, toggle « aucune ») : n'introduisez " +
      "aucune référence à une marque, un site ou une méthode propriétaire.",
  ),
  candidateArchitectures: (ctx) =>
    ARCHITECTURE_PHILOSOPHIES.map((_, index) => fromStep(`A1:candidat:${index + 1}`)(ctx)),
  // LE TEXTE des frontières, et pas seulement leurs coordonnées.
  //
  // E8 écrit : « pour chaque chapitre, le texte EXACT de sa fin et de son début. C'est le
  // seul texte que tu as le droit de modifier », et sa règle 1 exige des ancres « recopiées
  // mot pour mot ». Il recevait trois entiers et un titre. Le modèle ne pouvait donc que
  // citer de mémoire — et chaque édition serait rejetée à l'application, faute d'ancre
  // retrouvable. La panne était invisible tant qu'aucun persisteur ne lisait E8 : l'étape
  // passait `done` avec une sortie que personne n'ouvrait.
  //
  // 800 caractères de chaque côté : de quoi contenir la dernière phrase et la première, plus
  // leur contexte, sans recopier le manuscrit. Sur un livre de dix chapitres cela fait
  // ~16 000 caractères — la borne de E8 le porte, le manuscrit entier ne le porterait pas.
  chapterBoundaries: (ctx) =>
    chapitres(ctx).map((piece) => ({
      position: piece.position,
      title: piece.title,
      wordCount: piece.wordCount,
      opening: piece.content.slice(0, LARGEUR_FRONTIERE),
      ending: piece.content.slice(-LARGEUR_FRONTIERE),
    })),
  // « clarte-1 » : E2 et E3 reçoivent la fiche dans leur bloc de consignes, délimitée, et E2 avec
  // « ne donne pas encore la réponse ». Le brief ne la répète donc pas en JSON brut.
  chapterBrief: (ctx) =>
    ctx.options.chaine === "clarte-1" && /^E[23]:chapitre:\d+$/.test(ctx.step.key)
      ? sansFiche(briefDuChapitre(ctx))
      : briefDuChapitre(ctx),
  // « clarte-1 » : A5 ne reçoit NI les fiches de clarté, NI le registre, NI `elementsTitre` (ils
  // ne servent pas à placer des visuels et feraient dépasser sa borne à 20 chapitres).
  chapterBriefs: (ctx) =>
    ctx.options.chaine === "clarte-1" ? sansFiches(fromStep("A4")(ctx)) : fromStep("A4")(ctx),
  /**
   * Les visuels que le plan A5 a ARRÊTÉS pour le chapitre courant — clé définitive,
   * placement, message. C'est la liste FERMÉE des `{{fig:…}}` que le rédacteur a le droit
   * de poser : sans elle, E3 inventait ses clés (« listecollee », 2026-08-11) et le
   * chapitre mourait en aval sur « pas d'asset approuvé ». L'autorité décide, le rédacteur
   * ne devine pas (D-054) — même patron que `chapterBrief`.
   */
  chapterVisuals: (ctx) => {
    const index = exigeChapitre(ctx);
    return planDesVisuels(ctx)
      .filter((v) => v.chapterPosition === index)
      .filter((v) => !memeFigureEcartee(ctx.figuresEcartees, v.figKey, v.singleMessage))
      .map((v) => ({
        figKey: v.figKey,
        type: v.type,
        title: v.title,
        placement: v.placement,
        singleMessage: v.singleMessage,
      }));
  },
  chapterContent: (ctx) => pieceDuChapitre(ctx).content,
  // Des EXTRAITS, comme le gabarit le dit — pas le manuscrit entier sous un autre nom.
  //
  // E10 annonce « extraits EXACTS des points de forte attention — ouverture, pivot, fin » et
  // ajoute que c'est « le seul texte où tu as le droit d'intervenir ». Il recevait le contenu
  // COMPLET de tous les chapitres : la clause ne bornait donc plus rien, et sur un livre de
  // 50 000 mots — la borne haute de docs/06 §3 — le prompt dépassait sa propre limite et
  // l'étape mourait. Un livre court passait ; un livre long, jamais.
  chapterExcerpts: (ctx) =>
    chapitres(ctx).map((piece) => {
      const milieu = Math.max(0, Math.floor(piece.content.length / 2) - LARGEUR_EXTRAIT / 2);
      return {
        title: piece.title,
        opening: piece.content.slice(0, LARGEUR_EXTRAIT),
        pivot: piece.content.slice(milieu, milieu + LARGEUR_EXTRAIT),
        ending: piece.content.slice(-LARGEUR_EXTRAIT),
      };
    }),
  chapterSummaries: (ctx) =>
    chapitres(ctx).map((piece) => ({ title: piece.title, summary: piece.summary })),
  channelRules: () => REGLES_CANAL_AUDIO,
  // L'architecture RETENUE, pas la délibération du jury. A2 rend aussi l'évaluation des
  // trois candidates sur dix critères : c'est précieux pour la traçabilité (et ça reste dans
  // `StepState.output`), mais A3 et A4 n'ont pas à relire pourquoi les deux autres ont
  // perdu — et le jeu complet faisait dépasser à A4 la borne de son gabarit.
  chosenArchitecture: (ctx) => architectureRetenue(ctx),
  comparableCategories: fromStepAllege("S3"),
  // Dix comparables : c'est le nombre que S3 exploite (annexe 99 C.1) — au-delà, l'étude
  // dilue plutôt qu'elle n'informe.
  comparableCount: () => 10,
  comparables: fromStepAllege("S3"),
  // I6 n'a besoin que des comparables ATTESTÉS, pas de l'étude entière : le prompt de
  // couverture dépassait sa borne (VÉRIF-PROMPTS, TROP_LONG) en recevant plaintes,
  // opportunités et sources — dont il n'a que faire pour composer une vignette.
  comparablesDigest: (ctx) => {
    const s3 = fromStep("S3")(ctx) as { attestedComparables?: unknown } | null;
    return Array.isArray(s3?.attestedComparables) ? s3.attestedComparables : [];
  },
  // Le SYMÉTRIQUE de `comparablesDigest` : l'étude de marché privée de ses comparables.
  //
  // S5 écrit le contrat de lecture et son gabarit annonce lire « les griefs des lecteurs,
  // les écarts à combler » — c'est-à-dire exactement ces deux champs. Il recevait l'étude
  // entière, dont 5 763 caractères de comparables attestés qu'il ne mentionne nulle part,
  // et compilait à 45 590 caractères.
  //
  // Ce n'est pas un doublon de `comparablesDigest` : les deux découpent la même étude selon
  // ce que le LECTEUR en fait. Une couverture se compose en regardant la concurrence ; un
  // contrat de lecture s'écrit en regardant ce qui manque au lecteur. Donner l'étude entière
  // aux deux, c'est demander à chacun d'ignorer la moitié de ce qu'on lui montre — et un
  // modèle n'ignore jamais tout à fait ce qu'on place sous ses yeux.
  marketGaps: (ctx) => {
    const s3 = fromStep("S3")(ctx) as Record<string, unknown> | null;
    return {
      attestedComplaints: s3?.attestedComplaints ?? [],
      proposedOpportunities: s3?.proposedOpportunities ?? [],
    };
  },
  // Les ANGLES du plan de recherche, pas le plan entier : R4 et R5 illustrent des notions,
  // ils n'ont que faire des vingt-cinq requêtes qui les ont documentées.
  concepts: (ctx) => anglesDeRecherche(ctx),
  // `facts` : la matière COMPLÈTE, citations et sources comprises — E3 en a besoin pour
  // écrire, W5 pour recouper. `factsDigest` : la liste des affirmations et de leur fiabilité,
  // sans les citations. La distinction n'est pas cosmétique : l'architecte a besoin de savoir
  // CE QU'ON SAIT, pas de relire chaque source, et le jeu complet faisait dépasser à A1 la
  // borne de son propre gabarit — VÉRIF-PROMPTS bloquait l'étape, à raison.
  culturalReferences: (ctx) => ({
    // Les références à ADAPTER (docs/12 §1.1) : les histoires R4 et analogies R5 sont
    // ce que le texte français porte de plus franco-centré. Titres et idées, pas les
    // textes entiers — T1 a une borne de gabarit.
    stories: listeDigest(ctx.outputs.get("R4"), "stories", ["id", "title", "angle"]),
    analogies: listeDigest(ctx.outputs.get("R5"), "analogies", ["id", "concept", "analogy"]),
  }),
  exerciseStatement: ficheDuMoule,
  facts: (ctx) => faitsPourEcriture(ctx),
  /**
   * La base de faits TAILLÉE pour le recoupement (R3). Le vérificateur croisé n'a besoin,
   * par fait, que de l'affirmation, de sa criticité et de la source d'ORIGINE — sa règle 1
   * (deux domaines différents) se juge sur l'URL. La citation verbatim et le titre de page
   * appartiennent aux lecteurs qui CITENT (E2/E3/E5, W1/W5) ; les servir à R3 a compilé à
   * 51 985 caractères pour une borne de 38 000 (2026-08-10, D-056) — la troisième forme du
   * défaut « une étape reçoit ce que la précédente a produit en ENTIER ».
   */
  factsToCrossCheck: (ctx) => {
    const r2 = fromStep("R2")(ctx) as { facts?: unknown } | null;
    if (!Array.isArray(r2?.facts)) return [];
    return r2.facts.map((fait) => {
      const f = fait as Record<string, unknown>;
      const source = (f.source ?? {}) as Record<string, unknown>;
      return {
        id: f.id,
        claim: f.claim,
        critical: f.critical,
        reliability: f.reliability,
        source: { url: source.url, date: source.date },
      };
    });
  },
  factsDigest: (ctx) => digestDesFaits(ctx),
  // Les seuls faits DÉSIGNÉS PAR LE PLAN pour le visuel courant : I3 reçoit sa matière,
  // pas la FactBase entière — qui faisait dépasser sa borne de gabarit (TROP_LONG).
  factsForVisual: (ctx) => {
    const voulus = new Set(visuelCourant(ctx).factIds);
    const r2 = faitsPourEcriture(ctx) as { facts?: unknown } | null;
    if (!Array.isArray(r2?.facts)) return [];
    return r2.facts.filter((fait) => {
      const id = (fait as { id?: unknown } | null)?.id;
      return typeof id === "string" && voulus.has(id);
    });
  },
  figKey: (ctx) => visuelCourant(ctx).figKey,
  firstPage: fromStep("Z2"),
  forbidden: (ctx) => interdits(ctx),
  forcedChapterCount: (ctx) =>
    ctx.options.forcedChapters ?? // Une absence formulée en INSTRUCTION autorisait nommément le recalcul que A1 et A2
    // interdisent trois lignes plus loin. Même famille que la valeur de repli de
    // `narration` : une absence se DIT, elle ne se traduit jamais en liberté.
    "AUCUN — l'utilisateur n'a imposé aucun nombre de chapitres. Cette absence ne te rend " +
      "AUCUNE liberté : le nombre de chapitres reste celui que le plan t'a donné.",
  glossary: (ctx) => ctx.glossary,
  glossaryFr: (ctx) => ctx.glossaryEntries.filter((entree) => entree.language === "fr"),
  glossaryMinTerms: (ctx) => ctx.mold.structure.glossaryMinTerms,
  manuscriptEn: manuscript,
  glossaryState: (ctx) => ctx.glossary,
  identityCard: fromStep("S1"),
  /**
   * La carte d'identité SANS ce qui ne sert qu'à écrire — sujet, sous-genre, lecteur,
   * promesse implicite, angle différenciant. On en retire `dangers` et `expectedTone`.
   *
   * Ce n'est pas une économie de place, c'est une question de pertinence : les dangers du
   * sujet et le ton attendu guident la PLUME. Une étude de marché, un plan de recherche ou
   * une page auteur n'en font rien, et les recevoir dilue les consignes qui les concernent
   * — ce que la borne de longueur de chaque gabarit cherche précisément à empêcher.
   *
   * Même patron que `chosenArchitecture`, qui retire à A4 la délibération du jury : on ne
   * donne pas tout à tout le monde parce que la donnée existe. Sur le premier livre réel,
   * la carte produite par Opus fait 6 472 caractères dont 3 610 pour ces deux seuls
   * champs — plus de la moitié du budget de S3 et S4, dépensée en hors-sujet.
   */
  identityCardDigest: (ctx) => {
    const carte = fromStep("S1")(ctx);
    if (carte === null || typeof carte !== "object") return carte;
    const { dangers: _dangers, expectedTone: _ton, ...reste } = carte as Record<string, unknown>;
    return reste;
  },
  ideaCard: ficheDuMoule,
  imprint: () => EDITEUR,
  language: (ctx) => ctx.step.locale ?? "fr",
  listeningContext: conditionsDEcoute,
  locale: (ctx) => ctx.step.locale ?? "fr",
  manuscript,
  markupSpec: () => NOTATION_DIDASCALIES,
  marketStudy: fromStepAllege("S3"),
  // Le marketplace principal découle de la langue : `.fr` pour un livre français (docs/07
  // §4 bis, qui raisonne marketplace par marketplace).
  marketplace: (ctx) => ((ctx.step.locale ?? "fr") === "fr" ? "amazon.fr" : "amazon.com"),
  maxElements: (ctx) => {
    // La borne vient de la charte I1 (diagramStyle.maxElements), qui l'a elle-même reçue
    // de l'annexe 99 F.2 (≤ 7). Sans charte — impossible dans le DAG, I2 dépend d'I1 —
    // le plafond absolu s'applique.
    const charte = fromStep("I1")(ctx) as { diagramStyle?: { maxElements?: unknown } } | null;
    return typeof charte?.diagramStyle?.maxElements === "number"
      ? charte.diagramStyle.maxElements
      : 7;
  },
  maxVisuals: (ctx) => ctx.mold.maxVisuals,
  // L'obligation de charge est un attribut DU JUGE (docs/08 §2) : elle sort de sa grille,
  // jamais d'un littéral posé à côté — deux constantes finissent toujours par diverger.
  minCharges: (ctx) => grilleDuJuge(ctx).minCharges,
  moldKey: (ctx) => ctx.mold.key,
  pageCount: (ctx) => pagesEstimees(ctx),
  printConstraints: () =>
    "Broché 6×9 pouces, intérieur NOIR ET BLANC (docs/13 §2) ; lecture aussi sur liseuse " +
    "e-ink en niveaux de gris ; images rendues à 300 DPI. Deux couleurs qui ne diffèrent " +
    "que par la teinte deviennent le même gris : toute information portée par la couleur " +
    "doit survivre en niveaux de gris (annexe 99 K.3).",
  moldRules: (ctx) => ({
    structure: structureAlEchelle(ctx),
    wordsPerChapter: fourchetteAlEchelle(ctx),
    fabrication: ctx.mold.fabrication,
    buzz: ctx.mold.buzz,
  }),
  moldStructure: (ctx) => structureAlEchelle(ctx),
  // Fuite des noms (plan de clarté 1.7) : ni `name`, ni `inspiredBy`, ni `analysisSources`
  // ne partent dans une consigne. Les deux résolveurs passent par la MÊME fonction.
  narration: (ctx) => narrationPourPrompt(ctx.narration) ?? ABSENCE_DE_PROFIL,
  narrationProfile: (ctx) => narrationPourPrompt(ctx.narration) ?? ABSENCE_DE_PROFIL,
  /**
   * L'ouverture écrite par E2 POUR CE CHAPITRE — celle que E3 doit reprendre.
   *
   * E2 tournait une fois par chapitre et sa sortie n'allait nulle part : seul `openingDraft`
   * la lisait, figé sur le chapitre 1, pour Z2. E3 rédigeait donc son chapitre sans jamais
   * voir l'ouverture qu'on venait de payer, et en écrivait une autre. Trois conséquences,
   * toutes silencieuses : un appel par chapitre dépensé pour rien ; deux ouvertures écrites
   * là où le pipeline en promet une ; et surtout, **la « première page » que Z2 optimise et
   * que le Juge Buzz note n'était pas celle qui se trouve dans le livre**. Le lecteur qui
   * clique « Feuilleter » sur Amazon voit le texte de E3 ; le juge notait celui de E2.
   *
   * Le commentaire de `persist.ts` affirmait pourtant : « l'ouverture reste dans
   * `StepState.output`, d'où E3 la relit ». Elle y restait ; personne ne la relisait. Un
   * commentaire qui décrit une intention se lit comme s'il décrivait le code.
   */
  chapterOpening: (ctx) => {
    const numero = exigeChapitre(ctx);
    const ouverture = fromStep(`E2:chapitre:${numero}`)(ctx) as { content?: unknown } | null;
    if (typeof ouverture?.content !== "string" || ouverture.content.trim().length === 0) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `L'étape ${ctx.step.key} attend l'ouverture écrite par E2 pour le chapitre ${numero}, ` +
          `qui est vide : une ouverture absente ne se remplace pas par du silence.`,
        { step: ctx.step.key, chapitre: numero },
      );
    }
    return ouverture.content;
  },
  /**
   * La part du chapitre que son ouverture a le droit de prendre.
   *
   * E2 demandait « entre 250 et 350 mots », absolu calibré sur le livre de référence de
   * 25 000 mots. Tant que E3 réécrivait l'ouverture de son côté, ce chiffre ne coûtait rien —
   * il chiffrait un texte qu'on jetait. Maintenant que E3 la reprend telle quelle, il MANGE le
   * budget du chapitre : sur un livre de 8 000 mots en trois chapitres, 350 mots d'ouverture
   * font 15 % du chapitre ; sur un moule workbook à 900 mots par unité, ils en font 39 % et le
   * corps n'a plus la place de tenir la promesse.
   *
   * Un huitième du chapitre, borné : assez pour une scène et sa tension, jamais assez pour que
   * l'accroche devienne le chapitre. Le plancher de 120 mots protège les moules courts — en
   * dessous, ce n'est plus une ouverture, c'est une phrase.
   */
  openingWordBudget: (ctx) => budgetDOuverture(ctx),
  /**
   * L'ouverture ACTUELLE — celle du manuscrit, pas le brouillon de E2.
   *
   * Le gabarit de Z2 annonce « ouverture actuelle, telle qu'elle a été rédigée ». Elle valait
   * la sortie de `E2:chapitre:1`, figée à l'écriture, avant le Tribunal et avant les passes
   * W1 à W6. Z2 tourne en phase buzz, tout à la fin : entre les deux, l'ouverture a pu être
   * réécrite trois fois. Il jugeait donc, et remplaçait, un texte qui n'était plus dans le
   * livre — et le Juge Buzz notait ensuite sa page à lui, pas celle que l'acheteur lit.
   *
   * Le repli sur E2 n'est pas une commodité : `openingDraft` est aussi lu avant que le
   * manuscrit existe, et une absence se dit plutôt qu'elle ne se tait.
   */
  openingDraft: (ctx) => {
    const page = premierePage(ctx.pieces, budgetDOuverture(ctx));
    return page.length > 0 ? page : fromStep("E2:chapitre:1")(ctx);
  },
  outline: (ctx) => architectureRetenue(ctx),
  persona: (ctx) => ctx.persona,
  personaBrief: (ctx) => ({ penName: nomAuteurAffiche(ctx), bio: ctx.persona.bio }),
  personaExcerpts: (ctx) => ctx.persona.sampleTexts,
  personaStyleGuide: (ctx) => ctx.persona.styleGuide,
  philosophie: (ctx) => philosophieDuCandidat(ctx),
  previousSummariesEn: (ctx) => resumesPrecedentsEnTraduction(ctx),
  pointsARetenir,
  positioning: fromStepAllege("S4"),
  previousExercises: fichesPrecedentes,
  previousSummaries: (ctx) => resumesPrecedents(ctx),
  /**
   * Les GABARITS du plan, chacun une seule fois.
   *
   * La version précédente listait le gabarit de chaque ÉTAPE : `E3-redacteur-chapitre`
   * apparaissait une fois par chapitre, `I2-schema` une fois par schéma — 87 entrées pour
   * 49 gabarits sur un livre de 8 000 mots. Or S2 spécialise un GABARIT, pas une
   * exécution : demander trois fois la spécialisation du rédacteur de chapitre n'a aucun
   * sens, et le gabarit S2 se contredisait lui-même en exigeant que « chaque clé du
   * catalogue apparaisse une fois et une seule dans `specializations` ».
   *
   * Les doublons coûtaient aussi du contexte pour rien — assez pour faire dépasser à S2 la
   * borne de son gabarit dès que le plan a grandi (levée de DT-20). Découvert par le
   * premier livre écrit en mode RÉEL, le 2026-08-10 : le mode simulé ne l'avait jamais
   * montré parce que sa carte d'identité tient en un tiers de celle d'un vrai modèle.
   */
  promptCatalogue: (ctx) => [
    ...new Set(
      ctx.plan.steps.map((s) => s.promptKey).filter((cle): cle is string => cle !== undefined),
    ),
  ],
  // « clarte-1 » : E10 n'existe plus, Z5 choisit ses phrases dans le texte (4a.4-B).
  punchLines: (ctx) =>
    ctx.options.chaine === "clarte-1" ? PHRASES_CHOC_SANS_LISTE : fromStep("E10")(ctx),
  quotes: fromStep("Z5"),
  readingContract: fromStep("S5"),
  // `referenceCorpus` (l'étude allégée entière) a été retiré le 2026-08-10 : son unique
  // lecteur, S6, est passé à `comparablesDigest` — il tire des mécaniques des comparables
  // et n'a que faire des griefs et des créneaux, qui appartiennent à S5 (D-054, D-056).
  // Ce que la recherche du livre a RÉELLEMENT établi (N2 vérifie une faisabilité). Le gabarit
  // parle d'« une recherche menée pour cette vérification » : aucune étape du pipeline n'en
  // mène une, idée par idée. Plutôt que d'inventer ce corpus, on sert celui qui existe — les
  // faits R2 avec leur fiabilité, le recoupement R3 et les pages consultées par R1 — et le
  // gabarit conserve le droit de conclure « invérifiable », qu'il exerce quand la matière
  // manque. DETTE : une passe de recherche par idée reste à écrire (docs/15, refresh-facts).
  researchFindings: (ctx) => ({
    facts: digestDesFaits(ctx),
    crossCheck: recoupementPourEcriture(ctx),
    consultedPages: sourcesARelire(ctx),
  }),
  researchIntent: (ctx) => anglesDeRecherche(ctx),
  retainedKeywords: fromStep("Z4"),
  // La description Amazon FRANÇAISE, matière de T5-buzz-en (D-031 → D-106) : le Bureau du
  // Buzz EN transpose sa structure et ses promesses, jamais ses phrases.
  amazonDescriptionFr: fromStep("Z3"),
  rubric: grilleDuJuge,
  runDate: (ctx) => ctx.runDate.toISOString().slice(0, 10),
  sharedBible: (ctx) => ctx.sharedBible ?? "AUCUNE — ce livre n'appartient à aucune série.",
  skillCard: ficheDuMoule,
  skillFormatRules: () => REGLES_FORMAT_SKILL,
  sliders: (ctx) => ctx.options.sliders,
  sourceUrl: (ctx) => sourcesARelire(ctx),
  stories: (ctx) => histoiresPourEcriture(ctx),
  chapterStories: (ctx) => histoiresDuChapitre(ctx),
  storyWordLimit: (ctx) => limiteHistoire(ctx),
  styleGuide: fromStep("E1"),
  targetChapters: (ctx) => ctx.plan.chapterCount,
  targetWords: (ctx) => ctx.options.targetWords,
  sourceChapter: (ctx) => pieceSourcePourTraduction(ctx).content,
  sourceTags: (ctx) => inventaireBalises([pieceSourcePourTraduction(ctx)]),
  /* --- adaptation orale (U1..U5) — jamais branchées avant le 2026-08-09 : le Livre d'Or
     lance un plan tronqué qui s'arrête avant, et le premier livre COMPLET du produit réel
     est mort ici, sur « variables sans source connue ». U1 fut réparée ce jour-là ; U2, U3 et
     U4 restèrent mortes de la MÊME panne jusqu'à ce que le test cesse de les exempter. --- */
  pieceTitle: (ctx) => pieceOrale(ctx).title,
  sourceText: (ctx) =>
    // U5 lit le texte AUDIO-READY (celui que l'oreille entendra) ; U1 lit la pièce écrite.
    ctx.step.key === "U5" ? textesAudioReady(ctx) : pieceOrale(ctx).content,
  // U2 annote et U4 juge le texte SORTI de U1 pour LA MÊME pièce — pas la pièce écrite, qui
  // porte encore les balises du pivot et les renvois visuels que l'adaptation a supprimés.
  oralText: texteAudioReadyDeLaPiece,
  // Le lexique est produit une fois pour tout le livre (U5) : U2 s'en sert pour ne pas
  // re-marquer un terme déjà tranché, U4 pour ne pas reprocher une prononciation imposée.
  pronunciationLexicon: fromStep("U5"),
  tableOfContents: sommaireDuLivre,
  voiceProfile: () => PROFIL_DE_VOIX,
  wordsPerMinute: () => MOTS_PAR_MINUTE_NARRATION,
  figDescriptions: (ctx) => descriptionsDesVisuels(ctx),
  candidateTerms: (ctx) => termesCandidatsProononciation(ctx),
  houseRules: () =>
    // Aucune règle maison n'est déposée à ce jour : le dire est une information, un champ
    // vide serait un oubli. Le jour où la maison fige « Axion-IA se prononce … », la liste
    // vivra dans la configuration — pas dans un prompt.
    "AUCUNE prononciation maison figée à ce jour.",
  /**
   * Les reproches du juge natif, VUS DEPUIS LA TABLE DU CONTEXTE : aucun.
   *
   * T3 tourne d'abord comme harmonisateur, avant que le juge n'ait lu quoi que ce soit — il
   * n'y a alors rien à appliquer, et le dire est une information. Les charges réelles
   * n'existent que PENDANT la boucle de correction native, qui les injecte elle-même à la
   * place de cette valeur (voir `traduction.ts`) : elles sont locales à la boucle, comme les
   * verdicts d'une passe W le sont à la sienne.
   */
  nativeCharges: () =>
    "AUCUN reproche du juge natif à ce stade — il n'a pas encore lu ce manuscrit.",
  /**
   * Les termes du glossaire que le juge conteste : aucun, pour la même raison que ci-dessus.
   * La boucle de correction native les CALCULE — croisement des citations du juge avec les
   * termes figés par T1 — et les injecte à la place de cette valeur (`traduction.ts`).
   */
  contestedTerms: () =>
    "AUCUN terme contesté à ce stade — le juge natif n'a pas encore lu ce manuscrit.",
  styleGuideEn: (ctx) => {
    const bible = bibleDeTraduction(ctx) as { styleGuideEn?: unknown };
    return bible.styleGuideEn ?? bible;
  },
  tagInventory: (ctx) => inventaireBalises(ctx.pieces),
  targetMarket: () =>
    "Marché anglophone : amazon.com d'abord (lecteur américain grand public), puis .co.uk. " +
    "Unités impériales avec équivalents métriques entre parenthèses, monnaie en dollars US.",
  textEn: manuscript,
  threshold: (ctx) => seuilDuJuge(ctx),
  titleAndCover: fromStep("Z1"),
  translationBible: (ctx) => bibleDeTraduction(ctx),
  titleAndSubtitle: (ctx) => titreRetenu(ctx),
  visualBrief: (ctx) => visuelCourant(ctx),
  visualsPerWords: (ctx) => ctx.mold.visualsPerWords,
  wordCountBefore: (ctx) => ctx.pieces.reduce((total, piece) => total + piece.wordCount, 0),
  /**
   * Les mots du CORPS DES CHAPITRES, liminaires deduites — pas la longueur du livre.
   *
   * A1 et A4 raisonnent sur le corps des chapitres ; leur donner le total du livre leur
   * faisait planifier les liminaires DEUX fois, et le juge des prompts refusait le livre
   * au motif que le budget ne bouclait pas.
   */
  chapterBodyWords: (ctx) => chapterBodyWords(ctx.mold, ctx.options.targetWords),
  /**
   * Le nombre de VISUELS, arrêté par le plan (`plan.ts` : « A5 se voit imposer ce nombre ;
   * il ne l'invente pas »). Il était pourtant exposé nulle part, et A5 avait pour règle de
   * le CALCULER depuis le ratio du moule — avec un arrondi qui n'a aucune raison de tomber
   * sur le même entier que celui du plan, lequel a déjà réservé ses créneaux d'étapes.
   */
  targetVisuals: (ctx) => ctx.plan.visualCount,
  /**
   * Le budget de LA piece liminaire que cette etape ecrit, mis a l echelle du livre.
   *
   * Les gabarits portaient leur longueur en dur (« entre 300 et 600 mots »), calibree sur
   * le livre de reference de 25 000 mots. Sur un livre plus court, le plan alloue moins et
   * le gabarit en reclame plus : le budget ne boucle pas, et le juge refuse — a raison.
   */
  pieceWordBudget: (ctx) => budgetDeLaPiece(ctx),
  /**
   * La regle de FIN DE CHAPITRE, dictee par le moule et non par le gabarit.
   *
   * E3 exigeait un pas d action a la fin de CHAQUE chapitre, sans condition — alors que le
   * moule porte un drapeau `requiresAction` que le moule « essai » met a false. Le gabarit
   * demandait donc une balise que le moule interdit, et le juge des prompts a refuse le
   * livre pour cette contradiction. Les gabarits n ont pas de conditionnelle : c est au
   * contexte de rendre la PHRASE qui convient.
   */
  /**
   * La POLITIQUE des pas d action du livre, dictee par le moule.
   *
   * Trois gabarits raisonnaient dessus sans condition : E3 exigeait un pas d action par
   * chapitre, S6 un pas concret par unite, E9 la liste de « tous les pas d action du
   * livre ». Le moule « essai » porte pourtant `requiresAction: false`. Trois gabarits
   * contre un drapeau : le juge des prompts a refuse le livre, et il avait raison.
   *
   * Une seule variable pour les trois, parce que trois formulations de la meme regle
   * finiraient par diverger — c est litteralement le defaut qu on repare ici.
   */
  actionPolicy: (ctx) =>
    ctx.mold.structure.requiresAction
      ? "Ce livre COMPORTE des pas d action : chaque chapitre se clot sur un geste concret " +
        "que le lecteur peut faire aujourd hui, et l Essentiel les reprend tous."
      : "Ce livre ne comporte AUCUN pas d action : le moule ne les prevoit pas. N en propose " +
        "pas, n en invente pas, et ne laisse aucune liste de gestes vide ou factice. Ce que " +
        "le lecteur emporte, il l emporte par la comprehension, pas par une consigne.",
  chapterEndingRule: (ctx) => {
    // DEUX drapeaux, pas un. `requiresARetenir` était lu nulle part alors que le moule
    // fiction le met à false : un roman qui se serait terminé sur un encadré « À retenir »
    // aurait été fabriqué sans que rien ne proteste. Le défaut était jumeau de celui de
    // `requiresAction`, écrit à côté, et il avait survécu à sa correction.
    const aRetenir = ctx.mold.structure.requiresARetenir;
    const action = ctx.mold.structure.requiresAction;
    const debut = aRetenir
      ? "Le chapitre se termine par un encadre {{aretenir}} de 3 a 5 puces"
      : "CE MOULE N UTILISE PAS l encadre {{aretenir}} : n en pose aucun. Le chapitre se " +
        "termine sur sa derniere scene ou sa derniere phrase";
    return action
      ? `${debut}, PUIS au moins un {{action}} : un pas concret que le lecteur peut faire ` +
          "aujourd hui."
      : `${debut}, et rien apres. CE MOULE N UTILISE PAS la balise {{action}} : n en pose ` +
          "aucune, nulle part.";
  },
  /**
   * La POLITIQUE de tension du livre, dictée par le moule — voir
   * `MoldStructure.allowsCrossChapterTension`.
   *
   * E8 (« une boucle ouverte est une question posée tôt et résolue plus tard, dans un AUTRE
   * chapitre ») et S6 (« la tension se construit d'une unité à l'autre », `resolvedAt`
   * strictement supérieur à `openedAt`) l'exigeaient sans condition. La spécialisation d'un
   * guide de méthodes interdit exactement l'inverse. Le juge des prompts a refusé le livre,
   * et il avait raison : aucun des deux ne mentait, il manquait une autorité.
   *
   * Comme pour `actionPolicy` : UNE variable pour les deux gabarits. Deux formulations de la
   * même règle finiraient par diverger, et c'est précisément le défaut qu'on répare.
   */
  tensionPolicy: (ctx) =>
    ctx.mold.structure.allowsCrossChapterTension
      ? "Ce livre se lit dans l ordre : une tension peut etre ouverte dans une unite et " +
        "resolue dans une AUTRE, plus loin. C est meme ce qui fait tourner la page — la " +
        "boucle ouverte est un outil, sers-t en. " +
        PHRASE_DE_REPERE
      : "Ce livre est un REPERTOIRE : chaque unite doit se suffire. Un lecteur qui ouvre la " +
        "septieme sans avoir lu la troisieme ne doit rien manquer. Toute tension que tu " +
        "ouvres se resout AVANT la fin de l unite ou tu l as ouverte. Aucun suspense " +
        "reporte, aucun renvoi a un chapitre ulterieur pour la reponse : ce serait tenir en " +
        "otage un lecteur venu chercher une methode. " +
        PHRASE_DE_REPERE,
  /** Le budget PAR chapitre tel que le plan l a arrete — pas la fourchette du moule. */
  wordsPerChapterTarget: (ctx) =>
    wordsPerChapter(ctx.mold, ctx.options.targetWords, ctx.plan.chapterCount),
  // Les bornes vues par les prompts sont celles de CE livre, pas celles du moule de
  // référence — même raison que .
  wordsPerChapterMax: (ctx) => fourchetteAlEchelle(ctx).max,
  wordsPerChapterMin: (ctx) => fourchetteAlEchelle(ctx).min,
});

/* ============================================================ résolutions fines */

/**
 * Seuil de note du juge de l'étape courante (docs/08 §1 : {@link DEFAULT_JUDGE_THRESHOLD}).
 *
 * Le seuil est cherché par la CLÉ DU JUGE, pas au premier trouvé. La version précédente
 * prenait `judges.find(j => j.threshold !== undefined)` : un moule qui abaissait le seuil
 * d'UN juge l'abaissait pour tous, et docs/08 §2 interdit précisément l'abaissement d'un
 * seuil hors arbitrage humain.
 */
function seuilDuJuge(ctx: RunContext): number {
  const cle = ctx.step.promptKey;
  const surcharge =
    cle === undefined
      ? undefined
      : ctx.mold.judges.find((juge) => juge.judgeKey === cle || cle.startsWith(juge.judgeKey));
  return surcharge?.threshold ?? DEFAULT_JUDGE_THRESHOLD;
}

export { DEFAULT_JUDGE_THRESHOLD };

/* ------------------------------------------------------------ visuels (docs/11) */

/** Le plan des visuels A5, PARSÉ — un plan illisible est un défaut, pas un cas limite. */
export function planDesVisuels(ctx: RunContext): PlannedVisual[] {
  const brut = ctx.outputs.get("A5");
  const parse = visualPlanSchema.safeParse(brut);
  if (!parse.success) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Le plan des visuels A5 est illisible : ${parse.error.issues[0]?.message ?? "forme inattendue"}.`,
      { step: ctx.step.key },
    );
  }
  return parse.data.visuals;
}

/**
 * Le visuel PLANIFIÉ que l'étape courante concerne — ou `undefined` si le créneau du plan
 * statique dépasse ce qu'A5 a réellement planifié (D-028 : le plan de run réserve
 * `visualCount` créneaux I2 avant de connaître la sortie d'A5 ; un créneau au-delà est
 * « sans objet », jamais un échec).
 *
 * Convention (DT-20) : `I2:visuel:n` et `RENDU:visuel:n` désignent le n-ième SCHÉMA du plan
 * A5 ; `I3:graphique:n` et `RENDU:graphique:n` le n-ième GRAPHIQUE ; `I4:illustration:n` la
 * n-ième ILLUSTRATION. Les trois familles sont indexées de la même façon depuis que le plan
 * réserve autant de créneaux de chaque type qu'il y a de visuels : la version d'avant ne
 * numérotait que les schémas, et un livre qui planifiait trois graphiques n'en rendait qu'un
 * — les deux autres figures restaient des appels `{{fig:…}}` sans image.
 */
export function visuelPlanifie(ctx: RunContext, stepKey: string): PlannedVisual | undefined {
  const visuels = planDesVisuels(ctx);
  const nieme = (
    type: PlannedVisual["type"],
    rang: string | undefined,
  ): PlannedVisual | undefined =>
    visuels.filter((visual) => visual.type === type)[Number(rang) - 1];

  const schema = /^(?:I2|RENDU):visuel:(\d+)$/.exec(stepKey);
  if (schema !== null) return nieme("schema", schema[1]);
  const graphique = /^(?:I3|RENDU):graphique:(\d+)$/.exec(stepKey);
  if (graphique !== null) return nieme("chart", graphique[1]);
  const illustration = /^I4:illustration:(\d+)$/.exec(stepKey);
  if (illustration !== null) return nieme("illustration", illustration[1]);
  return undefined;
}

/** Le visuel courant, EXIGÉ — les résolveurs ne tournent que si le créneau a un objet. */
function visuelCourant(ctx: RunContext): PlannedVisual {
  const visuel = visuelPlanifie(ctx, ctx.step.key);
  if (visuel === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande un visuel que le plan A5 n'a pas planifié.`,
      { step: ctx.step.key },
    );
  }
  return visuel;
}

/**
 * Le passage du chapitre où la figure est appelée (docs/11 : « le schéma dit la même
 * chose que lui »). La fenêtre est centrée sur l'appel `{{fig:…}}` ; si le texte ne
 * l'appelle pas (encore), le début du chapitre fait foi.
 */
function extraitPourVisuel(ctx: RunContext): string {
  const visuel = visuelCourant(ctx);
  const piece = ctx.pieces.find(
    (candidate) => candidate.position === POSITION_CHAPITRE_1 + visuel.chapterPosition - 1,
  );
  if (piece === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le visuel « ${visuel.figKey} » vise le chapitre ${visuel.chapterPosition}, qui n'est pas écrit.`,
      { step: ctx.step.key },
    );
  }
  const appel = piece.content.indexOf(`{{fig:${visuel.figKey}}}`);
  if (appel === -1) return piece.content.slice(0, 2_500);
  const debut = Math.max(0, appel - 1_200);
  return piece.content.slice(debut, appel + 1_300);
}

/** Mots réellement écrits — et à défaut (avant l'écriture), l'objectif du wizard. */
function motsDuManuscrit(ctx: RunContext): number {
  const reels = ctx.pieces.reduce((total, piece) => total + piece.wordCount, 0);
  return reels > 0 ? reels : ctx.options.targetWords;
}

/** Nombre de pages ESTIMÉ (docs/13 §2 : le compte final sort du PDF intérieur, lot 6). */
function pagesEstimees(ctx: RunContext): number {
  // Les liminaires assemblées à la fabrication (~6 pièces, docs/09 §1) comptent :
  // chacune ouvre sur un recto et pèse deux pages en moyenne (mesuré, lot 6).
  return estimatePageCount(motsDuManuscrit(ctx), ctx.pieces.length + 6);
}

/**
 * Les options de dessin d'un schéma pour le papier RÉEL du livre (6.2-B2, D-197) : zone de
 * texte du format choisi (`zoneTexteDuFormat`), gouttière du nombre de pages (le compte réel de
 * la fabrication imprimée s'il existe, l'estimation sinon). Jamais un 6×9 supposé.
 */
export function optionsDeDessinDuLivre(
  ctx: RunContext,
  mode: "imprime" | "ebook" = "imprime",
): OptionsDessin {
  const reel = (ctx.outputs.get("FABRICATION:fr:print") as { pageCount?: unknown } | undefined)
    ?.pageCount;
  const pages =
    typeof reel === "number" && Number.isInteger(reel) && reel > 0 ? reel : pagesEstimees(ctx);
  return optionsDessinDuLivre(ctx.trimFormat, pages, mode);
}

/* ------------------------------------------------------- traduction (docs/12) */

/** La bible T1 de la langue de l'étape — `T1:en` pour une étape `en`, jamais en dur. */
function bibleDeTraduction(ctx: RunContext): unknown {
  const locale = ctx.step.locale ?? "fr";
  return fromStep(`T1:${locale}`)(ctx);
}

/**
 * La pièce SOURCE (française) que l'étape de traduction réécrit : le chapitre désigné
 * par `T2:<locale>:chapitre:<i>`, ou la pièce désignée par `T2:<locale>:piece:<kind>`.
 */
function pieceSourcePourTraduction(ctx: RunContext): PieceEcrite {
  const chapitre = /^T2:[a-z]+:chapitre:(\d+)$/.exec(ctx.step.key);
  if (chapitre !== null) {
    const index = Number(chapitre[1]);
    // `kind === "chapitre"` en plus de la position (casseur lot 7, B8) : `chapitre:0`
    // servait l'introduction, et l'erreur prétendait le contraire.
    const piece = ctx.piecesSource.find(
      (candidate) =>
        candidate.kind === "chapitre" && candidate.position === POSITION_CHAPITRE_1 + index - 1,
    );
    if (piece !== undefined) return piece;
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le chapitre source ${index} n'existe pas en français : rien à traduire.`,
      { step: ctx.step.key },
    );
  }
  const parKind = /^T2:[a-z]+:piece:([a-z-]+)$/.exec(ctx.step.key);
  if (parKind !== null) {
    const piece = ctx.piecesSource.find((candidate) => candidate.kind === parKind[1]);
    if (piece !== undefined) return piece;
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Aucune pièce source « ${parKind[1]} » en français : rien à traduire.`,
      { step: ctx.step.key },
    );
  }
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    `L'étape ${ctx.step.key} demande une pièce source de traduction, mais sa clé n'en désigne aucune.`,
    { step: ctx.step.key },
  );
}

/**
 * Inventaire MÉCANIQUE des balises d'un jeu de pièces, dans l'ordre d'apparition — la
 * matière de la « vérification mécanique post-T2 » (docs/12 §1.2) et du `tagInventory`
 * de T3.
 */
export function inventaireBalises(
  pieces: readonly Pick<PieceEcrite, "content" | "title">[],
): { piece: string; kind: string; value: string }[] {
  const inventaire: { piece: string; kind: string; value: string }[] = [];
  for (const piece of pieces) {
    walkPivot(parsePivot(piece.content), (noeud) => {
      if (noeud.type === "fig") {
        inventaire.push({ piece: piece.title, kind: "fig", value: noeud.figKey });
      } else if (noeud.type === "lexique") {
        inventaire.push({ piece: piece.title, kind: "lexique", value: noeud.term });
      } else if (noeud.type === "encadre") {
        inventaire.push({ piece: piece.title, kind: `encadre:${noeud.variant}`, value: "" });
      } else if (noeud.type === "aretenir" || noeud.type === "action") {
        inventaire.push({ piece: piece.title, kind: noeud.type, value: "" });
      }
    });
  }
  return inventaire;
}

/** Résumés EN des pièces déjà traduites AVANT le chapitre courant — vide en tête. */
function resumesPrecedentsEnTraduction(ctx: RunContext): unknown {
  const chapitre = /^T2:[a-z]+:chapitre:(\d+)$/.exec(ctx.step.key);
  if (chapitre === null) {
    return "SANS OBJET — pièce hors chapitres : pas de continuité narrative à tenir.";
  }
  const index = Number(chapitre[1]);
  if (index <= 1) return "NONE — this is the first chapter.";

  // Les chapitres EN déjà traduits (les T2 sont enchaînés), APPARIÉS à leur résumé de
  // continuité — qui vient de E4 et est donc FRANÇAIS. Le dire plutôt que de le
  // maquiller : le traducteur lit le français, c'est son métier, et un résumé anglais
  // qui n'existe pas ne s'invente pas (casseur lot 7, B3 ; D-031).
  const traduits = [...ctx.pieces]
    .filter((piece) => piece.kind === "chapitre")
    .sort((a, b) => a.position - b.position)
    .filter((piece) => piece.position < POSITION_CHAPITRE_1 + index - 1);
  const sources = [...ctx.piecesSource]
    .filter((piece) => piece.kind === "chapitre")
    .sort((a, b) => a.position - b.position);

  if (traduits.length === 0) {
    return (
      "NOT AVAILABLE — the previous chapters have not been translated yet in this run. " +
      "Rely on the translation bible for terminology continuity."
    );
  }
  return traduits.map((piece) => ({
    englishTitle: piece.title,
    sourceSummaryFr:
      sources.find((source) => source.position === piece.position)?.summary ??
      "AUCUN — ce chapitre n'a pas de résumé de continuité en source.",
  }));
}

/** Digest d'une liste de sortie : quelques champs par entrée, jamais le texte entier. */
function listeDigest(
  sortie: unknown,
  nom: string,
  champs: readonly string[],
): Record<string, unknown>[] {
  const valeur = (sortie as Record<string, unknown> | undefined)?.[nom];
  if (!Array.isArray(valeur)) return [];
  return valeur
    .filter(
      (entree): entree is Record<string, unknown> => entree !== null && typeof entree === "object",
    )
    .map((entree) => Object.fromEntries(champs.map((champ) => [champ, entree[champ]])));
}

/**
 * Les sources de la 4e de couverture (docs/11 §4 : « le contenu de la 4e existe déjà —
 * Z3, Z7, Z5 ») — RÉDUITES à ce qu'I6 dérive : le pitch et le résumé de Z3, les trois
 * meilleures citations de Z5, la bio courte de Z7. Le jeu complet faisait dépasser à I6
 * la borne de son gabarit, et VÉRIF-PROMPTS bloquait l'étape — à raison.
 */
function sourcesDeQuatrieme(ctx: RunContext): unknown {
  const z3 = fromStep("Z3")(ctx) as { backCoverPitch?: unknown; insideSummary?: unknown };
  const z5 = fromStep("Z5")(ctx) as { quotes?: unknown };
  const z7 = fromStep("Z7")(ctx) as { authorName?: unknown; bioShort?: unknown };
  return {
    backCoverPitch: z3.backCoverPitch,
    insideSummary: z3.insideSummary,
    bestQuotes: Array.isArray(z5.quotes) ? z5.quotes.slice(0, 3) : [],
    authorName: z7.authorName,
    bioShort: z7.bioShort,
  };
}

/**
 * Le titre et le sous-titre DU LIVRE — rien d'autre.
 *
 * La première version servait AUSSI la variante recommandée par Z1 et sa justification :
 * un buffet. Sur la première couverture réelle (2026-08-11), I6 y a picoré une accroche
 * (« Ne lui faites pas écrire vos messages ») et l'a posée en `front.title` — refusée par
 * l'invariant 8, à raison. La couverture porte le titre du LIVRE : l'optimisation Z1 est
 * une proposition qui attend la décision humaine au checkpoint, pas une matière de
 * composition. On ne met pas sous les yeux d'un modèle ce qu'il ne doit pas utiliser.
 */
function titreRetenu(ctx: RunContext): unknown {
  return { title: ctx.options.title, subtitle: ctx.options.subtitle ?? null };
}

/**
 * La géométrie de couverture fournie à I6 — CALCULÉE depuis la table KDP et l'estimation
 * de pages, jamais par le modèle : « le modèle ne la calcule pas, il l'écho »
 * (`coverGeometrySchema`).
 */
function geometrieCouvertureEstimee(ctx: RunContext): unknown {
  const { geometry } = expectedCoverGeometryForFormat({
    trimFormat: ctx.trimFormat,
    paper: DEFAULT_TRIM.paper,
    pageCount: pagesEstimees(ctx),
  });
  // Exactement les champs de `coverGeometrySchema`, rien de plus : I6 ÉCHO cette
  // géométrie, et une clé surnuméraire écho-ée ferait échouer son schéma strict.
  return geometry;
}

/**
 * Position du premier chapitre dans le manuscrit (docs/04, `Chapter.position` :
 * « 0=préambule, 1=introduction, 2..n=chapitres »).
 *
 * Recopiée depuis `persist.ts` plutôt qu'importée : `context.ts` est lu par `persist.ts`, et
 * l'inverse créerait un cycle. La constante est vérifiée des deux côtés par le Livre d'Or,
 * qui échouerait aussitôt si les deux divergeaient.
 */
export const POSITION_CHAPITRE_1 = 2;

/**
 * Le brief A4 du chapitre courant, retrouvé par sa POSITION et non par son rang de tableau.
 *
 * `chapterBriefsSchema` TRIE les positions avant de vérifier qu'elles se suivent : des briefs
 * rendus dans l'ordre 3, 1, 2 passent donc la validation. Lire `liste[index - 1]` donnait
 * alors au rédacteur du chapitre 1 le brief du chapitre 3, pendant que la persistance rangeait
 * correctement par position — le texte et le sommaire décrivaient deux livres différents, et
 * rien n'échouait.
 */
function briefDuChapitre(ctx: RunContext): unknown {
  const index = exigeChapitre(ctx);
  const briefs = fromStep("A4")(ctx);
  const liste = Array.isArray(briefs)
    ? briefs
    : ((briefs as { briefs?: unknown[]; chapters?: unknown[] } | null)?.briefs ??
      (briefs as { chapters?: unknown[] } | null)?.chapters);
  const brief = Array.isArray(liste)
    ? (liste.find((entree) => (entree as { position?: unknown } | null)?.position === index) ??
      // Repli sur le rang UNIQUEMENT si aucun brief ne porte de position : certains moules
      // pourraient rendre une liste nue, et refuser serait plus sévère que le schéma.
      (liste.every((entree) => (entree as { position?: unknown } | null)?.position === undefined)
        ? liste[index - 1]
        : undefined))
    : undefined;
  if (brief === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `A4 n'a produit aucun brief pour le chapitre ${index} : le sommaire et le plan de run ` +
        `ne décrivent pas le même livre.`,
      { step: ctx.step.key, chapterIndex: index },
    );
  }
  return brief;
}

/**
 * Les exigences que le juge des prompts doit RETROUVER dans les prompts (docs/07 §4). Elles
 * viennent des options de lancement, pas d'une reformulation. Le profil de narration y est
 * mentionné SANS son nom : « fourni à E1 » ou « aucun profil imposé » (plan de clarté 1.7).
 */
export function exigencesDuLivre(ctx: RunContext): string[] {
  // « clarte-1 », places « aucune » et « fin » : la marque n'est pas nommée dans la demande.
  const sansMarque = chapitresSansMarque(ctx);
  return [
    `Public visé : ${ctx.options.audience}.`,
    `Longueur visée : ${ctx.options.targetWords} mots, ${ctx.plan.chapterCount} chapitres.`,
    `Moule éditorial : ${ctx.mold.key}.`,
    `Profil de narration : ${narrationPourPrompt(ctx.narration) === null ? "aucun profil imposé" : "fourni à E1"}.`,
    sansMarque ? `Marque : ${PHRASE_SANS_MARQUE}.` : `Marque Axion-IA : ${ctx.options.brand}.`,
  ];
}

/* ------------------------------- profil de narration, histoires du chapitre ---------- */

/** Dite telle quelle aux deux branches de `tensionPolicy` (plan de clarté 1.4). */
const PHRASE_DE_REPERE =
  "Dans tous les cas, chaque ouverture redit en une phrase le sujet du livre et le rappel utile.";

/**
 * Une absence doit être DITE, et dite de façon non interprétable. « Voix neutre du moule »
 * tout court a conduit S2 à écrire une directive globale « pas de je, pas de personnage-auteur »
 * — une interdiction que personne n'avait posée, et qui contredisait frontalement E0, dont le
 * préambule s'écrit à la première personne. Le juge des prompts a refusé le livre pour cette
 * contradiction, à raison. L'absence de profil ne restreint NI la personne grammaticale NI le
 * registre : elle dit seulement qu'aucun dispositif narratif particulier n'a été demandé.
 */
const ABSENCE_DE_PROFIL =
  "AUCUN profil de narration particulier n'a été choisi : le livre garde simplement la " +
  "voix de l'auteur telle que le persona la définit. Cette absence n'interdit RIEN — " +
  "ni la première personne, ni l'anecdote, ni aucun registre. N'en déduis aucune " +
  "contrainte que le persona ne pose pas lui-même.";

/** Les seuls champs d'un profil de narration qui ont le droit de partir dans une consigne. */
const CHAMPS_DE_NARRATION = ["structure", "rhythm", "readerRelation", "devices", "avoids"] as const;

/**
 * Ce qu'un profil de narration montre aux consignes : les procédés, JAMAIS le nom du profil,
 * ni la référence d'inspiration, ni les sources d'analyse (plan de clarté 1.7 — le nom d'un
 * auteur ou d'un livre ne doit plus fuir dans un prompt, ni dans le livre écrit).
 *
 * Liste blanche : un champ ajouté plus tard au JSON `mechanics` ne part pas par défaut.
 */
export function narrationPourPrompt(
  narration: { name?: string; mechanics: unknown } | null,
): Record<string, unknown> | null {
  if (narration === null) return null;
  const mecaniques = narration.mechanics;
  if (typeof mecaniques !== "object" || mecaniques === null) return null;
  const source = mecaniques as Record<string, unknown>;
  const propre: Record<string, unknown> = {};
  for (const champ of CHAMPS_DE_NARRATION) {
    if (source[champ] !== undefined) propre[champ] = source[champ];
  }
  return Object.keys(propre).length === 0 ? null : propre;
}

/**
 * Le seuil de J6, lu à UN seul endroit : `storyRule.maxWordsWithoutStory` de S6. E3 et le juge
 * J6 (`tribunal.ts`) l'appellent tous deux, pour que le rédacteur écrive sous la limite sur
 * laquelle il sera jugé.
 */
export function seuilHistoire(outputs: ReadonlyMap<string, unknown>): number | undefined {
  const s6 = outputs.get("S6") as { storyRule?: { maxWordsWithoutStory?: unknown } } | undefined;
  const mots = s6?.storyRule?.maxWordsWithoutStory;
  return typeof mots === "number" && Number.isFinite(mots) && mots > 0 ? mots : undefined;
}

/** La phrase servie à E3 ET au juge J6 : un seul texte, un seul nombre. */
export function phraseSeuilHistoire(seuil: number | undefined): string {
  return seuil === undefined
    ? "AUCUNE limite n'est disponible (S6 absent) : n'invente aucun seuil. Place une histoire, un exemple ou une surprise dès que le texte s'étire."
    : `Au plus ${seuil} mots d'affilée sans histoire, exemple ou surprise (seuil de CE livre, fixé par S6).`;
}

function limiteHistoire(ctx: RunContext): string {
  return phraseSeuilHistoire(seuilHistoire(ctx.outputs));
}

/** Minuscules, sans accents ni guillemets ni ponctuation : « Élève à l'écoute » = « eleve a l ecoute ». */
function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** `motif` figure dans `texte` comme suite de mots entiers (les deux sont déjà normalisés). */
function contientMots(texte: string, motif: string): boolean {
  return motif.length > 0 && ` ${texte} `.includes(` ${motif} `);
}

const CONSIGNE_RESERVE_ENTIERE =
  "Le brief de ce chapitre ne désigne aucune histoire de la réserve de façon sûre : voici la " +
  "réserve entière ; n'utiliser que celle que décrit le brief, sinon aucune. Une histoire " +
  "n'est jamais prise pour un autre chapitre. Toute scène imaginée s'annonce (« Imaginez… »).";

const AUCUNE_HISTOIRE_RESERVEE =
  "AUCUNE histoire de la réserve n'est réservée à ce chapitre : n'en prends aucune. " +
  "Toute scène imaginée s'annonce (« Imaginez… »).";

/** La sortie d'A4 sans `clarte` (dans chaque brief), `registre` ni `elementsTitre`. */
function sansFiches(a4: unknown): unknown {
  if (a4 === null || typeof a4 !== "object" || Array.isArray(a4)) return a4;
  const {
    registre: _registre,
    elementsTitre: _elementsTitre,
    ...reste
  } = a4 as Record<string, unknown>;
  const briefs = reste["briefs"];
  if (!Array.isArray(briefs)) return reste;
  return {
    ...reste,
    briefs: briefs.map(sansFiche),
  };
}

/** Un brief de chapitre sans sa fiche `clarte` ; toute autre forme est rendue telle quelle. */
function sansFiche(entree: unknown): unknown {
  const e = entree as { brief?: Record<string, unknown> } | null;
  if (e === null || typeof e !== "object" || e.brief === undefined) return entree;
  const { clarte: _clarte, ...brief } = e.brief;
  return { ...e, brief };
}

/**
 * Les identifiants d'histoires que le livre connaît, lus dans la réserve R4 : LA fonction
 * unique (PR 51, point 4). Le contrôle d'A4 l'appelle ; la tâche 4a.2-B y ajoutera les récits
 * de l'auteur sans toucher à `execute.ts`. Vide si R4 n'a aucune histoire lisible.
 */
export function histoiresConnues(ctx: RunContext): string[] {
  if (ctx.options.chaine === "clarte-1") {
    // 4a.2-B : les histoires que le livre peut servir (récits de l'auteur compris), sans celles
    // qui reposent sur un fait réfuté.
    return histoiresClarte(ctx).flatMap((h) => (typeof h["id"] === "string" ? [h["id"]] : []));
  }
  const reserve = (ctx.outputs.get("R4") as { stories?: unknown } | null | undefined)?.stories;
  if (!Array.isArray(reserve)) return [];
  return (reserve as { id?: unknown }[])
    .map((h) => h?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}

/* ------------------- faits sûrs et histoires honnêtes (4a.2-B, « clarte-1 ») ---- */

const estObjet = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Les faits R2 bien formés, vus par `faitsUtilisables` ; les autres n'y entrent pas. */
function faitsR2Lisibles(ctx: RunContext): FaitR2[] {
  const r2 = ctx.outputs.get("R2");
  const liste = estObjet(r2) && Array.isArray(r2["facts"]) ? (r2["facts"] as unknown[]) : [];
  return liste.flatMap((brut) => {
    if (!estObjet(brut) || typeof brut["id"] !== "string") return [];
    const source = estObjet(brut["source"]) ? brut["source"] : {};
    return [
      {
        id: brut["id"],
        claim: typeof brut["claim"] === "string" ? brut["claim"] : "",
        // Adresse propre au fait : jamais de fausse égalité entre deux faits sans adresse.
        source: { url: typeof source["url"] === "string" ? source["url"] : `r2:${brut["id"]}` },
      },
    ];
  });
}

function verdictsR3Lisibles(ctx: RunContext): FaitR3[] {
  const r3 = ctx.outputs.get("R3");
  const liste = estObjet(r3) && Array.isArray(r3["facts"]) ? (r3["facts"] as unknown[]) : [];
  return liste.flatMap((v) =>
    estObjet(v) &&
    typeof v["factId"] === "string" &&
    (v["status"] === "confirme" || v["status"] === "precaution" || v["status"] === "refute")
      ? [{ factId: v["factId"], status: v["status"], note: String(v["note"] ?? "") }]
      : [],
  );
}

/**
 * Identifiants des faits que R3 a réfutés ; vide hors `clarte-1` (l'ancienne chaîne ne filtre
 * rien). Sert au contrôle d'A4 : un brief ne cite pas un fait écarté.
 */
export function faitsEcartes(ctx: RunContext): string[] {
  if (ctx.options.chaine !== "clarte-1") return [];
  return faitsUtilisables({ facts: faitsR2Lisibles(ctx) }, { facts: verdictsR3Lisibles(ctx) })
    .ecartes;
}

/**
 * La sortie R2 telle que les rédacteurs la lisent. Ancienne chaîne : R2 tel quel. `clarte-1` :
 * sans les faits réfutés, et chaque fait non confirmé porte sa `reserve` (précaution, ou non
 * recoupé). R3, lui, reçoit toujours tous les faits (`factsToCrossCheck`).
 */
function faitsPourEcriture(ctx: RunContext): unknown {
  const r2 = fromStep("R2")(ctx);
  if (ctx.options.chaine !== "clarte-1" || !estObjet(r2) || !Array.isArray(r2["facts"])) return r2;
  const { faits, ecartes } = faitsUtilisables(
    { facts: faitsR2Lisibles(ctx) },
    { facts: verdictsR3Lisibles(ctx) },
  );
  const reserves = new Map(faits.map((f) => [f.id, f.reserve]));
  const out: unknown[] = [];
  for (const brut of r2["facts"] as unknown[]) {
    const id = estObjet(brut) ? brut["id"] : undefined;
    if (typeof id === "string" && ecartes.includes(id)) continue;
    const reserve = typeof id === "string" ? reserves.get(id) : undefined;
    out.push(reserve === undefined || !estObjet(brut) ? brut : { ...brut, reserve });
  }
  return { ...r2, facts: out };
}

/** Le recoupement R3 sans les verdicts des faits écartés (`clarte-1`) ; tel quel sinon. */
function recoupementPourEcriture(ctx: RunContext): unknown {
  const r3 = fromStep("R3")(ctx);
  if (ctx.options.chaine !== "clarte-1" || !estObjet(r3) || !Array.isArray(r3["facts"])) return r3;
  const ecartes = faitsEcartes(ctx);
  return {
    ...r3,
    facts: (r3["facts"] as unknown[]).filter(
      (v) => !(estObjet(v) && typeof v["factId"] === "string" && ecartes.includes(v["factId"])),
    ),
  };
}

/** Récits de l'auteur (brief de lancement), dans l'ordre : `auteur-1`, `auteur-2`… */
function recitsDeLAuteur(ctx: RunContext): RecitAuteur[] {
  return (ctx.launchBrief?.histoires ?? []).map((h) => ({
    texte: h.texte,
    ...(h.accordPublication === undefined ? {} : { accordPublication: h.accordPublication }),
    ...(h.nomsChanges === undefined ? {} : { nomsChanges: h.nomsChanges }),
  }));
}

/**
 * Toutes les histoires servables du livre en `clarte-1`, chacune avec son statut et sa consigne :
 * R4 (sans celles qui reposent sur un fait réfuté) puis les récits de l'auteur, qui gardent
 * leur statut jusqu'à E3. Les objets R4 gardent tous leurs champs.
 */
function histoiresClarte(ctx: RunContext): Record<string, unknown>[] {
  const r4 = ctx.outputs.get("R4");
  const brutes = estObjet(r4) && Array.isArray(r4["stories"]) ? (r4["stories"] as unknown[]) : [];
  const lisibles = brutes.filter(estObjet).filter((h) => typeof h["id"] === "string");
  const entree: HistoireR4[] = lisibles.map((h) => {
    const source = estObjet(h["source"]) ? h["source"] : {};
    return {
      id: h["id"] as string,
      title: typeof h["title"] === "string" ? h["title"] : "",
      summary: typeof h["summary"] === "string" ? h["summary"] : "",
      source: {
        url: typeof source["url"] === "string" ? source["url"] : `r4:${h["id"] as string}`,
      },
    };
  });
  const rendues = histoiresDuLivre({ stories: entree }, recitsDeLAuteur(ctx), {
    r2: { facts: faitsR2Lisibles(ctx) },
    r3: { facts: verdictsR3Lisibles(ctx) },
  });
  const parId = new Map(lisibles.map((h) => [h["id"] as string, h]));
  return rendues.map((h) => {
    const origine = parId.get(h.id);
    return origine === undefined
      ? { id: h.id, statut: h.statut, texte: h.texte, consigne: h.consigne }
      : { ...origine, statut: h.statut, consigne: h.consigne };
  });
}

/** `stories` (A4, E5) : R4 tel quel hors `clarte-1` ; sinon la liste enrichie, même enveloppe. */
function histoiresPourEcriture(ctx: RunContext): unknown {
  const r4 = fromStep("R4")(ctx);
  if (ctx.options.chaine !== "clarte-1") return r4;
  return { ...(estObjet(r4) ? r4 : {}), stories: histoiresClarte(ctx) };
}

/** Parmi `ids`, ceux que `texte` cite par leur identifiant (casse, accents et ponctuation tolérés). */
export function identifiantsCites(texte: string, ids: readonly string[]): string[] {
  const t = normaliser(texte);
  return ids.filter((id) => contientMots(t, normaliser(id)));
}

/** Les `openingStory` de TOUS les briefs du livre, quelle que soit la forme de la sortie A4. */
function ouverturesDuLivre(ctx: RunContext): string[] {
  const a4 = fromStep("A4")(ctx) as { briefs?: unknown; chapters?: unknown } | unknown[] | null;
  const liste = Array.isArray(a4) ? a4 : (a4?.briefs ?? a4?.chapters);
  if (!Array.isArray(liste)) return [];
  return (liste as ({ brief?: { openingStory?: unknown } } | null)[])
    .map((entree) => entree?.brief?.openingStory)
    .filter((ouverture): ouverture is string => typeof ouverture === "string");
}

/**
 * Les histoires de la réserve (R4) réservées à CE chapitre, lues dans `openingStory` du brief
 * A4 et nulle part ailleurs : l'identifiant d'abord, le titre ensuite (guillemets, casse et
 * accents tolérés). Un titre qui désigne plusieurs histoires est ambigu, donc non choisi.
 *
 * Un `openingStory` qui ne désigne rien (ancien run sans identifiant, titre ambigu) ne vaut
 * pas « aucune histoire » : le rédacteur reçoit la réserve entière et la consigne de ne
 * prendre que celle que décrit le brief. Le défaut est journalisé, sans texte du livre.
 *
 * Sauf si un autre brief du livre cite un identifiant de R4 : A4 connaît alors la règle, et une
 * ouverture sans identifiant est une scène composée (règle 5 d'A4). Livrer la réserve entière
 * donnerait au chapitre l'histoire d'un autre.
 */
function histoiresDuChapitre(ctx: RunContext): string {
  const brief = briefDuChapitre(ctx) as {
    brief?: { openingStory?: unknown; clarte?: unknown };
  } | null;
  const reserve = (fromStep("R4")(ctx) as { stories?: unknown } | undefined)?.stories;
  const liste = Array.isArray(reserve) ? (reserve as { id?: unknown; title?: unknown }[]) : [];
  // « clarte-1 » : UNE seule source, la fiche du chapitre. Toutes ses histoires réservées sont
  // servies, citées en ouverture ou non ; une fiche sans histoire n'en sert aucune, jamais la
  // réserve entière (PR 51, point 3).
  if (ctx.options.chaine === "clarte-1") {
    const reservees = ficheClarteSchema.safeParse(brief?.brief?.clarte);
    const ids = reservees.success ? reservees.data.histoiresReservees : [];
    const servies = histoiresClarte(ctx).filter(
      (h) => typeof h["id"] === "string" && ids.includes(h["id"]),
    );
    return servies.length === 0 ? AUCUNE_HISTOIRE_RESERVEE : JSON.stringify(servies, null, 2);
  }
  const ouverture = brief?.brief?.openingStory;
  if (typeof ouverture !== "string" || ouverture.trim().length === 0) {
    return AUCUNE_HISTOIRE_RESERVEE;
  }
  const texte = normaliser(ouverture);
  const citees = (ouvertureNormalisee: string) =>
    liste.filter(
      (h) => typeof h.id === "string" && contientMots(ouvertureNormalisee, normaliser(h.id)),
    );
  const parId = citees(texte);
  const parTitre = liste.filter(
    (h) => typeof h.title === "string" && contientMots(texte, normaliser(h.title)),
  );
  const retenues = parId.length > 0 ? parId : parTitre.length === 1 ? parTitre : [];
  if (retenues.length > 0) return JSON.stringify(retenues, null, 2);
  if (ouverturesDuLivre(ctx).some((autre) => citees(normaliser(autre)).length > 0)) {
    return AUCUNE_HISTOIRE_RESERVEE;
  }
  ctx.journal?.("histoire-chapitre-sans-correspondance", {
    step: ctx.step.key,
    chapterIndex: ctx.step.chapterIndex ?? null,
    titresCorrespondants: parTitre.length,
    tailleReserve: liste.length,
  });
  return `${CONSIGNE_RESERVE_ENTIERE}\n${JSON.stringify(liste, null, 2)}`;
}

/* ------------------------------- le moule, À L'ÉCHELLE DE CE LIVRE ---------- */

/**
 * LE MOULE TEL QU'IL S'APPLIQUE À CE LIVRE — et non tel qu'il est écrit.
 *
 * Un moule exprime ses longueurs pour le livre de RÉFÉRENCE de 25 000 mots : préambule
 * 500, introduction 900, conclusion 800, essentiel 1 200, chapitres de 2 200 à 3 000. Le
 * plan met tout cela à l'échelle depuis le premier lot (`fixedWords`, `wordsPerChapter`) —
 * mais le moule arrivait aux prompts BRUT, jamais mis à l'échelle.
 *
 * Le résultat, sur un livre de 8 000 mots : le plan alloue 160 mots au préambule, le prompt
 * en réclame 500, et S2 fige ces 500 dans les spécialisations de tous les gabarits d'un
 * seul coup. Le budget ne peut alors plus boucler, quelle que soit la qualité du modèle —
 * et le juge des prompts refuse le livre. AUCUN livre d'une autre longueur que 25 000 mots
 * n'était fabricable, et le mode simulé ne pouvait pas le montrer : il n'a qu'un livre, de
 * 25 000 mots, dont les fixtures ont été écrites à la main pour être cohérentes.
 *
 * La mise à l'échelle vit ICI, à la frontière, et une seule fois. J'ai d'abord corrigé
 * quatre gabarits l'un après l'autre — quatre échecs, quatre symptômes, une seule cause.
 * *Corriger un symptôme là où il se voit ne dispense jamais de chercher où il naît.*
 */
function facteurDeLongueur(ctx: RunContext): number {
  return ctx.options.targetWords / TARGET_WORDS_DEFAULT;
}

function structureAlEchelle(ctx: RunContext): MoldConfig["structure"] {
  const facteur = facteurDeLongueur(ctx);
  return {
    ...ctx.mold.structure,
    items: ctx.mold.structure.items.map((item) =>
      item.targetWords === undefined
        ? item
        : { ...item, targetWords: Math.round(item.targetWords * facteur) },
    ),
  };
}

/**
 * La fourchette par chapitre, recentrée sur ce que le plan a réellement arrêté.
 *
 * Les bornes du moule (2 200–3 000) valent pour 25 000 mots. Sur un livre court, le plan
 * vise 2 304 mots par chapitre : garder la fourchette brute laisserait le modèle croire
 * qu'un chapitre de 3 000 mots est acceptable, alors que trois d'entre eux dépasseraient le
 * livre entier. On l'ouvre à ±20 % autour de la cible réelle — assez pour respirer, pas
 * assez pour sortir du budget.
 */
function fourchetteAlEchelle(ctx: RunContext): { min: number; max: number } {
  const cible = wordsPerChapter(ctx.mold, ctx.options.targetWords, ctx.plan.chapterCount);
  return { min: Math.round(cible * 0.8), max: Math.round(cible * 1.2) };
}

/**
 * Quelle pièce liminaire l'étape courante écrit, et son budget de mots.
 *
 * La correspondance est FERMÉE et vit ici : quatre gabarits écrivent une pièce liminaire,
 * chacun la sienne. Une table plutôt qu'une convention de nommage, parce que les clés
 * (`E0`, `E5`, `E6`, `E9`) ne portent pas le genre de la pièce et qu'aucune règle ne
 * permettrait de le deviner.
 */
const PIECE_DE_L_ETAPE: Readonly<Record<string, string>> = Object.freeze({
  E0: "preambule",
  E5: "introduction",
  E6: "conclusion",
  E9: "essentiel",
});

function budgetDeLaPiece(ctx: RunContext): number | string {
  const kind = PIECE_DE_L_ETAPE[ctx.step.key];
  if (kind === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande un budget de pièce liminaire, mais elle n'en écrit aucune.`,
      { step: ctx.step.key },
    );
  }
  const budget = pieceWordBudget(ctx.mold, ctx.options.targetWords, kind);
  // Une pièce sans longueur cible au moule : le dire plutôt que d'inventer un nombre, et
  // laisser le gabarit décider avec ses propres bornes.
  return budget ?? `AUCUNE longueur imposée par le moule pour la pièce « ${kind} ».`;
}

/* ------------------------------------------------- adaptation orale (U1, U5) */

/**
 * La pièce que l'étape orale courante concerne — désignée par sa clé, `U<n>:chapitre:<i>` ou
 * `U<n>:piece:<kind>`, sur le même patron que T2.
 *
 * Le motif accepte TOUTE la famille U et non le seul `U1:` : U2 annote et U4 juge la même
 * pièce, pièce par pièce, et leur `{{pieceTitle}}` a exactement le même sens. Restreindre à
 * `U1:` faisait lever ces deux étapes sur « sa clé n'en désigne aucune » — la panne de U1,
 * réparée pour U1 seul.
 *
 * Dans `ctx.pieces`, PAS `ctx.piecesSource` : la source-pour-traduction n'est chargée que
 * pour les étapes non-françaises (execute.ts), et U1 adapte le manuscrit de SA langue —
 * le premier passage du Livre d'Or complet l'a dit avec sept étapes rouges.
 */
function pieceOrale(ctx: RunContext): PieceEcrite {
  const chapitre = /^U\d:chapitre:(\d+)$/.exec(ctx.step.key);
  if (chapitre !== null) {
    const index = Number(chapitre[1]);
    const piece = ctx.pieces.find(
      (candidate) =>
        candidate.kind === "chapitre" && candidate.position === POSITION_CHAPITRE_1 + index - 1,
    );
    if (piece !== undefined) return piece;
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le chapitre ${index} n'est pas écrit alors que ${ctx.step.key} doit l'adapter à l'oral.`,
      { step: ctx.step.key },
    );
  }
  const parKind = /^U1:piece:([a-z-]+)$/.exec(ctx.step.key);
  if (parKind !== null) {
    const piece = ctx.pieces.find((candidate) => candidate.kind === parKind[1]);
    if (piece !== undefined) return piece;
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Aucune pièce « ${parKind[1]} » écrite : rien à adapter à l'oral pour ${ctx.step.key}.`,
      { step: ctx.step.key },
    );
  }
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    `L'étape ${ctx.step.key} demande une pièce à adapter, mais sa clé n'en désigne aucune.`,
    { step: ctx.step.key },
  );
}

/**
 * Le texte audio-ready COMPLET, assemblé des sorties U1 dans l'ordre du plan. C'est la
 * matière de U5 : un lexique de prononciation bâti sur le texte écrit couvrirait des
 * tournures que l'oreille n'entendra jamais.
 */
function textesAudioReady(ctx: RunContext): string {
  const morceaux: string[] = [];
  for (const step of ctx.plan.steps) {
    if (!step.key.startsWith("U1:")) continue;
    const sortie = ctx.outputs.get(step.key) as { content?: unknown } | undefined;
    if (typeof sortie?.content === "string") morceaux.push(sortie.content);
  }
  if (morceaux.length === 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `U5 n'a trouvé aucun texte audio-ready : les étapes U1 n'ont rien produit.`,
      { step: ctx.step.key },
    );
  }
  return morceaux.join("\n\n");
}

/**
 * Les descriptions des visuels de la pièce courante, tirées du plan des visuels A5 : U1
 * en fait les descriptions parlées qui remplacent les schémas. Une pièce sans visuel le
 * DIT — un champ vide ressemblerait à un oubli de câblage, et c'est précisément un oubli
 * de câblage qui a enterré cette étape pendant dix lots.
 */
function descriptionsDesVisuels(ctx: RunContext): unknown {
  const contenu = pieceOrale(ctx).content;
  const plan = ctx.outputs.get("A5") as { visuals?: unknown[] } | undefined;
  const visuels = Array.isArray(plan?.visuals) ? plan.visuals : [];
  const presents = visuels.filter((visuel) => {
    const figKey = (visuel as { figKey?: unknown } | null)?.figKey;
    return typeof figKey === "string" && contenu.includes(figKey);
  });
  return presents.length === 0 ? "AUCUN visuel dans cette pièce." : presents;
}

/**
 * Le texte audio-ready DE LA PIÈCE de l'étape courante — la sortie du U1 de même suffixe.
 *
 * C'est une arête du DAG rendue lisible : `U2:chapitre:3` dépend de `U1:chapitre:3`, et
 * `fromStep` refuse une sortie absente plutôt que d'annoter du vide. Reprendre `pieceOrale`
 * ici aurait été le piège exact : U2 aurait posé ses pauses sur le texte ÉCRIT — balises du
 * pivot comprises, renvois visuels compris — c'est-à-dire sur un texte que l'adaptation
 * orale venait précisément de faire disparaître.
 */
function texteAudioReadyDeLaPiece(ctx: RunContext): string {
  const suffixe = /^U\d:((?:chapitre:\d+)|(?:piece:[a-z-]+))$/.exec(ctx.step.key);
  if (suffixe === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande le texte audio-ready d'une pièce, mais sa clé n'en ` +
        `désigne aucune (attendu : U<n>:chapitre:<i> ou U<n>:piece:<kind>).`,
      { step: ctx.step.key },
    );
  }
  const amont = `U1:${suffixe[1]}`;
  const sortie = fromStep(amont)(ctx) as { content?: unknown } | null;
  if (typeof sortie?.content !== "string" || sortie.content.trim().length === 0) {
    // Une sortie U1 présente mais sans `content` exploitable : le schéma l'aurait refusée à
    // l'exécution, mais `StepState.output` est relu plus tard (rejeux, run partiel) et c'est
    // là qu'un texte vide passerait pour un texte.
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La sortie de ${amont} ne porte aucun texte audio-ready : ${ctx.step.key} n'a rien à lire.`,
      { step: ctx.step.key, missing: amont },
    );
  }
  return sortie.content;
}

/**
 * Le SOMMAIRE du livre pour le découpage en pistes (U3) : chaque pièce, dans l'ordre, avec son
 * titre et son nombre de mots.
 *
 * Le compte de mots n'est pas décoratif : U3 calcule chaque durée par « mots ÷ débit » et son
 * gabarit l'exige (« les durées sont un calcul, pas une opinion »). Un sommaire sans compte
 * aurait rendu des durées estimées au jugé, présentées comme calculées.
 *
 * Un manuscrit vide LÈVE : un plan de pistes bâti sur zéro pièce serait un livre audio
 * entièrement inventé — le même défaut que `manuscript` refuse quelques lignes plus haut.
 */
function sommaireDuLivre(ctx: RunContext): unknown {
  if (ctx.pieces.length === 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} découpe le livre en pistes, mais aucune pièce n'est écrite.`,
      { step: ctx.step.key },
    );
  }
  return [...ctx.pieces]
    .sort((a, b) => a.position - b.position)
    .map((piece) => ({
      position: piece.position,
      kind: piece.kind,
      title: piece.title,
      words: piece.wordCount,
    }));
}

/* ------------------------------------------------ gabarits de moule (docs/10 §4) */

/**
 * La FICHE MÈRE du chapitre courant : la sortie du PREMIER gabarit que le moule déclare, pour
 * ce chapitre.
 *
 * La règle est volontairement structurelle et non nominative : un moule déclare ses gabarits
 * DANS L'ORDRE OÙ ILS SE PRODUISENT, le premier écrit la fiche (P1 l'artefact, K1 le skill,
 * N1 l'idée, X1 l'énoncé) et les suivants la reprennent (P2/P3/P4, K2, N2, X2). Écrire ici une
 * table « artifactCard → P1-fiche-artefact » aurait mis un nom de moule dans le code, et
 * docs/10 §4 est catégorique : « ajouter un moule = un fichier de config + ses gabarits +
 * seeds, AUCUN code nouveau ».
 *
 * `plan.ts` garantit l'arête : dans un chapitre, chaque étape de moule dépend de la précédente.
 */
function ficheDuMoule(ctx: RunContext): unknown {
  const index = exigeChapitre(ctx);
  const suffixe = `:chapitre:${index}`;
  const mere = ctx.plan.steps.find(
    (step) => step.key.startsWith("MOULE:") && step.key.endsWith(suffixe),
  );
  if (mere === undefined || mere.key === ctx.step.key) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} reprend la fiche produite par le premier gabarit du moule pour ` +
        `le chapitre ${index}, et le plan n'en déclare aucune avant elle : l'ordre des gabarits ` +
        `du moule ne correspond pas à ce qu'ils lisent (docs/10 §4).`,
      { step: ctx.step.key, chapterIndex: index },
    );
  }
  return fromStep(mere.key)(ctx);
}

/**
 * Les fiches déjà produites par LE MÊME gabarit dans les chapitres précédents.
 *
 * C'est la matière de `{{previousExercises}}` : « les exercices déjà posés définissent où en
 * est le lecteur ». La liste vide est une INFORMATION — le premier exercice du cahier ne peut
 * rien supposer d'acquis — et se dit en toutes lettres plutôt qu'en `[]`, qu'un modèle lit
 * comme « il n'y en a jamais eu ».
 */
function fichesPrecedentes(ctx: RunContext): unknown {
  const cle = /^MOULE:(.+):chapitre:(\d+)$/.exec(ctx.step.key);
  if (cle === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande les fiches déjà produites par son gabarit, mais sa clé ` +
        `n'est pas celle d'un gabarit de moule (attendu : MOULE:<clé>:chapitre:<i>).`,
      { step: ctx.step.key },
    );
  }
  const gabarit = cle[1] ?? "";
  const index = Number(cle[2]);
  const faites: { chapterIndex: number; card: unknown }[] = [];
  for (let precedent = 1; precedent < index; precedent += 1) {
    const key = `MOULE:${gabarit}:chapitre:${precedent}`;
    if (ctx.outputs.has(key)) faites.push({ chapterIndex: precedent, card: ctx.outputs.get(key) });
  }
  if (faites.length === 0) {
    return (
      "AUCUNE — c'est la première fiche produite par ce gabarit : rien n'a encore été posé " +
      "au lecteur, ne suppose aucun acquis."
    );
  }
  return faites;
}

/**
 * Les termes candidats à la prononciation, pour U5 : l'union de ce que chaque U1 a signalé
 * (`termsForPronunciation`) et d'un repérage mécanique — sigles en capitales dans le texte
 * audio-ready. Le repérage est volontairement fruste : c'est U5 qui trie, et son schéma
 * l'oblige à rendre compte de CHAQUE terme reçu.
 */
function termesCandidatsProononciation(ctx: RunContext): string[] {
  const termes = new Set<string>();
  for (const step of ctx.plan.steps) {
    if (!step.key.startsWith("U1:")) continue;
    const sortie = ctx.outputs.get(step.key) as { termsForPronunciation?: unknown } | undefined;
    if (Array.isArray(sortie?.termsForPronunciation)) {
      for (const terme of sortie.termsForPronunciation) {
        if (typeof terme === "string" && terme.length > 0) termes.add(terme);
      }
    }
  }
  for (const sigle of textesAudioReady(ctx).match(/\b[A-ZÀ-Ý]{2,8}\b/g) ?? []) {
    termes.add(sigle);
  }
  return [...termes].sort((a, b) => a.localeCompare(b, "fr"));
}

/** La pièce déjà écrite pour le chapitre courant. */
function pieceDuChapitre(ctx: RunContext): PieceEcrite {
  const index = exigeChapitre(ctx);
  // Par POSITION, pas par rang dans la liste : si une pièce manque — chapitre non encore
  // écrit, run partiel de docs/15 qui ne régénère que le chapitre 3 — le rang glisse et l'on
  // sert le texte d'un autre chapitre. E4 résumerait alors le mauvais chapitre, en silence.
  const piece = chapitres(ctx).find(
    (candidate) => candidate.position === POSITION_CHAPITRE_1 + index - 1,
  );
  if (piece === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le chapitre ${index} n'est pas écrit alors que ${ctx.step.key} en a besoin.`,
      { step: ctx.step.key, chapterIndex: index },
    );
  }
  return piece;
}

/**
 * Résumés de continuité des chapitres PRÉCÉDENTS (docs/06 §2 : les chapitres sont
 * séquentiels précisément pour que ceci existe). Le premier chapitre n'en a aucun, et c'est
 * une information — pas un trou.
 */
function resumesPrecedents(ctx: RunContext): unknown {
  const index = exigeChapitre(ctx);
  const precedents = chapitres(ctx).slice(0, index - 1);
  if (precedents.length === 0) {
    return "AUCUN — c'est le premier chapitre du livre.";
  }
  return precedents.map((piece) => ({ title: piece.title, summary: piece.summary }));
}

/** La philosophie du candidat A1 courant, déduite de la clé d'étape `A1:candidat:N`. */
function philosophieDuCandidat(ctx: RunContext): string {
  const match = /^A1:candidat:(\d+)$/.exec(ctx.step.key);
  const rang = match === null ? Number.NaN : Number(match[1]);
  const philosophie = ARCHITECTURE_PHILOSOPHIES[rang - 1];
  if (philosophie === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande une philosophie d'architecture, mais sa clé ne désigne ` +
        `aucun des ${ARCHITECTURE_PHILOSOPHIES.length} candidats.`,
      { step: ctx.step.key },
    );
  }
  return philosophie;
}

/**
 * Les angles distincts du plan de recherche R1.
 *
 * On ne réinjecte PAS le plan entier. Ce n'est pas une économie de caractères de principe :
 * `R2-extracteur-de-faits` borne son prompt compilé à 16 000 caractères, et le plan complet
 * l'y faisait dépasser — VÉRIF-PROMPTS bloquait l'étape, à raison (« risque de dilution des
 * consignes »). La borne du gabarit dit ce dont le prompt a besoin ; la respecter, c'est
 * choisir CE qu'on injecte plutôt que tout empiler.
 */
function anglesDeRecherche(ctx: RunContext): string[] {
  const plan = fromStep("R1")(ctx) as { queries?: unknown };
  if (!Array.isArray(plan.queries)) return [];
  const angles = new Set<string>();
  for (const brute of plan.queries) {
    const requete = brute as { angle?: unknown; intent?: unknown };
    if (typeof requete.angle === "string") angles.add(requete.angle);
    else if (typeof requete.intent === "string") angles.add(requete.intent);
  }
  return [...angles];
}

/**
 * L'architecture retenue par A2 : le sommaire final, le nombre de chapitres et les motifs
 * du choix — sans les évaluations des candidates écartées.
 *
 * `borrowings` est CONSERVÉ : ce sont les bonnes idées greffées depuis les candidates
 * perdantes, et les perdre reviendrait à faire délibérer un jury pour n'en garder que le
 * verdict. `reservations` aussi — une réserve exprimée par le juge et jamais transmise à
 * l'auteur du texte est une critique qui ne sert à rien.
 */
function architectureRetenue(ctx: RunContext): unknown {
  const a2 = fromStep("A2")(ctx);
  // Une sortie qui n'est pas un objet — le modèle a rendu une chaîne, un tableau, `null` —
  // était déstructurée en `{}` ou, pour une chaîne, en un objet lettre par lettre : A3
  // recevait alors une architecture qui n'en était pas une, sans que rien n'échoue. Le
  // schéma de sortie l'aurait refusée, mais ce chemin sert aussi les rejeux et les données
  // héritées, et un contexte doit dire ce qu'il ne peut pas construire.
  if (a2 === null || typeof a2 !== "object" || Array.isArray(a2)) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La sortie de A2 n'est pas une architecture exploitable (${typeof a2}) : ` +
        `${ctx.step.key} ne peut pas s'appuyer dessus.`,
      { step: ctx.step.key },
    );
  }
  const { evaluations: _evaluations, ...retenue } = a2 as Record<string, unknown>;
  return retenue;
}

/**
 * Digest des faits : l'affirmation, son identifiant et sa fiabilité — sans les citations
 * ni les URL.
 *
 * L'identifiant est CONSERVÉ, et c'est le point : les briefs (A4) et les chapitres (E3)
 * désignent les faits par `factIds`, et le contrôle « chaque affirmation chiffrée porte sa
 * source » de W5 remonte de cet identifiant jusqu'à la source complète. Un digest sans
 * identifiants aurait fait des faits une matière anonyme, invérifiable en aval.
 */
function digestDesFaits(ctx: RunContext): unknown {
  const sortie = faitsPourEcriture(ctx) as { facts?: unknown };
  if (!Array.isArray(sortie.facts)) return sortie;
  return sortie.facts.map((brut) => {
    const fait = brut as {
      id?: unknown;
      claim?: unknown;
      reliability?: unknown;
      critical?: unknown;
      reserve?: unknown;
    };
    return {
      id: fait.id,
      claim: fait.claim,
      reliability: fait.reliability,
      critical: fait.critical === true,
      // Seulement en `clarte-1` et seulement si le fait n'est pas confirmé : l'ancienne chaîne
      // garde exactement la forme (et l'empreinte) d'avant.
      ...(typeof fait.reserve === "string" ? { reserve: fait.reserve } : {}),
    };
  });
}

/** Les pages à relire, telles que R1 les a repérées — URL et titre, rien de plus. */
function sourcesARelire(ctx: RunContext): { url: string; title: string }[] {
  const plan = fromStep("R1")(ctx) as { sources?: unknown };
  if (!Array.isArray(plan.sources)) return [];
  return plan.sources
    .map((brute) => brute as { url?: unknown; title?: unknown })
    .filter(
      (source): source is { url: string; title: string } =>
        typeof source.url === "string" && typeof source.title === "string",
    )
    .map((source) => ({ url: source.url, title: source.title }));
}

function exigeChapitre(ctx: RunContext): number {
  if (ctx.step.chapterIndex === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `L'étape ${ctx.step.key} demande un contexte de chapitre sans porter de numéro de chapitre.`,
      { step: ctx.step.key },
    );
  }
  return ctx.step.chapterIndex;
}

/**
 * Les interdits du livre — variable la plus injectée du catalogue (28 gabarits).
 *
 * Trois sources se cumulent, et aucune n'est décorative : les dangers propres au sujet
 * (S1, annexe 99 B.1 « dangers spécifiques à ce sujet »), les interdits de langue du moule,
 * et l'engagement de marque de docs/10 §1 — « aucune » veut dire ZÉRO référence à
 * axion-ia.com, vérifié mécaniquement plus loin par l'étape CONTROLE-MARQUE. L'injecter ici
 * évite de compter sur un contrôle a posteriori pour rattraper ce qu'on n'a jamais demandé.
 */
function interdits(ctx: RunContext): string[] {
  const liste: string[] = [];

  const carte = ctx.outputs.get("S1");
  const dangers = (carte as { dangers?: unknown } | undefined)?.dangers;
  if (Array.isArray(dangers)) {
    liste.push(...dangers.filter((d): d is string => typeof d === "string"));
  }

  const buzz = ctx.mold.buzz.descriptionAngle;
  if (buzz !== undefined) liste.push(`Ne pas contredire l'angle du moule : ${buzz}.`);

  if (chapitresSansMarque(ctx)) {
    // « clarte-1 » : la marque n'est jamais nommée (la citer la ferait entrer dans le texte).
    // Le scan mécanique (`runBrandControl`) vérifie le plafond 0 dans les chapitres.
    liste.push(
      `Dans le corps du livre : ${PHRASE_SANS_MARQUE} (un scan du manuscrit le vérifiera).`,
    );
  } else if (ctx.options.brand === "aucune") {
    liste.push(
      "AUCUNE référence à Axion-IA, axion-ia.com, ni à une méthode propriétaire : le livre est " +
        "lancé sans marque et un scan mécanique du manuscrit le vérifiera (docs/10 §1).",
    );
  } else if (ctx.options.brand === "mention-discrete") {
    // Le nombre vient de `plafondDeMentions`, la MÊME fonction qu'interroge le scan
    // mécanique `runBrandControl`. Il était écrit « DEUX » en toutes lettres ici et `2` en
    // chiffre là-bas : demander au modèle un plafond et en contrôler un autre est la
    // définition d'un livre refusé pour avoir obéi.
    const plafond = plafondDeMentions(ctx.options.brand, ctx.options.brandMentions);
    liste.push(
      `Au maximum ${plafond} référence(s) contextuelle(s) naturelle(s) à Axion-IA dans le ` +
        "corps du livre, jamais sur un ton publicitaire (docs/10 §1).",
    );
  }

  if (liste.length === 0) {
    // Une liste d'interdits vide est possible et légitime tant que S1 n'a pas tourné (S1
    // est le seul gabarit qui ne la reçoit pas). La rendre EXPLICITE vaut mieux qu'un `[]`
    // que le modèle lira comme « rien n'est interdit ».
    return ["Aucun interdit spécifique connu à ce stade : appliquez les règles générales."];
  }
  return liste;
}

/* =================================================================== l'API */

/**
 * Résout les variables demandées par un gabarit.
 *
 * Rend des CHAÎNES : c'est ce que le compilateur injecte. Les valeurs structurées partent en
 * JSON indenté — un modèle lit mieux un objet formaté qu'une ligne de mille caractères, et
 * la trace du prompt compilé (archivée par le `PromptSnapshot`) redevient relisible.
 */
export function resolveVariables(
  names: readonly string[],
  ctx: RunContext,
): Record<string, string> {
  const values: Record<string, string> = {};
  const inconnues: string[] = [];

  for (const name of names) {
    const enAttente = EN_ATTENTE[name];
    if (enAttente !== undefined) {
      values[name] = enAttente;
      continue;
    }
    const resolver = SOURCES[name];
    if (resolver === undefined) {
      inconnues.push(name);
      continue;
    }
    const value = resolver(ctx);
    values[name] = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  }

  if (inconnues.length > 0) {
    // Lever plutôt que d'injecter une chaîne vide : un prompt amputé de son contexte rend
    // une réponse PLAUSIBLE, donc indétectable en aval. C'est le pire échec possible ici.
    throw new BookForgeError(
      "CONFIG_INVALID",
      `L'étape ${ctx.step.key} demande des variables sans source connue : ${inconnues.join(", ")}. ` +
        `Ajoutez-les à la table de \`context.ts\` plutôt que de les laisser vides.`,
      { step: ctx.step.key, variables: inconnues },
    );
  }

  return values;
}

/** Les variables que ce module sait résoudre — utilisé par un test de couverture. */
export function knownVariables(): string[] {
  return [...Object.keys(SOURCES), ...Object.keys(EN_ATTENTE)].sort();
}

/**
 * Les variables qu'AUCUNE table ne peut résoudre — et pourquoi.
 *
 * Elles n'existent qu'au moment de l'appel, dans la boucle qui le déclenche : le texte d'un
 * chapitre à la troisième réécriture d'une salve, les verdicts de CETTE salve, le rang d'une
 * tentative de régénération d'image. Rien de tout cela n'est en base, rien ne survit à
 * l'étape — les mettre dans `SOURCES` aurait obligé la table à rendre une valeur pour un
 * instant qui n'existe pas encore.
 *
 * Cette table N'EST PAS une exemption : c'est une SOURCE, déclarée et nommée, dont la valeur
 * est le site d'injection. Le test de couverture s'en sert dans les deux sens — il vérifie
 * qu'aucune de ces variables n'est demandée par une étape du plan (elle y lèverait, faute
 * d'orchestrateur), et qu'aucune n'est morte (un gabarit doit la demander). Une entrée qui
 * n'aurait plus de gabarit serait le début d'une liste « en retard » : c'est exactement ce
 * qui a laissé cinq phases sur huit hors de tout contrôle jusqu'au 2026-08-10.
 */
export const VARIABLES_ORCHESTREES: Readonly<Record<string, string>> = Object.freeze({
  chapterText:
    "tribunal.ts, `appliquerPasse` — le texte du chapitre DANS l'état où la boucle qualité " +
    "l'a laissé. La version persistée est celle d'avant la salve : la servir ferait réécrire " +
    "trois fois la même faute.",
  verdicts:
    "tribunal.ts, `appliquerPasse` — les verdicts EN ÉCHEC de la salve courante, qui " +
    "n'existent qu'entre le jugement et la réécriture qu'ils commandent.",
  readability:
    "tribunal.ts, `appliquerPasse` — les mesures de lisibilité du texte courant, recalculées " +
    "à chaque passe (docs/08 §2).",
  target:
    "visuals.ts, `jugerImage` — ce que J11 regarde : un visuel interne ou la couverture " +
    "dépliée. La même étape sert les deux (docs/11 §1.4 et §4.5).",
  coverRules:
    "visuals.ts, `jugerImage` — les règles propres à la couverture ; « sans objet » et dit " +
    "comme tel pour un visuel interne.",
  attempt:
    "visuals.ts, `jugerImage` — le rang de la tentative : une image est régénérée jusqu'à " +
    "trois fois avec correctifs (docs/11 §1.4).",
});

/** Les variables injectées par un orchestrateur — utilisé par le test de couverture. */
export function orchestratedVariables(): string[] {
  return Object.keys(VARIABLES_ORCHESTREES).sort();
}

/** Compte de mots d'un contenu pivot, en passant par le parseur (ADR-6, docs/09). */
export function pivotWordCount(content: string): number {
  return countWords(parsePivot(content));
}
