/**
 * LA BOUCLE DE CORRECTION NATIVE (docs/12 §1.4).
 *
 * Le document est explicite : « tout calque du français est cité ET RÉÉCRIT ». La chaîne ne
 * tenait que la première moitié. `T4:en` jugeait, refusait, et le moteur relançait l'étape —
 * c'est-à-dire relançait le JUGE sur un manuscrit que personne n'avait touché entre-temps.
 * Trois tentatives de dés : mesuré sur le run du 2026-08-11, 6.4 → 7.4 → 6.4 → 6.3, puis
 * échec définitif. Aucune de ces tentatives n'a corrigé une ligne.
 *
 * La boucle rétablit l'alternance que le Tribunal français applique depuis toujours : juger,
 * corriger, rejuger. Le correcteur est T3 — l'harmonisateur global de la version anglaise —
 * nourri des reproches du juge. Ce n'est pas un détournement : T3 rend déjà des corrections
 * ANCRÉES sur le manuscrit anglais entier, avec vérification d'intégrité des balises, et son
 * métier est précisément d'unifier une langue sur tout le livre. Un juge cite UNE occurrence
 * d'un tic qui en compte trente ; seul un passeur global peut les atteindre toutes.
 */

import { BookForgeError, PROMPT_OUTPUT_SCHEMAS } from "@bookforge/shared";
import { compilePrompt } from "@bookforge/prompts";
import { resolveVariables, type PieceEcrite, type RunContext } from "./context";
import { specialiser, type ExecutorDeps } from "./execute";
import { appliquerHarmonisationEn, enregistrerVerdictNatif } from "./persist";

/**
 * Deux corrections au plus, donc trois lectures du juge.
 *
 * La borne est celle du Tribunal français (docs/06 §2, « boucle 1..3 ») et pour la même
 * raison : au-delà, une note qui ne monte plus ne signale pas un correcteur qui manque de
 * tours, mais un désaccord de fond qu'un humain doit trancher. La sortie est alors
 * l'arbitrage habituel, jamais un livre anglais publié parce que la boucle a fatigué.
 */
export const CORRECTIONS_NATIVES_MAX = 2;

export interface JugeNatifResult {
  passed: boolean;
  score: number;
  /** Nombre de corrections RÉELLEMENT appliquées — zéro si le juge a passé du premier coup. */
  corrections: number;
  /** Vrai si le passage vient d'un arbitrage humain déjà rendu (ADR-9). */
  arbitrated: boolean;
}

/**
 * Les reproches servis au correcteur, réduits à ce dont il se sert.
 *
 * Le verdict complet porte aussi la note, le ressenti du lecteur natif et la comptabilité par
 * critère : rien de tout cela ne guide une correction, et tout cela gonfle un prompt qui
 * contient déjà le manuscrit anglais entier. C'est la leçon de D-054, payée trois fois dans
 * ce dépôt — un prompt trop gros ne rend pas une réponse moins bonne, il ne rend RIEN.
 */
function chargesServies(charges: readonly unknown[]): unknown[] {
  return charges.map((charge) => {
    const c = charge as Record<string, unknown>;
    return { kind: c.kind, quote: c.quote, location: c.location, why: c.why, rewrite: c.rewrite };
  });
}

/** Compile, appelle, et refuse de confondre un quota fermé avec un échec de l'étape. */
async function appelerGabarit(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  promptKey: string,
  stepKey: string,
  locales: Readonly<Record<string, string>>,
): Promise<unknown> {
  const template = deps.templates.get(promptKey);
  if (template === undefined) {
    throw new BookForgeError("CONFIG_INVALID", `Gabarit ${promptKey} introuvable au catalogue.`, {
      promptKey,
    });
  }
  const schema = PROMPT_OUTPUT_SCHEMAS[template.outputSchema];
  if (schema === undefined) {
    throw new BookForgeError("CONFIG_INVALID", `Schéma de sortie introuvable pour ${promptKey}.`, {
      promptKey,
    });
  }

  // Les variables propres à la boucle remplacent celles de la table du contexte — comme les
  // passes W le font pour le texte courant du chapitre.
  const standard = resolveVariables(
    template.variables.filter((name) => !(name in locales)),
    ctx,
  );
  const compiled = specialiser(
    compilePrompt(template, { values: { ...standard, ...locales } }),
    ctx.outputs.get("S2"),
  );
  deps.log.info(
    { runId, stepKey, promptChars: compiled.content.length },
    "juge natif : appel passerelle",
  );

  const result = await deps.gateway.run({
    promptKey,
    compiled: compiled.content,
    model: template.model,
    outputSchema: schema,
    meta: { runId, stepKey, context: `Boucle native — ${stepKey}` },
    priority: "background",
  });
  if (!result.ok) {
    if (result.failure.kind === "quota_exhausted") {
      throw new BookForgeError(
        "LLM_QUOTA_REACHED",
        `Quota atteint pendant ${stepKey} : ${result.failure.message}`,
        { stepKey, promptKey },
      );
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `${stepKey} a échoué : ${result.failure.kind} — ${result.failure.message}`,
      { stepKey, promptKey },
    );
  }
  return result.data;
}

