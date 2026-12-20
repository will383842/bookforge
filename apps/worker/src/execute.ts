/**
 * Exécution d'UNE étape (docs/06 §4).
 *
 * « Chaque job = exécution d'UNE étape `StepState` ; le job lit tout depuis la base, écrit
 * tout en base/disque, publie un événement de progression. Aucun état en mémoire entre jobs. »
 *
 * La chaîne est toujours la même, et c'est ce qui la rend vérifiable :
 *
 *   contexte lu en base → compilation du gabarit → VÉRIF-PROMPTS niveau 1 (BLOQUANT)
 *     → appel de la passerelle avec le schéma de sortie → validation → persistance
 *
 * Deux refus structurent le reste du fichier :
 *
 * - **Un prompt qui ne passe pas le linter n'est jamais envoyé.** docs/07 §4 : « échec =
 *   blocage immédiat ». L'intérêt est aussi économique — une variable non résolue découverte
 *   à l'exécution coûte un chapitre.
 * - **Une étape déjà faite avec les mêmes entrées n'est pas repayée.** C'est l'idempotence
 *   par `inputHash` de docs/04 §1, et c'est elle qui rend la reprise après coupure « zéro
 *   artefact dupliqué » (docs/06 §5).
 */

import { consignesClarte, empreinteClarte } from "./clarte/consignes";
import { controlerFiches } from "./clarte/fiche";
import { plageHistoires } from "./clarte/recette";
import {
  DessinARefaireError,
  consigneDuSchema,
  rendreSchema,
  sortieSchemaSchema,
  type SortieSchema,
} from "./clarte/schemas";
import {
  figKeysRetirees,
  figuresEcarteesAvecMessage,
  MAX_SCHEMAS,
  memeFigureEcartee,
  passageDeLaFigure,
  schemaAuDela,
} from "./clarte/schemas-livre";
import {
  collecterRemarques,
  empreinteRemarques,
  lintDemandeAvecRemarques,
  remarquesPour,
} from "./remarques";
import {
  BookForgeError,
  PHRASE_ARBITRAGE as PHRASE_ARBITRAGE_LOCAL,
  PHRASE_VALIDATION_HUMAINE,
  PROMPT_OUTPUT_SCHEMAS,
  computeInputHash,
  errorMessage,
  isBookForgeError,
  launchBriefSchema,
  moldConfigSchema,
  needsRerun,
  chapterBriefsSchema,
  recetteStyleSchema,
  countWords,
  normaliserTypographie,
  parsePivot,
  wordsPerChapter,
  validateChapterStructure,
  type LaunchBrief,
  type MoldConfig,
  type RecetteStyle,
  type createLogger,
  type RunPlanStep,
  nombreAnnonce,
} from "@bookforge/shared";
import {
  compilePrompt,
  lintPrompt,
  type CompiledPrompt,
  type JudgeResult,
  type LintReport,
  type PromptFinding,
  type PromptTemplate,
} from "@bookforge/prompts";
import {
  STEP_FAILURE_THRESHOLD,
  validerReponse,
  type LlmGateway,
  type LlmRequest,
  type LlmResult,
  type LlmTool,
  type MotifGarde,
} from "@bookforge/llm";
import type { ResultatControle } from "@bookforge/visuals";
import { motifDeLErreur } from "./arret-argent";
import type { PrismaClient } from "@bookforge/db";
import {
  budgetDOuverture,
  exigencesDuLivre,
  optionsDeDessinDuLivre,
  POSITION_CHAPITRE_1,
  histoiresConnues,
  faitsEcartes,
  identifiantsCites,
  narrationPourPrompt,
  premierePage,
  resolveVariables,
  visuelPlanifie,
  type PieceEcrite,
  type RunContext,
} from "./context";
import { claimStep, failStep, loadRun, markStep, neutraliserReponses, stepOutputs } from "./run";
import { persistStepOutput } from "./persist";

/* ================================================================== outillage */

/**
 * Gabarits autorisés à utiliser la recherche web (docs/05 §1 : « recherche UNIQUEMENT »).
 *
 * La liste est FERMÉE et vit ici plutôt que dans les en-têtes des 57 : un outil est une
 * autorisation, et une autorisation ne se déclare pas dans le fichier de celui qui en
 * bénéficie. docs/06 §2 désigne « R1..R5 recherche (web via passerelle) » ; docs/07 §4 bis
 * ajoute S3 (comparables Amazon) et Z4 (autocomplétion), les deux seules sources
 * réellement observables du chapitre mots-clés.
 */
export const WEB_SEARCH_PROMPTS: readonly string[] = Object.freeze([
  "R1-plan-de-recherche",
  "R2-extracteur-de-faits",
  "R3-verificateur-croise",
  "R4-chasseur-histoires",
  "R5-banque-analogies",
  "R6-corpus-marque",
  "S3-etude-de-marche",
  "Z4-mots-cles-categories",
]);

function toolsFor(promptKey: string): LlmTool[] | undefined {
  return WEB_SEARCH_PROMPTS.includes(promptKey) ? ["web_search"] : undefined;
}

/**
 * Les interdits que le prompt compilé DOIT contenir (docs/07 §4, niveau 1 : « interdits du
 * moule bien injectés »).
 *
 * Ce contrôle était écrit dans le linter et n'était armé par personne : le seul point qui
 * relie le moule au prompt était donc éteint, et un livre pouvait partir en ignorant les
 * règles du moule qu'on avait choisi pour lui. La source est l'angle déclaré par le moule
 * (`buzz.descriptionAngle`) et l'engagement de marque, qui sont ce que `interdits()` de
 * `context.ts` injecte dans `{{forbidden}}` — le linter vérifie donc que ce qui a été promis
 * est réellement arrivé dans le texte envoyé au modèle.
 */
function moldForbidden(ctx: RunContext, template: PromptTemplate): string[] {
  // Le contrôle ne vaut QUE pour les gabarits qui reçoivent `{{forbidden}}`. S1 construit la
  // Carte d'Identité et n'a, par contrat, aucun interdit à recevoir — les dangers du sujet,
  // c'est LUI qui les produit. Exiger la présence d'un interdit dans un prompt qui n'a pas de
  // place pour l'accueillir bloquerait la toute première étape de chaque run, ce qui est
  // précisément arrivé au premier essai.
  if (!template.variables.includes("forbidden")) return [];

  const liste: string[] = [];
  if (ctx.options.brand === "aucune") liste.push("axion-ia.com");
  if (ctx.mold.buzz.descriptionAngle !== undefined) liste.push(ctx.mold.buzz.descriptionAngle);
  return liste;
}

/* ====================================================== structure du chapitre */

/**
 * Contrôle mécanique de la structure d'un chapitre (docs/09 §3).
 *
 * `validateChapterStructure` était écrit, couvert à 100 %, et appelé par personne : un
 * chapitre sans encadré « À retenir », avec un `{{lexique:terme}}` qui ne correspond à aucune
 * entrée approuvée, ou une `{{fig:…}}` que A5 n'a pas planifiée, traversait tout le lot 3
 * sans un mot. Les invariants de docs/09 sont vérifiables GRATUITEMENT ; les faire porter par
 * le Tribunal reviendrait à payer un appel pour ce qu'un parcours d'arbre attrape.
 *
 * Les avertissements ne bloquent pas : le document les distingue des erreurs, et un chapitre
 * un peu court reste un chapitre.
 */
function controlerStructure(ctx: RunContext, promptKey: string, output: unknown): string[] {
  // « clarte-1 » : les fiches de chapitre d'A4 sont contrôlées avant tout chapitre payé
  // (4a.4-B). Un défaut = échec avec reprise, et le rappel d'échec le redit à A4.
  if (promptKey === "A4-briefs-chapitres") return controlerFichesA4(ctx, output);
  if (promptKey !== "E3-redacteur-chapitre") return [];
  const contenu = (output as { content?: unknown }).content;
  if (typeof contenu !== "string") return [];

  const noeuds = parsePivot(contenu);
  const rapport = validateChapterStructure(noeuds, {
    // Le glossaire du livre tel qu'il est À CET INSTANT : un terme marqué mais jamais défini
    // laisserait une puce morte dans le lexique final.
    glossaryTerms: ctx.glossary,
    approvedFigKeys: figuresPlanifiees(ctx),
  });
  const defauts = rapport.errors.map((issue) => issue.message);

  /**
   * LA LONGUEUR RÉELLE, CONTRÔLÉE ICI ET PAS À LA FABRICATION (D-119).
   *
   * Le contrat de longueur n'était vérifié qu'une fois le livre entier assemblé
   * (`controleDeLongueur`, fabrication.ts) — c'est-à-dire après les neuf chapitres, leurs
   * Tribunaux et leurs réécritures. Le contrôle arrivait donc quand plus rien n'était
   * rattrapable : il constatait un livre trop court au lieu d'empêcher un chapitre trop
   * court.
   *
   * MESURÉ sur le chapitre 1 de « Le Second » : le rédacteur reçoit « 1 920 mots », DÉCLARE
   * en avoir écrit 1 897 — dans sa marge de 10 %, son auto-vérification est donc satisfaite
   * — et le comptage réel en trouve **1 315**, soit 31 % sous la cible. Un modèle compte
   * très mal ses propres mots ; son `wordCount` déclaré ne vaut rien, et rien ne le
   * recoupait. Sur neuf chapitres, le livre sortait à ~13 000 mots pour 20 000 promis.
   *
   * La tolérance est celle de la fabrication (±15 %), pas les 10 % du gabarit : on ne
   * repaie pas un chapitre pour 12 % d'écart, on le repaie quand le contrat du livre est
   * réellement menacé. Le message donne les DEUX nombres et l'écart — sans quoi le modèle
   * refait la même estimation et retombe au même endroit.
   */
  const cible = wordsPerChapter(ctx.mold, ctx.options.targetWords, ctx.plan.chapterCount);
  const reels = countWords(noeuds);
  if (cible > 0) {
    const ecart = (reels - cible) / cible;
    if (Math.abs(ecart) > TOLERANCE_CHAPITRE) {
      const sens = ecart < 0 ? "TROP COURT" : "TROP LONG";
      /**
       * Le message donne une équivalence en CARACTÈRES et dit quoi faire du texte déjà
       * écrit. Sa première version ordonnait « réécris le chapitre ENTIER à la bonne
       * longueur » : les tentatives suivantes ont rendu 1315, puis 1245, puis 1159 mots —
       * elle faisait RACCOURCIR. Repartir de zéro sous reproche produit un texte plus
       * comprimé, pas plus long. Et un modèle se repère bien mieux en caractères qu'en
       * mots : c'est ce qu'il écrit réellement.
       */
      const carsCible = Math.round(cible * 6.2);
      defauts.push(
        `Longueur : ${reels} mots comptés pour ${cible} visés — ${sens} de ` +
          `${Math.abs(Math.round(ecart * 100))} %. Ce compte est MÉCANIQUE, balises exclues : ` +
          `ne te fie pas à ton estimation, elle t'a déjà trompé. Repère-toi en caractères — ` +
          `${cible} mots de français font environ ${carsCible} caractères de « content ». ` +
          (ecart < 0
            ? `GARDE tout ce que tu as écrit et AJOUTE : développe les exemples, déroule les ` +
              `étapes que tu as résumées, donne la scène au lieu de la mentionner. Ne ` +
              `recommence pas de zéro — chaque reprise partie de zéro a rendu plus court.`
            : `Coupe ce qui délaye, sans retirer ni exemple ni étape.`),
      );
    }
  }
  return defauts;
}

/** `{ nombreTitre }` quand le titre annonce un nombre, `{}` sinon (exactOptionalPropertyTypes). */
function nombreDuTitre(titre: string): { nombreTitre?: number } {
  const nombre = nombreAnnonce(titre);
  return nombre === null ? {} : { nombreTitre: nombre };
}

