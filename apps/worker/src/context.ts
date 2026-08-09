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

import {
  BookForgeError,
  countWords,
  parsePivot,
  pivotToPlainText,
  visualPlanSchema,
  walkPivot,
  type LaunchOptions,
  type MoldConfig,
  type PlannedVisual,
  type RunPlan,
  type RunPlanStep,
} from "@bookforge/shared";
import { DEFAULT_TRIM, estimatePageCount } from "@bookforge/fabrication";
import { expectedCoverGeometry } from "@bookforge/visuals";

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
  mold: MoldConfig;
  /** Date de LANCEMENT du run — jamais `new Date()` : deux étapes du même run doivent
   *  déclarer la même date, sinon la fraîcheur des faits change en cours de route. */
  runDate: Date;
  persona: {
    penName: string;
    bio: string | null;
    styleGuide: unknown;
    sampleTexts: unknown;
  };
  narration: { name: string; mechanics: unknown } | null;
  /** Bible partagée de la série, quand le livre appartient à une série. */
  sharedBible: unknown;
  /** Sorties des étapes déjà terminées, par clé d'étape. */
  outputs: ReadonlyMap<string, unknown>;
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
  "Progression par objections : chaque chapitre lève la raison pour laquelle le lecteur n'a pas encore agi.",
  "Progression par cas : chaque chapitre part d'une situation concrète et en extrait la règle générale.",
]);

/* ============================================================ table des sources */

type Resolver = (ctx: RunContext) => unknown;

/**
 * Sortie d'une étape déjà terminée. Absente ⇒ ERREUR : l'étape dépendait d'elle, donc le DAG
 * l'a forcément fait passer `done` avant. Une valeur manquante ici signale une arête oubliée
 * dans le plan, pas une donnée optionnelle.
 */
