/**
 * Cycle de vie d'un `PipelineRun` en base (docs/06 §1, §4 et §5).
 *
 * Trois responsabilités, et rien d'autre :
 *
 * - **Lancer** : construire le plan à partir du moule et des options du livre, l'ARCHIVER
 *   avec le run, et matérialiser une ligne `StepState` par étape.
 * - **Relire** : rendre le plan et l'état des étapes tels qu'ils sont EN BASE. docs/06 §4 est
 *   catégorique — « le job lit tout depuis la base […] aucun état en mémoire entre jobs ».
 * - **Reprendre** : au démarrage, remettre les `running` orphelins en `pending`. C'est le
 *   test de robustesse n°1 de docs/16, et il ne tient que si le plan a survécu au
 *   redémarrage — d'où la colonne `PipelineRun.plan`.
 *
 * L'ordonnancement lui-même vit dans `scheduler.ts`, qui est pur. Ici on ne fait que lire et
 * écrire.
 */

import { costTokensAvecPlafondsLangues, plafondsLanguesDuRun } from "./plafond";
import {
  BookForgeError,
  buildRunPlan,
  CHAINE_CLARTE_1,
  launchOptionsSchema,
  moldConfigSchema,
  reclaimOrphanSteps,
  runPlanSchema,
  transitionRun,
  transitionStep,
  type LaunchOptions,
  type RunPlan,
  type RunPlanStep,
  type RunStatus,
  type StepStatus,
  type StepView,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import { STEP_FAILURE_THRESHOLD, type MotifGarde } from "@bookforge/llm";
import { estArretDur, phraseArretArgent } from "./arret-argent";

/* ================================================================= lancement */

/** Plafond d'un run français quand personne n'en a choisi (D-173). */
export const PLAFOND_DEFAUT_USD = "60.00";

/** Génération de modèles d'un livre, posée au PREMIER run (D-173). */
export type GenerationModeles = "anciens" | "nouveaux";

function objetJson(valeur: unknown): Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
    ? (valeur as Record<string, unknown>)
    : {};
}

/**
 * Livre neuf (aucun run) = nouveaux modèles ; livre commencé = ce que dit son PREMIER run
 * (`costTokens.modeles`), « anciens » s'il n'en porte pas. Ainsi un livre commencé avant le
 * changement garde ses modèles jusqu'au bout, mises à jour comprises, et un marqueur absurde
 * ne change jamais le modèle par accident.
 */
export function generationDeModeles(premierRun: { costTokens: unknown } | null): GenerationModeles {
  if (premierRun === null) return "nouveaux";
  return objetJson(premierRun.costTokens)["modeles"] === "nouveaux" ? "nouveaux" : "anciens";
}

/**
 * Pose le marqueur dans `PipelineRun.costTokens` (JSON libre, aucune migration). Pas dans
 * `scope` : son schéma est strict et ses lecteurs (`remarques.ts`, `editions.ts`) refuseraient
 * ou ignoreraient tout le périmètre à la moindre clé inconnue.
 */
export function costTokensAvecModeles(
  costTokens: unknown,
  generation: GenerationModeles,
): Record<string, unknown> {
  return { ...objetJson(costTokens), modeles: generation };
}

const MONTANT = /^\d{1,10}(\.\d{1,2})?$/;

function montantDecimal(valeur: string | number): string | null {
  const texte =
    typeof valeur === "number" ? (Number.isFinite(valeur) ? String(valeur) : "") : valeur;
  if (!MONTANT.test(texte)) return null;
  const [entier = "0", decimales = ""] = texte.split(".");
  const complet = `${entier}.${decimales.padEnd(2, "0")}`;
  return Number(entier) === 0 && Number(decimales || "0") === 0 ? null : complet;
}

/**
 * Le plafond à poser sur un run : valeur choisie, sinon celle du dernier run du livre, sinon
 * 60,00 $. Sans plafond la garde d'argent répond `plafond_absent` et le livre n'avance pas :
 * aucun lancement n'en laisse donc un vide.
 */
export function plafondDuRun(
  choisi: string | number | undefined,
  dernier: { toString(): string } | string | null | undefined,
): string {
  if (choisi !== undefined) {
    const valide = montantDecimal(choisi);
    if (valide === null) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        "Le plafond de dépense doit être un montant en dollars supérieur à 0, avec deux décimales au plus.",
      );
    }
    return valide;
  }
  if (dernier !== null && dernier !== undefined) {
    const repris = montantDecimal(dernier.toString());
    if (repris !== null) return repris;
  }
  return PLAFOND_DEFAUT_USD;
}

/**
 * Pour la passerelle : la génération de modèles d'un run, lue dans son marqueur et mémorisée.
 * Une étape reprise relit le même run, donc garde le modèle du début de son livre. Une panne de
 * lecture remonte (la passerelle retombe sur les anciens modèles) et n'est jamais mémorisée.
 */
export function modelesDuRunDepuisBase(
  prisma: PrismaClient,
): (runId: string | undefined) => Promise<GenerationModeles> {
  const memoire = new Map<string, GenerationModeles>();
  return async (runId) => {
    if (runId === undefined) return "anciens";
    const connu = memoire.get(runId);
    if (connu !== undefined) return connu;
    const run = await prisma.pipelineRun.findUnique({
      where: { id: runId },
      select: { costTokens: true },
    });
    if (run === null) return "anciens";
    const generation = generationDeModeles(run);
    memoire.set(runId, generation);
    return generation;
  };
}

export interface LaunchRunInput {
  bookId: string;
  /** `full` par défaut : la génération initiale de docs/06 §2. */
  kind?: string;
  /**
   * Restreint le run aux étapes menant à ces clés (fermeture transitive).
   *
   * Sert au gate du lot 3 — « Livre d'Or jusqu'au manuscrit complet en mock » — sans
   * fabriquer un second plan à côté du vrai : un plan de test distinct du plan de production
   * ne testerait pas le plan de production. Le plan ARCHIVÉ est alors le sous-plan, ce qui
   * est exact : c'est bien lui que le run exécute.
   */
  until?: readonly string[];
  /**
   * Plafond de dépense du run, en dollars (2.4-b). Absent : celui du dernier run du livre, sinon
   * 60,00 $. Une valeur choisie n'est jamais écrasée ; nulle, négative ou illisible = refus.
   */
  maxCostUsd?: string | number;
}