/** Contrôle des fiches de clarté d'A4 ; rien à contrôler sans l'option. */
export function controlerFichesA4(ctx: RunContext, output: unknown): string[] {
  if (ctx.options.chaine !== "clarte-1") return [];
  const lu = chapterBriefsSchema.safeParse(output);
  // Une sortie hors schéma a déjà été refusée par la passerelle ; on ne double pas son message.
  if (!lu.success) return [];
  const connues = histoiresConnues(ctx);
  const defauts = controlerFiches(lu.data, {
    histoiresConnues: connues,
    // 4a.1-B : le nombre que le titre annonce (« 7 règles ») doit se retrouver dans `elementsTitre`.
    ...nombreDuTitre(ctx.options.title),
    // 4a.3-B : la plage d'histoires de la recette, sans exiger plus que ce que R4 a fourni.
    ...(ctx.recette
      ? {
          nombreHistoires: plageHistoires(
            ctx.recette.histoiresParChapitre,
            connues.length,
            lu.data.briefs.length,
          ),
        }
      : {}),
    tensionEntreChapitres: ctx.mold.structure.allowsCrossChapterTension,
    // 4a.2-B : un fait réfuté par R3 ne peut pas être réservé à un chapitre.
    faitsEcartes: faitsEcartes(ctx),
  });
  if (
    connues.length === 0 &&
    lu.data.briefs.some((b) => (b.brief.clarte?.histoiresReservees.length ?? 0) > 0)
  ) {
    defauts.unshift(
      "R4 n'a fourni aucune histoire lisible : aucune histoire ne peut être réservée, " +
        "laisse `histoiresReservees` vide dans tous les chapitres.",
    );
  }
  // Une seule source (fiche) : une histoire citée en ouverture doit être réservée au chapitre.
  for (const entree of lu.data.briefs) {
    const ouverture = entree.brief.openingStory;
    const reservees = entree.brief.clarte?.histoiresReservees;
    if (typeof ouverture !== "string" || reservees === undefined) continue;
    for (const id of identifiantsCites(ouverture, connues)) {
      if (!reservees.includes(id)) {
        defauts.push(
          `Chapitre ${entree.position} : l'histoire « ${id} » est citée dans l'ouverture ` +
            `mais absente de \`histoiresReservees\` : la fiche est la seule source.`,
        );
      }
    }
  }
  return defauts;
}

/**
 * Écart de longueur toléré sur UN chapitre avant de le faire refaire.
 *
 * Aligné sur `TOLERANCE_LONGUEUR` de la fabrication, et non sur les 10 % que le gabarit E3
 * demande au modèle : le gabarit vise la justesse, ce seuil-ci décide d'une DÉPENSE. Entre
 * les deux, la marge est le droit à l'imprécision.
 */
const TOLERANCE_CHAPITRE = 0.15;

/** Les `figKey` que A5 a planifiées — la liste contre laquelle E3 est contrôlé. */
function figuresPlanifiees(ctx: RunContext): string[] {
  const a5 = ctx.outputs.get("A5") as { visuals?: unknown; plan?: unknown } | undefined;
  const liste = Array.isArray(a5?.visuals) ? a5.visuals : Array.isArray(a5?.plan) ? a5.plan : [];
  return liste
    .map((brut) => (brut as { figKey?: unknown }).figKey)
    .filter((cle): cle is string => typeof cle === "string");
}

/**
 * DIRE AU MODÈLE POURQUOI SON TOUR PRÉCÉDENT A ÉCHOUÉ (D-124).
 *
 * Il existait DEUX mécanismes de reprise, et un seul apprenait.
 *
 * - La reprise de SCHÉMA, dans la passerelle, renvoie au modèle « la réponse précédente ne
 *   respecte pas le schéma — corrige EXACTEMENT ces points ». Elle marche : S6 a été rendu
 *   au deuxième essai grâce à elle.
 * - La reprise d'ÉTAPE — `failStep` remet l'étape en `pending`, le moteur la rejoue —
 *   recompilait le MÊME prompt, à l'identique. Le modèle ne savait rien de son échec.
 *
 * Mesuré le 2026-08-15 sur `E3:chapitre:1`. Trois séries de trois tentatives, chacune
 * aveugle : `{{/lexique}}` posé trois fois de suite ; puis 1315, 1245, 1159 mots pour 1920
 * visés — une simple dispersion, pas une correction. Le message de refus était pourtant
 * juste, précis, et écrit pour être lu par le modèle. Il n'allait qu'en base : `position
 * ('TROP COURT' in request)` valait **0** sur le prompt réellement envoyé.
 *
 * Deux heures ont été passées à écrire de meilleurs messages de refus que personne ne lisait.
 *
 * Le bloc est ajouté À LA FIN du prompt compilé, comme la spécialisation S2 : le gabarit
 * reste identifiable dans la trace archivée, et l'on voit ce qui a été ajouté à quoi.
 */
function rappelDeLEchec(
  compiled: ReturnType<typeof compilePrompt>,
  precedent: { error?: string | null; attempt?: number | null } | null | undefined,
): ReturnType<typeof compilePrompt> {
  const erreur = precedent?.error;
  if (erreur === null || erreur === undefined || erreur === "") return compiled;
  const bloc = [
    "",
    "",
    "## TA TENTATIVE PRÉCÉDENTE A ÉTÉ REFUSÉE",
    "",
    "Ce n'est pas un avertissement général : c'est le contrôle mécanique qui a examiné ta",
    "réponse précédente et l'a rejetée pour cette raison exacte.",
    "",
    erreur,
    "",
    "Traite ce point AVANT tout le reste. Rendre la même réponse la fera refuser à",
    "l'identique — le contrôle est mécanique, il ne change pas d'avis.",
  ].join("\n");
  return { ...compiled, content: compiled.content + bloc };
}

/** Ajoute le bloc de consignes de clarté à la fin de la demande ; `null` : demande intacte. */
export function avecBloc(
  compiled: ReturnType<typeof compilePrompt>,
  bloc: string | null,
): ReturnType<typeof compilePrompt> {
  return bloc === null ? compiled : { ...compiled, content: compiled.content + bloc };
}

/* ============================================================ spécialisation S2 */

/**
 * Applique au prompt compilé les spécialisations rendues par S2.
 *
 * docs/07 §1 : « un prompt n'est JAMAIS utilisé en gabarit brut : il est compilé par livre
 * (S2) ». Le compilateur résout les variables ; c'est ici que le livre devient sur mesure —
 * registre, narration, terminologie imposée, interdits, et les consignes propres à CE
 * gabarit. Sans cette passe, S2 serait un appel payé dont la sortie ne servirait à rien, et
 * les 57 prompts resteraient génériques dans un livre qui se croit spécialisé.
 *
 * Le bloc est AJOUTÉ à la fin plutôt que fondu dans le corps : le gabarit reste identifiable
 * dans la trace archivée, et l'on voit d'un coup d'œil ce que S2 a ajouté à quoi.
 */
export function specialiser(compiled: CompiledPrompt, s2: unknown): CompiledPrompt {
  if (s2 === null || typeof s2 !== "object") return compiled;

  const sortie = s2 as {
    globalDirectives?: {
      register?: unknown;
      narration?: unknown;
      forbidden?: unknown;
      imposedTerms?: unknown;
    };
    specializations?: unknown;
  };

  const lignes: string[] = [];
  const g = sortie.globalDirectives;
  if (typeof g?.register === "string") lignes.push(`- Registre : ${g.register}`);
  if (typeof g?.narration === "string") lignes.push(`- Narration : ${g.narration}`);
  if (Array.isArray(g?.imposedTerms) && g.imposedTerms.length > 0) {
    lignes.push(`- Terminologie imposée : ${g.imposedTerms.join(", ")}`);
  }
  if (Array.isArray(g?.forbidden) && g.forbidden.length > 0) {
    lignes.push(...g.forbidden.map((interdit) => `- INTERDIT : ${String(interdit)}`));
  }

  const propre = Array.isArray(sortie.specializations)
    ? sortie.specializations.find(
        (entree) => (entree as { promptKey?: unknown } | null)?.promptKey === compiled.key,
      )
    : undefined;
  if (propre !== undefined && propre !== null) {
    const s = propre as {
      contextNotes?: unknown;
      imposedAnalogies?: unknown;
      forbidden?: unknown;
      extraSelfChecks?: unknown;
    };
    if (typeof s.contextNotes === "string") lignes.push(`- Pour ce prompt : ${s.contextNotes}`);
    if (Array.isArray(s.imposedAnalogies)) {
      lignes.push(...s.imposedAnalogies.map((a) => `- Analogie imposée : ${String(a)}`));
    }
    if (Array.isArray(s.forbidden)) {
      lignes.push(...s.forbidden.map((f) => `- INTERDIT : ${String(f)}`));
    }
    if (Array.isArray(s.extraSelfChecks)) {
      lignes.push(...s.extraSelfChecks.map((c) => `- À vérifier avant de répondre : ${String(c)}`));
    }
  }

  if (lignes.length === 0) return compiled;
  return {
    ...compiled,
    /**
     * L'ORDRE DE PRÉSÉANCE est écrit dans le bloc lui-même.
     *
     * S2 a produit des spécialisations qui ANNULAIENT des règles de base : interdire au
     * chasseur d'histoires de nommer une entreprise réelle, alors que sa règle 3 lui impose
     * des histoires vraies, sourcées et nommées. Les deux consignes s'annulent, et il ne
     * reste qu'une banque vide ou des scènes inventées présentées comme vérifiées. Le juge
     * des prompts a refusé le livre — deux fois, la seconde après que j'aie durci les
     * règles de S2, qui a reproduit la même faute.
     *
     * Durcir la consigne de celui qui écrit ne suffit pas : il faut que celui qui LIT sache
     * quoi faire du conflit. Cette phrase-ci est lue par les 57 gabarits, à chaque appel, et
     * ne dépend plus de la discipline d'un modèle en amont. Une règle de préséance vaut
     * mieux qu'une interdiction répétée.
     */
    content:
      `${compiled.content}\n\n## SPÉCIALISATION DE CE LIVRE (S2)\n\n` +
      `Ces consignes COMPLÈTENT les règles ci-dessus, elles ne les remplacent pas. En cas de\n` +
      `conflit — une consigne d'ici t'interdit ce qu'une règle de là-haut exige, ou l'inverse —\n` +
      `**la règle du gabarit prime**, et tu signales le conflit dans ta réponse s'il existe un\n` +
      `champ pour le dire. Une spécialisation qui annule une règle de base est une erreur de\n` +
      `compilation, pas une consigne à suivre.\n\n${lignes.join("\n")}\n`,
  };
}

/**
 * VÉRIF-PROMPTS pour les exécuteurs SPÉCIALISÉS — tribunal, traduction, visuels.
 *
 * `executeStep` lint chaque prompt compilé avant de payer l'appel et échoue immédiatement
 * (docs/07 §4 : « échec = blocage immédiat avec message précis »). Trois exécuteurs
 * compilaient et appelaient la passerelle sans jamais consulter ce contrôle : les passes et
 * juges du tribunal, la boucle de traduction, les visuels.
 *
 * **Ce que ce trou a coûté, mesuré.** Run réel du 2026-08-12 : trois prompts
 * `W1-chirurgien-du-fond` de 186 235, 179 476 et 129 020 caractères sont partis contre une
 * borne de 100 000. Les trois se sont figés jusqu'à leur délai maximal — 15 + 30 + 30
 * minutes — pour rendre une réponse VIDE. Le garde-fou existait et il était calibré ; le
 * chemin emprunté ne le lisait pas.
 *
 * **Portée volontairement limitée à ce qui a été MESURÉ.** Les 578 prompts réellement
 * envoyés du run ont été rejoués à travers le linter : seul `TROP_LONG` se déclenche. Les
 * contrôles de langue et de mots interdits du chemin générique ne sont PAS activés ici —
 * ils dépendent d'un contexte que ces exécuteurs n'ont pas, et surtout leur effet sur les
 * étapes qui marchent aujourd'hui n'a pas pu être vérifié sur des données réelles. Armer un
 * garde-fou sans savoir ce qu'il refuse est la faute qui a rendu celui-ci inoffensif.
 *
 * Lève `CONFIG_INVALID` : un prompt qui viole les bornes de son propre gabarit ne se répare
 * pas en réessayant, exactement comme sur le chemin générique.
 */