/**
 * `T4:<locale>` — juger, corriger, rejuger, jusqu'au passage ou à l'arbitrage.
 *
 * L'idempotence de la reprise : un verdict natif ARBITRÉ vaut passage (ADR-9). Sans cette
 * lecture, une reprise après arbitrage rejugerait le manuscrit et pourrait le refuser à
 * nouveau — la décision humaine serait payée puis ignorée, ce qui est arrivé au juge de
 * couverture avant qu'il apprenne à relire les siennes.
 */
export async function runJugeNatif(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  locale: string,
): Promise<JugeNatifResult> {
  const { prisma } = deps;

  const arbitre = await prisma.verdict.findFirst({
    where: {
      runId,
      judgeKey: "T4-juge-natif",
      targetId: `manuscrit:${locale}`,
      humanOverride: true,
    },
    orderBy: { createdAt: "desc" },
    select: { score: true },
  });
  if (arbitre !== null) {
    deps.log.info({ runId, locale }, "juge natif : verdict arbitré relu, la branche repart");
    return { passed: true, score: arbitre.score, corrections: 0, arbitrated: true };
  }

  let pieces: readonly PieceEcrite[] = ctx.pieces;
  let corrections = 0;
  let derniereNote = 0;

  for (let tour = 1; ; tour += 1) {
    const jugement = await appelerGabarit(
      deps,
      runId,
      { ...ctx, pieces },
      "T4-juge-natif",
      `T4:${locale}:tour:${tour}`,
      {},
    );
    const verdict = await enregistrerVerdictNatif({
      prisma,
      runId,
      output: jugement,
      locale,
      loop: tour,
    });
    derniereNote = verdict.score;
    if (verdict.passed) {
      return { passed: true, score: verdict.score, corrections, arbitrated: false };
    }
    if (tour > CORRECTIONS_NATIVES_MAX) break;

    deps.log.info(
      { runId, locale, tour, note: verdict.score, charges: verdict.charges.length },
      "juge natif : refus — passe de correction",
    );

    const rapport = await appelerGabarit(
      deps,
      runId,
      { ...ctx, pieces },
      "T3-harmonisateur-en",
      `T3:${locale}:correction:${tour}`,
      { nativeCharges: JSON.stringify(chargesServies(verdict.charges), null, 1) },
    );

    const applique = await appliquerHarmonisationEn({
      prisma,
      bookId: ctx.bookId,
      output: rapport,
      locale,
      pieces,
    });
    if (applique.type === "none") {
      /**
       * Une correction déclenchée par un refus qui ne change RIEN condamne le tour suivant à
       * relire le même texte et à le refuser pour les mêmes raisons. Le dire tout de suite
       * économise un jugement complet et, surtout, nomme la vraie panne — le correcteur n'a
       * pas su ancrer ses citations — là où un troisième refus ferait accuser le juge.
       */
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Correction native ${locale} (tour ${String(tour)}) : aucune correction applicable ` +
          `alors que le juge refuse à ${String(verdict.score)} — rien ne changerait au tour suivant.`,
        { runId, locale },
      );
    }
    corrections += 1;

    // Le juge du tour suivant doit lire le texte CORRIGÉ. Les pièces viennent de la base
    // plutôt que d'un assemblage en mémoire : c'est le manuscrit tel qu'il sera fabriqué.
    pieces = await relirePieces(deps, ctx, locale);
  }

  throw new BookForgeError(
    "LLM_OUTPUT_INVALID",
    `T4-juge-natif refuse le manuscrit ${locale} (note ${String(derniereNote)}) après ` +
      `${String(corrections)} correction(s) : arbitrage humain requis.`,
    { runId, locale },
  );
}

/** Les pièces de la locale, relues en base après une passe de correction. */
async function relirePieces(
  deps: ExecutorDeps,
  ctx: RunContext,
  locale: string,
): Promise<PieceEcrite[]> {
  const chapitres = await deps.prisma.chapter.findMany({
    where: { bookId: ctx.bookId, language: locale },
    orderBy: { position: "asc" },
    select: {
      position: true,
      kind: true,
      title: true,
      currentVersion: { select: { content: true, wordCount: true, summary: true } },
    },
  });
  return (
    chapitres
      // Un chapitre sans version courante n'a pas de texte : le servir au juge lui ferait
      // relire un manuscrit troué, et le trou passerait pour une faute de traduction.
      .filter((chapitre) => chapitre.currentVersion !== null)
      .map((chapitre) => ({
        position: chapitre.position,
        kind: chapitre.kind,
        title: chapitre.title,
        content: chapitre.currentVersion?.content ?? "",
        wordCount: chapitre.currentVersion?.wordCount ?? 0,
        summary: chapitre.currentVersion?.summary ?? null,
      }))
  );
}
