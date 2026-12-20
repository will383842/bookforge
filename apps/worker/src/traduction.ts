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
import { erreurQuota } from "./arret-argent";
import { exigerPromptConforme, specialiser, type ExecutorDeps } from "./execute";
import { appliquerHarmonisationEn, enregistrerVerdictNatif } from "./persist";
import { cleCorrectionNative, cleTourNatif } from "./cles-etapes";
import { mettreEnPauseSiEnCours } from "./run";

/**
 * Deux corrections ACQUISES, donc trois lectures du juge.
 *
 * La borne est celle du Tribunal français (docs/06 §2, « boucle 1..3 ») et pour la même
 * raison : au-delà, une note qui ne monte plus ne signale pas un correcteur qui manque de
 * tours, mais un désaccord de fond qu'un humain doit trancher. La sortie est alors
 * l'arbitrage habituel, jamais un livre anglais publié parce que la boucle a fatigué.
 */
export const CORRECTIONS_NATIVES_MAX = 2;

/**
 * Le plafond DUR, quand la note monte encore.
 *
 * La justification de la borne ci-dessus est conditionnelle — « une note QUI NE MONTE
 * PLUS » — et le code ne vérifiait jamais la condition. Le run 7 a payé l'écart : le juge
 * natif est monté 7,0 → 7,2 → 8,1, sans un seul reproche majeur au dernier tour, et la
 * boucle a rendu le livre à l'humain parce qu'elle comptait les tours au lieu de lire la
 * courbe. Un tour de plus valait mieux qu'un arbitrage.
 *
 * Au-delà de ce plafond, l'arbitrage reprend ses droits même si la courbe montait encore :
 * le quota est partagé avec tout ce qui tourne sur la machine (docs/05 §3), et une montée
 * qui a besoin de cinq lectures est un désaccord de fond déguisé en progrès.
 */
export const CORRECTIONS_NATIVES_PLAFOND = 4;

/**
 * Le gain qui achète un tour supplémentaire.
 *
 * Mesuré au-dessus du bruit du juge, pas en dessous : sur un texte INCHANGÉ, un juge de ce
 * dépôt varie de plus d'un point d'une lecture à l'autre. Un seuil trop bas ferait donc
 * financer du hasard par le quota. Une correction qui rapporte au moins un demi-point a,
 * elle, mordu sur le texte.
 */
export const GAIN_MINIMAL = 0.5;

/**
 * Reste-t-il un tour à jouer après ce refus ?
 *
 * Les deux premières corrections sont dues — c'est la borne historique. Les suivantes se
 * gagnent : il faut que la correction précédente ait fait monter la note pour de bon, et
 * le plafond dur ferme la porte dans tous les cas.
 */
/**
 * LES TERMES QUE LE JUGE A CITÉS, calculés plutôt qu'appréciés.
 *
 * Première version : la règle du gabarit laissait l'harmonisateur décider si un terme était
 * « assez » contesté pour être rouvert. Sa réponse réelle sur le run 7 : « Judge called "the
 * move" strange-sounding […] but never states the term is incomprehensible, industrial, or
 * unusable as a common noun, nor offers a replacement. Below the rule-11 bar. » Il exigeait
 * du juge les mots exacts de la règle, et gardait le terme que le juge venait de refuser.
 *
 * Un croisement de chaînes n'a pas cette timidité : un reproche dont la citation porte un
 * terme figé conteste ce terme, point. Le modèle garde ce qu'il sait faire — trouver un
 * meilleur mot — et perd ce qu'il faisait mal : s'autoriser à le faire.
 */
export function termesContestes(
  glossaire: readonly { source: string; target: string }[],
  charges: readonly unknown[],
): { source: string; target: string; citation: string }[] {
  const contestes: { source: string; target: string; citation: string }[] = [];
  for (const paire of glossaire) {
    // Aux FRONTIÈRES DE MOT : « disk » ne doit pas se reconnaître dans « two disks », sans
    // quoi un reproche qui ne parle pas du terme rouvrirait quand même la bible.
    const echappe = paire.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const motif = new RegExp(`(?<![\\w])${echappe}(?![\\w])`, "i");
    for (const brute of charges) {
      const charge = brute as { quote?: unknown; why?: unknown };
      const citation = typeof charge.quote === "string" ? charge.quote : "";
      const pourquoi = typeof charge.why === "string" ? charge.why : "";
      if (motif.test(`${citation} ${pourquoi}`)) {
        contestes.push({ source: paire.source, target: paire.target, citation });
        break;
      }
    }
  }
  return contestes;
}

/** Les termes contestés, tels que l'harmonisateur les lit dans son prompt. */
function libelleContestes(
  contestes: readonly { source: string; target: string; citation: string }[],
): string {
  if (contestes.length === 0) {
    return "AUCUN terme du glossaire n'est cité par les reproches de ce tour — n'en rouvre aucun.";
  }
  return contestes
    .map(
      (terme) =>
        `- « ${terme.target} » (figé pour « ${terme.source} ») — cité par le juge dans : ` +
        `« ${terme.citation.slice(0, 160)} »`,
    )
    .join("\n");
}