export function exigerPromptConforme(
  template: PromptTemplate,
  compiled: CompiledPrompt,
  stepKey: string,
): void {
  const issues = lintPrompt(template, compiled, {
    knownSchemas: Object.keys(PROMPT_OUTPUT_SCHEMAS),
  });
  if (issues.length === 0) return;
  const message = issues.map((issue) => `${issue.code} : ${issue.message}`).join(" | ");
  throw new BookForgeError("CONFIG_INVALID", `VÉRIF-PROMPTS — ${stepKey} — ${message}`, {
    step: stepKey,
    promptKey: template.key,
    chars: compiled.content.length,
  });
}

/* ================================================================= le contexte */

export interface ExecutorDeps {
  prisma: PrismaClient;
  gateway: LlmGateway;
  /** Les 57 gabarits + ceux des moules, chargés une fois par processus. */
  templates: ReadonlyMap<string, PromptTemplate>;
  log: ReturnType<typeof createLogger>;
  /**
   * Réutiliser une réponse DÉJÀ PAYÉE (2.4-b) : si le programme s'est arrêté entre la réponse
   * du modèle et l'enregistrement de l'étape, la reprise relit la réponse du journal au lieu de
   * la repayer. Faux par défaut : le mode simulé ne change pas. `main.ts` l'active en mode réel.
   */
  reutiliserReponses?: boolean;
  /**
   * Contrôle mesuré d'un schéma dessiné (Chromium). Remplaçable en test ; par défaut celui de
   * `@bookforge/visuals` (6.2-B2).
   */
  controlerSchema?: (svg: string) => Promise<ResultatControle>;
}

/**
 * La réponse déjà payée de CETTE demande, ou `undefined` (2.4-b).
 *
 * Quatre garde-fous, tous prouvés par `reponse-reutilisee.test.ts` :
 *  - même run, même étape, même gabarit, `outcome: "ok"` ;
 *  - demande STRICTEMENT identique (égalité de texte côté base) — un caractère de différence,
 *    ou le bloc de rappel d'un échec (`rappelDeLEchec`), et c'est un nouvel appel ;
 *  - la réponse passe encore le schéma de sortie (sinon : appel) ;
 *  - toute panne de lecture = pas de réutilisation (on repaie plutôt que de se tromper).
 */
export async function reponseDejaPayee(
  prisma: PrismaClient,
  demande: {
    runId: string | undefined;
    stepKey: string;
    promptKey: string;
    compiled: string;
    outputSchema: LlmRequest["outputSchema"];
    /** Outils de l'appel : la passerelle exige des sources quand il y a recherche web. */
    tools?: LlmTool[] | undefined;
  },
): Promise<unknown> {
  if (demande.runId === undefined) return undefined;
  try {
    const ligne = await prisma.llmCall.findFirst({
      where: {
        runId: demande.runId,
        stepKey: demande.stepKey,
        promptKey: demande.promptKey,
        outcome: "ok",
        request: demande.compiled,
      },
      orderBy: { createdAt: "desc" },
      select: { response: true },
    });
    if (ligne === null) return undefined;
    // LA validation de la passerelle (`validerReponse`), pas une copie plus stricte : une clé en
    // trop qu'elle accepte en la retirant ne doit pas faire repayer (2.4-b, point 5). Une
    // réponse coupée n'est jamais devinée.
    const lu = validerReponse(
      { outputSchema: demande.outputSchema, tools: demande.tools },
      ligne.response,
      false,
    );
    return lu.ok ? lu.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reconstitue tout le contexte d'une étape DEPUIS LA BASE.
 *
 * Rien n'est mémorisé entre deux étapes (docs/06 §4) : c'est ce qui permet à un worker
 * redémarré de reprendre exactement où le précédent s'est arrêté, sans rien avoir hérité.
 */
export async function buildContext(
  deps: ExecutorDeps,
  runId: string,
  step: RunPlanStep,
): Promise<{ ctx: RunContext; mold: MoldConfig; bookId: string }> {
  const { prisma } = deps;
  const run = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: {
      createdAt: true,
      plan: true,
      // `kind` décide de l'héritage des sorties : un run de mise à jour reprend celles des
      // runs précédents du livre, une génération initiale ne reprend rien (cf. stepOutputs).
      kind: true,
      book: {
        select: {
          id: true,
          targetWords: true,
          audience: true,
          sliders: true,
          brand: true,
          brandMentions: true,
          locales: true,
          formats: true,
          forcedChapters: true,
          checkpointToc: true,
          coverMode: true,
          trimFormat: true,
          launchBrief: true,
          bookType: true,
          title: true,
          subtitle: true,
          mold: true,
          persona: true,
          narration: true,
          series: { select: { sharedBible: true } },
          glossary: {
            // Ordre explicite : sans lui la demande, son empreinte et la relecture d'une réponse
            // déjà payée dépendent du plan choisi par Postgres (D-201).
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { term: true, approved: true, definition: true, language: true },
          },
        },
      },
    },
  });
  if (run === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }

  const { plan, options } = await loadRunPlanAndOptions(deps, runId);
  const mold = moldConfigSchema.parse(run.book.mold.config);
  /**
   * Un run de MISE À JOUR hérite des sorties des runs précédents du livre : son plan ne
   * porte que les étapes qu'il rejoue, et tout ce qu'il ne rejoue pas, il doit pouvoir le
   * LIRE. `full` et `new-edition-full` produisent tout eux-mêmes et n'héritent de rien.
   */
  const genereTout = run.kind === "full" || run.kind === "new-edition-full";
  const outputs = await stepOutputs(
    prisma,
    runId,
    genereTout ? undefined : { bookId: run.book.id },
  );

  // Remarques de l'auteur : TOUS les runs du livre (une deuxième reprise garde la première).
  const runsDuLivre = await prisma.pipelineRun.findMany({
    where: { bookId: run.book.id },
    select: { kind: true, createdAt: true, scope: true },
    orderBy: { createdAt: "asc" },
  });
  const remarques = collecterRemarques(runsDuLivre, (message) => deps.log.warn({ runId }, message));

  const chapters = await prisma.chapter.findMany({
    where: { bookId: run.book.id, language: step.locale ?? "fr" },
    orderBy: { position: "asc" },
    select: {
      position: true,
      kind: true,
      title: true,
      currentVersion: { select: { content: true, wordCount: true, summary: true } },
    },
  });

  const versPiece = (chapter: (typeof chapters)[number]): PieceEcrite => ({
    position: chapter.position,
    kind: chapter.kind,
    title: chapter.title,
    content: chapter.currentVersion?.content ?? "",
    wordCount: chapter.currentVersion?.wordCount ?? 0,
    summary: chapter.currentVersion?.summary ?? null,
  });

  const pieces: PieceEcrite[] = chapters
    // Un chapitre sans version courante n'a pas de texte : le compter ferait croire à une
    // pièce écrite, et le manuscrit assemblé porterait un trou muet.
    .filter((chapter) => chapter.currentVersion !== null)
    .map(versPiece);

  // Les étapes de TRADUCTION lisent DEUX manuscrits : `pieces` est la version de la
  // langue de l'étape (en construction), `piecesSource` la version française d'origine
  // (docs/12 §1.2 — T2 réécrit DEPUIS le français). Charger la source pour une étape FR
  // serait un doublon inutile : elle reste vide.
  let piecesSource: PieceEcrite[] = [];
  if ((step.locale ?? "fr") !== "fr") {
    const sources = await prisma.chapter.findMany({
      where: { bookId: run.book.id, language: "fr" },
      orderBy: { position: "asc" },
      select: {
        position: true,
        kind: true,
        title: true,
        currentVersion: { select: { content: true, wordCount: true, summary: true } },
      },
    });
    piecesSource = sources.filter((chapter) => chapter.currentVersion !== null).map(versPiece);
  }

  return {
    bookId: run.book.id,
    mold,
    ctx: {
      step,
      bookId: run.book.id,
      plan,
      options,
      trimFormat: run.book.trimFormat,
      mold,
      runDate: run.createdAt,
      persona: {
        penName: run.book.persona.penName,
        bio: run.book.persona.bio,
        styleGuide: run.book.persona.styleGuide,
        sampleTexts: run.book.persona.sampleTexts,
        pageUrl: run.book.persona.pageUrl,
        sameAs: run.book.persona.sameAs,
      },
      // Plan de clarté 1.7 : le nom du profil ne traverse jamais la frontière. Seuls les
      // procédés (liste blanche de `narrationPourPrompt`) entrent dans le contexte du run.
      narration:
        run.book.narration === null
          ? null
          : {
              name: "profil de narration",
              mechanics: narrationPourPrompt({ mechanics: run.book.narration.mechanics }),
            },
      sharedBible: run.book.series?.sharedBible ?? null,
      journal: (evenement, details) => deps.log.warn({ step: step.key, ...details }, evenement),
      outputs,
      pieces,
      glossary: run.book.glossary.map((entry) => entry.term),
      // Seuls les termes APPROUVÉS entrent dans la pièce « Lexique » (docs/09 §1, ADR-9) : un
      // terme en attente cité comme acquis mettrait dans le livre un mot que personne n'a
      // validé.
      approvedGlossary: run.book.glossary
        .filter((entry) => entry.approved)
        .map((entry) => entry.term),
      glossaryEntries: run.book.glossary.map((entry) => ({
        term: entry.term,
        definition: entry.definition,
        language: entry.language,
      })),
      piecesSource,
      remarques,
      ...(options.chaine === "clarte-1"
        ? { figuresEcartees: await figuresEcarteesDuLivre(prisma, run.book.id, outputs) }
        : {}),
      launchBrief: briefValide(run.book.launchBrief, options.chaine === "clarte-1"),
      bookType: run.book.bookType,
      recette: recetteDuProfil(run.book.narration),
    },
  };
}

/**
 * Les figures écartées du livre : celles dont l'asset est écarté (avec leur message), plus celles
 * retirées sans asset (refus du concepteur, plafond) lues dans les sorties héritées (message inconnu).
 */
async function figuresEcarteesDuLivre(
  prisma: PrismaClient,
  bookId: string,
  outputs: ReadonlyMap<string, unknown>,
): Promise<Map<string, string | null>> {
  const carte = await figuresEcarteesAvecMessage(prisma, bookId);
  for (const figKey of await figKeysRetirees(prisma, bookId, outputs)) {
    if (!carte.has(figKey)) carte.set(figKey, null);
  }
  return carte;
}

/**
 * Le bref de lancement validé, ou `null` (livre d'avant le bref). En `clarte-1`, un bref présent
 * mais illisible arrête le livre (`CONFIG_INVALID`) : replier sans le dire sur « pas de bref »
 * ferait écrire un livre sans sa promesse ni son style (PR 51, point 7).
 */
export function briefValide(brut: unknown, clarte1 = false): LaunchBrief | null {
  if (brut === null || brut === undefined) return null;
  const lu = launchBriefSchema.safeParse(brut);
  if (lu.success) return lu.data;
  if (!clarte1) return null;
  const champs = [...new Set(lu.error.issues.map((i) => i.path.join(".") || "(racine)"))];
  throw new BookForgeError(
    "CONFIG_INVALID",
    `Le bref de lancement de ce livre est illisible (champs en défaut : ${champs.join(", ")}). ` +
      "La chaîne « clarte-1 » ne s'écrit pas sans lui : corrige le bref du livre, puis relance.",
    { champs },
  );
}

/** La recette de style du profil de narration choisi (`mechanics.recette`), ou `null`. */
function recetteDuProfil(narration: { mechanics: unknown } | null): RecetteStyle | null {
  const m = narration?.mechanics;
  if (m === null || typeof m !== "object") return null;
  const lue = recetteStyleSchema.safeParse((m as { recette?: unknown }).recette);
  return lue.success ? lue.data : null;
}

