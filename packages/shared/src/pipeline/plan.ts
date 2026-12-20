/**
 * Le PLAN DE RUN — docs/06 §1 : « Un `PipelineRun` est un DAG d'étapes déclaré par un plan
 * de run GÉNÉRÉ AU LANCEMENT à partir du moule + des options du livre. »
 *
 * Ce module est la traduction exécutable du DAG type de docs/06 §2. Il est PUR : il ne lit
 * ni base, ni disque, ni horloge — on lui donne un moule et des options, il rend une liste
 * d'étapes et de dépendances. C'est ce qui le rend testable ligne à ligne, et c'est
 * indispensable : une erreur d'arête ici ne casse rien visiblement, elle fait simplement
 * écrire un chapitre avant que ses briefs n'existent.
 *
 * Trois exigences contractuelles gouvernent le tout :
 *
 * - **L'ordre de docs/06 §2 (paragraphe « Ordre contractuel à retenir »)** : TOUTES les
 *   pièces du livre (préambule, intro, conclusion, essentiel, lexique, résumé, bio,
 *   citations) existent AVANT les passes globales W4-W6, qui précèdent le double jury, qui
 *   précède la fabrication. « Rien de ce qui figure dans le livre n'échappe au jugement
 *   final, et la fabrication n'attend jamais un élément non produit. » C'est l'un des 18
 *   constats de l'audit adversarial de docs/19 — l'ordre naïf était FAUX.
 * - **La cascade de docs/06 §3** : le nombre de chapitres, les mots par chapitre et le
 *   nombre de visuels se DÉDUISENT de `targetWords` et du moule. Rien n'est fixe.
 * - **Le critère d'acceptation de docs/10 §4** : « Ajouter un moule = ajouter un fichier de
 *   config + ses gabarits + seeds, AUCUN code nouveau. » Ce fichier ne contient donc AUCUN
 *   `if (mold.key === …)`. Tout ce qu'un moule change passe par `MoldConfig`.
 */

import { BookForgeError } from "../errors";
import type { MoldConfig } from "../schemas/mold";
import type { LaunchOptions } from "../schemas/launch";
import { TARGET_WORDS_DEFAULT } from "../schemas/launch";
import type { RunPlan, RunPlanStep } from "../schemas/pipeline";
import { runPlanSchema } from "../schemas/pipeline";
import { validatePlan } from "./dag";

/* ============================================================ formes du plan */

/**
 * Les formes du plan vivent dans `schemas/pipeline.ts`, pas ici.
 *
 * Ce n'est pas un rangement : `PipelineRun.plan` est une colonne `Json`, et docs/04 pose que
 * « tous les `Json` sont doublés d'un schéma zod ». Déclarer ici une interface TypeScript
 * jumelle du schéma aurait produit deux définitions de la même chose, dont une seule aurait
 * été vérifiée à l'exécution — et c'est toujours l'autre qui dérive.
 */
export type { RunPlan, RunPlanStep } from "../schemas/pipeline";

/** File BullMQ qui exécutera l'étape (docs/06 §4). */
export type StepQueue = RunPlanStep["queue"];

/**
 * Ce qu'un appelant fournit pour construire une étape : le schéma applique ensuite ses
 * défauts (`cost`, `mechanical`, `humanGate`, `dependsOn`).
 */
type StepDraft = Partial<RunPlanStep> & { key: string; queue: StepQueue };

export interface BuildRunPlanInput {
  options: LaunchOptions;
  mold: MoldConfig;
}

/* ================================================== cascade de la longueur */

/**
 * Poids des pièces fixes (préambule, intro, conclusion, essentiel) déclaré par le moule.
 *
 * Les `targetWords` d'une pièce sont exprimés pour le livre de référence (25 000 mots) : ce
 * sont les valeurs des seeds de moules. docs/06 §3 exige que « tout s'adapte en cascade :
 * sommaire, briefs, nombre de visuels, profondeur du lexique, LONGUEUR DE L'ESSENTIEL ».
 * Les garder constants ferait qu'un livre de 5 000 mots consacrerait 3 400 mots — les deux
 * tiers — à ses annexes, et qu'il ne resterait pas de quoi faire un seul chapitre au format
 * du moule. C'est précisément le cas que docs/06 §3 documente comme devant donner « 2-3
 * chapitres compacts », et non zéro.
 */
/**
 * Une pièce est-elle prévue par ce moule ?
 *
 * `removed` et « pas déclarée du tout » se traitent pareil, et c'est délibéré : le moule
 * fiction ne mentionne simplement pas l'essentiel ni le lexique là où d'autres pourraient
 * les retirer explicitement. Exiger `removed` aurait fait de l'omission un oubli silencieux
 * au lieu d'une absence.
 */
function piecePlanifiee(mold: MoldConfig, kind: string): boolean {
  const item = mold.structure.items.find((piece) => piece.kind === kind);
  return item !== undefined && item.presence !== "removed";
}

function fixedWords(mold: MoldConfig, targetWords: number): number {
  const facteur = targetWords / TARGET_WORDS_DEFAULT;
  let total = 0;
  for (const item of mold.structure.items) {
    if (item.kind === "chapitre" || item.presence === "removed") continue;
    total += Math.round((item.targetWords ?? 0) * facteur);
  }
  return total;
}

/**
 * Nombre de chapitres déduit de `targetWords` et du moule (docs/06 §3).
 *
 * La cible est le milieu de la fourchette du moule ; les bornes servent ensuite de garde-fou.
 * Quand aucun entier ne satisfait les deux bornes à la fois — cas des livres très courts —
 * c'est la borne HAUTE qui l'emporte : dépasser `max` mots par chapitre produit un pavé que
 * le Juge Structure refuserait, alors que passer sous `min` produit des « chapitres
 * compacts », ce que docs/06 §3 nomme et accepte explicitement.
 */
/**
 * Plancher absolu d'un chapitre, en mots.
 *
 * C'est la borne que `wordsPerChapterSchema` impose déjà à la fourchette d'un moule
 * (`min: z.number().int().min(200)`) : en dessous, ce n'est plus un chapitre. La reprendre
 * ici évite deux absurdités que rien n'attrapait — un moule dont les pièces fixes mangent
 * tout le budget, et un `forcedChapters` de 60 sur un livre de 5 000 mots, qui donnait des
 * « chapitres » de 72 mots. Le run partait, payait soixante appels, et rendait un livre
 * inutilisable.
 */
export const MIN_CHAPTER_WORDS = 200;

