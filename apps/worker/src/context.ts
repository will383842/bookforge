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
  walkPivot,
  type LaunchOptions,
  type MoldConfig,
  type RunPlan,
  type RunPlanStep,
} from "@bookforge/shared";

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
});

/**
 * LA table. Une ligne par variable de gabarit, dans l'ordre alphabétique pour qu'elle se
 * relise contre la liste des en-têtes.
 */
const SOURCES: Readonly<Record<string, Resolver>> = Object.freeze({
  analogies: fromStep("R5"),
  audience: (ctx) => ctx.options.audience,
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
  // Les ANGLES du plan de recherche, pas le plan entier : R4 et R5 illustrent des notions,
  // ils n'ont que faire des vingt-cinq requêtes qui les ont documentées.
  concepts: (ctx) => anglesDeRecherche(ctx),
  // `facts` : la matière COMPLÈTE, citations et sources comprises — E3 en a besoin pour
  // écrire, W5 pour recouper. `factsDigest` : la liste des affirmations et de leur fiabilité,
  // sans les citations. La distinction n'est pas cosmétique : l'architecte a besoin de savoir
  // CE QU'ON SAIT, pas de relire chaque source, et le jeu complet faisait dépasser à A1 la
  // borne de son propre gabarit — VÉRIF-PROMPTS bloquait l'étape, à raison.
  facts: fromStep("R2"),
  factsDigest: (ctx) => digestDesFaits(ctx),
  firstPage: fromStep("Z2"),
  forbidden: (ctx) => interdits(ctx),
  forcedChapterCount: (ctx) =>
    ctx.options.forcedChapters ?? "AUCUN — l'architecte calcule le nombre de chapitres.",
  glossary: (ctx) => ctx.glossary,
  glossaryMinTerms: (ctx) => ctx.mold.structure.glossaryMinTerms,
  glossaryState: (ctx) => ctx.glossary,
  identityCard: fromStep("S1"),
  language: (ctx) => ctx.step.locale ?? "fr",
  locale: (ctx) => ctx.step.locale ?? "fr",
  manuscript,
  marketStudy: fromStep("S3"),
  // Le marketplace principal découle de la langue : `.fr` pour un livre français (docs/07
  // §4 bis, qui raisonne marketplace par marketplace).
  marketplace: (ctx) => ((ctx.step.locale ?? "fr") === "fr" ? "amazon.fr" : "amazon.com"),
  maxVisuals: (ctx) => ctx.mold.maxVisuals,
  moldKey: (ctx) => ctx.mold.key,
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
  threshold: (ctx) => seuilDuJuge(ctx),
  titleAndCover: fromStep("Z1"),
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