/** Plan et options relus en base — factorisé pour que `buildContext` reste lisible. */
async function loadRunPlanAndOptions(
  deps: ExecutorDeps,
  runId: string,
): Promise<{ plan: RunContext["plan"]; options: RunContext["options"] }> {
  const snapshot = await loadRun(deps.prisma, runId);
  const book = await deps.prisma.book.findUniqueOrThrow({
    where: { id: snapshot.bookId },
    include: { mold: true },
  });
  const { optionsFromBook, alignerChaine } = await import("./run");
  const run = await deps.prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { kind: true },
  });
  // Le plan est figé, les options sont relues : en cas de désaccord sur la chaîne, le plan gagne.
  return {
    plan: snapshot.plan,
    options: alignerChaine(optionsFromBook(book), snapshot.plan, run?.kind ?? "full"),
  };
}

/**
 * La langue de LINT d'un prompt compilé. Les gabarits de traduction (famille T) sont des
 * CONSIGNES FRANÇAISES qui produisent de l'anglais : les linter en anglais au motif que
 * l'étape porte la locale en revenait à exiger un catalogue bilingue que docs/07 ne
 * demande pas — la cohérence de langue vise le corps des prompts censés ÊTRE anglais,
 * pas la langue de leur sortie (D-031).
 */
function langueDeLint(step: RunPlanStep, promptKey: string): "fr" | "en" {
  // `/^T\d-/` : la famille de traduction est T1..T4 — pas tout gabarit commençant par T
  // (relecture lot 7, M4).
  if (/^T\d-/.test(promptKey)) return "fr";
  return (step.locale ?? "fr") === "fr" ? "fr" : "en";
}

/* ================================================================= exécution */

export interface StepOutcome {
  /**
   * `retry` : l'étape a échoué mais garde des tentatives (docs/06 §5, « ×3 »). Elle est
   * repassée `pending` en base. La distinguer de `failed` est ce qui empêche le moteur de
   * conclure un run sur une branche qui allait repartir.
   */
  status: "done" | "skipped" | "failed" | "retry" | "paused_quota" | "awaiting_human";
  /** Vrai si l'étape a été REJOUÉE depuis son artefact au lieu d'être repayée. */
  reused: boolean;
  message?: string;
  /** Motif de la garde d'argent quand le quota vient d'elle (arrêt d'argent, jamais réveillé seul). */
  motifGarde?: MotifGarde;
}

/**
 * Exécute une étape et écrit son résultat. Rend un `StepOutcome` plutôt que de lever :
 * la machine à états doit pouvoir DISTINGUER un échec d'une pause quota pour décider entre
 * réessayer, mettre le run en pause et abandonner la branche (docs/05 §2, docs/06 §5).
 */
export async function executeStep(
  deps: ExecutorDeps,
  runId: string,
  step: RunPlanStep,
): Promise<StepOutcome> {
  const { prisma, log } = deps;

  const { ctx, bookId } = await buildContext(deps, runId, step);

  // ------------------------------------------------- attentes humaines (ADR-9)
  if (step.humanGate) {
    // CHECKPOINT-1 (sommaire + bible) et le CHECKPOINT FINAL ne s'exécutent pas : ils
    // ATTENDENT. L'étape reste `pending` et le run passe en `paused_user` — c'est
    // littéralement ce que docs/06 §5 décrit (« pause utilisateur : fin propre de l'étape en
    // cours puis gel ; reprise au clic ») et ce qu'ADR-9 impose.
    //
    // Auparavant ces deux étapes tombaient dans le `default` de `runMechanicalStep`, qui
    // LÈVE : activer `checkpointToc`, une option contractuelle du wizard, faisait donc
    // ÉCHOUER le run au lieu de l'arrêter. Bruyant plutôt que silencieux, mais l'option était
    // inutilisable.
    log.info({ runId, step: step.key }, "attente de validation humaine (ADR-9)");
    return {
      status: "awaiting_human",
      reused: false,
      // La phrase vient de `@bookforge/shared` : c'est elle que le Studio reconnaît pour
      // distinguer « votre livre est prêt, validez-le » de « vous avez cliqué sur pause ».
      message: `L'étape ${step.key} ${PHRASE_VALIDATION_HUMAINE} (ADR-9, docs/06 §2).`,
    };
  }

  // ---------------------------------------------------------- étapes mécaniques
  if (step.promptKey === undefined) {
    if ((await claimStep(prisma, runId, step.key)) === "taken") return dejaPrise(deps, step);
    try {
      const resultat = await runMechanicalStep(deps, runId, step, ctx, bookId);
      await markStep(prisma, runId, step.key, "done", { output: resultat });
      return { status: "done", reused: false };
    } catch (error) {
      if (isBookForgeError(error) && error.code === "LLM_QUOTA_REACHED") {
        // Quota atteint au milieu d'une salve de juges : le RUN se met en pause, l'étape
        // redevient `pending` et la tentative est rendue — exactement le traitement d'une
        // pause quota sur une étape LLM ordinaire (docs/06 §5). Les verdicts déjà rendus de
        // la salve sont en base ; la reprise repart de la boucle incomplète.
        await markStep(prisma, runId, step.key, "pending", {
          error: null,
          decrementAttempt: true,
        });
        const motifGarde = motifDeLErreur(error);
        return {
          status: "paused_quota",
          reused: false,
          message: error.message,
          ...(motifGarde === undefined ? {} : { motifGarde }),
        };
      }
      if (isBookForgeError(error) && error.code === "ARBITRATION_REQUIRED") {
        // Non-convergence du Tribunal (docs/08 §2.3) : ce n'est NI un échec ni un travail.
        // L'étape redevient `pending` — elle sera rejouée après l'arbitrage et relira les
        // verdicts arbitrés — et la tentative est rendue : trois arbitrages successifs ne
        // doivent pas condamner la branche comme trois échecs.
        await markStep(prisma, runId, step.key, "pending", {
          error: error.message,
          decrementAttempt: true,
        });
        return { status: "awaiting_human", reused: false, message: error.message };
      }
      if (error instanceof DessinARefaireError) {
        // Dessin refusé au rendu : un essai de plus (la reprise normale), jamais un retrait ici. Le
        // compte des refus vit dans `output` ; la tentative est rendue, comme à I2 : un dessin
        // refusé ne grève pas le budget des pannes (et des pannes passées ne le raccourcissent pas).
        await markStep(prisma, runId, step.key, "pending", {
          error: error.message,
          decrementAttempt: true,
        });
        return { status: "retry", reused: false, message: error.message };
      }
      throw error;
    }
  }

  const template = deps.templates.get(step.promptKey);
  if (template === undefined) {
    // Un gabarit absent n'est pas un contretemps : c'est le catalogue qui ment sur lui-même.
    await failStep(
      prisma,
      runId,
      step.key,
      `Gabarit « ${step.promptKey} » introuvable dans le catalogue.`,
    );
    return { status: "failed", reused: false, message: `gabarit ${step.promptKey} introuvable` };
  }

  // ------------------------------------------- créneaux visuels sans objet (D-028)
  // Le plan statique réserve `visualCount` créneaux de CHAQUE type (I2 schémas, I3
  // graphiques, I4 illustrations) AVANT de connaître la sortie d'A5 : un créneau que le plan
  // des visuels ne remplit pas est « sans objet » — l'étape se termine sans appel ni gabarit
  // compilé, donc sans un point de quota. Ce n'est ni un échec ni un trou : A5 est l'autorité
  // sur ce qui existe, le plan de run n'est que la réservation.
  // « clarte-1 » : au plus MAX_SCHEMAS schémas ; les suivants sont sans objet (6.2-B2).
  const rangSchema = /^I2:visuel:(\d+)$/.exec(step.key);
  const auDelaDuPlafond =
    ctx.options.chaine === "clarte-1" && rangSchema !== null && schemaAuDela(Number(rangSchema[1]));
  if (
    (/^(?:I2:visuel|I3:graphique|I4:illustration):\d+$/.test(step.key) &&
      visuelPlanifie(ctx, step.key) === undefined) ||
    auDelaDuPlafond
  ) {
    if ((await claimStep(prisma, runId, step.key)) === "taken") return dejaPrise(deps, step);
    await markStep(prisma, runId, step.key, "done", {
      output: {
        sansObjet: true,
        raison: auDelaDuPlafond
          ? `Plus de ${MAX_SCHEMAS} schémas dans le plan A5 : au plus ${MAX_SCHEMAS} par livre.`
          : "Aucun visuel de ce type dans le plan A5.",
      },
      error: null,
    });
    log.info({ step: step.key }, "créneau visuel sans objet : le plan A5 ne le remplit pas");
    return { status: "done", reused: false };
  }

  // Une illustration PLANIFIÉE sans chaîne pour la produire est un trou silencieux garanti :
  // I4 écrirait son prompt (payé), personne ne le rendrait, et le `{{fig:…}}` du texte
  // partirait muet en fabrication. La chaîne d'illustration (génération API + contrôle OCR,
  // docs/11 §2, ADR-3) arrive avec les connecteurs du lot 10 — d'ici là, l'échec est
  // IMMÉDIAT et daté, comme toute étape dont l'implémentation n'existe pas (relecture
  // lot 5, I4 ; dette datée en D-029).
  if (/^I4:illustration:\d+$/.test(step.key) && visuelPlanifie(ctx, step.key) !== undefined) {
    if ((await claimStep(prisma, runId, step.key)) === "taken") return dejaPrise(deps, step);
    const message =
      "Le plan A5 prévoit une illustration, mais la chaîne d'illustration IA (clé OpenAI + " +
      "rendu + contrôle OCR, docs/11 §2, ADR-3) n'est pas branchée avant le lot 10. " +
      "Retirez l'illustration du plan ou attendez le connecteur — un livre ne part pas " +
      "avec une figure muette.";
    await markStep(prisma, runId, step.key, "failed", { error: message });
    return { status: "failed", reused: false, message };
  }

  // « clarte-1 » (6.2-B2) : le concepteur de schémas a son chemin dédié (consigne en code,
  // sortie schéma ou refus). Même gabarit `I2`, même prise de l'étape, même empreinte.
  if (ctx.options.chaine === "clarte-1" && /^I2:visuel:\d+$/.test(step.key)) {
    return executerConcepteurSchema(deps, runId, step, ctx, template);
  }

  // ------------------------------------------------------------- idempotence
  const values = resolveVariables(template.variables, ctx);
  const remarquesDeLEtape = remarquesPour(step.key, ctx.remarques ?? []);
  // « clarte-1 » (4a.4-B) : bloc de consignes ajouté à la demande. `null` sans l'option, et
  // alors ni la demande ni l'empreinte ne changent d'un octet.
  const blocClarte = consignesClarte(step.key, ctx);
  const inputHash = computeInputHash(step.key, {
    ...values,
    ...empreinteRemarques(remarquesDeLEtape),
    ...empreinteClarte(step.key, ctx),
  });
  const existant = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey: step.key } },
    // `error` et `attempt` : la reprise doit SAVOIR pourquoi le tour précédent a échoué
    // (D-124). Sans eux, on renvoyait le même prompt à l'identique.
    select: { status: true, inputHash: true, output: true, error: true, attempt: true },
  });
  if (
    existant?.status === "done" &&
    !needsRerun({ inputHash: existant.inputHash, status: "done" }, inputHash)
  ) {
    // docs/04 §1 : « même entrée → réutilise l'artefact ». C'est ce qui rend la reprise
    // « zéro artefact dupliqué » de docs/06 §5 vraie plutôt que promise.
    log.info({ step: step.key }, "étape déjà faite avec les mêmes entrées : artefact réutilisé");
    return { status: "done", reused: true };
  }

  // Prise ATOMIQUE : deux moteurs sur le même run payaient sinon le même appel deux fois.
  // `rejouer` couvre le cas de docs/04 §1 — l'étape est `done` mais ses entrées ont changé,
  // donc elle doit repartir ; sans lui, `done → running` levait une transition illégale dont
  // l'exception ne pouvait même pas être rattrapée (`done` ne mène pas non plus à `failed`).
  const prise = await claimStep(prisma, runId, step.key, {
    rejouer: existant?.status === "done",
    inputHash,
  });
  if (prise === "taken") return dejaPrise(deps, step);

  // ------------------------------------------------- compilation + VÉRIF-PROMPTS
  // Ordre : gabarit, spécialisation S2, bloc clarté, rappel d'échec, remarques de l'auteur
  // (D-187 : l'ordre d'avant est gardé, le bloc se glisse après la compilation).
  const sansRemarques = rappelDeLEchec(
    avecBloc(specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2")), blocClarte),
    existant,
  );
  // Remarques de l'auteur (3.5-a) : bloc ajouté à la FIN de la demande, lint de longueur
  // compris — il porte donc sur la demande complète.
  // Le contrôle de langue porte sur la demande SANS le bloc (PR 22 §6).
  const { compiled, issues } = lintDemandeAvecRemarques(
    (c) =>
      lintPrompt(template, c, {
        language: langueDeLint(step, template.key),
        knownSchemas: Object.keys(PROMPT_OUTPUT_SCHEMAS),
        moldForbidden: moldForbidden(ctx, template),
      }),
    sansRemarques,
    remarquesDeLEtape,
  );
  // La longueur réelle du prompt compilé est journalisée à chaque étape : c'est la seule
  // donnée qui permette de régler les bornes des gabarits sur du mesuré plutôt que sur une
  // estimation, et de voir venir un contexte qui enfle avant qu'il ne bloque le run.
  log.debug(
    { step: step.key, promptKey: template.key, chars: compiled.content.length },
    "prompt compilé",
  );

  if (issues.length > 0) {
    // docs/07 §4 : « échec = blocage immédiat avec message précis ». Envoyer quand même
    // paierait un appel pour une réponse dont on sait déjà qu'elle ne vaut rien.
    const message = issues.map((issue) => `${issue.code} : ${issue.message}`).join(" | ");
    // Échec IMMÉDIAT, sans les trois tentatives de docs/06 §5 : un prompt mal compilé le
    // sera exactement pareil au deuxième essai. docs/07 §4 est catégorique — « échec =
    // blocage immédiat avec message précis ».
    await markStep(prisma, runId, step.key, "failed", { error: `VÉRIF-PROMPTS — ${message}` });
    return { status: "failed", reused: false, message };
  }

  const outputSchema = PROMPT_OUTPUT_SCHEMAS[template.outputSchema];
  if (outputSchema === undefined) {
    // Idem : un nom de schéma mort ne se répare pas en réessayant.
    await markStep(prisma, runId, step.key, "failed", {
      error: `Schéma de sortie « ${template.outputSchema} » introuvable au registre.`,
    });
    return { status: "failed", reused: false, message: "schéma de sortie introuvable" };
  }

  // ------------------------------------------------------------------- appel
  // 2.4-b : une étape rejouée volontairement (`done` → repart) veut une réponse neuve ; seule
  // une étape que la coupure a laissée inachevée relit la réponse déjà payée.
  const dejaPayee =
    deps.reutiliserReponses === true && existant?.status !== "done"
      ? await reponseDejaPayee(prisma, {
          runId,
          stepKey: step.key,
          promptKey: template.key,
          compiled: compiled.content,
          outputSchema,
          tools: toolsFor(template.key),
        })
      : undefined;
  if (dejaPayee !== undefined) {
    log.info({ step: step.key }, "réponse déjà payée relue dans le journal : aucun appel");
  }
  const result: LlmResult<unknown> =
    dejaPayee !== undefined
      ? {
          ok: true,
          data: dejaPayee,
          usage: {
            durationMs: 0,
            resolvedModel: "reponse-reutilisee",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        }
      : await deps.gateway.run({
          promptKey: template.key,
          compiled: compiled.content,
          model: template.model,
          outputSchema,
          tools: toolsFor(template.key),
          meta: {
            runId,
            stepKey: step.key,
            context: `run ${runId} — étape ${step.key}`,
            ...(step.locale === undefined ? {} : { language: step.locale }),
          },
          priority: "background",
        });

  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      // Le quota n'est PAS un échec de l'étape : elle repart telle quelle à la reprise.
      // La compter comme ratée la rapprocherait des trois tentatives de docs/06 §5 pour une
      // raison qui ne lui appartient pas. La tentative posée par `claimStep` est donc RENDUE :
      // c'est la même logique que `recoverRun`, qui refuse d'incrémenter `attempt` après une
      // coupure de courant — une étape que personne n'a vue échouer n'a pas échoué.
      await markStep(prisma, runId, step.key, "pending", { error: null, decrementAttempt: true });
      return {
        status: "paused_quota",
        reused: false,
        message: result.failure.message,
        ...(result.failure.motif === undefined ? {} : { motifGarde: result.failure.motif }),
      };
    }
    // Échec de l'appel : trois tentatives avant de condamner la branche (docs/06 §5). La
    // passerelle a déjà fait ses propres relances RÉSEAU (docs/05 §4) ; celles-ci couvrent
    // ce qui les entoure.
    const statut = await failStep(prisma, runId, step.key, result.failure.message);
    return {
      status: statut === "pending" ? "retry" : "failed",
      reused: false,
      message: result.failure.message,
    };
  }

  // --------------------------------------- structure du chapitre (docs/09 §3)
  const defautsStructure = controlerStructure(ctx, template.key, result.data);
  if (defautsStructure.length > 0) {
    // docs/09 §3 : « invariants vérifiés mécaniquement AVANT Tribunal ». Laisser passer un
    // chapitre sans « À retenir », avec un `{{lexique:…}}` mort ou une figure non planifiée,
    // c'est faire payer au Tribunal — donc à un appel LLM — ce qu'un contrôle gratuit
    // attrapait. Trois tentatives, comme tout échec d'étape : le modèle peut se reprendre.
    const message = `${template.key === "A4-briefs-chapitres" ? "Fiches de chapitre" : "Structure du chapitre"} — ${defautsStructure.join(" | ")}`;
    // La réponse est payée mais REFUSÉE : sa ligne de journal ne doit plus être relue (2.4-b).
    await neutraliserReponses(prisma, runId, step.key, {
      promptKey: template.key,
      request: compiled.content,
    });
    const statut = await failStep(prisma, runId, step.key, message);
    return { status: statut === "pending" ? "retry" : "failed", reused: false, message };
  }

  // ------------------------------------------------------------- persistance
  try {
    const artifactRef = await persistStepOutput({
      prisma,
      runId,
      bookId,
      step,
      template,
      output: result.data,
      locale: step.locale ?? "fr",
      pieces: ctx.pieces,
      chapterCount: ctx.plan.chapterCount,
      piecesSource: ctx.piecesSource,
      // La page exacte que Z2 a reçue en contexte. Calculée ICI, où le moule et le plan sont
      // connus, et transmise plutôt que recalculée : deux découpes séparées divergeraient au
      // premier changement de budget, et le persisteur remplacerait un texte que Z2 n'a
      // jamais vu — en croyant faire exactement l'inverse.
      openingAnchor: premierePage(ctx.pieces, budgetDOuverture(ctx)),
    });
    await markStep(prisma, runId, step.key, "done", {
      inputHash,
      output: result.data,
      artifactRef,
      error: null,
    });
  } catch (error) {
    // Une sortie valide mais impossible à ranger est un défaut du code, pas du modèle.
    // Le dire franchement évite de croire l'étape faite alors que rien n'a été écrit.
    // Et la réponse, payée mais impossible à ranger, ne doit plus être relue (2.4-b).
    await neutraliserReponses(prisma, runId, step.key, {
      promptKey: template.key,
      request: compiled.content,
    });
    const statut = await failStep(
      prisma,
      runId,
      step.key,
      `Persistance de ${step.key} : ${errorMessage(error)}`,
    );
    return {
      status: statut === "pending" ? "retry" : "failed",
      reused: false,
      message: errorMessage(error),
    };
  }

  return { status: "done", reused: false };
}