export interface LaunchedRun {
  runId: string;
  plan: RunPlan;
  options: LaunchOptions;
}

/**
 * Reconstitue les options de lancement depuis la ligne `Book`.
 *
 * Les colonnes sont la source ; le schéma applique les défauts de docs/10 §1 et refuse les
 * combinaisons impossibles (EN sans FR, grands caractères sans tirage papier). Passer par le
 * schéma plutôt que par un objet littéral n'est pas une politesse : une valeur écrite en base
 * avant l'ajout d'une règle ne serait jamais revalidée autrement, et le plan partirait faux.
 */
export function optionsFromBook(book: {
  title: string;
  subtitle: string | null;
  targetWords: number;
  audience: string;
  sliders: unknown;
  brand: string | null;
  brandMentions: number | null;
  locales: string[];
  formats: string[];
  forcedChapters: number | null;
  checkpointToc: boolean;
  /** `Book.checkpointTrial` : l'accord « début » (3.5-b). Absent = éteint. */
  checkpointTrial?: boolean;
  coverMode: string | null;
  /**
   * `Book.launchBrief` : seule la clé `chaine` est lue (4a.4-B). Nul, absent ou sans la clé :
   * l'option n'existe pas dans l'objet rendu (jamais `undefined` écrit), le livre garde
   * l'ancienne chaîne.
   */
  launchBrief?: unknown;
  mold: { key: string };
}): LaunchOptions {
  const chaine = chaineDuBref(book.launchBrief);
  return launchOptionsSchema.parse({
    title: book.title,
    subtitle: book.subtitle ?? undefined,
    mold: book.mold.key,
    targetWords: book.targetWords,
    forcedChapters: book.forcedChapters ?? undefined,
    audience: book.audience,
    sliders: book.sliders,
    locales: book.locales,
    formats: book.formats,
    // `null` en base signifie « jamais tranché », ce que le schéma traduit par son défaut
    // (`aucune`). C'est le seul défaut sûr : il déclenche le contrôle de marque plutôt que
    // de l'omettre, donc il ne peut pas laisser passer une référence non voulue.
    brand: book.brand ?? undefined,
    brandMentions: book.brandMentions ?? undefined,
    checkpointToc: book.checkpointToc,
    checkpointTrial: book.checkpointTrial === true ? true : undefined,
    cover: book.coverMode ?? undefined,
    ...(chaine === undefined ? {} : { chaine }),
  });
}

/**
 * Le plan est FIGÉ à la création du run ; les options, elles, sont relues dans le livre à chaque
 * étape. Si le livre a changé de chaîne entre-temps, le plan figé l'emporte (PR 51, point 8) :
 * - E8 ou E10 au plan : le run suit l'ancienne chaîne, l'option `clarte-1` est retirée ;
 * - génération complète (Z5 ou MANUSCRIT-COMPLET au plan) sans E8 ni E10 : le run suit
 *   `clarte-1`, l'option est posée. Un plan partiel (mise à jour, `until` court) n'a pas
 *   forcément E8 ni E10 sans être « clarte-1 » : il ne décide pas.
 */
export function alignerChaine(
  options: LaunchOptions,
  plan: { steps: readonly { key: string }[] },
  kind: string,
): LaunchOptions {
  const cles = new Set(plan.steps.map((s) => s.key));
  if (cles.has("E8") || cles.has("E10")) {
    if (options.chaine === undefined) return options;
    const { chaine: _retiree, ...sans } = options;
    return sans;
  }
  const complet = kind === "full" || kind === "new-edition-full";
  if (
    complet &&
    (cles.has("Z5") || cles.has("MANUSCRIT-COMPLET")) &&
    options.chaine === undefined
  ) {
    return { ...options, chaine: CHAINE_CLARTE_1 };
  }
  return options;
}

/** L'option `chaine` du bref, si le bref la porte avec une valeur connue. */
function chaineDuBref(brief: unknown): typeof CHAINE_CLARTE_1 | undefined {
  if (brief === null || typeof brief !== "object" || Array.isArray(brief)) return undefined;
  return (brief as { chaine?: unknown }).chaine === CHAINE_CLARTE_1 ? CHAINE_CLARTE_1 : undefined;
}

/**
 * Crée le run, archive son plan, et matérialise ses étapes.
 *
 * Tout en UNE transaction : un run sans ses `StepState` serait un run qui n'avance jamais,
 * et le verrou « un seul run actif par livre » (docs/04 §3) le rendrait impossible à
 * relancer. La création partielle est donc pire que l'échec.
 */