export function chapterCount(mold: MoldConfig, targetWords: number, forced?: number): number {
  if (forced !== undefined) {
    exigerChapitresViables(mold, targetWords, forced);
    return forced;
  }

  const budget = Math.max(0, targetWords - fixedWords(mold, targetWords));
  if (budget < MIN_CHAPTER_WORDS) {
    // Les pièces fixes déclarées par le moule consomment tout : il ne reste pas de quoi écrire
    // un seul chapitre. Rendre `1` produisait un chapitre de zéro mot et un livre qui n'en
    // était pas un.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le moule « ${mold.key} » réserve ${targetWords - budget} mots à ses pièces fixes sur ` +
        `${targetWords} demandés : il ne reste pas de quoi écrire un chapitre.`,
      { mold: mold.key, targetWords, budget },
    );
  }
  const { min, max } = mold.wordsPerChapter;
  const milieu = (min + max) / 2;

  const vise = Math.max(1, Math.round(budget / milieu));
  const planchers = Math.max(1, Math.ceil(budget / max)); // ne pas dépasser `max`
  const plafonds = Math.max(1, Math.floor(budget / min)); // ne pas passer sous `min`

  if (planchers > plafonds) return planchers;
  return Math.min(Math.max(vise, planchers), plafonds);
}

/**
 * L'INVERSE de `chapterCount` : quelle longueur viser pour obtenir N chapitres.
 *
 * Elle existe pour que l'outil puisse répondre à la vraie question de l'auteur. Personne ne
 * pense « je veux 28 000 mots » ; on pense « je veux douze méthodes ». Sans cette fonction,
 * l'écran ne savait que refuser — il pouvait dire « votre longueur donne 3 chapitres », sans
 * jamais dire laquelle en donnerait douze, et c'est la moitié utile de la phrase.
 *
 * La longueur idéale se calcule d'un trait (les pièces liminaires sont proportionnelles à
 * la longueur, donc `mots = chapitres × milieu ÷ (1 − part des liminaires)`), mais elle est
 * ensuite VÉRIFIÉE contre `chapterCount` et ajustée : les arrondis de `fixedWords` peuvent
 * faire tomber le calcul direct sur le voisin. Proposer une longueur qui ne donne pas le
 * compte annoncé serait exactement le défaut que ce module vient fermer.
 */
export function longueurPourChapitres(mold: MoldConfig, chapitres: number): number {
  if (!Number.isInteger(chapitres) || chapitres < 1) {
    throw new BookForgeError("CONFIG_INVALID", `Nombre de chapitres invalide : ${chapitres}.`, {
      chapitres,
    });
  }
  const { min, max } = mold.wordsPerChapter;
  const milieu = (min + max) / 2;
  const partLiminaires = fixedWords(mold, TARGET_WORDS_DEFAULT) / TARGET_WORDS_DEFAULT;

  const ideal = (chapitres * milieu) / Math.max(0.05, 1 - partLiminaires);
  const arrondi = Math.max(500, Math.round(ideal / 500) * 500);

  // Vérification, puis marche d'escalier : on ne rend que ce qui donne VRAIMENT le compte.
  if (chapterCount(mold, arrondi) === chapitres) return arrondi;
  for (let ecart = 500; ecart <= 10_000; ecart += 500) {
    for (const candidat of [arrondi + ecart, arrondi - ecart]) {
      if (candidat < 500) continue;
      if (chapterCount(mold, candidat) === chapitres) return candidat;
    }
  }
  return arrondi;
}

/**
 * Refuse un nombre de chapitres forcé qui viderait les chapitres de leur substance.
 *
 * docs/10 §1 laisse forcer le nombre de chapitres en mode avancé, et docs/06 §3 précise que
 * « l'architecte s'y plie ET ADAPTE LA DENSITÉ ». Adapter la densité a une limite : soixante
 * chapitres dans un livre de 5 000 mots donnent 72 mots par chapitre. Le refus est ici, au
 * lancement, plutôt qu'au Juge Structure — soixante appels plus tard.
 */
function exigerChapitresViables(mold: MoldConfig, targetWords: number, forced: number): void {
  if (!Number.isInteger(forced) || forced < 1) {
    // `chapterCount` est EXPORTÉE et appelée avec la valeur d'une colonne (`Book.forcedChapters`),
    // qui a pu être écrite avant que le schéma ne borne le champ. Rendre `0` tel quel faisait
    // exploser `wordsPerChapter` plus loin, sur une cause qu'il ne connaissait plus.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Nombre de chapitres forcé invalide : ${forced}. Un livre a au moins un chapitre entier.`,
      { forced },
    );
  }

  const budget = Math.max(0, targetWords - fixedWords(mold, targetWords));
  const parChapitre = Math.floor(budget / forced);
  if (parChapitre >= MIN_CHAPTER_WORDS) return;
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    `${forced} chapitres pour ${targetWords} mots donneraient ${parChapitre} mots par chapitre ` +
      `(plancher : ${MIN_CHAPTER_WORDS}). Réduisez le nombre de chapitres ou augmentez la longueur.`,
    { mold: mold.key, targetWords, forced, parChapitre },
  );
}

/** Mots visés par chapitre, une fois les pièces fixes retirées et le compte arrêté. */
/**
 * Les mots RÉELLEMENT disponibles pour le corps des chapitres.
 *
 * `targetWords` est la longueur du LIVRE ; les pièces liminaires (préambule, introduction,
 * conclusion, essentiel) en prennent leur part, mise à l'échelle de la longueur visée. Le
 * reste est aux chapitres.
 *
 * Cette fonction existe parce que la distinction n'était nulle part accessible aux prompts.
 * A1 lisait « Longueur totale visée : {{targetWords}} mots POUR LE CORPS DES CHAPITRES » et
 * recevait le total du livre : il planifiait 8 000 mots de chapitres auxquels s'ajoutaient
 * ensuite 1 088 mots de liminaires. Le juge des prompts a refusé le livre au motif que « le
 * budget ne boucle pas » — il avait raison, et le défaut était dans ce qu'on lui donnait à
 * lire, pas dans son jugement. Troisième défaut de la même famille sur ce premier livre
 * réel : *le plan calcule un nombre, le prompt le recalcule autrement.*
 */
export function chapterBodyWords(mold: MoldConfig, targetWords: number): number {
  return Math.max(0, targetWords - fixedWords(mold, targetWords));
}

/**
 * Le budget d'UNE pièce liminaire, mis à l'échelle de la longueur du livre.
 *
 * Les moules donnent des longueurs pensées pour le livre de référence (25 000 mots) :
 * préambule 500, introduction 900, conclusion 800, essentiel 1 200. `fixedWords` les met à
 * l'échelle depuis toujours — mais les GABARITS portaient ces longueurs écrites en dur dans
 * leur prose (« le préambule fait entre 300 et 600 mots »), donc calibrées pour un livre de
 * 25 000 quelle que soit la commande. Sur un livre de 8 000, le plan alloue 160 mots au
 * préambule pendant que le gabarit en réclame 300 à 600 : le budget ne peut pas boucler, et
 * le juge des prompts refuse le livre — à raison.
 *
 * `undefined` si le moule ne planifie pas cette pièce : c'est une information, pas un zéro.
 */
export function pieceWordBudget(
  mold: MoldConfig,
  targetWords: number,
  kind: string,
): number | undefined {
  const item = mold.structure.items.find(
    (candidat) => candidat.kind === kind && candidat.presence !== "removed",
  );
  if (item?.targetWords === undefined) return undefined;
  return Math.round(item.targetWords * (targetWords / TARGET_WORDS_DEFAULT));
}