/* ======================================= I2 en « clarte-1 » : le concepteur de schémas */

/** Change si le sens de la consigne change : fait repayer I2 plutôt que réutiliser un vieux schéma. */
export const VERSION_SCHEMAS = "schemas-1";

/** Les mots du passage que le schéma doit reprendre : ceux du message et du titre planifiés. */
function motsDuMessage(titre: string, message: string): string[] {
  const mots = `${titre} ${message}`
    .split(/[^\p{L}\p{N}'-]+/u)
    .map((m) => m.trim())
    .filter((m) => m.length >= 5);
  return [...new Set(mots.map((m) => m.toLowerCase()))].slice(0, 8);
}

/**
 * `I2:visuel:n` en `clarte-1` : la demande est construite EN CODE (`consigneDuSchema`), la sortie
 * est un schéma du modèle de 6.2-A OU un refus motivé. Garde la clé de gabarit I2, la prise
 * atomique, l'empreinte, la longueur bornée et l'archivage de la demande. Un schéma qui ne se
 * dessine pas (texte trop long, chevauchement) est refusé SANS nouvel appel payé pour le
 * constater, et la reprise reçoit la raison. NB : le gel du lancement montre encore le gabarit
 * Mermaid (D-197).
 */
/** Les dessins refusés déjà comptés pour cette étape (relus de `StepState.output`). */
export function dessinsRefusesDe(sortie: unknown): number {
  if (typeof sortie !== "object" || sortie === null) return 0;
  const n = (sortie as { dessinsRefuses?: unknown }).dessinsRefuses;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

/** Le motif du dernier dessin refusé (pas d'une panne), relu de `StepState.output`. */
function dernierRefusDe(sortie: unknown): string | undefined {
  if (typeof sortie !== "object" || sortie === null) return undefined;
  const m = (sortie as { dernierRefus?: unknown }).dernierRefus;
  return typeof m === "string" && m !== "" ? m : undefined;
}

async function executerConcepteurSchema(
  deps: ExecutorDeps,
  runId: string,
  step: RunPlanStep,
  ctx: RunContext,
  template: PromptTemplate,
): Promise<StepOutcome> {
  const { prisma } = deps;
  const visuel = visuelPlanifie(ctx, step.key);
  if (visuel === undefined) throw new Error(`I2 sans visuel planifié : ${step.key}`);
  const piece = ctx.pieces.find(
    (p) => p.position === POSITION_CHAPITRE_1 + visuel.chapterPosition - 1,
  );
  const passage = passageDeLaFigure(piece?.content ?? "", visuel.figKey);
  const format = optionsDeDessinDuLivre(ctx, "imprime");
  const mots = motsDuMessage(visuel.title, visuel.singleMessage);

  const existant = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey: step.key } },
    select: { status: true, inputHash: true, error: true, attempt: true, output: true },
  });

  // Une figure déjà écartée ne se redessine pas : aucun appel payé, le rendu la retirera du texte.
  if (memeFigureEcartee(ctx.figuresEcartees, visuel.figKey, visuel.singleMessage)) {
    // Déjà faite : on ne la rejoue pas (la passe de rendu retirera la balise remise au texte).
    if (existant?.status === "done") return { status: "done", reused: true };
    if ((await claimStep(prisma, runId, step.key)) === "taken") return dejaPrise(deps, step);
    await markStep(prisma, runId, step.key, "done", {
      output: {
        figKey: visuel.figKey,
        refus: "Figure déjà écartée du livre : elle ne revient pas.",
      },
      error: null,
    });
    return { status: "done", reused: false };
  }

  const inputHash = computeInputHash(step.key, {
    version: VERSION_SCHEMAS,
    figKey: visuel.figKey,
    message: visuel.singleMessage,
    passage,
    mots: mots.join("|"),
    largeurMm: String(Math.round(format.largeurMm * 10) / 10),
    hauteurMm: String(Math.round(format.hauteurMaxMm * 10) / 10),
  });
  if (
    existant?.status === "done" &&
    !needsRerun({ inputHash: existant.inputHash, status: "done" }, inputHash)
  ) {
    deps.log.info(
      { step: step.key },
      "étape déjà faite avec les mêmes entrées : artefact réutilisé",
    );
    return { status: "done", reused: true };
  }
  const prise = await claimStep(prisma, runId, step.key, {
    rejouer: existant?.status === "done",
    inputHash,
  });
  if (prise === "taken") return dejaPrise(deps, step);

  const consigne = [
    consigneDuSchema({
      figKey: visuel.figKey,
      message: visuel.singleMessage,
      passage,
      motsDuPassage: mots,
    }),
    "",
    "## Papier du livre",
    `Le schéma est dessiné pour une colonne de ${format.largeurMm.toFixed(1)} mm de large et ` +
      `${format.hauteurMaxMm.toFixed(1)} mm de haut au plus : des textes courts, lisibles en petit.`,
  ].join("\n");
  // Seul un dessin REFUSÉ est rappelé au modèle, et il l'est depuis `output.dernierRefus` (écrit
  // à ce moment-là), jamais depuis `error` : une panne de l'outil de mesure ne change donc pas la
  // demande suivante, et la réponse déjà payée est relue au lieu d'être repayée (finitions, point 2).
  const dernierRefus = dernierRefusDe(existant?.output);
  const compiled = rappelDeLEchec({ content: consigne } as never, {
    error: dernierRefus ?? null,
  }).content;
  if (
    compiled.length > (template.maxChars ?? Infinity) ||
    compiled.length < (template.minChars ?? 0)
  ) {
    const message = `VÉRIF-PROMPTS — la demande du schéma (${compiled.length} signes) sort des bornes du gabarit (${template.minChars ?? 0} à ${template.maxChars ?? "?"}).`;
    await markStep(prisma, runId, step.key, "failed", { error: message });
    return { status: "failed", reused: false, message };
  }

  const dejaPayee =
    deps.reutiliserReponses === true && existant?.status !== "done"
      ? await reponseDejaPayee(prisma, {
          runId,
          stepKey: step.key,
          promptKey: template.key,
          compiled,
          outputSchema: sortieSchemaSchema,
          tools: undefined,
        })
      : undefined;
  const result: LlmResult<unknown> =
    dejaPayee !== undefined
      ? {
          ok: true,
          data: dejaPayee,
          usage: {
            durationMs: 0,
            resolvedModel: "reponse-reutilisee",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        }
      : await deps.gateway.run({
          promptKey: template.key,
          compiled,
          model: template.model,
          outputSchema: sortieSchemaSchema,
          meta: {
            runId,
            stepKey: step.key,
            context: `run ${runId} — étape ${step.key}`,
          },
          priority: "background",
        });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      await markStep(prisma, runId, step.key, "pending", { error: null, decrementAttempt: true });
      return {
        status: "paused_quota",
        reused: false,
        message: result.failure.message,
        ...(result.failure.motif === undefined ? {} : { motifGarde: result.failure.motif }),
      };
    }
    const statut = await failStep(prisma, runId, step.key, result.failure.message);
    return {
      status: statut === "pending" ? "retry" : "failed",
      reused: false,
      message: result.failure.message,
    };
  }

  // La passerelle valide déjà la forme ; on la revérifie ici : une sortie au format Mermaid
  // (ancienne chaîne) ne doit JAMAIS être acceptée comme un schéma du modèle (PR 61, point 10).
  const lue = sortieSchemaSchema.safeParse(result.data);
  const sortie = (lue.success ? lue.data : { figKey: visuel.figKey }) as SortieSchema;
  let defaut: string | undefined;
  if (!lue.success) {
    defaut = `La sortie n'est ni un schéma du modèle ni un refus motivé : ${lue.error.issues[0]?.message ?? "forme inattendue"}.`;
  } else if (sortie.figKey !== visuel.figKey) {
    defaut = `Le schéma porte la clé « ${sortie.figKey} » : ce créneau est celui de « ${visuel.figKey} ».`;
  } else if ("schema" in sortie) {
    let rendu: Awaited<ReturnType<typeof rendreSchema>>;
    try {
      rendu = await rendreSchema(sortie.schema, format, {
        ...(deps.controlerSchema === undefined ? {} : { controler: deps.controlerSchema }),
      });
    } catch (erreur) {
      // L'outil de mesure est tombé (police non chargée, navigateur absent) : c'est une PANNE,
      // pas un dessin impossible. Elle suit la reprise normale et ne retire jamais rien ; la
      // réponse payée reste relisible (elle n'est pas neutralisée).
      const message = `Mesure du schéma impossible : ${errorMessage(erreur)}`;
      deps.log.warn({ step: step.key, figKey: visuel.figKey }, message);
      const statut = await failStep(prisma, runId, step.key, message);
      return { status: statut === "pending" ? "retry" : "failed", reused: false, message };
    }
    if (!rendu.ok) defaut = rendu.consigne;
  }
  if (defaut !== undefined) {
    // Payée mais REFUSÉE : sa ligne de journal ne doit plus être relue (2.4-b).
    await neutraliserReponses(prisma, runId, step.key, {
      promptKey: template.key,
      request: compiled,
    });
    // Dessin impossible TROIS fois (texte trop long, chevauchement) : le schéma est retiré et le
    // livre continue, comme après trois refus du juge. Une PANNE (réseau, quota, plafond, réponse
    // absente) est traitée plus haut et ne passe jamais ici : elle suit la reprise normale.
    // Le compte des SEULS dessins refusés vit dans ce qui est déjà enregistré (`output`, sans
    // migration) : `attempt` compte aussi les pannes et ne dit rien du dessin.
    const refuses = dessinsRefusesDe(existant?.output) + 1;
    if (refuses >= STEP_FAILURE_THRESHOLD) {
      const refus = `Le schéma n'a pas pu être dessiné après ${refuses} essais : ${defaut}`;
      deps.log.warn({ step: step.key, figKey: visuel.figKey }, refus);
      await markStep(prisma, runId, step.key, "done", {
        inputHash,
        output: { figKey: visuel.figKey, refus },
        error: null,
      });
      return { status: "done", reused: false };
    }
    // Nouvel essai : le dessin refusé est noté, et l'essai ne grève pas le budget des pannes.
    const motif = `Dessin impossible ${refuses}/${STEP_FAILURE_THRESHOLD} — ${defaut}`;
    await markStep(prisma, runId, step.key, "pending", {
      output: { figKey: visuel.figKey, dessinsRefuses: refuses, dernierRefus: motif },
      error: motif,
      decrementAttempt: true,
    });
    return { status: "retry", reused: false, message: defaut };
  }
  await markStep(prisma, runId, step.key, "done", { inputHash, output: sortie, error: null });
  return { status: "done", reused: false };
}

