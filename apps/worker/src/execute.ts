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

import {
  BookForgeError,
  PROMPT_OUTPUT_SCHEMAS,
  computeInputHash,
  errorMessage,
  moldConfigSchema,
  needsRerun,
  type MoldConfig,
  type createLogger,
  type RunPlanStep,
} from "@bookforge/shared";
import {
  compilePrompt,
  lintPrompt,
  type CompiledPrompt,
  type PromptTemplate,
} from "@bookforge/prompts";
import type { LlmGateway, LlmTool } from "@bookforge/llm";
import type { PrismaClient } from "@bookforge/db";
import { resolveVariables, type PieceEcrite, type RunContext } from "./context";
import { loadRun, markStep, stepOutputs } from "./run";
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
    content: `${compiled.content}\n\n## SPÉCIALISATION DE CE LIVRE (S2)\n\n${lignes.join("\n")}\n`,
  };
}

/* ================================================================= le contexte */

export interface ExecutorDeps {
  prisma: PrismaClient;
  gateway: LlmGateway;
  /** Les 57 gabarits + ceux des moules, chargés une fois par processus. */
  templates: ReadonlyMap<string, PromptTemplate>;
  log: ReturnType<typeof createLogger>;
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
      book: {
        select: {
          id: true,
          targetWords: true,
          audience: true,
          sliders: true,
          brand: true,
          locales: true,
          formats: true,
          forcedChapters: true,
          checkpointToc: true,
          coverMode: true,
          title: true,
          subtitle: true,
          mold: true,
          persona: true,
          narration: true,
          series: { select: { sharedBible: true } },
          glossary: { select: { term: true, approved: true } },
        },
      },
    },
  });
  if (run === null) {
    throw new BookForgeError("CONFIG_INVALID", `Run introuvable : ${runId}.`, { runId });
  }

  const { plan, options } = await loadRunPlanAndOptions(deps, runId);
  const mold = moldConfigSchema.parse(run.book.mold.config);
  const outputs = await stepOutputs(prisma, runId);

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

  const pieces: PieceEcrite[] = chapters
    // Un chapitre sans version courante n'a pas de texte : le compter ferait croire à une
    // pièce écrite, et le manuscrit assemblé porterait un trou muet.
    .filter((chapter) => chapter.currentVersion !== null)
    .map((chapter) => ({
      position: chapter.position,
      kind: chapter.kind,
      title: chapter.title,
      content: chapter.currentVersion?.content ?? "",
      wordCount: chapter.currentVersion?.wordCount ?? 0,
      summary: chapter.currentVersion?.summary ?? null,
    }));

  return {
    bookId: run.book.id,
    mold,
    ctx: {
      step,
      plan,
      options,
      mold,
      runDate: run.createdAt,
      persona: {
        penName: run.book.persona.penName,
        bio: run.book.persona.bio,
        styleGuide: run.book.persona.styleGuide,
        sampleTexts: run.book.persona.sampleTexts,
      },
      narration:
        run.book.narration === null
          ? null
          : { name: run.book.narration.name, mechanics: run.book.narration.mechanics },
      sharedBible: run.book.series?.sharedBible ?? null,
      outputs,
      pieces,
      // Seuls les termes APPROUVÉS entrent dans le lexique (docs/09 §1, ADR-9) : un terme en
      // attente d'approbation cité comme acquis mettrait dans le livre un mot que personne
      // n'a validé.
      glossary: run.book.glossary.filter((entry) => entry.approved).map((entry) => entry.term),
    },
  };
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
  const { optionsFromBook } = await import("./run");
  return { plan: snapshot.plan, options: optionsFromBook(book) };
}

/* ================================================================= exécution */

export interface StepOutcome {
  status: "done" | "skipped" | "failed" | "paused_quota";
  /** Vrai si l'étape a été REJOUÉE depuis son artefact au lieu d'être repayée. */
  reused: boolean;
  message?: string;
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