export function wordsPerChapter(mold: MoldConfig, targetWords: number, chapters: number): number {
  if (chapters <= 0) {
    throw new BookForgeError("ILLEGAL_TRANSITION", "Un livre a au moins un chapitre.", {
      chapters,
    });
  }
  const budget = Math.max(0, targetWords - fixedWords(mold, targetWords));
  return Math.round(budget / chapters);
}

/**
 * Nombre de visuels planifiés — « ratio ~1/1 200 mots, borné par moule » (docs/06 §3,
 * docs/10 §4). A5 se voit imposer ce nombre ; il ne l'invente pas.
 */
export function visualCount(mold: MoldConfig, targetWords: number): number {
  return Math.min(mold.maxVisuals, Math.round(targetWords / mold.visualsPerWords));
}

/* ============================================================ construction */

/** Fabrique d'étape, pour ne pas répéter la file et le coût à chaque ligne. */
function llm(
  key: string,
  promptKey: string,
  dependsOn: readonly string[],
  extra: Partial<RunPlanStep> = {},
): StepDraft {
  return { key, promptKey, queue: "llm", cost: 1, dependsOn: [...dependsOn], ...extra };
}

function mecanique(
  key: string,
  dependsOn: readonly string[],
  extra: Partial<RunPlanStep> = {},
): StepDraft {
  // Coût 0,2 : une étape mécanique ne consomme pas de quota et dure quelques secondes.
  // Lui donner le même poids qu'un chapitre rendrait la barre de progression malhonnête
  // (docs/06 §6 : « pas de 99 % qui dure une heure »).
  return {
    key,
    queue: "commands",
    cost: 0.2,
    mechanical: true,
    dependsOn: [...dependsOn],
    ...extra,
  };
}

/**
 * Construit le plan complet d'un run `full` (docs/06 §2).
 *
 * Le plan est validé avant d'être rendu : `validatePlan` refuse les clés en double, les
 * dépendances fantômes et les cycles. Un plan invalide ne doit JAMAIS atteindre la base —
 * il y ferait un run qui n'avance pas, sans erreur nulle part.
 */