export async function launchRun(prisma: PrismaClient, input: LaunchRunInput): Promise<LaunchedRun> {
  const book = await prisma.book.findUnique({
    where: { id: input.bookId },
    include: { mold: true },
  });
  if (book === null) {
    throw new BookForgeError("CONFIG_INVALID", `Livre introuvable : ${input.bookId}.`, {
      bookId: input.bookId,
    });
  }

  const options = optionsFromBook(book);
  const mold = moldConfigSchema.parse(book.mold.config);
  const complet = buildRunPlan({ options, mold });

  const plan =
    input.until === undefined
      ? complet
      : runPlanSchema.parse({
          ...complet,
          steps: subPlan(complet.steps, input.until),
        });

  // Plafond et modèles : décidés AVANT la transaction (lectures seules), posés AVEC le run.
  const dernierRun = await prisma.pipelineRun.findFirst({
    where: { bookId: book.id },
    orderBy: { createdAt: "desc" },
    select: { maxCostUsd: true, costTokens: true },
  });
  const maxCostUsd = plafondDuRun(input.maxCostUsd, dernierRun?.maxCostUsd);
  // Les plafonds de langue suivent le livre (D-203 §4) ; le français reste `maxCostUsd`.
  const plafondsLangues = plafondsLanguesDuRun(dernierRun?.costTokens);

  const run = await prisma.$transaction(async (tx) => {
    // Le premier run du livre décide de ses modèles ; les suivants l'héritent.
    const premier = await tx.pipelineRun.findFirst({
      where: { bookId: book.id },
      orderBy: { createdAt: "asc" },
      select: { costTokens: true },
    });
    const generation = generationDeModeles(premier);
    // L'Edition naît AVEC le run (docs/04 : `PipelineRun.editionId`, `Edition.status:
    // building`). Elle est le foyer du rapport qualité (docs/08 §4) et du gel des prompts —
    // sans elle, le double jury n'aurait nulle part où archiver le document même sur lequel
    // l'humain décide de publier (ADR-9). `1.0` : la génération initiale ; les mises à jour
    // (docs/15) créeront les suivantes.
    const edition = await tx.edition.upsert({
      where: {
        bookId_language_versionLabel: { bookId: book.id, language: "fr", versionLabel: "1.0" },
      },
      update: {},
      create: { bookId: book.id, language: "fr", versionLabel: "1.0", status: "building" },
    });
    const created = await tx.pipelineRun.create({
      data: {
        bookId: book.id,
        editionId: edition.id,
        kind: input.kind ?? "full",
        status: "running",
        plan,
        maxCostUsd,
        costTokens: costTokensAvecPlafondsLangues(
          costTokensAvecModeles(null, generation),
          plafondsLangues,
        ) as never,
      },
    });
    await tx.stepState.createMany({
      data: plan.steps.map((step) => ({
        runId: created.id,
        stepKey: step.key,
        status: "pending" satisfies StepStatus,
      })),
    });
    return created;
  });

  return { runId: run.id, plan, options };
}

/** Fermeture transitive des dépendances — la même que `subPlanThrough`, appliquée ici. */
function subPlan(steps: readonly RunPlanStep[], targets: readonly string[]): RunPlanStep[] {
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
  return steps.filter((step) => retenues.has(step.key));
}

/* =================================================================== lecture */

export interface RunSnapshot {
  runId: string;
  bookId: string;
  status: RunStatus;
  plan: RunPlan;
  states: StepView[];
}

/**
 * Relit un run tel qu'il est en base. Le plan est REPARSÉ : il vient d'une colonne `Json`,
 * et docs/04 pose que tout `Json` franchit son schéma zod. Un plan corrompu doit échouer ici,
 * bruyamment, plutôt que de faire boucler l'ordonnanceur sur des dépendances fantômes.
 */