/** Le glossaire figé par T1, relu depuis la sortie de l'étape. */
async function glossaireFige(
  deps: ExecutorDeps,
  runId: string,
  locale: string,
): Promise<{ source: string; target: string }[]> {
  const etape = await deps.prisma.stepState.findFirst({
    where: { runId, stepKey: `T1:${locale}` },
    select: { output: true },
  });
  const paires = (etape?.output as { glossary?: unknown } | null)?.glossary;
  if (!Array.isArray(paires)) return [];
  const propres: { source: string; target: string }[] = [];
  for (const brute of paires) {
    const paire = brute as { source?: unknown; target?: unknown; arbitre?: unknown };
    // Un concept déjà ré-arbitré n'est plus contestable : il ne figure pas dans la liste
    // remise à l'harmonisateur, et il n'achète plus de tour. Une chance, pas un ballottage.
    if (paire.arbitre === true) continue;
    if (typeof paire.source === "string" && typeof paire.target === "string") {
      propres.push({ source: paire.source, target: paire.target });
    }
  }
  return propres;
}

export function encoreUnTour(tour: number, gain: number, termesRouvrables = 0): boolean {
  if (tour <= CORRECTIONS_NATIVES_MAX) return true;
  if (tour > CORRECTIONS_NATIVES_PLAFOND) return false;
  /*
   * Un refus qui NOMME un terme figé n'est pas une impasse : c'est une correction jamais
   * tentée. Mesuré sur le run 7 — la boucle s'arrêtait sur un jugement, donc les reproches
   * du DERNIER tour ne partaient jamais en correction, et c'est précisément au dernier tour
   * que le juge écrivait « on annonce un nom et on livre une paraphrase ». Une note qui
   * stagne pendant qu'un correctif mécanique reste sur la table ne mesure pas un désaccord
   * de fond, seulement un tour qui manque.
   */
  if (termesRouvrables > 0) return true;
  return gain >= GAIN_MINIMAL;
}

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
  exigerPromptConforme(template, compiled, stepKey);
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
      throw erreurQuota(
        `Quota atteint pendant ${stepKey} : ${result.failure.message}`,
        { stepKey, promptKey },
        result.failure,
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
      cleTourNatif(locale, tour),
      {},
    );
    const verdict = await enregistrerVerdictNatif({
      prisma,
      runId,
      output: jugement,
      locale,
      loop: tour,
    });
    // Le gain de la correction précédente : c'est lui qui achète les tours au-delà de la
    // borne acquise. Au premier tour il n'y a rien à comparer — la borne suffit.
    const gain = tour === 1 ? 0 : verdict.score - derniereNote;
    derniereNote = verdict.score;
    if (verdict.passed) {
      return { passed: true, score: verdict.score, corrections, arbitrated: false };
    }

    // Calculés AVANT la décision de continuer : un terme figé que le refus cite est un
    // correctif mécanique encore disponible, et il vaut un tour de plus.
    const contestes = termesContestes(await glossaireFige(deps, runId, locale), verdict.charges);
    if (!encoreUnTour(tour, gain, contestes.length)) break;

    deps.log.info(
      {
        runId,
        locale,
        tour,
        note: verdict.score,
        gain,
        charges: verdict.charges.length,
        termesContestes: contestes.map((t) => t.target),
      },
      "juge natif : refus — passe de correction",
    );

    const rapport = await appelerGabarit(
      deps,
      runId,
      { ...ctx, pieces },
      "T3-harmonisateur-en",
      cleCorrectionNative(locale, tour),
      {
        nativeCharges: JSON.stringify(chargesServies(verdict.charges), null, 1),
        contestedTerms: libelleContestes(contestes),
      },
    );

    const applique = await appliquerHarmonisationEn({
      prisma,
      runId,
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

  /**
   * BOUCLE ÉPUISÉE : c'est un DÉSACCORD, pas une panne (docs/08 §2.3, ADR-9).
   *
   * Ce bloc levait `LLM_OUTPUT_INVALID` — une erreur ordinaire — tout en écrivant « arbitrage
   * humain requis » dans son message. Le moteur mettait donc le run en `failed` et l'étape en
   * `failed` : l'anglais n'était jamais fabriqué, et l'écran annonçait une panne là où le
   * produit voulait poser une question. Le Tribunal, lui, traite exactement le même
   * événement en gelant le run — même document, même règle, deux comportements.
   *
   * Les deux bouts de l'arbitrage existaient déjà : `Verdict.humanOverride` en base, la
   * commande `arbitrate-verdict` dans le worker, et en tête de cette boucle la relecture du
   * verdict arbitré (« la branche repart »). Seul le maillon du milieu manquait — celui qui
   * met le run en attente au lieu de le tuer.
   *
   * `ARBITRATION_REQUIRED` est le code que le moteur distingue déjà d'un échec : l'étape
   * redevient `pending`, la tentative est rendue, et la reprise relira le verdict arbitré
   * sans repayer une seule des étapes acquises.
   */
  const juges = ["T4-juge-natif"];
  deps.log.warn(
    { runId, locale, note: derniereNote, corrections },
    "juge natif : non-convergence — arbitrage humain requis",
  );
  await mettreEnPauseSiEnCours(
    prisma,
    runId,
    "paused_user",
    `Arbitrage humain requis sur le manuscrit ${locale} : ${juges.join(", ")} refuse à ` +
      `${String(derniereNote)} après ${String(corrections)} correction(s) (docs/08 §2.3).`,
  );
  throw new BookForgeError(
    "ARBITRATION_REQUIRED",
    `T4-juge-natif refuse le manuscrit ${locale} (note ${String(derniereNote)}) après ` +
      `${String(corrections)} correction(s) : arbitrage humain requis.`,
    { runId, locale, failedJudges: juges, score: derniereNote },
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