  // ---------------------------------------------------------- étapes mécaniques
  if (step.promptKey === undefined) {
    await markStep(prisma, runId, step.key, "running");
    const resultat = await runMechanicalStep(deps, runId, step, ctx, bookId);
    await markStep(prisma, runId, step.key, "done", { output: resultat });
    return { status: "done", reused: false };
  }

  const template = deps.templates.get(step.promptKey);
  if (template === undefined) {
    // Un gabarit absent n'est pas un contretemps : c'est le catalogue qui ment sur lui-même.
    await markStep(prisma, runId, step.key, "failed", {
      error: `Gabarit « ${step.promptKey} » introuvable dans le catalogue.`,
      incrementAttempt: true,
    });
    return { status: "failed", reused: false, message: `gabarit ${step.promptKey} introuvable` };
  }

  // ------------------------------------------------------------- idempotence
  const values = resolveVariables(template.variables, ctx);
  const inputHash = computeInputHash(step.key, values);
  const existant = await prisma.stepState.findUnique({
    where: { runId_stepKey: { runId, stepKey: step.key } },
    select: { status: true, inputHash: true, output: true },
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

  await markStep(prisma, runId, step.key, "running", { inputHash, incrementAttempt: true });

  // ------------------------------------------------- compilation + VÉRIF-PROMPTS
  const compiled = specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2"));
  const issues = lintPrompt(template, compiled, {
    language: (step.locale ?? "fr") === "fr" ? "fr" : "en",
    knownSchemas: Object.keys(PROMPT_OUTPUT_SCHEMAS),
  });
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
    await markStep(prisma, runId, step.key, "failed", { error: `VÉRIF-PROMPTS — ${message}` });
    return { status: "failed", reused: false, message };
  }

  const outputSchema = PROMPT_OUTPUT_SCHEMAS[template.outputSchema];
  if (outputSchema === undefined) {
    await markStep(prisma, runId, step.key, "failed", {
      error: `Schéma de sortie « ${template.outputSchema} » introuvable au registre.`,
    });
    return { status: "failed", reused: false, message: "schéma de sortie introuvable" };
  }

  // ------------------------------------------------------------------- appel
  const result = await deps.gateway.run({
    promptKey: template.key,
    compiled: compiled.content,
    model: template.model,
    outputSchema,
    tools: toolsFor(template.key),
    meta: { runId, stepKey: step.key, context: `run ${runId} — étape ${step.key}` },
    priority: "background",
  });

  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      // Le quota n'est PAS un échec de l'étape : elle repart telle quelle à la reprise.
      // La compter comme ratée la rapprocherait des trois tentatives de docs/06 §5 pour une
      // raison qui ne lui appartient pas.
      await markStep(prisma, runId, step.key, "pending", { error: null });
      return {
        status: "paused_quota",
        reused: false,
        message: result.failure.message,
      };
    }
    await markStep(prisma, runId, step.key, "failed", { error: result.failure.message });
    return { status: "failed", reused: false, message: result.failure.message };
  }

  // ------------------------------------------------------------- persistance
  try {
    const artifactRef = await persistStepOutput({
      prisma,
      bookId,
      step,
      template,
      output: result.data,
      locale: step.locale ?? "fr",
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
    await markStep(prisma, runId, step.key, "failed", {
      error: `Persistance de ${step.key} : ${errorMessage(error)}`,
    });
    return { status: "failed", reused: false, message: errorMessage(error) };
  }

  return { status: "done", reused: false };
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
  switch (step.key) {
    case "VERIF-PROMPTS:linter":
      return lintTousLesPrompts(deps, ctx);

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
        language: (step.locale ?? "fr") === "fr" ? "fr" : "en",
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
  return { controles, defauts: 0 };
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
      version: 1,
      compiled: specialiser(compilePrompt(template, { values }), specialisations),
    });
  }

  const content = buildSnapshot(entries, {
    lint: { ok: true, errors: [], warnings: [] },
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
  if (ctx.glossary.length < seuil) {
    return { genere: false, termes: ctx.glossary.length, seuil };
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
      content: input.content,
      wordCount: pivotWordCount(input.content),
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