export async function loadRun(prisma: PrismaClient, runId: string): Promise<RunSnapshot> {
  const run = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    include: { steps: { select: { stepKey: true, status: true } } },
  });
  if (run === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }
  if (run.plan === null) {
    // Un run sans plan est un run qu'aucun worker ne peut reprendre : `StepState` ne porte
    // aucune arête. Le dire franchement vaut mieux que de « reprendre » sur rien.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le run ${runId} n'a pas de plan archivé : il ne peut pas être repris (docs/06 §5).`,
      { runId },
    );
  }

  const plan = runPlanSchema.safeParse(run.plan);
  if (!plan.success) {
    // Une `ZodError` nue ne dit pas DE QUEL RUN il s'agit, et c'est la première question
    // qu'on se pose devant un plan corrompu. `parseSnapshotContent` enveloppe déjà le cas
    // jumeau ; le faire ici aussi rend les deux diagnostics comparables.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le plan archivé du run ${runId} ne respecte plus son schéma : ` +
        plan.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join(".")} — ${issue.message}`)
          .join(" | "),
      { runId, issues: plan.error.issues },
    );
  }

  return {
    runId: run.id,
    bookId: run.bookId,
    status: run.status as RunStatus,
    plan: plan.data,
    states: run.steps.map((step) => ({ key: step.stepKey, status: step.status as StepStatus })),
  };
}

/**
 * Les étapes du plan archivé, et rien d'autre.
 *
 * `loadRun` ferait le même travail, mais il ramène en plus l'état des ~210 `StepState` et
 * LÈVE sur un plan absent ou corrompu. Or le bail doit rester une décision robuste : un plan
 * illisible ne doit pas empêcher de reprendre des orphelines, il doit seulement priver le
 * calcul de son affinage. On rend donc une liste vide, et `bailDeLEtape` retombe sur le bail
 * court — le comportement d'avant D-151, jamais une exception.
 */
async function lirePlan(prisma: PrismaClient, runId: string): Promise<readonly RunPlanStep[]> {
  const run = await prisma.pipelineRun.findUnique({ where: { id: runId }, select: { plan: true } });
  const plan = runPlanSchema.safeParse(run?.plan);
  return plan.success ? plan.data.steps : [];
}

/* ==================================================================== reprise */

/**
 * Durée au-delà de laquelle une étape `running` à UN SEUL APPEL est considérée comme
 * orpheline.
 *
 * La passerelle abandonne un appel à quinze minutes (docs/05 §4) et le relance jusqu'à trois
 * fois : le plafond réel d'une étape à un appel n'est donc pas quinze minutes, il est de
 * l'ordre de trois quarts d'heure. Vingt minutes ont tenu tant que personne ne les a
 * approchées — puis `W4` a mis **19 min 49 s** dans ce run, à onze secondes du bail. Une
 * étape parfaitement vivante était à onze secondes d'être déclarée morte et REPAYÉE.
 *
 * Quarante-cinq minutes couvrent le pire cas mesurable au lieu du cas courant. Plus court, on
 * vole une étape à un worker vivant ; plus long, une machine éteinte laisse le run figé
 * d'autant — et c'est le premier des deux risques qui coûte du quota (D-151).
 */
export const STEP_LEASE_MS = 45 * 60_000;

/**
 * Le bail des étapes MÉCANIQUES, qui n'appellent pas : elles ORCHESTRENT des appels.
 *
 * `TRIBUNAL:chapitre:N` fait tourner jusqu'à trois boucles de dix juges ; `REJUGEMENT-DIFF`
 * re-juge tous les chapitres modifiés ; `DOUBLE-JURY` repasse six juges sur le manuscrit
 * complet. Mesuré sur « Le Second » : `REJUGEMENT-DIFF` a tourné **1 h 54**. Leur durée n'a
 * aucun rapport avec le délai d'UN appel — la seule justification jamais écrite pour les
 * vingt minutes du bail (« la passerelle abandonne à quinze ») ne les concerne tout
 * simplement pas.
 *
 * Quatre heures. Le prix à payer est réel et il faut le dire : si le worker meurt au milieu
 * d'un double jury, l'étape attendra jusqu'à quatre heures avant d'être reprise. C'est le
 * bon côté du compromis — reprendre trop tôt une étape VIVANTE la fait exécuter deux fois,
 * et une salve de juges se paie en quota, pas en patience. `retry-step` reste là pour forcer
 * la reprise quand on SAIT que le porteur est mort.
 */
export const STEP_LEASE_ORCHESTRATION_MS = 4 * 60 * 60_000;

/**
 * Le bail d'une étape, selon ce qu'elle FAIT — pas selon son nom.
 *
 * La distinction ne se devine pas au `stepKey` : elle est déjà écrite dans le plan, où
 * chaque étape porte `mechanical` et sa `queue`. Lire le plan plutôt que reconnaître des
 * préfixes évite le contrôle par chaîne de caractères que D-146 a proscrit, et vaut
 * automatiquement pour les étapes ajoutées plus tard.
 *
 * DEUX QUESTIONS, DANS CET ORDRE.
 *
 * 1. L'étape fait-elle UN appel ou en orchestre-t-elle plusieurs ? `mechanical: false`
 *    signifie « un gabarit, un appel » : son plafond est celui de la passerelle et de ses
 *    relances, pas plus.
 * 2. Si elle orchestre, ce qu'elle orchestre coûte-t-il du QUOTA ? C'est la seule chose que
 *    le bail protège — docs/19 R1 : « le quota payait deux fois le même chapitre ». Une
 *    étape des files `render` et `fabrication` ne parle à aucun modèle : elle assemble un
 *    EPUB, elle rasterise un schéma. La rejouer coûte du CPU local, et elle est idempotente.
 *    Lui accorder quatre heures ferait attendre une branche entière pour protéger quelque
 *    chose qui ne se paie pas — le compromis s'inverse, et le bail court redevient le bon.
 *
 * Restent les étapes mécaniques des files `llm` et `commands` : `TRIBUNAL:chapitre:N`,
 * `REJUGEMENT-DIFF`, `DOUBLE-JURY`. Ce sont elles qui font tourner les salves de juges, et
 * elles seules qui peuvent faire payer deux fois.
 */
export function bailDeLEtape(step: { mechanical?: boolean; queue?: string } | undefined): number {
  if (step?.mechanical !== true) return STEP_LEASE_MS;
  if (step.queue === "render" || step.queue === "fabrication") return STEP_LEASE_MS;
  return STEP_LEASE_ORCHESTRATION_MS;
}

/**
 * Reprise au démarrage (docs/06 §5) : « au redémarrage : `running` → `pending`, le DAG
 * reprend exactement où il était, ZÉRO artefact dupliqué ».
 *
 * Les `running` sont orphelines par construction — le processus qui les tenait n'existe plus.
 * L'idempotence par `inputHash` fait le reste : une étape dont les entrées n'ont pas bougé ne
 * sera pas repayée (docs/04 §1).
 *
 * `attempt` n'est PAS incrémenté ici. Un redémarrage machine n'est pas une tentative ratée :
 * l'incrémenter ferait franchir le seuil des trois échecs (docs/06 §5) à une étape que
 * personne n'a jamais vue échouer, et la branche serait déclarée morte après trois coupures
 * de courant.
 */
export async function recoverRun(
  prisma: PrismaClient,
  runId: string,
  options: { now?: Date; leaseMs?: number } = {},
): Promise<string[]> {
  const maintenant = options.now ?? new Date();

  // BAIL. Une étape `running` n'est orpheline que si PERSONNE ne la tient — et rien en base
  // ne dit qui la tient. Sans borne de temps, un second worker démarré pendant que le premier
  // travaille déclarait orphelines les étapes EN VOL, les remettait `pending`, et l'appel
  // partait une seconde fois : le quota payait deux fois le même chapitre (docs/19 R1).
  //
  // `startedAt` est la seule trace disponible. LE BAIL EST PROPRE À CHAQUE ÉTAPE (D-151) :
  // un bail unique de vingt minutes déclarait orphelin, toutes les vingt minutes, un
  // `REJUGEMENT-DIFF` parfaitement vivant qui met deux heures — et le faisait repartir en
  // double, ce que le bail existe précisément pour empêcher. On ne filtre donc plus en SQL
  // sur une durée commune : on relit les `running` — il y en a une poignée — et chacune est
  // jugée sur SON bail.
  const enCours = await prisma.stepState.findMany({
    where: { runId, status: "running" },
    select: { stepKey: true, startedAt: true },
  });
  if (enCours.length === 0) return [];

  const parCle = new Map((await lirePlan(prisma, runId)).map((step) => [step.key, step]));
  const orphelines = enCours.filter((step) => {
    // `startedAt` nul : prise par un processus qui n'a pas fini de l'écrire, ou état
    // antérieur à la colonne. Rien ne dit qu'elle vit, et personne ne la réclamera.
    if (step.startedAt === null) return true;
    const bail = options.leaseMs ?? bailDeLEtape(parCle.get(step.stepKey));
    return step.startedAt.getTime() < maintenant.getTime() - bail;
  });
  if (orphelines.length === 0) return [];

  // `reclaimOrphanSteps` porte la règle ; on la fait tourner sur les mêmes données pour que
  // le comportement testé en pur soit littéralement celui qui s'exécute.
  const reprises = reclaimOrphanSteps(
    orphelines.map((step) => ({ key: step.stepKey, status: "running" as StepStatus })),
  ).map((step) => step.key);

  /**
   * LA TENTATIVE EST RENDUE : UNE ORPHELINE N'A PAS ÉCHOUÉ (D-149).
   *
   * `claimStep` incrémente `attempt` à chaque PRISE. Une étape dont le porteur meurt a donc
   * consommé une tentative sans avoir rien tenté — et la reprise en consomme une autre. Tant
   * que `recoverRun` n'était appelée qu'au démarrage, cela restait rare. Depuis D-147, elle
   * tourne au battement : une étape longue reprise trois fois atteint `STEP_FAILURE_THRESHOLD`
   * sans avoir jamais échoué, et `decide()` déclare sa branche MORTE.
   *
   * C'est arrivé le 2026-08-16 sur `REJUGEMENT-DIFF` : trois reprises, compteur à 3, et
   * l'étape s'est retrouvée SANS BUDGET — le premier faux pas de `failStep` l'aurait marquée
   * `failed`, emportant `DOUBLE-JURY`, la fabrication et `CHECKPOINT-FINAL`. Mon propre
   * correctif de D-147 avait armé une mort de branche silencieuse.
   *
   * Le geste existait déjà, nommé, pour le même motif : `StepPatch.decrementAttempt` — « rend
   * une tentative posée par `claimStep` — pause quota, course perdue ». Un porteur mort
   * appartient à cette famille. On rend donc la tentative, plancher à zéro.
   *
   * Ce que cela ne fait PAS : rendre une étape immortelle. Un échec réel passe par `failStep`,
   * qui incrémente et qui, lui, compte. Le seuil garde exactement son sens — trois ÉCHECS —
   * au lieu de compter trois accidents d'hébergement.
   *
   * DEUX ÉCRITURES, PAS UNE RESTITUTION SUIVIE D'UN RATTRAPAGE. La remise en attente et la
   * restitution voyagent ENSEMBLE : les séparer laisserait une fenêtre où un worker reprend
   * l'étape entre les deux (`claimStep`, `attempt++`) et où la tentative rendue serait celle
   * de la NOUVELLE prise. Le filtre `attempt > 0` tient lieu de plancher — on n'écrit jamais
   * de compteur négatif, fût-ce transitoirement, plutôt que de le corriger après coup.
   */
  await prisma.stepState.updateMany({
    where: { runId, stepKey: { in: reprises }, status: "running", attempt: { gt: 0 } },
    data: { status: "pending", startedAt: null, attempt: { decrement: 1 } },
  });
  // Les reprises dont le compteur est déjà à zéro : rien à rendre, seulement à remettre en
  // attente. C'est le cas d'une étape orpheline AVANT toute prise — `startedAt` null.
  await prisma.stepState.updateMany({
    where: { runId, stepKey: { in: reprises }, status: "running" },
    data: { status: "pending", startedAt: null },
  });
  return reprises;
}

/**
 * REND À UNE ÉTAPE DÉJÀ EN ATTENTE LES TENTATIVES QU'ELLE N'A PAS DÉPENSÉES (D-149).
 *
 * `StepPatch.decrementAttempt` porte ce geste depuis le lot 3, mais il passe par `markStep`,
 * donc par une TRANSITION : il ne sait rendre une tentative qu'à une étape qui CHANGE d'état.
 * Une étape déjà `pending` — reprise hier, jamais relancée depuis — n'a aucune transition à
 * faire, et `pending → pending` est illégal à juste titre (transitions.ts). Le geste manquait
 * donc exactement là où le compteur est faux : sur ce qui reste APRÈS la reprise.
 *
 * Sert à réparer un compteur faussé par des reprises d'orphelines antérieures au correctif —
 * le cas de `REJUGEMENT-DIFF` le 2026-08-16. Ce n'est PAS un moyen d'accorder des tentatives
 * supplémentaires : `attempt` ne descend jamais sous zéro, et un échec réel repasse par
 * `failStep`, qui compte.
 *
 * Rend le nombre d'étapes effectivement créditées.
 */
export async function rendreTentative(
  prisma: PrismaClient,
  runId: string,
  stepKeys: readonly string[],
  combien = 1,
): Promise<number> {
  if (stepKeys.length === 0 || combien <= 0) return 0;
  // `attempt > 0` EST le plancher : on ne corrige pas un négatif après coup, on ne l'écrit pas.
  const { count } = await prisma.stepState.updateMany({
    where: { runId, stepKey: { in: [...stepKeys] }, attempt: { gt: 0 } },
    data: { attempt: { decrement: 1 } },
  });
  if (combien === 1) return count;
  await rendreTentative(prisma, runId, stepKeys, combien - 1);
  return count;
}

/* =================================================================== écriture */

export interface StepPatch {
  inputHash?: string;
  artifactRef?: unknown;
  output?: unknown;
  error?: string | null;
  incrementAttempt?: boolean;
  /** Rend une tentative posée par `claimStep` — pause quota, course perdue. */
  decrementAttempt?: boolean;
}

/**
 * Change le statut d'une étape en faisant passer la transition par la machine à états.
 *
 * `transitionStep` lève sur une transition illégale : c'est voulu. Un `done` → `running`
 * silencieux referait une étape déjà payée, et un `failed` → `done` masquerait une branche
 * cassée derrière un run « réussi ».
 */
export async function markStep(
  prisma: PrismaClient,
  runId: string,
  stepKey: string,
  to: StepStatus,
  patch: StepPatch = {},
): Promise<void> {
  const current = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey } },
    select: { status: true, attempt: true },
  });
  if (current === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Étape ${stepKey} absente du run ${runId} : elle n'a jamais été planifiée.`,
      { runId, stepKey },
    );
  }

  transitionStep(current.status as StepStatus, to, stepKey);

  await prisma.stepState.update({
    where: { runId_stepKey: { runId, stepKey } },
    data: {
      status: to,
      ...(patch.incrementAttempt === true ? { attempt: current.attempt + 1 } : {}),
      ...(patch.decrementAttempt === true ? { attempt: Math.max(0, current.attempt - 1) } : {}),
      ...(patch.inputHash === undefined ? {} : { inputHash: patch.inputHash }),
      ...(patch.artifactRef === undefined ? {} : { artifactRef: patch.artifactRef as never }),
      ...(patch.output === undefined ? {} : { output: patch.output as never }),
      ...(patch.error === undefined ? {} : { error: patch.error }),
      ...(to === "running" ? { startedAt: new Date() } : {}),
      ...(to === "done" || to === "failed" || to === "skipped" ? { endedAt: new Date() } : {}),
    },
  });
}