export function buildRunPlan(input: BuildRunPlanInput): RunPlan {
  const { options, mold } = input;
  const chapitres = chapterCount(mold, options.targetWords, options.forcedChapters);
  const motsParChapitre = wordsPerChapter(mold, options.targetWords, chapitres);
  const visuels = visualCount(mold, options.targetWords);

  const brouillon: StepDraft[] = [];
  const push = (...ajouts: StepDraft[]): void => {
    brouillon.push(...ajouts);
  };

  /* ---------------------------------------------------- stratégie (docs/06 §2) */

  push(llm("S1", "S1-carte-identite-livre", [], { cost: 1.5 }));
  push(llm("S2", "S2-compilateur-de-prompts", ["S1"], { cost: 2 }));

  // VÉRIF-PROMPTS : « étape BLOQUANTE du DAG, juste après la compilation S2 » (docs/07 §4).
  // Niveau 1 (linter mécanique) et niveau 2 (juge LLM, UN appel pour l'ensemble) sont deux
  // étapes distinctes parce qu'elles échouent différemment : le linter bloque net, le juge
  // rend des corrections appliquées par recompilation ciblée (une boucle).
  push(mecanique("VERIF-PROMPTS:linter", ["S2"], { cost: 0.5 }));
  // Le juge des prompts n'a PAS de `promptKey` : il ne fait pas partie des 57. Son prompt est
  // construit par `buildJudgePrompt` à partir des prompts compilés eux-mêmes (docs/07 §4,
  // niveau 2 — « UN appel pour l'ensemble »), et le référentiel de 57 ne doit pas bouger d'un
  // gabarit parce qu'on a ajouté une vérification. Lui coller la clé de S2 « pour qu'il
  // s'exécute » aurait fait REJOUER S2 en croyant juger — un appel payé pour rien, et un
  // niveau 2 qui n'aurait jamais eu lieu.
  push(mecanique("VERIF-PROMPTS:juge", ["VERIF-PROMPTS:linter"], { cost: 1.5, queue: "llm" }));
  // Le gel du PromptSet (docs/07 §4, « Traçabilité ») se fait APRÈS le juge : figer avant
  // archiverait des prompts que la recompilation ciblée allait encore corriger, et le livre
  // ne serait pas re-générable avec « ses prompts d'époque ».
  push(mecanique("PROMPT-SNAPSHOT", ["VERIF-PROMPTS:juge"]));

  const apresPrompts = ["PROMPT-SNAPSHOT"];
  push(llm("S3", "S3-etude-de-marche", apresPrompts));
  push(llm("S4", "S4-positionnement-buzz", apresPrompts));
  // S6 écrit la phrase clé : elle doit connaître l'étude de marché (S3). S4 reste en parallèle.
  push(llm("S6", "S6-mecaniques-bestseller", [...apresPrompts, "S3"]));
  push(llm("S5", "S5-contrat-de-lecture", ["S3", "S4", "S6"]));

  /* ------------------------------------------------------------- recherche */

  const recherche = ["R1", "R2", "R3", "R4", "R5"];
  push(llm("R1", "R1-plan-de-recherche", ["S5"]));
  push(llm("R2", "R2-extracteur-de-faits", ["R1"], { cost: 2 }));
  push(llm("R3", "R3-verificateur-croise", ["R2"]));
  push(llm("R4", "R4-chasseur-histoires", ["R1"]));
  push(llm("R5", "R5-banque-analogies", ["R1"]));

  // R6 n'existe que si la marque est demandée (docs/06 §2 : « [∥ R6 corpus marque if brand] »).
  // « aucune » est un engagement de non-présence vérifié mécaniquement (docs/10 §1) :
  // planifier R6 dans ce cas produirait un corpus de marque pour un livre qui a promis de
  // n'en porter aucune trace.
  if (options.brand !== "aucune") {
    push(llm("R6", "R6-corpus-marque", ["R1"]));
    recherche.push("R6");
  }

  /* ---------------------------------------------------------- architecture */

  // « A1×3 architectures candidates (UN gabarit A1 paramétré par {{philosophie}}, exécuté
  // 3 fois — le comptage des 57 gabarits n'est pas affecté) » (docs/06 §2).
  const a1 = [1, 2, 3].map((n) => `A1:candidat:${n}`);
  for (const key of a1) {
    push(llm(key, "A1-architecte", recherche, { cost: 1.5 }));
  }
  push(llm("A2", "A2-juge-architectures", a1));
  push(llm("A3", "A3-bible-du-livre", ["A2"], { cost: 2 }));
  push(llm("A4", "A4-briefs-chapitres", ["A3"], { cost: 2 }));
  // A5 dépend de A4, et non de A3 : docs/06 §2 écrit une CHAÎNE — « A2 juge → A3 bible →
  // A4 briefs → A5 plan visuels ». Le plan des visuels répartit les figures chapitre par
  // chapitre ; sans les briefs, il n'a pas de chapitres où les poser.
  push(llm("A5", "A5-plan-des-visuels", ["A4"]));

  /* --------------------------------------------------------------- écriture */

  push(llm("E1", "E1-voix-auteur", ["A4"], { cost: 1.5 }));

  // CHECKPOINT-1, optionnel et désactivé par défaut (docs/10 §1, docs/19). Quand il est
  // absent, il ne laisse AUCUNE trace dans le plan : une étape « sautée » d'office
  // apparaîtrait dans la timeline comme une attente qui n'a jamais eu lieu.
  let avantChapitres = ["E1", "A5"];
  if (options.checkpointToc) {
    push(mecanique("CHECKPOINT-1", ["E1", "A5"], { humanGate: true, queue: "commands" }));
    avantChapitres = ["CHECKPOINT-1"];
  }

  /*
   * Chapitres — SÉQUENTIELS (docs/06 §2, en capitales dans le document).
   *
   * Ce n'est pas une limite technique : E4 produit le résumé de continuité qui alimente le
   * chapitre suivant (`{{previousSummaries}}`). Paralléliser les chapitres produirait des
   * chapitres qui s'ignorent — exactement le défaut que le Juge Cohérence est censé
   * attraper, sauf qu'il serait devenu systématique.
   */
  let precedent = avantChapitres;
  const finsDeChapitre: string[] = [];
  for (let i = 1; i <= chapitres; i += 1) {
    const ouverture = `E2:chapitre:${i}`;
    const redaction = `E3:chapitre:${i}`;
    const resume = `E4:chapitre:${i}`;
    const tribunal = `TRIBUNAL:chapitre:${i}`;
    push(llm(ouverture, "E2-ouverture-chapitre", precedent, { chapterIndex: i }));
    push(llm(redaction, "E3-redacteur-chapitre", [ouverture], { chapterIndex: i, cost: 4 }));
    push(llm(resume, "E4-resumeur-continuite", [redaction], { chapterIndex: i }));
    // La boucle qualité (docs/06 §2 : « [juges du chapitre en ∥] → si échec : W1/W2/W3
    // ciblées → re-juges (max 3) »). UNE étape orchestratrice : les boucles sont dynamiques
    // et le plan est figé au lancement — la granularité fine (un stepKey par juge et par
    // boucle, docs/04) vit dans `Verdict` et dans le journal de la passerelle, pas dans des
    // étapes créées à la volée. Coût 12 : une salve compte douze juges.
    push(mecanique(tribunal, [resume], { chapterIndex: i, cost: 12, queue: "llm" }));
    // Le chapitre suivant part du chapitre JUGÉ : écrire la suite d'un texte que le
    // Tribunal va faire réécrire propagerait les défauts avant leur correction.
    precedent = [tribunal];
    finsDeChapitre.push(tribunal);
    // CHECKPOINT-DEBUT (3.5-b, accord « début ») : après le tribunal du chapitre 1, avant
    // que le chapitre 2 ne soit écrit. Absent par défaut : aucune trace dans le plan.
    if (options.checkpointTrial && i === 1) {
      push(mecanique("CHECKPOINT-DEBUT", [tribunal], { humanGate: true, queue: "commands" }));
      precedent = ["CHECKPOINT-DEBUT"];
    }
  }

  /*
   * Gabarits propres au moule (docs/10 §4) — UNE ÉTAPE PAR CHAPITRE ET PAR GABARIT.
   *
   * La version d'avant planifiait `MOULE:<clé>` une seule fois, sans `chapterIndex`. Aucun
   * gabarit de moule ne peut honorer ce contrat : ils rédigent tous « la fiche complète d'UN
   * prompt », « d'UN skill », « UN exercice », « UNE fiche de cas client », et six d'entre eux
   * demandent `{{chapterBrief}}` — que `exigeChapitre` refuse de servir à une étape sans
   * numéro de chapitre. Les huit gabarits de moule sur neuf mouraient donc à l'exécution, sur
   * la même panne que U1 le 2026-08-09. L'indexation reprend le patron déjà employé par
   * `U1:chapitre:<i>` et `T2:<locale>:chapitre:<i>`.
   *
   * Le CHAÎNAGE est l'autre moitié du contrat, et il est déduit de l'ORDRE DE DÉCLARATION du
   * moule — jamais d'un `if` sur sa clé (critère d'acceptation de docs/10 §4) :
   *
   * - dans un chapitre, les gabarits s'exécutent dans l'ordre déclaré, chacun après le
   *   précédent. Le PREMIER produit la fiche mère (P1 la fiche d'artefact, K1 la fiche de
   *   skill, N1 la fiche d'idée, X1 l'énoncé) et les suivants la relisent — c'est ce que
   *   `ficheDuMoule` (apps/worker/src/context.ts) sert à `{{artifactCard}}`, `{{skillCard}}`,
   *   `{{ideaCard}}` et `{{exerciseStatement}}` ;
   * - d'un chapitre à l'autre, la fiche mère attend celle du chapitre précédent : c'est ce qui
   *   donne un sens à `{{previousExercises}}` (« les exercices déjà posés »). Les gabarits de
   *   queue restent parallèles entre chapitres.
   *
   * La fiche part du chapitre JUGÉ (`TRIBUNAL:chapitre:<i>`) et non de la fin du manuscrit :
   * une fiche bâtie sur un texte que le Tribunal va faire réécrire décrirait un chapitre qui
   * n'existera plus.
   */
  /** Dernière étape de moule de chaque chapitre : elle porte transitivement toute sa chaîne. */
  const queuesDeMoule: string[] = [];
  let ficheMerePrecedente: string | undefined;
  for (let i = 1; i <= chapitres; i += 1) {
    const tribunalDuChapitre = `TRIBUNAL:chapitre:${i}`;
    // PR 47, point 6 : avec l'accord du début, rien du chapitre 1 ne part avant que l'auteur
    // ait dit oui à son début. Sans l'option, aucune arête de plus.
    const attendLeDebut = options.checkpointTrial && i === 1 ? ["CHECKPOINT-DEBUT"] : [];
    let amont =
      ficheMerePrecedente === undefined
        ? [tribunalDuChapitre, ...attendLeDebut]
        : [tribunalDuChapitre, ficheMerePrecedente, ...attendLeDebut];
    for (const [rang, template] of mold.templates.entries()) {
      const key = `MOULE:${template.key}:chapitre:${i}`;
      push(llm(key, template.key, amont, { chapterIndex: i, cost: 1.5 }));
      if (rang === 0) ficheMerePrecedente = key;
      amont = [key];
      if (rang === mold.templates.length - 1) queuesDeMoule.push(key);
    }
  }

  /* ------------------------------------------------- passes globales du texte */

  // Les QUEUES de chaîne suffisent : chacune porte transitivement les gabarits de son
  // chapitre. Relister les N×M étapes ferait un plan illisible sans ajouter une arête.
  const apresChapitres = [...precedent, ...queuesDeMoule];
  push(llm("E7", "E7-titres-internes", apresChapitres));
  // « clarte-1 » (4a.4-B, D-187) : la tension et les phrases-choc sont écrites DANS le chapitre,
  // par la fiche ; E8 et E10 ne sont plus planifiées. Sans l'option, le plan est celui d'avant.
  const sansPassesGlobales = options.chaine === "clarte-1";
  if (!sansPassesGlobales) {
    push(llm("E8", "E8-tension-narrative", apresChapitres, { cost: 2 }));
    push(llm("E10", "E10-phrases-choc", apresChapitres, { cost: 2 }));
  }

  /*
   * Les pièces du livre — SEULEMENT celles que le moule déclare.
   *
   * docs/09 §4 : le moule fiction n'a ni « À retenir », ni lexique, ni essentiel ; docs/10 §4
   * pose que la structure d'un moule « surcharge le gabarit de docs/09 ». Planifier E9 et
   * LEXIQUE pour un roman produisait deux étapes payées dont la sortie n'avait aucune place
   * dans le livre — et un « Lexique » vide, puisque `glossaryMinTerms: 0` rendait le seuil
   * toujours franchi. C'était le contre-exemple du critère d'acceptation de docs/10 §4 :
   * ajouter un moule ne doit demander AUCUN code, or le seul moule qui retire des pièces
   * était ignoré.
   *
   * La chaîne reste séquentielle — docs/09 §1 veut l'introduction écrite en dernier — mais
   * elle se referme sur ce qui existe réellement.
   */
  let dernierePiece = sansPassesGlobales ? ["E7"] : ["E7", "E8", "E10"];
  const chainer = (key: string, promptKey: string, extra: Partial<RunPlanStep> = {}): void => {
    push(llm(key, promptKey, dernierePiece, extra));
    dernierePiece = [key];
  };

  if (piecePlanifiee(mold, "introduction")) chainer("E5", "E5-intro-magistrale", { cost: 1.5 });
  if (piecePlanifiee(mold, "conclusion")) chainer("E6", "E6-conclusion-envol", { cost: 1.5 });
  if (piecePlanifiee(mold, "preambule")) chainer("E0", "E0-preambule");
  if (piecePlanifiee(mold, "essentiel")) chainer("E9", "E9-essentiel-du-livre", { cost: 1.5 });

  // Le lexique est GÉNÉRÉ depuis les `GlossaryEntry` approuvées (docs/06 §2) — donc
  // mécanique, aucun appel LLM. Il reste planifié quand le moule le déclare OPTIONNEL : c'est
  // alors le nombre de termes approuvés (`glossaryMinTerms`) qui décide à l'exécution s'il
  // produit une pièce ou rien, et cette décision-là dépend du contenu. Un moule qui ne le
  // déclare pas du tout, en revanche, n'en veut pas.
  if (piecePlanifiee(mold, "lexique")) {
    push(mecanique("LEXIQUE", dernierePiece));
    dernierePiece = ["LEXIQUE"];
  }

  // « LEXIQUE → juges sur les nouvelles pièces » (docs/06 §2) : le préambule, l'intro, la
  // conclusion et l'essentiel viennent d'être écrits et N'ONT JAMAIS été jugés — les boucles
  // de chapitre ne les couvrent pas. Sans cette étape, ces pièces n'étaient relues que par
  // le double jury, noyées dans le manuscrit : le trou M3 de la relecture du lot 3.
  push(mecanique("TRIBUNAL:pieces", dernierePiece, { cost: 12, queue: "llm" }));
  dernierePiece = ["TRIBUNAL:pieces"];

  /* ------------------------------------------------------------------- buzz */

  // « le résumé/4e de couv Z3, la bio Z7 et les citations Z5 ENTRENT dans le livre »
  // (docs/06 §2) : le buzz précède donc les passes globales W4-W6 et le jugement final.
  const buzzBase = dernierePiece;
  push(llm("Z1", "Z1-optimiseur-titre", buzzBase));
  push(llm("Z2", "Z2-hook-premiere-page", buzzBase));
  push(llm("Z4", "Z4-mots-cles-categories", ["Z1"]));
  push(
    llm("Z5", "Z5-citations-partageables", sansPassesGlobales ? buzzBase : [...buzzBase, "E10"]),
  );
  push(llm("Z7", "Z7-page-auteur", buzzBase));
  push(llm("Z3", "Z3-description-amazon", ["Z1", "Z4", "Z5"]));
  push(llm("Z6", "Z6-plan-de-lancement", ["Z3"]));
  push(llm("Z8", "Z8-juge-buzz", ["Z3", "Z6", "Z2", "Z7"]));

  /* ------------------------------- passes globales sur le manuscrit COMPLET */

  // docs/06 §2 : « W4 harmonisation → W5 vérif faits → W6 typographie (sur le manuscrit
  // COMPLET assemblé) ». L'assemblage est explicite : sans lui, W4 recevrait des morceaux
  // et « harmoniserait » ce qu'il aurait sous la main.
  // « clarte-1 » (6.2-B2, D-197) : les schémas sont dessinés et jugés AVANT l'assemblage, qui
  // attend donc I5. Un schéma retiré change le texte d'un chapitre : mieux vaut que ce soit
  // avant W4-W6 qu'après. Un plan sans l'option garde exactement ses dépendances d'avant.
  const schemasAvantAssemblage = options.chaine === "clarte-1";
  push(
    mecanique("ASSEMBLAGE", ["Z8", ...dernierePiece, ...(schemasAvantAssemblage ? ["I5"] : [])], {
      cost: 0.5,
    }),
  );
  push(llm("W4", "W4-harmonisateur", ["ASSEMBLAGE"], { cost: 2 }));
  push(llm("W5", "W5-verificateur-final-faits", ["W4"], { cost: 2 }));
  push(llm("W6", "W6-polisseur-typographique", ["W5"]));

  // Le manuscrit FR est complet ici — c'est la frontière du gate du lot 3 (docs/17 :
  // « Livre d'Or jusqu'au manuscrit complet en mock »).
  const manuscriptCompleteKey = "MANUSCRIT-COMPLET";
  push(mecanique(manuscriptCompleteKey, ["W6"], { cost: 0.5 }));

  /* -------------------------------------------------- jugement final et contrôles */

  // Re-jugement sur diff (N.5), double jury + J17 : lot 4. Les étapes sont déclarées ici
  // parce que la fabrication en DÉPEND contractuellement (« rien de ce qui figure dans le
  // livre n'échappe au jugement final ») et qu'un plan qui les omettrait laisserait croire
  // que la fabrication peut partir sans elles.
  push(mecanique("REJUGEMENT-DIFF", [manuscriptCompleteKey], { cost: 1 }));
  push(mecanique("DOUBLE-JURY", ["REJUGEMENT-DIFF"], { cost: 2, queue: "llm" }));

  let avantVisuels = ["DOUBLE-JURY"];
  // « [contrôle marque si toggle ≠ livre de marque] » (docs/06 §2) : quand la marque est le
  // sujet du livre, il n'y a rien à contrôler ; dans les deux autres cas, le scan du
  // manuscrit est ce qui rend l'engagement de docs/10 §1 vérifiable et non déclaratif.
  if (options.brand !== "livre-de-marque") {
    push(mecanique("CONTROLE-MARQUE", ["DOUBLE-JURY"]));
    avantVisuels = ["CONTROLE-MARQUE"];
  }

  /* -------------------------------------------------------- visuels et couverture */

  // La porte des visuels : le double jury (ou le contrôle de marque) AVANT, la dernière pièce
  // en `clarte-1` (les schémas partent plus tôt). `avantVisuels` reste celle de la couverture.
  const porteVisuels = schemasAvantAssemblage ? dernierePiece : avantVisuels;
  push(llm("I1", "I1-directeur-artistique", ["A5"]));
  /**
   * UN CRÉNEAU PAR VISUEL ET PAR TYPE — la levée de DT-20.
   *
   * Le plan est figé au LANCEMENT, A5 ne dira que plus tard combien de schémas, de
   * graphiques et d'illustrations composent les `visuels` figures du livre. Le plan ne peut
   * donc pas répartir : il RÉSERVE `visuels` créneaux de chaque type, et A5 remplit ceux
   * qu'il remplit. Un créneau sans objet se termine sans appel, sans gabarit compilé et
   * sans échec (D-028, `execute.ts`) — il ne coûte rien.
   *
   * Ce que cela corrige : le plan ne réservait qu'UN `I3` et UN `I4`, si bien qu'un livre
   * dont A5 planifiait trois graphiques n'en rendait qu'un — les deux autres restaient des
   * `{{fig:…}}` sans image, alors que la règle du moule (un visuel par 1 200 mots, plafonné
   * à `maxVisuals`) les avait bel et bien budgétés. Seuls les schémas montaient en nombre,
   * pour la seule raison qu'ils étaient les seuls indexés.
   *
   * Le prix est réel et il est du QUOTA : chaque graphique supplémentaire est un appel I3
   * payé. C'est le prix demandé — un livre qui promet sept visuels et n'en rend que trois
   * ment sur son contenu.
   */
  const rendus: string[] = [];
  const illustrations: string[] = [];
  for (let n = 1; n <= visuels; n += 1) {
    const schema = `I2:visuel:${n}`;
    push(llm(schema, "I2-concepteur-schema", ["I1", ...porteVisuels], { cost: 0.8 }));
    const renduSchema = `RENDU:visuel:${n}`;
    push({ key: renduSchema, queue: "render", cost: 0.5, mechanical: true, dependsOn: [schema] });
    rendus.push(renduSchema);

    const graphique = `I3:graphique:${n}`;
    push(llm(graphique, "I3-concepteur-graphique", ["I1", ...porteVisuels]));
    // Le graphique se REND comme les schémas : sans cette étape, la spec Chart.js d'I3
    // restait un JSON en base et le « graphique » du livre n'existait jamais en pixels.
    const renduGraphique = `RENDU:graphique:${n}`;
    push({
      key: renduGraphique,
      queue: "render",
      cost: 0.5,
      mechanical: true,
      dependsOn: [graphique],
    });
    rendus.push(renduGraphique);

    const illustration = `I4:illustration:${n}`;
    push(llm(illustration, "I4-prompteur-illustration", ["I1", ...porteVisuels]));
    illustrations.push(illustration);
  }
  // I5 n'est PAS un appel unique : c'est le contrôle J11 de docs/11 §1.4 — chaque image
  // est notée, régénérée jusqu'à 3 fois avec correctifs, sinon repliée sur le gabarit.
  // L'orchestrateur (worker) mène cette boucle comme le Tribunal mène les siennes ; l'étape
  // est donc mécanique sur la file `llm` — ses appels passent par la passerelle.
  //
  // Sans aucun visuel, I5 n'a plus une seule image à regarder : il retombe sur la porte qui
  // précédait les visuels, exactement là où le plan d'avant le laissait par la chaîne
  // `I3 → avantVisuels`. Le laisser sans dépendance le ferait partir en tête de run.
  const avantJ11 = [...rendus, ...illustrations];
  push(
    mecanique("I5", avantJ11.length > 0 ? avantJ11 : ["I1", ...porteVisuels], {
      cost: 3,
      queue: "llm",
    }),
  );
  // Rejuge les seuls schémas dont le passage a changé depuis I5 (assemblage, W4-W6, double
  // jury). Mécanique, file des appels (ses juges sont payés).
  if (schemasAvantAssemblage) {
    push(
      mecanique("CONTROLE-SCHEMAS", ["I5", ...new Set(["DOUBLE-JURY", ...avantVisuels])], {
        cost: 1.5,
        queue: "llm",
      }),
    );
  }
  push(llm("I6", "I6-prompteur-couverture", ["I1", "Z1", ...avantVisuels]));
  push({ key: "COUVERTURE", queue: "render", cost: 1, mechanical: true, dependsOn: ["I6"] });
  // docs/11 §4.5 : « le full-wrap déplié passe le contrôle multimodal J11 comme les
  // visuels internes » — avec le critère des 15 secondes. Après le rendu, avant la
  // fabrication : une couverture jamais regardée ne part pas en fabrication.
  push(mecanique("J11-COUVERTURE", ["COUVERTURE"], { cost: 1, queue: "llm" }));

  // Banc d'essai des artefacts : seulement si le moule en produit (docs/10 §4/§5). Le moule
  // le DÉCLARE — aucun `if` sur sa clé.
  const bancEssai: string[] = [];
  if (mold.artifactBench) {
    push(mecanique("BANC-ESSAI", [manuscriptCompleteKey], { cost: 2, queue: "llm" }));
    bancEssai.push("BANC-ESSAI");
  }

  /* ------------------------------------------------------------- fabrication FR */

  push(mecanique("PLAGIAT", [manuscriptCompleteKey]));

  /**
   * `COUVERTURE` EN PLUS de son juge, et ce n'est pas une redondance (D-100).
   *
   * La fabrication n'attendait que `J11-COUVERTURE`. Dans un run COMPLET, l'ordre tenait :
   * le juge dépend de la couverture. Mais un run PARTIEL coupe les étapes de la file `llm`
   * — le juge disparaît, l'arête vers `COUVERTURE` avec lui, et la fabrication démarrait
   * EN MÊME TEMPS que la composition. Selon lequel finissait le premier, l'EPUB partait
   * avec la couverture d'avant, ou SANS couverture du tout — mesuré sur le livre pilote,
   * un EPUB français fabriqué sans une seule image de couverture, qu'epubcheck accepte
   * sans broncher. L'arête directe survit à la coupe, elle.
   */
  // `CONTROLE-SCHEMAS` (clarte-1) : la fabrication n'attend pas seulement I5, mais le contrôle
  // qui rejuge les schémas dont le passage a changé depuis (6.2-B2).
  const avantFabrication = [
    "PLAGIAT",
    "I5",
    "COUVERTURE",
    "J11-COUVERTURE",
    ...avantVisuels,
    ...bancEssai,
    ...(schemasAvantAssemblage ? ["CONTROLE-SCHEMAS"] : []),
  ];
  const fabricationsFr: string[] = [];
  for (const format of options.formats) {
    const key = `FABRICATION:fr:${format}`;
    push({
      key,
      queue: "fabrication",
      cost: 1.5,
      mechanical: true,
      locale: "fr",
      dependsOn: avantFabrication,
    });
    fabricationsFr.push(key);
  }
  push(mecanique("KIT-KDP:fr", [...fabricationsFr, "Z3", "Z4"], { locale: "fr" }));
  // Paquet web (docs/13 §3 bis) : la page publiée sur axion-ia.com. Elle part du même
  // matériel que le kit KDP, et jamais avant lui.
  push(mecanique("PAQUET-WEB:fr", ["KIT-KDP:fr"], { locale: "fr" }));

  /* ------------------------------------------------------------------- audio */

  // « U1 adaptation orale + U5 lexique de prononciation (texte audio-ready ARCHIVÉ —
  // synthèse en V1.1) » : ces deux étapes sont planifiées même sans format `audio`, car
  // docs/06 §2 les place dans le DAG type. Le format `audio` ajoute, lui, le découpage et
  // le jugement d'écoute.
  //
  // U1 est PAR PIÈCE, comme T2 — c'est le contrat du gabarit (« Pièce à adapter :
  // {{pieceTitle}} »), et docs/06 §2 ne fixe aucune cardinalité, pas plus que pour
  // « traduction EN » qui s'éclate en T2:… par pièce. La version « U1 une fois pour tout
  // le livre » ne pouvait pas COMPILER : le gabarit demandait pieceTitle, sourceText et
  // figDescriptions, et aucune source de contexte ne peut désigner « la » pièce d'une
  // étape qui les couvre toutes. Personne ne l'avait vu parce que le Livre d'Or lance un
  // plan TRONQUÉ (`until`) qui s'arrête avant U1 — le premier livre complet du produit
  // réel, le 2026-08-09, est mort ici.
  //
  // U2 et U4 sont indexées DE LA MÊME FAÇON, et pour la même raison : leurs gabarits
  // contractent eux aussi pour UNE pièce (« Pièce concernée : {{pieceTitle}} », « Pièce
  // jugée »), et leur `{{oralText}}` est « le texte audio-ready DE CETTE PIÈCE » — c'est-à-dire
  // la sortie du U1 correspondant. Une étape unique n'en désigne aucune : les trois étapes
  // audio du format `audio` mouraient sur la panne de U1, jamais réparée après le 2026-08-09.
  // U3 reste GLOBAL : il découpe le livre entier en pistes, son contexte est le sommaire.
  const piecesOrales: string[] = [];
  for (let i = 1; i <= chapitres; i += 1) piecesOrales.push(`chapitre:${i}`);
  for (const kind of ["preambule", "introduction", "conclusion", "essentiel"] as const) {
    if (!piecePlanifiee(mold, kind)) continue;
    piecesOrales.push(`piece:${kind}`);
  }
  const adaptationsOrales = piecesOrales.map((suffixe) => `U1:${suffixe}`);
  for (const key of adaptationsOrales) {
    push(llm(key, "U1-adaptateur-oral", [manuscriptCompleteKey], { cost: 2 }));
  }
  // U5 lit le texte AUDIO-READY (son gabarit : « Texte audio-ready du livre ») : il vient
  // APRÈS les adaptations, pas à côté — un lexique de prononciation bâti sur le texte
  // écrit couvrirait des tournures que l'oreille n'entendra jamais.
  push(llm("U5", "U5-lexique-prononciation", adaptationsOrales));
  if (options.formats.includes("audio")) {
    // U2 attend AUSSI U5 : son gabarit dit que « les termes du lexique ont déjà leur
    // prononciation imposée : tu n'as pas à les marquer une seconde fois ». Sans cette arête,
    // la consigne parlait d'un lexique que l'étape n'avait pas.
    const didascalies = piecesOrales.map((suffixe) => `U2:${suffixe}`);
    for (const suffixe of piecesOrales) {
      push(llm(`U2:${suffixe}`, "U2-didascalies-voix", [`U1:${suffixe}`, "U5"], { cost: 1.5 }));
    }
    push(llm("U3", "U3-decoupeur-audio", didascalies));
    for (const suffixe of piecesOrales) {
      push(llm(`U4:${suffixe}`, "U4-juge-ecoute", [`U2:${suffixe}`, "U3", "U5"]));
    }
  }

  /* --------------------------------------------------------------- traduction */

  const traductions: string[] = [];
  for (const locale of options.locales) {
    if (locale === "fr") continue;
    // « Pipeline (APRÈS validation du FR) » (docs/12 §1) : la traduction attend le double
    // jury et le contrôle de marque, pas seulement le manuscrit assemblé. Traduire un
    // texte que le double jury va refuser dépenserait du quota sur une version morte
    // (relecture lot 7, I5) — et docs/06 §2 place la traduction après la fabrication FR.
    // « clarte-1 » : un schéma peut être retiré ou rejugé jusqu'à CONTROLE-SCHEMAS ; la bible de
    // traduction attend donc aussi lui (PR 61, point 7).
    push(
      llm(
        `T1:${locale}`,
        "T1-bible-traduction",
        [...avantVisuels, ...(schemasAvantAssemblage ? ["CONTROLE-SCHEMAS"] : [])],
        { locale },
      ),
    );
    const chapitresTraduits: string[] = [];
    // Les chapitres se traduisent EN SÉQUENCE, comme ils s'écrivent (docs/06 §2) :
    // docs/12 §1.2 exige « des résumés de continuité EN », et des T2 tous parallèles sur
    // T1 seul laissaient chaque chapitre croire qu'il était le premier — la variable de
    // continuité était structurellement vide (casseur lot 7, B3).
    let precedent = `T1:${locale}`;
    for (let i = 1; i <= chapitres; i += 1) {
      const key = `T2:${locale}:chapitre:${i}`;
      push(
        llm(key, "T2-traducteur-chapitre", [precedent], {
          locale,
          chapterIndex: i,
          cost: 2,
        }),
      );
      chapitresTraduits.push(key);
      precedent = key;
    }
    // Le livre EN COMPLET (gate du lot 7) : les pièces hors chapitres se traduisent
    // aussi — un « Livre d'Or EN complet » sans préambule ni essentiel n'est pas
    // complet. Le MÊME gabarit T2 s'applique (une pièce est une unité de texte au même
    // contrat : réécrire en auteur natif, balises intactes) ; la clé porte le KIND, et
    // l'exécuteur retrouve la pièce source française par lui.
    const piecesATraduire: string[] = [];
    if (piecePlanifiee(mold, "preambule")) piecesATraduire.push("preambule");
    if (piecePlanifiee(mold, "introduction")) piecesATraduire.push("introduction");
    if (piecePlanifiee(mold, "conclusion")) piecesATraduire.push("conclusion");
    if (piecePlanifiee(mold, "essentiel")) piecesATraduire.push("essentiel");
    for (const kind of piecesATraduire) {
      const key = `T2:${locale}:piece:${kind}`;
      push(llm(key, "T2-traducteur-chapitre", [`T1:${locale}`], { locale, cost: 1.5 }));
      chapitresTraduits.push(key);
    }
    push(llm(`T3:${locale}`, "T3-harmonisateur-en", chapitresTraduits, { locale, cost: 1.5 }));
    /**
     * T4 est ORCHESTRÉE, pas simplement appelée (docs/12 §1.4 : « cité ET réécrit »).
     *
     * Elle était déclarée `llm(…)` — un prompt, un appel, un verdict — et le moteur, quand
     * le juge refusait, relançait l'ÉTAPE : c'est-à-dire le juge, sur un manuscrit que
     * personne n'avait corrigé. La boucle qui corrige entre deux lectures vit dans
     * `traduction.ts`, du côté des étapes orchestrées ; la déclarer `llm` la rendait
     * inatteignable. Même forme que `TRIBUNAL:<locale>` juste dessous, et pour la même
     * raison : plusieurs appels, une décision, une seule étape au plan.
     */
    push(mecanique(`T4:${locale}`, [`T3:${locale}`], { locale, cost: 2, queue: "llm" }));
    // Tribunal EN (docs/12, lot 7) : déclaré pour la même raison que le double jury FR.
    push(mecanique(`TRIBUNAL:${locale}`, [`T4:${locale}`], { locale, cost: 2, queue: "llm" }));

    /**
     * LE BUREAU DU BUZZ DE LA LANGUE (D-106, résolution de la dette D-031) : titre,
     * sous-titre, description Amazon, mots-clés et résumé intérieur PENSÉS pour le marché
     * visé (docs/12 §1.5). Sans lui, le kit traduit portait « À COMPLÉTER » à la place de
     * sa description, et l'EPUB anglais s'annonçait sous son titre FRANÇAIS.
     *
     * Après le TRIBUNAL, pas avant : les métadonnées de vente décrivent un manuscrit jugé,
     * et T5 lit la bible de traduction que T1 a figée. La fabrication de la langue en
     * dépend — c'est elle qui écrit le titre dans l'EPUB et la description dans le kit.
     */
    push(llm(`T5:${locale}`, "T5-buzz-en", [`TRIBUNAL:${locale}`], { locale, cost: 1 }));

    /**
     * UNE COUVERTURE PAR LANGUE (D-100).
     *
     * Il n'y avait qu'une étape `COUVERTURE`, sans locale : le livre anglais partait donc
     * avec la couverture FRANÇAISE — titre, accroche et 4e en français sur une édition
     * vendue en anglais. Le défaut était masqué tant que personne ne regardait le fichier :
     * l'EPUB anglais embarquait bien une image, et aucun contrôle ne lit ce qu'elle dit.
     *
     * Elle est MÉCANIQUE et dépend de `COUVERTURE` (la source) plutôt que d'I6 : le
     * compositeur réutilise la direction artistique déjà arrêtée et n'appelle pas le
     * modèle — la promesse « zéro LLM » des refabrications tient. Quand l'édition traduite
     * porte sa propre image importée, c'est elle qui est posée ; sinon la composition
     * reprend celle du livre, sur la géométrie de CETTE langue (son dos suit sa pagination).
     */
    push(
      mecanique(`COUVERTURE:${locale}`, ["COUVERTURE", `TRIBUNAL:${locale}`], {
        locale,
        queue: "render",
        cost: 1,
      }),
    );

    const fabricationsLocale: string[] = [];
    for (const format of options.formats) {
      const key = `FABRICATION:${locale}:${format}`;
      push({
        key,
        queue: "fabrication",
        cost: 1.5,
        mechanical: true,
        locale,
        // T5 en dépendance : l'EPUB porte le titre et la description de SA langue (D-106).
        dependsOn: [`TRIBUNAL:${locale}`, `COUVERTURE:${locale}`, `T5:${locale}`],
      });
      fabricationsLocale.push(key);
    }
    push(mecanique(`KIT-KDP:${locale}`, fabricationsLocale, { locale }));
    traductions.push(`KIT-KDP:${locale}`);
  }

  /* ------------------------------------------------------- checkpoint final (ADR-9) */

  // Bloquant, sans exception : ADR-9 (« l'humain valide ») et docs/06 §2 (« CHECKPOINT FINAL
  // humain (bloquant) → ready »). C'est la seule étape que le pipeline ne peut pas franchir
  // seul, et elle dépend de TOUT ce qui est livrable.
  push(
    // `U5` porte transitivement toutes les adaptations U1:… — les relister ici ne dirait
    // rien de plus, et un oubli lors d'un futur changement de la liste dirait quelque
    // chose de faux.
    mecanique("CHECKPOINT-FINAL", ["PAQUET-WEB:fr", ...traductions, "U5", "Z6"], {
      humanGate: true,
    }),
  );

  // Le plan est PARSÉ, pas seulement typé : c'est lui qui atterrit dans la colonne `Json`
  // `PipelineRun.plan`, et docs/04 exige que tout `Json` franchisse son schéma zod. Le parse
  // applique en outre les défauts (`mechanical`, `humanGate`, `dependsOn`) une seule fois,
  // au lieu de les répéter sur chacune des ~120 étapes construites plus haut.
  const plan = runPlanSchema.parse({
    steps: brouillon,
    chapterCount: chapitres,
    wordsPerChapter: motsParChapitre,
    visualCount: visuels,
    manuscriptCompleteKey,
  });

  // `validatePlan` après le parse : il refuse les clés en double, les dépendances fantômes
  // et les cycles. Un plan invalide ne doit JAMAIS atteindre la base — il y ferait un run
  // qui n'avance pas, sans erreur nulle part.
  validatePlan(plan.steps);
  return plan;
}