function fromStep(stepKey: string): Resolver {
  return (ctx) => {
    if (!ctx.outputs.has(stepKey)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `L'étape ${ctx.step.key} attend la sortie de ${stepKey}, qui n'a pas été produite : ` +
          `il manque une arête dans le plan (docs/06 §2).`,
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
});

/**
 * LA table. Une ligne par variable de gabarit, dans l'ordre alphabétique pour qu'elle se
 * relise contre la liste des en-têtes.
 */
const SOURCES: Readonly<Record<string, Resolver>> = Object.freeze({
  analogies: fromStep("R5"),
  artDirection: fromStep("I1"),
  audience: (ctx) => ctx.options.audience,
  backCopySources: (ctx) => sourcesDeQuatrieme(ctx),
  chapterExcerpt: (ctx) => extraitPourVisuel(ctx),
  coverGeometry: (ctx) => geometrieCouvertureEstimee(ctx),
  authorName: (ctx) => ctx.persona.penName,
  authorPersona: (ctx) => ({
    penName: ctx.persona.penName,
    bio: ctx.persona.bio,
    styleGuide: ctx.persona.styleGuide,
  }),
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
  chapterBoundaries: (ctx) =>
    chapitres(ctx).map((piece) => ({
      position: piece.position,
      title: piece.title,
      wordCount: piece.wordCount,
    })),
  chapterBrief: (ctx) => briefDuChapitre(ctx),
  chapterBriefs: fromStep("A4"),
  chapterContent: (ctx) => pieceDuChapitre(ctx).content,
  chapterExcerpts: (ctx) =>
    chapitres(ctx).map((piece) => ({ title: piece.title, content: piece.content })),
  chapterSummaries: (ctx) =>
    chapitres(ctx).map((piece) => ({ title: piece.title, summary: piece.summary })),
  // L'architecture RETENUE, pas la délibération du jury. A2 rend aussi l'évaluation des
  // trois candidates sur dix critères : c'est précieux pour la traçabilité (et ça reste dans
  // `StepState.output`), mais A3 et A4 n'ont pas à relire pourquoi les deux autres ont
  // perdu — et le jeu complet faisait dépasser à A4 la borne de son gabarit.
  chosenArchitecture: (ctx) => architectureRetenue(ctx),
  comparableCategories: fromStep("S3"),
  // Dix comparables : c'est le nombre que S3 exploite (annexe 99 C.1) — au-delà, l'étude
  // dilue plutôt qu'elle n'informe.
  comparableCount: () => 10,
  comparables: fromStep("S3"),
  // I6 n'a besoin que des comparables ATTESTÉS, pas de l'étude entière : le prompt de
  // couverture dépassait sa borne (VÉRIF-PROMPTS, TROP_LONG) en recevant plaintes,
  // opportunités et sources — dont il n'a que faire pour composer une vignette.
  comparablesDigest: (ctx) => {
    const s3 = fromStep("S3")(ctx) as { attestedComparables?: unknown } | null;
    return Array.isArray(s3?.attestedComparables) ? s3.attestedComparables : [];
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
  facts: fromStep("R2"),
  factsDigest: (ctx) => digestDesFaits(ctx),
  // Les seuls faits DÉSIGNÉS PAR LE PLAN pour le visuel courant : I3 reçoit sa matière,
  // pas la FactBase entière — qui faisait dépasser sa borne de gabarit (TROP_LONG).
  factsForVisual: (ctx) => {
    const voulus = new Set(visuelCourant(ctx).factIds);
    const r2 = fromStep("R2")(ctx) as { facts?: unknown } | null;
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
    ctx.options.forcedChapters ?? "AUCUN — l'architecte calcule le nombre de chapitres.",
  glossary: (ctx) => ctx.glossary,
  glossaryFr: (ctx) => ctx.glossaryEntries.filter((entree) => entree.language === "fr"),
  glossaryMinTerms: (ctx) => ctx.mold.structure.glossaryMinTerms,
  manuscriptEn: manuscript,
  glossaryState: (ctx) => ctx.glossary,
  identityCard: fromStep("S1"),
  language: (ctx) => ctx.step.locale ?? "fr",
  locale: (ctx) => ctx.step.locale ?? "fr",
  manuscript,
  marketStudy: fromStep("S3"),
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
  moldKey: (ctx) => ctx.mold.key,
  pageCount: (ctx) => pagesEstimees(ctx),
  printConstraints: () =>
    "Broché 6×9 pouces, intérieur NOIR ET BLANC (docs/13 §2) ; lecture aussi sur liseuse " +
    "e-ink en niveaux de gris ; images rendues à 300 DPI. Deux couleurs qui ne diffèrent " +
    "que par la teinte deviennent le même gris : toute information portée par la couleur " +
    "doit survivre en niveaux de gris (annexe 99 K.3).",
  moldRules: (ctx) => ({
    structure: ctx.mold.structure,
    wordsPerChapter: ctx.mold.wordsPerChapter,
    fabrication: ctx.mold.fabrication,
    buzz: ctx.mold.buzz,
  }),
  moldStructure: (ctx) => ctx.mold.structure,
  narration: (ctx) => ctx.narration ?? "AUCUN profil de narration choisi : voix neutre du moule.",
  narrationProfile: (ctx) =>
    ctx.narration ?? "AUCUN profil de narration choisi : voix neutre du moule.",
  openingDraft: (ctx) => fromStep("E2:chapitre:1")(ctx),
  outline: (ctx) => architectureRetenue(ctx),
  persona: (ctx) => ctx.persona,
  personaBrief: (ctx) => ({ penName: ctx.persona.penName, bio: ctx.persona.bio }),
  personaExcerpts: (ctx) => ctx.persona.sampleTexts,
  personaStyleGuide: (ctx) => ctx.persona.styleGuide,
  philosophie: (ctx) => philosophieDuCandidat(ctx),
  previousSummariesEn: (ctx) => resumesPrecedentsEnTraduction(ctx),
  pointsARetenir,
  positioning: fromStep("S4"),
  previousSummaries: (ctx) => resumesPrecedents(ctx),
  promptCatalogue: (ctx) =>
    ctx.plan.steps.filter((s) => s.promptKey !== undefined).map((s) => s.promptKey),
  punchLines: fromStep("E10"),
  quotes: fromStep("Z5"),
  readingContract: fromStep("S5"),
  referenceCorpus: fromStep("S3"),
  researchIntent: (ctx) => anglesDeRecherche(ctx),
  retainedKeywords: fromStep("Z4"),
  runDate: (ctx) => ctx.runDate.toISOString().slice(0, 10),
  sharedBible: (ctx) => ctx.sharedBible ?? "AUCUNE — ce livre n'appartient à aucune série.",
  sliders: (ctx) => ctx.options.sliders,
  sourceUrl: (ctx) => sourcesARelire(ctx),
  stories: fromStep("R4"),
  styleGuide: fromStep("E1"),
  targetChapters: (ctx) => ctx.plan.chapterCount,
  targetWords: (ctx) => ctx.options.targetWords,
  sourceChapter: (ctx) => pieceSourcePourTraduction(ctx).content,
  sourceTags: (ctx) => inventaireBalises([pieceSourcePourTraduction(ctx)]),
  /* --- adaptation orale (U1, U5) — jamais branchées avant le 2026-08-09 : le Livre d'Or
     lance un plan tronqué qui s'arrête avant, et le premier livre COMPLET du produit réel
     est mort ici, sur « variables sans source connue ». --- */
  pieceTitle: (ctx) => pieceOrale(ctx).title,
  sourceText: (ctx) =>
    // U5 lit le texte AUDIO-READY (celui que l'oreille entendra) ; U1 lit la pièce écrite.
    ctx.step.key === "U5" ? textesAudioReady(ctx) : pieceOrale(ctx).content,
  figDescriptions: (ctx) => descriptionsDesVisuels(ctx),
  candidateTerms: (ctx) => termesCandidatsProononciation(ctx),
  houseRules: () =>
    // Aucune règle maison n'est déposée à ce jour : le dire est une information, un champ
    // vide serait un oubli. Le jour où la maison fige « Axion-IA se prononce … », la liste
    // vivra dans la configuration — pas dans un prompt.
    "AUCUNE prononciation maison figée à ce jour.",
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
  wordsPerChapterMax: (ctx) => ctx.mold.wordsPerChapter.max,
  wordsPerChapterMin: (ctx) => ctx.mold.wordsPerChapter.min,
});

/* ============================================================ résolutions fines */

/**
 * Seuil de note du juge de l'étape courante (docs/08 §1 : 8,5 par défaut).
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

/** Seuil par défaut du Tribunal (docs/08 §1). */
export const DEFAULT_JUDGE_THRESHOLD = 8.5;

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

/** Le titre RETENU par Z1 — la variante recommandée, pas la délibération entière. */
function titreRetenu(ctx: RunContext): unknown {
  const base = { title: ctx.options.title, subtitle: ctx.options.subtitle ?? null };
  if (!ctx.outputs.has("Z1")) return { ...base, optimized: "AUCUNE optimisation Z1." };
  const z1 = ctx.outputs.get("Z1") as {
    variants?: unknown[];
    recommendedIndex?: unknown;
    recommendationRationale?: unknown;
  };
  const index = typeof z1.recommendedIndex === "number" ? z1.recommendedIndex : 0;
  return {
    ...base,
    optimized: Array.isArray(z1.variants) ? (z1.variants[index] ?? null) : null,
    rationale: z1.recommendationRationale ?? null,
  };
}

/**
 * La géométrie de couverture fournie à I6 — CALCULÉE depuis la table KDP et l'estimation
 * de pages, jamais par le modèle : « le modèle ne la calcule pas, il l'écho »
 * (`coverGeometrySchema`).
 */
function geometrieCouvertureEstimee(ctx: RunContext): unknown {
  const { geometry } = expectedCoverGeometry({
    ...DEFAULT_TRIM,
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
const POSITION_CHAPITRE_1 = 2;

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

/* ------------------------------------------------- adaptation orale (U1, U5) */

/**
 * La pièce que l'étape U1 courante adapte pour l'oreille — désignée par sa clé,
 * `U1:chapitre:<i>` ou `U1:piece:<kind>`, sur le même patron que T2.
 *
 * Dans `ctx.pieces`, PAS `ctx.piecesSource` : la source-pour-traduction n'est chargée que
 * pour les étapes non-françaises (execute.ts), et U1 adapte le manuscrit de SA langue —
 * le premier passage du Livre d'Or complet l'a dit avec sept étapes rouges.
 */
function pieceOrale(ctx: RunContext): PieceEcrite {
  const chapitre = /^U1:chapitre:(\d+)$/.exec(ctx.step.key);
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
  const sortie = fromStep("R2")(ctx) as { facts?: unknown };
  if (!Array.isArray(sortie.facts)) return sortie;
  return sortie.facts.map((brut) => {
    const fait = brut as {
      id?: unknown;
      claim?: unknown;
      reliability?: unknown;
      critical?: unknown;
    };
    return {
      id: fait.id,
      claim: fait.claim,
      reliability: fait.reliability,
      critical: fait.critical === true,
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

  if (ctx.options.brand === "aucune") {
    liste.push(
      "AUCUNE référence à Axion-IA, axion-ia.com, ni à une méthode propriétaire : le livre est " +
        "lancé sans marque et un scan mécanique du manuscrit le vérifiera (docs/10 §1).",
    );
  } else if (ctx.options.brand === "mention-discrete") {
    liste.push(
      "Au maximum DEUX références contextuelles naturelles à Axion-IA dans le corps du livre, " +
        "jamais sur un ton publicitaire (docs/10 §1).",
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

/** Compte de mots d'un contenu pivot, en passant par le parseur (ADR-6, docs/09). */
export function pivotWordCount(content: string): number {
  return countWords(parsePivot(content));
}