/** Le client d'une transaction Prisma (ce que reçoit `$transaction(async (tx) => …)`). */
export type ClientTransaction = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/**
 * REJOUE des étapes : `done`, `failed` ou `skipped` redeviennent `pending`, avec `attempt: 0`,
 * `error`, `inputHash` et `output` nuls (3.5-b).
 *
 * C'est la SEULE fonction autorisée à faire `done → pending` (docs/06 §1 : la machine à états
 * l'interdit, et `markStep` le refuse toujours). Elle ne le fait que dans la transaction de
 * l'appelant, sous un verrou sur le run, et jamais s'il reste une étape `running` dans ce
 * run : on ne remet pas en attente ce qu'un exécuteur est en train de produire.
 *
 * Rend `{ ok: false, enCours }` sans rien écrire, ou `{ ok: true, remises }` (les clés
 * réellement remises, dans l'ordre demandé, sans les clés absentes du run).
 */
export async function rejouerEtapes(
  tx: ClientTransaction,
  runId: string,
  cles: readonly string[],
): Promise<{ ok: true; remises: string[] } | { ok: false; enCours: string[] }> {
  await tx.$queryRaw`SELECT id FROM "PipelineRun" WHERE id = ${runId} FOR UPDATE`;
  const enCours = await tx.stepState.findMany({
    where: { runId, status: "running" },
    select: { stepKey: true },
    orderBy: { stepKey: "asc" },
  });
  if (enCours.length > 0) return { ok: false, enCours: enCours.map((e) => e.stepKey) };

  const presentes = new Set(
    (
      await tx.stepState.findMany({
        where: { runId, stepKey: { in: [...cles] } },
        select: { stepKey: true },
      })
    ).map((e) => e.stepKey),
  );
  const remises = cles.filter((cle) => presentes.has(cle));
  // SQL direct : mettre une colonne `Json` à NULL passe par `Prisma.DbNull`, que ce paquet
  // n'exporte pas ; et l'écriture reste ainsi lisible d'un seul regard.
  if (remises.length > 0) {
    await tx.$executeRaw`
      UPDATE "StepState"
         SET "status" = 'pending', "attempt" = 0, "error" = NULL, "inputHash" = NULL,
             "output" = NULL, "artifactRef" = NULL, "startedAt" = NULL, "endedAt" = NULL,
             "updatedAt" = now()
       WHERE "runId" = ${runId}
         AND "stepKey" = ANY(${remises}::text[])
         AND "status" IN ('done', 'failed', 'skipped')`;
  }
  // Une réponse déjà payée d'une étape remise en attente ne doit jamais être resservie (PR 47,
  // point 2) : même fonction que `retry-step`, dans la même transaction.
  for (const cle of remises) await neutraliserReponses(tx, runId, cle);
  return { ok: true, remises };
}