/* ================================================================ sous-plans */

/**
 * Sous-plan menant aux étapes demandées : leur fermeture transitive de dépendances.
 *
 * C'est ce qui donne un sens exécutable au gate du lot 3 (« Livre d'Or jusqu'au manuscrit
 * complet en mock ») sans écrire un second plan tronqué à côté du vrai — un plan de test
 * distinct du plan de production ne testerait pas le plan de production.
 *
 * Les étapes rendues gardent leurs dépendances INTACTES : elles sont toutes présentes par
 * construction, donc `validatePlan` continue de passer sur le sous-plan.
 */
export function subPlanThrough(
  steps: readonly RunPlanStep[],
  targets: readonly string[],
): RunPlanStep[] {
  const byKey = new Map(steps.map((step) => [step.key, step]));
  for (const target of targets) {
    if (!byKey.has(target)) {
      throw new BookForgeError(
        "ILLEGAL_TRANSITION",
        `Étape cible inconnue dans le plan : ${target}.`,
        { target },
      );
    }
  }

  const retenues = new Set<string>();
  const descendre = (key: string): void => {
    if (retenues.has(key)) return;
    retenues.add(key);
    for (const dependance of byKey.get(key)?.dependsOn ?? []) descendre(dependance);
  };
  for (const target of targets) descendre(target);

  // L'ordre du plan d'origine est conservé : il est lisible par un humain (stratégie,
  // recherche, architecture, écriture…) et la timeline de l'UI s'appuie dessus.
  return steps.filter((step) => retenues.has(step.key));
}