/**
 * Un autre moteur tenait déjà cette étape.
 *
 * Ce n'est ni un échec ni un travail : c'est une course perdue, et le seul comportement juste
 * est de ne rien faire. La compter comme `failed` condamnerait une branche que quelqu'un est
 * en train de mener à bien ; la compter comme `done` ferait croire à un travail qu'on n'a pas
 * fait.
 */
function dejaPrise(deps: ExecutorDeps, step: RunPlanStep): StepOutcome {
  deps.log.info({ step: step.key }, "étape déjà prise par un autre exécuteur : rien à faire");
  return {
    status: "skipped",
    reused: true,
    message: `L'étape ${step.key} est déjà tenue par un autre exécuteur.`,
  };
}

/* ====================================================== étapes sans appel LLM */

/**
 * Étapes mécaniques du plan : assemblage, gels, contrôles, jalons.
 *
 * Celles dont l'implémentation réelle arrive à un lot ultérieur (jugements, fabrication,
 * visuels) ne sont PAS traitées ici en silence : `runMechanicalStep` lève, et le run
 * s'arrête sur un message daté. Une étape qui rendrait `{}` en prétendant avoir travaillé
 * ferait avancer le DAG jusqu'à la fabrication d'un livre que personne n'a jugé.
 */
async function runMechanicalStep(
  deps: ExecutorDeps,
  runId: string,
  step: RunPlanStep,
  ctx: RunContext,
  bookId: string,
): Promise<unknown> {
  // Les rendus de visuels (docs/11 §1) — clés paramétrées, comme le Tribunal.
  const rendu = /^RENDU:visuel:(\d+)$/.exec(step.key);
  if (rendu !== null) {
    const { runVisualRender } = await import("./visuals");
    return runVisualRender(deps, runId, ctx, Number(rendu[1]));
  }
  // Les graphiques sont indexés comme les schémas depuis DT-20 : le n-ième créneau rend le
  // n-ième graphique du plan A5, et plus « le premier, et tant pis pour les autres ».
  const renduGraphique = /^RENDU:graphique:(\d+)$/.exec(step.key);
  if (renduGraphique !== null) {
    const { runChartRender } = await import("./visuals");
    return runChartRender(deps, runId, ctx, Number(renduGraphique[1]));
  }

  /**
   * Le juge natif est une BOUCLE, pas un appel (docs/12 §1.4 : « cité ET réécrit »).
   *
   * Il passait par le chemin générique des étapes à prompt : un appel, un verdict, et une
   * relance de la MÊME lecture sur le MÊME texte quand il refusait. La correction que le
   * document exige n'avait lieu nulle part.
   */
  const jugeNatif = /^T4:([a-z]{2})$/.exec(step.key);
  if (jugeNatif !== null) {
    const { runJugeNatif } = await import("./traduction");
    return runJugeNatif(deps, runId, ctx, jugeNatif[1] as string);
  }

  // Le Tribunal COMPLET d'une langue traduite (docs/12 §1.4) — clé `TRIBUNAL:en`.
  const tribunalLocale = /^TRIBUNAL:([a-z]{2})$/.exec(step.key);
  if (tribunalLocale !== null && tribunalLocale[1] !== "fr") {
    const { runLocaleTribunal } = await import("./tribunal");
    const resultat = await runLocaleTribunal(deps, runId, ctx, tribunalLocale[1] as string);
    if (!resultat.converged) {
      throw new BookForgeError(
        "ARBITRATION_REQUIRED",
        `Tribunal ${tribunalLocale[1]} : ${resultat.failedJudges.join(", ")} refusent le ` +
          `manuscrit traduit. Le run est gelé en attente d'arbitrage (docs/08 §2.3, D-031).`,
        { failedJudges: resultat.failedJudges },
      );
    }
    return resultat;
  }

  // La couverture d'une langue TRADUITE (D-100) — clé `COUVERTURE:en`. Même exécuteur que
  // la couverture source : c'est `ctx.step.locale` qui lui dit quelle image poser, sur
  // quelle géométrie, et sous quelle édition archiver.
  if (/^COUVERTURE:[a-z]{2}$/.test(step.key)) {
    const { runCoverRender } = await import("./visuals");
    return runCoverRender(deps, runId, ctx);
  }

  // Fabrication et kit par LOCALE (docs/12 §1.5, docs/13) — les mêmes exécuteurs, la
  // langue vient de l'étape.
  const fabrication = /^FABRICATION:[a-z]{2}:(ebook|print)$/.exec(step.key);
  if (fabrication !== null) {
    const { runEbookFabrication, runPrintFabrication } = await import("./fabrication");
    return fabrication[1] === "ebook"
      ? runEbookFabrication(deps, runId, ctx)
      : runPrintFabrication(deps, runId, ctx);
  }
  if (/^KIT-KDP:[a-z]{2}$/.test(step.key)) {
    const { runKdpKit } = await import("./fabrication");
    return runKdpKit(deps, runId, ctx);
  }

  // La boucle qualité d'un chapitre (docs/06 §2) — une étape par chapitre, clé paramétrée.
  const tribunal = /^TRIBUNAL:chapitre:(\d+)$/.exec(step.key);
  if (tribunal !== null) {
    const { runChapterTribunal } = await import("./tribunal");
    const resultat = await runChapterTribunal(deps, runId, ctx, Number(tribunal[1]));
    if (!resultat.converged) {
      // Non-convergence après trois boucles : le run vient d'être gelé (`paused_user`) et
      // l'étape doit rester PENDING — elle sera rejouée après l'arbitrage et relira les
      // verdicts arbitrés sans rien repayer. Lever avec un code dédié permet au moteur de
      // distinguer ce gel d'un échec ordinaire.
      throw new BookForgeError(
        "ARBITRATION_REQUIRED",
        `Chapitre ${tribunal[1]} : ${resultat.failedJudges.join(", ")} refusent après ` +
          `${resultat.loops} boucle(s). Arbitrage humain requis (docs/08 §2.3).`,
        { failedJudges: resultat.failedJudges, loops: resultat.loops },
      );
    }
    return resultat;
  }

  switch (step.key) {
    case "VERIF-PROMPTS:linter":
      return lintTousLesPrompts(deps, ctx);

    case "VERIF-PROMPTS:juge":
      return jugerLesPrompts(deps, runId, ctx);

    case "PROMPT-SNAPSHOT":
      return gelerLePromptSet(deps, runId, ctx, bookId);

    case "LEXIQUE":
      return assemblerLeLexique(deps, bookId, ctx);

    case "ASSEMBLAGE":
    case "MANUSCRIT-COMPLET":
      return {
        pieces: ctx.pieces.length,
        wordCount: ctx.pieces.reduce((total, piece) => total + piece.wordCount, 0),
      };

    case "TRIBUNAL:pieces": {
      // « LEXIQUE → juges sur les nouvelles pièces » (docs/06 §2) — le trou M3 du lot 3.
      const { runPiecesTribunal } = await import("./tribunal");
      const resultat = await runPiecesTribunal(deps, runId, ctx);
      if (!resultat.converged) {
        throw new BookForgeError(
          "ARBITRATION_REQUIRED",
          `Pièces liminaires : ${resultat.failedJudges.join(", ")} refusent. ${PHRASE_ARBITRAGE_LOCAL}.`,
          { failedJudges: resultat.failedJudges },
        );
      }
      return resultat;
    }

    case "REJUGEMENT-DIFF": {
      // N.5 : seuls les chapitres modifiés par les passes globales repassent au Tribunal.
      const { runRejudgeDiff } = await import("./tribunal");
      const resultat = await runRejudgeDiff(deps, runId, ctx);
      if (!resultat.converged) {
        throw new BookForgeError(
          "ARBITRATION_REQUIRED",
          `Re-jugement sur diff : ${resultat.failedJudges.join(", ")} refusent le manuscrit final. ` +
            `Le run est gelé en attente d'arbitrage (docs/08 §2.3).`,
          { failedJudges: resultat.failedJudges },
        );
      }
      return resultat;
    }

    case "DOUBLE-JURY": {
      const { runDoubleJury } = await import("./tribunal");
      const resultat = await runDoubleJury(deps, runId, ctx);
      if (!resultat.passed) {
        throw new BookForgeError(
          "ARBITRATION_REQUIRED",
          `Double jury : ${resultat.failedJudges.join(", ")} refusent le manuscrit assemblé. ` +
            `Le run est gelé en attente d'arbitrage (docs/08 §2.4).`,
          { failedJudges: resultat.failedJudges },
        );
      }
      return resultat;
    }

    case "BANC-ESSAI": {
      const { runArtifactBench } = await import("./tribunal");
      return runArtifactBench(deps, runId, ctx);
    }

    case "I5": {
      // Le contrôle J11 (docs/11 §1.4) : notes, 3 régénérations avec correctifs, gabarit
      // de secours — l'orchestrateur, pas un appel unique.
      const { runJ11Control } = await import("./visuals");
      return runJ11Control(deps, runId, ctx);
    }

    case "COUVERTURE": {
      const { runCoverRender } = await import("./visuals");
      return runCoverRender(deps, runId, ctx);
    }

    case "J11-COUVERTURE": {
      const { runCoverJudge } = await import("./visuals");
      return runCoverJudge(deps, runId, ctx);
    }

    case "CONTROLE-SCHEMAS": {
      // 6.2-B2 : rejuge les seuls schémas dont le passage a changé depuis le jugement d'I5.
      const { runControleSchemas } = await import("./visuals");
      return runControleSchemas(deps, runId, ctx);
    }

    case "CONTROLE-MARQUE": {
      // docs/10 §1 : l'engagement de marque « vérifié mécaniquement (scan du manuscrit) ».
      const { runBrandControl } = await import("./visuals");
      return runBrandControl(ctx);
    }

    case "PLAGIAT": {
      // N.15 — le connecteur de contrôle externe n'existe pas encore : le contrôle est
      // documenté comme NON EXÉCUTÉ, jamais comme passé. Un check absent n'est pas un
      // check vert (dette datée D-030, revue au lot 10 avec les connecteurs).
      return {
        executed: false,
        note:
          "Contrôle de plagiat non exécuté : aucun connecteur configuré (N.15). " +
          "Le rapport le dit — il ne prétend pas un résultat.",
      };
    }

    // FABRICATION:<locale>:<format> et KIT-KDP:<locale> sont routés par regex AVANT le
    // switch — les mêmes exécuteurs servent toutes les langues (docs/12 §1.5).

    case "PAQUET-WEB:fr": {
      const { runWebPackage } = await import("./fabrication");
      return runWebPackage(deps, runId, ctx);
    }

    default:
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `L'étape mécanique « ${step.key} » n'a pas encore d'exécuteur : elle arrive avec un lot ` +
          `ultérieur (docs/17 §4). Le run s'arrête ici plutôt que de la déclarer faite.`,
        { step: step.key },
      );
  }
}