/**
 * Après le refus du début (PR 47, point 1) : le nouveau chapitre 1 doit être jugé de nouveau.
 * Les verdicts du chapitre 1 de CE run sont écartés en renommant leur `targetId`
 * (`chapitre:1:refus:<n>`) — rien n'est effacé, `humanOverride` compris : le tribunal ne les
 * relit plus (il filtre sur `chapitre:1`), le rapport qualité et le Studio les ignorent
 * (filtre `NOT contains ":refus:"`). Les réponses payées des passes et des juges du chapitre 1 sont
 * neutralisées, pour qu'aucune ancienne réponse ne soit resservie. À appeler DANS la
 * transaction du refus, après `rejouerEtapes` (qui tient le verrou du run).
 */
export async function ecarterChapitreUn(
  tx: ClientTransaction,
  runId: string,
): Promise<{ ecartes: number; numero: number }> {
  const deja = await tx.verdict.findMany({
    where: { runId, targetId: { startsWith: "chapitre:1:refus:" } },
    select: { targetId: true },
    distinct: ["targetId"],
  });
  const numero = deja.length + 1;
  const { count } = await tx.verdict.updateMany({
    where: { runId, targetType: "chapter_version", targetId: "chapitre:1" },
    data: { targetId: `chapitre:1:refus:${numero}` },
  });
  await tx.llmCall.updateMany({
    where: {
      runId,
      outcome: "ok",
      OR: [
        { stepKey: { contains: ":chapitre:1:boucle:" } },
        // `clarte-1` : la W3 d'entrée a sa propre clé (PR 64, 3e passage, D2).
        { stepKey: { endsWith: ":chapitre:1:entree" } },
        { stepKey: { contains: ":rediff:chapitre:1:" } },
      ],
    },
    data: { outcome: REPONSE_REFUSEE },
  });
  return { ecartes: count, numero };
}

/**
 * PREND une étape de façon atomique, ou déclare qu'un autre l'a déjà prise.
 *
 * Deux moteurs sur le même run — un worker relancé pendant que le premier tourne encore, deux
 * conteneurs, un test qui lance `driveRun` deux fois — payaient la MÊME étape deux fois : le
 * second la voyait `pending`, la marquait `running` à son tour, et l'appel partait en double.
 * Puis le premier retrouvait l'étape `done` et tentait `done → done`, transition illégale dont
 * l'exception se perdait dans son propre filet.
 *
 * `updateMany` avec le statut attendu dans le `WHERE` règle les deux : PostgreSQL n'exécute la
 * mise à jour que si personne n'a bougé entre-temps, et le compte de lignes dit qui a gagné.
 * Un `findUnique` suivi d'un `update` ne le peut pas — c'est exactement la fenêtre de course.
 *
 * `done` est accepté comme point de départ, mais SEULEMENT quand l'appelant rejoue
 * délibérément l'étape (`inputHash` changé, docs/04 §1) : l'étape repasse alors par `pending`,
 * car `done → running` est une transition illégale et doit le rester.
 */
export async function claimStep(
  prisma: PrismaClient,
  runId: string,
  stepKey: string,
  options: { rejouer?: boolean; inputHash?: string } = {},
): Promise<"claimed" | "taken"> {
  const depuis: StepStatus[] = options.rejouer === true ? ["pending", "done"] : ["pending"];

  const pris = await prisma.stepState.updateMany({
    where: { runId, stepKey, status: { in: depuis } },
    data: {
      status: "running",
      startedAt: new Date(),
      attempt: { increment: 1 },
      ...(options.inputHash === undefined ? {} : { inputHash: options.inputHash }),
    },
  });
  return pris.count === 1 ? "claimed" : "taken";
}

/**
 * Valeur de `LlmCall.outcome` d'une réponse PAYÉE mais REFUSÉE ensuite (2.4-b). La colonne est
 * un texte libre (aucune migration) : la ligne reste au journal, donc dans la dépense, mais
 * `reponseDejaPayee` ne la relit plus jamais.
 */
export const REPONSE_REFUSEE = "refusee";

/**
 * Retire à des réponses DÉJÀ PAYÉES le droit d'être relues (2.4-b).
 *
 * Une réponse que `controlerStructure` ou la persistance a refusée restait journalisée `ok` ;
 * « Reprendre » efface le message d'erreur, la demande redevient identique à la première, et
 * les réponses refusées étaient relues sans un appel — le livre restait coincé. On ne compte
 * donc pas sur le message d'erreur : la ligne elle-même est marquée, AVANT `failStep`.
 *
 * `request` restreint le marquage à la demande refusée (un refus de structure) ; sans lui,
 * toutes les réponses `ok` de l'étape sont neutralisées (`retry-step` : une réponse neuve).
 * Rend le nombre de lignes marquées. Une panne remonte : se taire laisserait la boucle ouverte.
 */
export async function neutraliserReponses(
  prisma: PrismaClient | ClientTransaction,
  runId: string,
  stepKey: string,
  restreindre: { promptKey?: string; request?: string } = {},
): Promise<number> {
  const marquees = await prisma.llmCall.updateMany({
    where: {
      runId,
      stepKey,
      outcome: "ok",
      ...(restreindre.promptKey === undefined ? {} : { promptKey: restreindre.promptKey }),
      ...(restreindre.request === undefined ? {} : { request: restreindre.request }),
    },
    data: { outcome: REPONSE_REFUSEE },
  });
  return marquees.count;
}

/**
 * Marque l'échec d'une étape — en REESSAYANT tant que le seuil n'est pas atteint.
 *
 * docs/06 §5 : « Étape en échec **×3** → branche marquée `failed`, le reste continue si
 * indépendant, alerte UI avec bouton réessayer cette étape. » Marquer `failed` du premier
 * coup tuait donc une branche entière sur un incident transitoire — une écriture en base
 * refusée, un contexte momentanément incomplet — alors que le dossier accorde trois
 * tentatives. La passerelle a ses propres relances RÉSEAU (docs/05 §4) ; celles-ci sont
 * d'une autre nature : elles couvrent tout ce qui entoure l'appel.
 *
 * Rend le statut réellement écrit, pour que l'appelant sache s'il a affaire à un sursis ou
 * à une branche morte.
 */
export async function failStep(
  prisma: PrismaClient,
  runId: string,
  stepKey: string,
  message: string,
): Promise<"pending" | "failed"> {
  const current = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey } },
    select: { status: true, attempt: true },
  });
  if (current === null) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Étape ${stepKey} absente du run ${runId} : elle n'a jamais été planifiée.`,
      { runId, stepKey },
    );
  }

  // Une étape peut tomber AVANT d'être passée `running` — contexte irrésolu, gabarit
  // introuvable. `pending → failed` est illégal (docs/06 §1), et c'est voulu : une étape qui
  // échoue a bien été tentée. On la fait donc passer par `running`, ce qui est la vérité.
  if (current.status === "pending") {
    await markStep(prisma, runId, stepKey, "running", { incrementAttempt: true });
  }

  const tentatives = current.status === "pending" ? current.attempt + 1 : current.attempt;
  const encore = tentatives < STEP_FAILURE_THRESHOLD;

  await markStep(prisma, runId, stepKey, encore ? "pending" : "failed", {
    // Le message est conservé même sur un sursis : c'est ce qui permet de comprendre
    // POURQUOI une étape a été reprise, plutôt que de découvrir un compteur à 2.
    error: `Tentative ${tentatives}/${STEP_FAILURE_THRESHOLD} — ${message}`,
  });
  return encore ? "pending" : "failed";
}

/** Change le statut du run, en passant par la machine à états pour les mêmes raisons. */
export async function markRun(
  prisma: PrismaClient,
  runId: string,
  to: RunStatus,
  pausedReason?: string,
): Promise<void> {
  const current = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { status: true },
  });
  if (current === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }
  transitionRun(current.status as RunStatus, to, runId);
  await prisma.pipelineRun.update({
    where: { id: runId },
    data: {
      status: to,
      // La raison est EFFACÉE quand le run repart : la laisser afficherait indéfiniment
      // « en pause pour quota » sur un run qui tourne.
      pausedReason: to === "running" ? null : (pausedReason ?? null),
    },
  });
}

/**
 * Met le run en pause SI personne ne l'a déjà fait — et ne lève pas s'il l'a déjà été.
 *
 * `paused_quota → paused_quota` et `paused_user → paused_user` sont des transitions
 * ILLÉGALES, et c'est juste : elles réécriraient une raison de pause déjà donnée. Mais deux
 * étapes peuvent tomber sur la même fenêtre de quota au même instant — la file `render`
 * tourne à quatre en parallèle — et la seconde demandait alors une transition interdite.
 * `transitionRun` levait, l'exception sortait du gestionnaire BullMQ, et le job partait en
 * ÉCHEC alors que le run venait d'être CORRECTEMENT mis en pause : une tentative consommée
 * pour avoir réussi.
 *
 * La garde existait déjà, écrite à la main dans `drive.ts`, et manquait dans `main.ts`. Elle
 * est ici, nommée, pour qu'il n'y ait qu'une définition de « mettre en pause un run encore
 * en cours » — et un troisième appelant ne pourra plus l'oublier.
 *
 * Rend `true` si CET appel a posé la pause : l'appelant sait ainsi s'il est celui qui a
 * tranché, sans avoir à relire la ligne.
 */