/**
 * VÉRIF-PROMPTS niveau 1 sur l'ENSEMBLE des gabarits du run (docs/07 §4).
 *
 * Contrôler les 57 d'un coup, avant la première rédaction, est tout l'intérêt de l'étape :
 * découvrir à E3 qu'un gabarit de la famille Z est cassé coûterait tout ce qui précède.
 */
function lintTousLesPrompts(deps: ExecutorDeps, ctx: RunContext): unknown {
  const knownSchemas = Object.keys(PROMPT_OUTPUT_SCHEMAS);
  const defauts: { promptKey: string; code: string; message: string }[] = [];
  let controles = 0;

  for (const step of ctx.plan.steps) {
    if (step.promptKey === undefined) continue;
    const template = deps.templates.get(step.promptKey);
    if (template === undefined) {
      defauts.push({
        promptKey: step.promptKey,
        code: "GABARIT_ABSENT",
        message: `Le gabarit « ${step.promptKey} » du plan n'existe pas au catalogue.`,
      });
      continue;
    }
    controles += 1;
    // À ce stade, seules les variables du contexte STRATÉGIQUE sont disponibles : le
    // manuscrit n'existe pas encore. On contrôle donc ce qui est contrôlable sans contexte —
    // sections obligatoires, bornes, existence du schéma de sortie — sur le gabarit tel
    // quel, variables remplacées par un marqueur. C'est exactement le périmètre du niveau 1.
    const values = Object.fromEntries(template.variables.map((name) => [name, `<${name}>`]));
    const compiled = compilePrompt(template, { values });
    defauts.push(
      ...lintPrompt(template, compiled, {
        language: langueDeLint(step, template.key),
        knownSchemas,
      }).map((issue) => ({
        promptKey: issue.promptKey,
        code: issue.code,
        message: issue.message,
      })),
    );
  }

  if (defauts.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `VÉRIF-PROMPTS (niveau 1) refuse ${defauts.length} défaut(s) : ` +
        defauts
          .slice(0, 5)
          .map((d) => `${d.promptKey} ${d.code}`)
          .join(", "),
      { defauts },
    );
  }
  // La sortie EST un `LintReport` : c'est elle que le gel relit pour écrire `linterPassed`.
  // Rendre un résumé (`{ controles, defauts: 0 }`) obligeait le gel à réinventer le verdict,
  // ce qu'il faisait en le codant en dur.
  const rapport: LintReport = { ok: true, errors: [], warnings: [] };
  return { ...rapport, controles };
}

/**
 * VÉRIF-PROMPTS niveau 2 — le juge des prompts (docs/07 §4).
 *
 * « Reçoit les 57 prompts compilés + la Carte d'Identité et vérifie : contradictions entre
 * prompts, oubli d'une exigence du livre (public, nombre de mots, narration choisie),
 * dérives par rapport au contrat. »
 *
 * UN seul appel pour l'ensemble, c'est le contrat. Et une distinction qui compte : un juge
 * qui n'a PAS PU se prononcer (quota, réseau, sortie non conforme) n'est pas un juge qui
 * n'a rien trouvé. Le second cas laisse passer un jeu de prompts approuvé ; le premier doit
 * le dire. `judgePrompts` rend déjà cette différence — on la propage jusqu'à la sortie de
 * l'étape plutôt que de l'aplatir en « rien à signaler ».
 */
async function jugerLesPrompts(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<unknown> {
  const { judgePrompts } = await import("@bookforge/prompts");
  const specialisations = ctx.outputs.get("S2");

  const prompts: { key: string; content: string }[] = [];
  for (const step of ctx.plan.steps) {
    if (step.promptKey === undefined) continue;
    const template = deps.templates.get(step.promptKey);
    if (template === undefined) continue;
    if (prompts.some((entree) => entree.key === template.key)) continue;
    const values = Object.fromEntries(template.variables.map((name) => [name, `{{${name}}}`]));
    prompts.push({
      key: template.key,
      content: specialiser(compilePrompt(template, { values }), specialisations).content,
    });
  }

  const carte = ctx.outputs.get("S1");
  const resultat = await judgePrompts(
    deps.gateway,
    {
      prompts,
      identityCard: JSON.stringify(carte ?? {}, null, 2),
      // Les exigences que le juge doit RETROUVER dans les prompts. Elles viennent des options
      // de lancement, pas d'une reformulation : c'est ce que l'utilisateur a demandé.
      requirements: exigencesDuLivre(ctx),
      // Les politiques tranchées par le moule, RÉSOLUES — et non laissées en marqueurs
      // comme le reste (D-115). Le juge doit pouvoir vérifier qu'une spécialisation ferme
      // s'ACCORDE à la politique du livre, au lieu de supposer qu'elle la contredit. Elles
      // passent par `resolveVariables`, donc par la MÊME source que les prompts réels :
      // recopier leur texte ici ferait juger le catalogue sur une politique inventée.
      resolvedPolicies: Object.entries(
        resolveVariables(["actionPolicy", "chapterEndingRule", "tensionPolicy"], ctx),
      ).map(([name, value]) => ({ name, value })),
    },
    { runId, stepKey: ctx.step.key },
  );

  // Un constat BLOQUANT arrête le run. `judgePrompts` met `ok: false` dans deux cas très
  // différents — « je n'ai pas pu me prononcer » et « j'ai trouvé quelque chose de
  // bloquant » — et les confondre laissait un jeu de prompts condamné partir écrire le livre.
  const bloquants =
    resultat.report?.findings.filter((finding) => finding.severity === "bloquante") ?? [];
  if (bloquants.length > 0) {
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `Le juge des prompts refuse ${bloquants.length} point(s) bloquant(s) : ` +
        bloquants.map((f) => `${f.promptKeys.join("/")} — ${f.issue}`).join(" | "),
      { findings: bloquants },
    );
  }

  if (!resultat.ok) {
    // Le juge n'a pas pu se prononcer. On ne bloque PAS le run — docs/07 §4 fait du niveau 1
    // l'étape bloquante, pas du niveau 2 — mais on l'inscrit noir sur blanc dans la sortie
    // de l'étape et dans le gel, pour que personne ne croie les prompts approuvés.
    deps.log.warn({ runId, err: resultat.error }, "juge des prompts non concluant");
  }

  // Recompilation ciblée, UNE boucle (docs/07 §4 : « corrections appliquées automatiquement
  // par recompilation ciblée (1 boucle) »). Les `fix` du juge sont ajoutés au prompt du
  // gabarit visé, dans `CompiledPrompt` — c'est cette ligne que l'exécution relit ensuite,
  // donc la correction est réellement APPLIQUÉE, et non seulement rapportée.
  const corrections = await recompilerCible(deps, ctx, resultat);

  // La sortie de l'étape EST le `JudgeResult` : le gel le relit tel quel (`gelerLePromptSet`),
  // et un résumé aplati aurait perdu la distinction entre « rien trouvé » et « pas pu juger ».
  return {
    ok: resultat.ok,
    report: resultat.report ?? null,
    toRecompile: resultat.toRecompile,
    error: resultat.error ?? null,
    recompiled: corrections,
    prompts: prompts.length,
  };
}