export async function mettreEnPauseSiEnCours(
  prisma: PrismaClient,
  runId: string,
  statut: "paused_quota" | "paused_user",
  message?: string,
): Promise<boolean> {
  const courant = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { status: true },
  });
  if (courant === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }
  if (courant.status !== "running") return false;
  await markRun(prisma, runId, statut, message);
  return true;
}

/**
 * LE COMPTEUR DE PAUSES DE QUOTA — la moitié écrivante d'une progression qui n'en avait pas.
 *
 * `rearmerLesPausesQuota` choisit l'attente du réveil avec
 * `QUOTA_BACKOFF_MINUTES[compterLesPauses(costTokens)]` — c'est la progression 15/30/60 de
 * docs/06 §5. Sa lecture était juste ; **personne n'écrivait jamais ce compteur**. Il valait
 * donc `0` à vie, et l'attente était toujours de quinze minutes : contre une fenêtre Max
 * fermée cinq heures, le run se réveillait vingt fois pour produire vingt appels refusés,
 * au lieu de trois.
 *
 * Il compte les pauses SUBIES, donc il s'incrémente au RÉVEIL et non à la mise en pause.
 * L'inverse paraît plus naturel et est faux d'un cran : la première pause vaut alors 1, et
 * le premier réveil attendrait trente minutes au lieu des quinze que le document promet.
 * Écrit au réveil, le compteur dit « voilà combien de fois ce run a déjà attendu », ce qui
 * est exactement l'index de la progression.
 *
 * La colonne est un JSON libre : tout ce qui s'y trouve déjà est CONSERVÉ, et un contenu
 * absurde (compteur négatif, texte, `null`) repart de zéro plutôt que de faire échouer une
 * mise en pause — refuser une pause parce qu'un compteur est corrompu coûterait le run.
 */
export function incrementerLesPausesQuota(costTokens: unknown): Record<string, unknown> {
  const base =
    typeof costTokens === "object" && costTokens !== null && !Array.isArray(costTokens)
      ? (costTokens as Record<string, unknown>)
      : {};
  const totalsBrut = base["totals"];
  const totals =
    typeof totalsBrut === "object" && totalsBrut !== null && !Array.isArray(totalsBrut)
      ? (totalsBrut as Record<string, unknown>)
      : {};
  const deja = totals["quotaPauses"];
  const rang = typeof deja === "number" && Number.isInteger(deja) && deja >= 0 ? deja : 0;
  return { ...base, totals: { ...totals, quotaPauses: rang + 1 } };
}

/**
 * Sorties déjà produites, indexées par clé d'étape — l'entrée du contexte.
 *
 * ELLES NE VIENNENT PAS QUE DU RUN COURANT, et c'est la correction d'un défaut qui rendait
 * inaboutissables les sept types de mise à jour de docs/15 §1.
 *
 * Un run partiel ne rejoue que ce qu'il doit rejouer : `refabricate` fabrique, il ne
 * planifie pas les visuels. Son plan ne porte donc aucune étape `A5`, et le contexte, qui
 * ne lisait que `where: { runId }`, rendait une carte sans `A5`. La fabrication mourait sur
 * « Le plan des visuels A5 est illisible : Required » — c'est-à-dire que le seul remède
 * documenté pour « couverture changée » ne pouvait jamais aboutir sur un livre à figures.
 * Le défaut ne se voyait pas en test : les suites construisent leur contexte à la main et
 * lui passent les sorties dont elles ont besoin.
 *
 * Les runs ANTÉRIEURS sont donc versés d'abord, du plus ancien au plus récent, puis le run
 * courant PAR-DESSUS : ce que ce run a recalculé gagne toujours sur ce qu'il a hérité.
 *
 * L'héritage est EXPLICITE (`herite`) et jamais déduit : une génération initiale ne doit
 * rien reprendre. Un second `full` sur le même livre hériterait sinon des sorties de
 * l'édition précédente pour les étapes que son plan n'a pas encore atteintes — un chapitre
 * écrit contre la bible d'avant, sans que rien ne le signale.
 */
export async function stepOutputs(
  prisma: PrismaClient,
  runId: string,
  herite?: { bookId: string },
): Promise<Map<string, unknown>> {
  const sorties = new Map<string, unknown>();

  if (herite !== undefined) {
    const precedents = await prisma.pipelineRun.findMany({
      where: { bookId: herite.bookId, status: "completed", id: { not: runId } },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (precedents.length > 0) {
      const anciennes = await prisma.stepState.findMany({
        where: { runId: { in: precedents.map((run) => run.id) }, status: "done" },
        // Du plus ancien au plus récent : sur une même clé, la dernière sortie l'emporte.
        orderBy: { createdAt: "asc" },
        select: { stepKey: true, output: true },
      });
      for (const row of anciennes) {
        if (row.output !== null) sorties.set(row.stepKey, row.output);
      }
    }
  }

  const rows = await prisma.stepState.findMany({
    where: { runId, status: "done" },
    select: { stepKey: true, output: true },
  });
  for (const row of rows) {
    if (row.output !== null) sorties.set(row.stepKey, row.output);
  }
  return sorties;
}

type StepOutcomeArret = {
  message?: string;
  motifGarde?: MotifGarde | undefined;
  status?: string;
  reused?: boolean;
};

/**
 * Met le run en pause selon la sortie d'une étape arrêtée pour quota : attente réveillable, ou
 * arrêt d'argent avec son motif. Rend `true` si CET appel a posé la pause.
 */
export async function mettreEnPauseSelonSortie(
  prisma: PrismaClient,
  runId: string,
  sortie: StepOutcomeArret,
): Promise<boolean> {
  const message = sortie.message ?? "";
  if (estArretDur(sortie.motifGarde)) {
    return mettreEnPauseSiEnCours(
      prisma,
      runId,
      "paused_user",
      phraseArretArgent(sortie.motifGarde, message),
    );
  }
  return mettreEnPauseSiEnCours(prisma, runId, "paused_quota", message);
}