/**
 * Applique les corrections du juge aux prompts compilés du livre — une seule boucle.
 *
 * Les `fix` sont ajoutés au `CompiledPrompt` du gabarit visé plutôt que fondus dans le corps :
 * le gabarit maître n'appartient pas à ce livre (docs/07 §5, toute édition crée une version),
 * et l'on doit pouvoir lire ce que le juge a changé et pourquoi.
 */
async function recompilerCible(
  deps: ExecutorDeps,
  ctx: RunContext,
  resultat: { report?: { findings: readonly PromptFinding[] } | undefined; toRecompile: string[] },
): Promise<string[]> {
  if (resultat.toRecompile.length === 0) return [];

  const bookId = ctx.bookId;
  const appliquees: string[] = [];
  for (const cle of resultat.toRecompile) {
    const fixes = (resultat.report?.findings ?? [])
      .filter((finding) => finding.promptKeys.includes(cle))
      .map((finding) => `- ${finding.fix}`);
    if (fixes.length === 0) continue;

    const existant = await deps.prisma.compiledPrompt.findUnique({
      where: { bookId_templateKey: { bookId, templateKey: cle } },
      select: { content: true, editedByUser: true },
    });
    // Une édition manuelle prime sur le juge (docs/07 §1) : c'est vous qui avez tranché.
    if (existant === null || existant.editedByUser) continue;

    await deps.prisma.compiledPrompt.update({
      where: { bookId_templateKey: { bookId, templateKey: cle } },
      data: {
        content: `${existant.content}\n\n## CORRECTIONS DU JUGE DES PROMPTS (VÉRIF-PROMPTS niveau 2)\n\n${fixes.join("\n")}\n`,
      },
    });
    appliquees.push(cle);
  }
  return appliquees;
}

/** Rapport du linter, relu depuis la sortie de l'étape `VERIF-PROMPTS:linter`. */
function lintDepuisEtape(ctx: RunContext): LintReport {
  const sortie = ctx.outputs.get("VERIF-PROMPTS:linter") as LintReport | undefined;
  if (sortie === undefined) {
    // L'étape de gel dépend du linter dans le plan : son absence signale une arête perdue.
    // Inventer un rapport vert ici serait le mensonge exact que ce gel doit éviter.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      "Le gel du PromptSet n'a pas trouvé le rapport de VÉRIF-PROMPTS niveau 1 : il ne peut " +
        "pas affirmer que les prompts ont été vérifiés.",
      { step: ctx.step.key },
    );
  }
  return sortie;
}

/** Rapport du juge, relu depuis la sortie de l'étape — absent si le juge n'a pas tourné. */
function jugeDepuisEtape(ctx: RunContext): JudgeResult | undefined {
  const sortie = ctx.outputs.get("VERIF-PROMPTS:juge") as
    (JudgeResult & { report: JudgeResult["report"] | null; error: string | null }) | undefined;
  if (sortie === undefined) return undefined;
  return {
    ok: sortie.ok,
    report: sortie.report ?? undefined,
    toRecompile: sortie.toRecompile,
    error: sortie.error ?? undefined,
  };
}

/**
 * Gel du PromptSet (docs/07 §4, « Traçabilité »).
 *
 * Les prompts sont compilés avec le contexte DISPONIBLE au lancement — c'est ce que le gel
 * doit contenir : les prompts d'époque, pas une reconstitution ultérieure.
 */
async function gelerLePromptSet(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  bookId: string,
): Promise<unknown> {
  const { buildSnapshot } = await import("@bookforge/prompts");
  const specialisations = ctx.outputs.get("S2");
  const entries: {
    template: PromptTemplate;
    version: number;
    compiled: ReturnType<typeof compilePrompt>;
  }[] = [];

  // Les VRAIES versions des gabarits, lues en base (docs/04 : « les 57 prompts compilés
  // exacts + VERSIONS des gabarits »). Le gel écrivait `1` en dur — précisément ce que
  // `snapshot.ts` interdit d'inventer, et la traçabilité « re-générable avec ses prompts
  // d'époque » devenait fausse dès la première édition d'un gabarit (docs/07 §5 : « toute
  // édition crée une version ; les runs en cours gardent la leur »).
  const versions = new Map<string, number>();
  for (const ligne of await deps.prisma.promptTemplate.findMany({
    where: { active: true },
    select: { key: true, version: true },
    orderBy: { version: "desc" },
  })) {
    if (!versions.has(ligne.key)) versions.set(ligne.key, ligne.version);
  }

  for (const step of ctx.plan.steps) {
    if (step.promptKey === undefined) continue;
    const template = deps.templates.get(step.promptKey);
    if (template === undefined) continue;
    if (entries.some((entry) => entry.template.key === template.key)) continue;
    // Les variables restent des MARQUEURS, et c'est exact : le gel a lieu au lancement
    // (docs/07 §4), donc la bible, les briefs et les chapitres n'existent pas encore. Ce que
    // le gel doit contenir, c'est le prompt d'époque — corps du gabarit + spécialisation du
    // livre — pas une reconstitution a posteriori qui n'a jamais été envoyée.
    const values = Object.fromEntries(template.variables.map((name) => [name, `{{${name}}}`]));
    entries.push({
      template,
      // La version en base fait foi ; `1` n'est un repli QUE pour un gabarit absent de la
      // table — cas d'un catalogue chargé du disque sans seed, en test.
      version: versions.get(template.key) ?? 1,
      compiled: specialiser(compilePrompt(template, { values }), specialisations),
    });
  }

  // Le rapport RÉEL du linter et celui du juge, relus depuis les sorties d'étapes.
  //
  // Le gel portait `{ ok: true, errors: [], warnings: [] }` en dur : il affirmait donc une
  // vérification qui n'avait pas eu lieu, dans le fichier même dont le commentaire d'en-tête
  // pose qu'« une absence n'est jamais un succès silencieux ». Les deux rapports existent en
  // base (`StepState.output` des deux étapes VÉRIF-PROMPTS) : les relire coûte une requête et
  // rend le gel honnête. `expectedKeys` arme en outre le contrôle d'exhaustivité que
  // `buildSnapshot` porte déjà et que personne n'appelait.
  const content = buildSnapshot(entries, {
    lint: lintDepuisEtape(ctx),
    judge: jugeDepuisEtape(ctx),
    expectedKeys: entries.map((entry) => entry.template.key),
    frozenAt: ctx.runDate,
  });

  await deps.prisma.promptSnapshot.upsert({
    where: { runId },
    update: { content: content as never },
    create: { runId, content: content as never },
  });

  // Les lignes `CompiledPrompt` du livre (docs/04) : ce sont elles que l'écran Prompts
  // affiche et que vous pouvez éditer avant de lancer (docs/07 §4). `editedByUser` n'est
  // jamais touché, et le contenu d'une entrée éditée n'est pas réécrit — docs/07 §1 :
  // « vos éditions manuelles survivent à toute recompilation ».
  for (const entry of entries) {
    const existant = await deps.prisma.compiledPrompt.findUnique({
      where: { bookId_templateKey: { bookId, templateKey: entry.template.key } },
      select: { editedByUser: true },
    });
    if (existant?.editedByUser === true) continue;
    await deps.prisma.compiledPrompt.upsert({
      where: { bookId_templateKey: { bookId, templateKey: entry.template.key } },
      update: { content: entry.compiled.content },
      create: { bookId, templateKey: entry.template.key, content: entry.compiled.content },
    });
  }

  return { prompts: content.prompts.length };
}

/**
 * Le lexique est GÉNÉRÉ depuis les `GlossaryEntry` approuvées (docs/06 §2) — il n'est jamais
 * rédigé par un modèle. Sous le seuil du moule, il n'existe pas : docs/09 §1 pose que le
 * lexique n'apparaît qu'à partir de N termes, et un lexique de deux mots est du remplissage.
 */
async function assemblerLeLexique(
  deps: ExecutorDeps,
  bookId: string,
  ctx: RunContext,
): Promise<unknown> {
  const seuil = ctx.mold.structure.glossaryMinTerms;
  // `length === 0` est testé séparément du seuil : un moule qui déclare `glossaryMinTerms: 0`
  // — le moule fiction — rendait `0 < 0` faux et produisait une pièce « Lexique » VIDE dans
  // le livre. Un seuil de zéro veut dire « pas de plancher », jamais « génère même sans
  // terme ».
  if (ctx.approvedGlossary.length === 0 || ctx.approvedGlossary.length < seuil) {
    return { genere: false, termes: ctx.approvedGlossary.length, seuil };
  }

  const entries = await deps.prisma.glossaryEntry.findMany({
    where: { bookId, approved: true },
    orderBy: { term: "asc" },
    select: { term: true, definition: true },
  });
  const contenu = entries.map((entry) => `**${entry.term}** — ${entry.definition}`).join("\n\n");
  const position = Math.max(...ctx.pieces.map((piece) => piece.position), 0) + 1;

  await upsertPiece(deps, {
    bookId,
    locale: "fr",
    position,
    kind: "lexique",
    title: "Lexique",
    content: contenu,
    producedBy: "LEXIQUE",
  });
  return { genere: true, termes: entries.length };
}

/**
 * Écrit une pièce du manuscrit et sa version courante.
 *
 * Exporté parce que `persist.ts` en a besoin lui aussi : une seule fonction pour écrire un
 * chapitre, sinon deux chemins d'écriture divergent sur ce qu'est « la version courante ».
 */
export async function upsertPiece(
  deps: Pick<ExecutorDeps, "prisma">,
  input: {
    bookId: string;
    locale: string;
    position: number;
    kind: string;
    title: string;
    content: string;
    producedBy: string;
    summary?: string | null;
    brief?: unknown;
  },
): Promise<{ chapterId: string; versionId: string }> {
  const { prisma } = deps;
  const { pivotWordCount } = await import("./context");

  /**
   * LA TYPOGRAPHIE EST NORMALISÉE ICI, À L'ÉCRITURE (D-127).
   *
   * Toute pièce du livre passe par cette fonction — chapitres, liminaires, réécritures,
   * traductions. C'est donc le seul endroit où poser la normalisation pour qu'aucune ne
   * l'oublie, et elle est IDEMPOTENTE : repasser sur un texte déjà propre ne le change pas,
   * ce qui la rend sans risque sur les relectures et les restaurations de version.
   *
   * Ce que ça évite : `W6-polisseur-typographique` devait produire ~1 500 corrections
   * ancrées pour ce livre (~222 000 caractères en un appel, contre 47 000 au maximum jamais
   * observé ici) — dont 68 % de simples apostrophes droites. Il se serait fait couper, et il
   * referme le manuscrit : sans lui, ni double jury, ni fabrication, ni traduction. W6 reste
   * en place pour ce qui demande de LIRE ; il ne recevra plus que ça.
   */
  const contenu = normaliserTypographie(input.content, input.locale);

  const chapter = await prisma.chapter.upsert({
    where: {
      bookId_language_position: {
        bookId: input.bookId,
        language: input.locale,
        position: input.position,
      },
    },
    update: {
      title: input.title,
      kind: input.kind,
      ...(input.brief === undefined ? {} : { brief: input.brief as never }),
    },
    create: {
      bookId: input.bookId,
      language: input.locale,
      position: input.position,
      kind: input.kind,
      title: input.title,
      ...(input.brief === undefined ? {} : { brief: input.brief as never }),
    },
    select: {
      id: true,
      versions: { select: { number: true }, orderBy: { number: "desc" }, take: 1 },
    },
  });

  // Le numéro de version est calculé depuis l'existant : docs/06 §5 exige qu'une édition
  // manuelle pendant une pause crée une NOUVELLE version. Écraser la version 1 effacerait
  // le travail de l'utilisateur, et le diff de l'UI n'aurait plus rien à montrer.
  const numero = (chapter.versions[0]?.number ?? 0) + 1;
  const version = await prisma.chapterVersion.create({
    data: {
      chapterId: chapter.id,
      number: numero,
      content: contenu,
      wordCount: pivotWordCount(contenu),
      producedBy: input.producedBy,
      summary: input.summary ?? null,
    },
    select: { id: true },
  });
  await prisma.chapter.update({
    where: { id: chapter.id },
    data: { currentVersionId: version.id },
  });

  return { chapterId: chapter.id, versionId: version.id };
}
