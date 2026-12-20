/**
 * Le Tribunal branché au pipeline (docs/06 §2, docs/08).
 *
 * Quatre exécuteurs vivent ici : la boucle qualité par chapitre, le re-jugement sur diff
 * (N.5), le double jury final, et le banc d'essai. La MÉCANIQUE (grilles, citations,
 * bornes, décisions) vit dans `@bookforge/tribunal` et est pure ; ce fichier lit la base,
 * appelle, et écrit — rien d'autre.
 *
 * Traçabilité (docs/04) : chaque appel de juge est journalisé par la passerelle avec le
 * `stepKey` au format du dossier — `J6:chapitre:4:boucle:2` — et chaque verdict devient
 * une ligne `Verdict`. Le `StepState` porte l'étape ORCHESTRATRICE (`TRIBUNAL:chapitre:4`) :
 * les boucles sont dynamiques et le plan est figé au lancement (D-023 §1) — la granularité
 * fine est dans `Verdict` et dans le journal, pas dans des étapes créées à la volée.
 */

import { remarquesPour, texteAvecRemarques } from "./remarques";
import {
  BookForgeError,
  PHRASE_ARBITRAGE,
  PROMPT_OUTPUT_SCHEMAS,
  judgeRubricSchema,
  type JudgeRubric,
  type MoldConfig,
  type ReadabilityMetrics as SharedReadabilityMetrics,
} from "@bookforge/shared";
import {
  calibrationFileSegments,
  getPaths,
  normaliserTypographie,
  etatsDesJuges,
  suiteApresAccord,
  verdictsArbitrables,
} from "@bookforge/shared";
import {
  DEFAULT_READABILITY_BOUNDS,
  MAX_JUDGE_LOOPS,
  buildBenchJudgeText,
  buildQualityReport,
  buildTestedModels,
  checkReadability,
  createBenchRunners,
  decideLoop,
  measureReadability,
  passForJudge,
  runBench,
  runJudge,
  tightenBounds,
  type BenchCase,
  type TestRunner,
  type JudgeInfo,
  type ReadabilityMetrics,
  type RewritePass,
  type VerdictView,
} from "@bookforge/tribunal";
import { existsSync, readFileSync } from "node:fs";
import { compilePrompt } from "@bookforge/prompts";
import { loadProviderKeys } from "@bookforge/llm";
import type { PrismaClient } from "@bookforge/db";
import {
  phraseSeuilHistoire,
  resolveVariables,
  seuilHistoire,
  type PieceEcrite,
  type RunContext,
} from "./context";
import { appliquerEditions, exigerApplication, type AnchoredEdit } from "./edits";
import { erreurQuota } from "./arret-argent";
import {
  avecBloc,
  exigerPromptConforme,
  specialiser,
  upsertPiece,
  type ExecutorDeps,
} from "./execute";
import { consignesClarte } from "./clarte/consignes";
import { nomAuteurAffiche } from "./clarte/controles-marque";
import {
  JUGES_CHAPITRE_ANCIENS,
  JUGES_CHAPITRE_CLARTE,
  contexteDuJugeClarte,
  decideLoopClarte,
  empreinteTexte,
  estClarte,
  jugesDuChapitre,
  passeDuJuge,
  verdictCompte,
} from "./clarte/juges";
import {
  cleBancJ16,
  cleJugeChapitre,
  cleJugeDeLangue,
  cleJugeJ16,
  cleJugeJury2,
  cleJugePieces,
  cleJugeRejugement,
  clePasseChapitre,
  clePassePiece,
} from "./cles-etapes";
import { markRun } from "./run";

/* ============================================================== les juges actifs */

/** Juges de CHAPITRE : `JUGES_CHAPITRE_ANCIENS` (clarte/juges.ts) ; `jugesDuChapitre` choisit selon l'option. */
const CHAPTER_JUDGES = JUGES_CHAPITRE_ANCIENS;

/** Double jury final (docs/08 §2.4) + les juges du manuscrit complet (docs/08 §3). */
const DOUBLE_JURY_JUDGES = [
  "J1-enfant",
  "J4-coherence",
  "J6-ennui",
  "J7-originalite",
  "J14-transformation",
  "J15-tension",
] as const;
const MANUSCRIPT_EXTRA_JUDGES = ["J5-anti-redondance", "J17-fluidite", "J13-buzz"] as const;

/** Juges fiction — remplacent J1/J3/J14 quand le moule est fiction (docs/08 §1). */
const FICTION_JUDGES = [
  "J-F1-intrigue",
  "J-F2-personnages",
  "J-F3-continuite",
  "J-F4-emotion",
  "J-F5-prose",
] as const;

/** Tous les juges que ce fichier peut appeler : sert au test qui range leurs clés par langue. */
export const CLES_DE_JUGES: readonly string[] = [
  ...new Set<string>([
    ...CHAPTER_JUDGES,
    ...DOUBLE_JURY_JUDGES,
    ...MANUSCRIPT_EXTRA_JUDGES,
    ...FICTION_JUDGES,
  ]),
];

interface ActiveJudge extends JudgeInfo {
  threshold: number;
}

/**
 * Charge les juges actifs pour une salve, moule appliqué (docs/08 §1) : `active: false`
 * retire, `threshold` surcharge, `blocking` surcharge. Le moule fiction REMPLACE J1/J3/J14
 * par J-F1..J-F5 — il ne les cumule pas.
 */
async function loadJudges(
  prisma: PrismaClient,
  keys: readonly string[],
  mold: MoldConfig,
  locale: string,
  /** Faux en `clarte-1` : la liste n'a ni J1, ni J3, ni J14 à remplacer par les juges fiction. */
  substituerFiction = true,
): Promise<ActiveJudge[]> {
  let voulu = [...keys];
  if (mold.fiction && substituerFiction) {
    voulu = voulu.filter(
      (key) => !["J1-enfant", "J3-exactitude", "J14-transformation"].includes(key),
    );
    voulu.push(...FICTION_JUDGES);
  }

  const overrides = new Map(mold.judges.map((judge) => [judge.judgeKey, judge]));
  const actifs = voulu.filter((key) => overrides.get(key)?.active !== false);

  const lignes = await prisma.judgeDefinition.findMany({
    where: { key: { in: actifs }, language: locale },
  });
  const parCle = new Map(lignes.map((ligne) => [ligne.key, ligne]));

  const juges: ActiveJudge[] = [];
  const manquants: string[] = [];
  for (const key of actifs) {
    const ligne = parCle.get(key);
    if (ligne === undefined) {
      manquants.push(key);
      continue;
    }
    const rubric: JudgeRubric = judgeRubricSchema.parse(ligne.rubric);
    const override = overrides.get(key);
    juges.push({
      key: ligne.key,
      language: ligne.language,
      name: ligne.name,
      rubric,
      blocking: override?.blocking ?? ligne.blocking,
      threshold: override?.threshold ?? rubric.threshold,
    });
  }
  if (manquants.length > 0) {
    // Un juge attendu et absent des seeds n'est pas un juge optionnel : c'est un Tribunal
    // amputé qui jugerait moins sévèrement SANS LE DIRE — le contraire de docs/08.
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Juge(s) introuvable(s) en base (${locale}) : ${manquants.join(", ")}. Les seeds ont-ils tourné ?`,
      { manquants, locale },
    );
  }
  return juges;
}

/* ================================================================ cibles jugées */

/** Extraits d'étalonnage autorisés (N.7) : les sample texts du persona, s'il en a. */
function calibrationExcerpts(ctx: RunContext): string[] {
  const samples = ctx.persona.sampleTexts;
  if (!Array.isArray(samples)) return [];
  return samples
    .map((sample) =>
      typeof sample === "string" ? sample : ((sample as { text?: unknown }).text ?? ""),
    )
    .filter((text): text is string => typeof text === "string" && text.length > 0)
    .slice(0, 2);
}

/** Le contrat de lecture (S5), tel que produit — la promesse contre laquelle on juge. */
function readingContract(ctx: RunContext): string | undefined {
  const s5 = ctx.outputs.get("S5");
  return s5 === undefined ? undefined : JSON.stringify(s5, null, 2);
}

/**
 * Les coutures inter-chapitres pour J17 (docs/08 §1) : « chaque paire (fin du chapitre N +
 * début du chapitre N+1) ». 300 mots de part et d'autre — assez pour juger la transition,
 * pas assez pour rejuger les chapitres.
 */
export function buildSeams(chapitres: readonly PieceEcrite[]): string {
  const morceaux: string[] = [];
  for (let i = 0; i < chapitres.length - 1; i += 1) {
    const courant = chapitres[i];
    const suivant = chapitres[i + 1];
    /* c8 ignore next — bornes de la boucle. */
    if (courant === undefined || suivant === undefined) continue;
    const fin = dernierMots(courant.content, 300);
    const debut = premiersMots(suivant.content, 300);
    morceaux.push(
      `## Couture ${i + 1} : « ${courant.title} » → « ${suivant.title} »\n### Fin du chapitre ${i + 1}\n${fin}\n### Début du chapitre ${i + 2}\n${debut}`,
    );
  }
  return morceaux.join("\n\n");
}

function dernierMots(texte: string, n: number): string {
  const mots = texte.split(/\s+/);
  return mots.slice(Math.max(0, mots.length - n)).join(" ");
}

function premiersMots(texte: string, n: number): string {
  return texte.split(/\s+/).slice(0, n).join(" ");
}

/**
 * Le manuscrit assemblé pour le double jury — chapitres en ordre MÉLANGÉ (docs/08 §2.4).
 *
 * Le « mélange » est un RENVERSEMENT, et ce choix est délibéré : docs/16 exige un Livre
 * d'Or comparable à des golden files, et `Math.random()` rendrait chaque exécution
 * différente. Un ordre renversé casse toute lecture linéaire — c'est ce que le re-test de
 * cohérence demande — tout en restant reproductible.
 */
export function buildShuffledManuscript(pieces: readonly PieceEcrite[]): string {
  return [...pieces]
    .sort((a, b) => b.position - a.position)
    .map((piece) => `## ${piece.title}\n\n${piece.content}`)
    .join("\n\n");
}

function exigerVerdict(
  outcome: { ok: boolean; failureKind?: string; failure?: string; motifGarde?: string },
  quoi: string,
): void {
  if (outcome.ok) return;
  if (outcome.failureKind === "quota_exhausted") {
    // Le quota n'est pas un échec du Tribunal : le run doit se mettre en PAUSE et reprendre
    // là où la salve s'est arrêtée (docs/06 §5). Les verdicts déjà rendus de la salve sont
    // en base ; à la reprise, la boucle repart de la dernière boucle INCOMPLÈTE et les juges
    // déjà passés de cette boucle sont rejoués — le mock et l'idempotence par verdict
    // rendent ce rejeu sans double paiement réel côté fixtures ; côté production, c'est le
    // prix d'une salve interrompue, borné à une boucle.
    throw erreurQuota(`Quota atteint pendant ${quoi}.`, { quoi }, { motif: outcome.motifGarde });
  }
  throw new BookForgeError(
    "LLM_OUTPUT_INVALID",
    `${quoi} : ${outcome.failure ?? "verdict inexploitable"}`,
    { quoi },
  );
}

/* ========================================================= la boucle de chapitre */

export interface TribunalResult {
  converged: boolean;
  loops: number;
  readability: ReadabilityMetrics;
  readabilityBreaches: string[];
  verdictsRendered: number;
  /** Juges bloquants encore en refus — vide si convergé. */
  failedJudges: string[];
  /** Vrai si la convergence vient d'un arbitrage humain déjà rendu (ADR-9). */
  arbitrated: boolean;
}

/**
 * La boucle qualité d'UN chapitre (docs/06 §2) :
 *
 *   garde-fou de lisibilité → [W3 hors boucle si hors bornes] →
 *   boucle 1..3 : juges en salve → convergé ? sinon W1/W2/W3 ciblées → re-juges →
 *   non-convergence → arbitrage humain (docs/08 §2.3), run gelé.
 *
 * L'idempotence de la REPRISE : les verdicts déjà rendus pour ce chapitre sont relus au
 * démarrage. Si la dernière boucle a convergé (ou été arbitrée), rien n'est repayé.
 */
export async function runChapterTribunal(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  chapterIndex: number,
): Promise<TribunalResult> {
  const { prisma, gateway, log } = deps;
  const locale = ctx.step.locale ?? "fr";
  const chapitre = pieceDuChapitre(ctx, chapterIndex);
  const targetId = `chapitre:${chapterIndex}`;
  // Journal de position : deux pendaisons silencieuses de 15+ minutes ont coûté une nuit
  // (2026-08-11) faute de savoir OÙ le Tribunal en était. Une ligne par jalon.
  log.info({ runId, targetId }, "tribunal : entrée");

  // ------------------------------------------------- garde-fou de lisibilité (§1 bis)
  const clarte = estClarte(ctx.options);
  let texte = chapitre.content;
  const bounds = ctx.mold.judges.some((j) => j.judgeKey === "J1-enfant" && (j.threshold ?? 0) > 8.5)
    ? tightenBounds(DEFAULT_READABILITY_BOUNDS)
    : DEFAULT_READABILITY_BOUNDS;

  // `clarte-1` : l'accord de Will vaut pour le texte QU'IL A VU, avant que quoi que ce soit
  // (W3 d'entrée compris) ne le touche. Il tombe si le texte change ensuite (PR 64, point 1).
  if (clarte) {
    const accorde = await reprendreSurAccord(deps, runId, ctx, targetId, texte);
    if (accorde !== undefined) {
      const lecture = checkReadability(
        measureReadability({
          content: texte,
          chapterPosition: chapitre.position,
          glossaryTerms: ctx.glossary,
        }),
        bounds,
      );
      return {
        ...accorde,
        readability: lecture.metrics,
        readabilityBreaches: lecture.breaches,
      };
    }
  }
  let lisibilite = checkReadability(
    measureReadability({
      content: texte,
      chapterPosition: chapitre.position,
      glossaryTerms: ctx.glossary,
    }),
    bounds,
  );
  // `clarte-1` : W3 d'entrée ne repart jamais sur un texte qu'elle a déjà traité (appel `ok` à
  // la clé d'entrée) ni sur un chapitre déjà entamé (un verdict existe : le réécrire périmerait
  // la boucle en cours). Le texte accepté par Will est sorti plus haut (PR 64, point 4).
  const w3DEntreeDejaFaite = clarte && (await w3DEntreeDejaTraitee(deps, runId, chapterIndex));
  if (!lisibilite.ok && !w3DEntreeDejaFaite) {
    // Hors bornes ⇒ W3 SANS consommer de boucle (docs/08 §1 bis) : trois allers-retours de
    // Tribunal sur un texte mécaniquement trop dense seraient trois allers-retours payés.
    log.info(
      { runId, chapterIndex, breaches: lisibilite.breaches },
      "lisibilité hors bornes : W3 déclenché hors boucle (docs/08 §1 bis)",
    );
    texte = await appliquerPasse(
      deps,
      runId,
      ctx,
      {
        piece: pieceDuChapitre(ctx, chapterIndex),
        cle: `chapitre:${chapterIndex}`,
        ctx: { ...ctx, step: { ...ctx.step, chapterIndex } },
      },
      "W3",
      0,
      texte,
      [],
    );
    lisibilite = checkReadability(
      measureReadability({
        content: texte,
        chapterPosition: chapitre.position,
        glossaryTerms: ctx.glossary,
      }),
      bounds,
    );
  }

  // `clarte-1` : cinq juges (quatre bloquants et le lecteur), sans substitution fiction.
  const juges = await loadJudges(prisma, jugesDuChapitre(ctx.options), ctx.mold, locale, !clarte);
  const passeDe = clarte ? passeDuJuge : passForJudge;
  const decider = clarte ? decideLoopClarte : decideLoop;
  // L'empreinte du texte À JUGER (après le garde-fou de lisibilité) : en `clarte-1`, un verdict
  // ne compte que pour ce texte-là (D-196).
  const empreinteCourante = empreinteTexte(texte);

  // -------------------------------------------------------- reprise / arbitrage
  //
  // La reprise est IDEMPOTENTE PAR JUGE, pas par boucle. Une pause quota peut couper une
  // salve en plein milieu : six juges ont parlé, six jamais. Considérer alors « dernière
  // boucle sans refus ⇒ convergé » vérifiait que personne n'avait dit non — pas que tout
  // le monde avait parlé : un Tribunal amputé de moitié, silencieusement, l'exact
  // contraire de docs/08. La boucle ci-dessous relit les verdicts existants de CHAQUE
  // boucle et ne rejoue que les juges qui manquent.
  const tousRendus = (
    await prisma.verdict.findMany({
      where: { runId, targetType: "chapter_version", targetId },
      orderBy: { loop: "asc" },
    })
  ).filter(
    // `clarte-1` : seuls comptent les verdicts des juges de la chaîne. Le re-jugement sur diff
    // (juges d'avant, boucle MAX + 1) ne consomme aucune boucle et ne peut pas, seul, provoquer
    // un arbitrage (PR 64, point 5) ; ses clés de juges ne sont pas celles de la chaîne. Les
    // relectures d'un texte retouché (3e passage, D1) portent des boucles au-delà de MAX.
    (verdict) => !clarte || juges.some((juge) => juge.key === verdict.judgeKey),
  );
  // Les verdicts qui COMPTENT pour ce texte. Ancienne chaîne : tous. Les autres restent
  // comptés dans `derniereBoucleTous` : un verdict périmé ne remet pas le compteur à zéro.
  const dejaRendus = tousRendus.filter((verdict) =>
    verdictCompte(verdict, empreinteCourante, ctx.options),
  );
  const derniereBoucle = dejaRendus.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  const derniereBoucleTous = tousRendus.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  const boucleComplete = (boucle: number): boolean => {
    const rendus = new Set(
      dejaRendus.filter((verdict) => verdict.loop === boucle).map((verdict) => verdict.judgeKey),
    );
    return juges.every((juge) => rendus.has(juge.key));
  };

  if (derniereBoucle > 0 && boucleComplete(derniereBoucle)) {
    const finals = dejaRendus.filter((verdict) => verdict.loop === derniereBoucle);
    const refusNonArbitres = finals.filter((verdict) => {
      const juge = juges.find((candidate) => candidate.key === verdict.judgeKey);
      return (juge?.blocking ?? false) && !verdict.passed && !verdict.humanOverride;
    });
    if (refusNonArbitres.length === 0) {
      // Convergé lors d'une exécution précédente — ou arbitré depuis (ADR-9). Ne rien
      // repayer est exactement le « zéro artefact dupliqué » de docs/06 §5.
      return {
        converged: true,
        loops: derniereBoucle,
        readability: lisibilite.metrics,
        readabilityBreaches: lisibilite.breaches,
        verdictsRendered: 0,
        failedJudges: [],
        arbitrated: finals.some((verdict) => verdict.humanOverride),
      };
    }
    if (derniereBoucle >= MAX_JUDGE_LOOPS) {
      // Trois boucles épuisées et des refus subsistent : on NE rejoue rien. L'arbitrage
      // humain est la seule sortie (docs/08 §2.3) — et certainement pas un 4e essai.
      await demanderArbitrage(
        deps,
        runId,
        targetId,
        refusNonArbitres.map((v) => v.judgeKey),
        derniereBoucleTous,
        // Une relecture du texte retouché (boucle au-delà de MAX) reste dite telle quelle (m5).
        clarte && derniereBoucle > MAX_JUDGE_LOOPS,
      );
      return {
        converged: false,
        loops: derniereBoucle,
        readability: lisibilite.metrics,
        readabilityBreaches: lisibilite.breaches,
        verdictsRendered: 0,
        failedJudges: refusNonArbitres.map((v) => v.judgeKey),
        arbitrated: false,
      };
    }
  }

  // ------------------------------------------ reprise : les passes de la boucle coupée
  //
  // Les passes vivent à la FIN d'une boucle. Une reprise qui entre « à la boucle
  // suivante » après une salve complète mais refusée SAUTE donc les réécritures : la
  // boucle n+1 rejuge un texte inchangé, et trois salves plus tard on demande à un humain
  // d'arbitrer un chapitre qu'on n'a jamais laissé se corriger (2026-08-11 — c'est arrivé,
  // deux fois). Les reproches sont en base (`Verdict.charges`) : on rejoue les passes de
  // la dernière boucle complète AVANT d'ouvrir la suivante.
  //
  // 4e passage, m2 : en `clarte-1`, un retour exact à un ancien texte (version restaurée, Will qui
  // remet l'ancien texte) donne des verdicts à jour d'une boucle antérieure alors que le compteur
  // est plus loin : les passes de cette boucle-là ne sont pas à rejouer. On ne rejoue que si la
  // dernière boucle du texte est aussi la dernière boucle tous textes confondus.
  if (
    derniereBoucle > 0 &&
    derniereBoucle < MAX_JUDGE_LOOPS &&
    (!clarte || derniereBoucle === derniereBoucleTous) &&
    boucleComplete(derniereBoucle)
  ) {
    const finals = dejaRendus.filter((verdict) => verdict.loop === derniereBoucle);
    const refusAReecrire = finals.filter((verdict) => {
      const juge = juges.find((candidate) => candidate.key === verdict.judgeKey);
      return (juge?.blocking ?? false) && !verdict.passed && !verdict.humanOverride;
    });
    if (refusAReecrire.length > 0) {
      log.info(
        { runId, targetId, boucle: derniereBoucle, refus: refusAReecrire.length },
        "tribunal : reprise — rejeu des passes de la boucle coupée",
      );
      const verdictsEchec = refusAReecrire.map((verdict) => ({
        judgeKey: verdict.judgeKey,
        payload: { charges: verdict.charges },
      }));
      const passes = new Set<RewritePass>();
      for (const verdict of refusAReecrire) {
        const pass = passeDe(verdict.judgeKey);
        if (pass !== undefined) passes.add(pass);
      }
      // `clarte-1` (5e passage, point 6) : toutes les passes dues de cette boucle sont DÉJÀ
      // appliquées et les verdicts portent encore l'empreinte du texte courant, donc elles n'ont
      // rien changé (abstentions) : l'arbitrage a été demandé tout de suite, on le redemande sans
      // rien payer plutôt que d'ouvrir une boucle de plus sur le même texte.
      if (clarte && passes.size > 0) {
        let toutesAppliquees = true;
        for (const pass of passes) {
          const faite = await prisma.llmCall.findFirst({
            where: {
              runId,
              stepKey: clePasseChapitre(pass, chapterIndex, derniereBoucle),
              outcome: "ok",
            },
            select: { id: true },
          });
          if (faite === null) toutesAppliquees = false;
        }
        if (toutesAppliquees) {
          await demanderArbitrage(
            deps,
            runId,
            targetId,
            refusAReecrire.map((verdict) => verdict.judgeKey),
            derniereBoucleTous,
            derniereBoucle > MAX_JUDGE_LOOPS,
          );
          return {
            converged: false,
            loops: derniereBoucle,
            readability: lisibilite.metrics,
            readabilityBreaches: lisibilite.breaches,
            verdictsRendered: 0,
            failedJudges: refusAReecrire.map((verdict) => verdict.judgeKey),
            arbitrated: false,
          };
        }
      }
      for (const pass of passes) {
        // Une passe déjà APPLIQUÉE dans cette boucle (appel `ok` au journal) ne rejoue
        // pas : son texte est déjà la version courante — idempotence par PASSE, le
        // pendant exact de l'idempotence par juge des salves.
        const dejaAppliquee = await prisma.llmCall.findFirst({
          where: {
            runId,
            stepKey: clePasseChapitre(pass, chapterIndex, derniereBoucle),
            outcome: "ok",
          },
          select: { id: true },
        });
        if (dejaAppliquee !== null) continue;
        const verdictsDeLaPasse = verdictsEchec.filter((v) => passeDe(v.judgeKey) === pass);
        texte = await appliquerPasse(
          deps,
          runId,
          ctx,
          {
            piece: pieceDuChapitre(ctx, chapterIndex),
            cle: `chapitre:${chapterIndex}`,
            ctx: { ...ctx, step: { ...ctx.step, chapterIndex } },
          },
          pass,
          derniereBoucle,
          texte,
          verdictsDeLaPasse,
        );
      }
    }
  }

  // ------------------- `clarte-1` : reprise entre deux passes d'une même boucle (PR 64, point 3)
  //
  // Une pause quota après W1 et avant W2 laisse un texte DÉJÀ réécrit : les verdicts de la
  // boucle portent l'empreinte de l'ancien texte et ne comptent plus, donc le bloc ci-dessus ne
  // voit rien et W2 serait perdue. On relit la dernière boucle complète TOUTES empreintes
  // confondues ; si une de ses passes est déjà appliquée et qu'il en reste une due, on rejoue
  // les passes dues AVANT de juger. Aucune passe appliquée : le texte n'a pas changé par nos
  // soins, on juge simplement le nouveau texte.
  if (
    clarte &&
    derniereBoucleTous > 0 &&
    derniereBoucleTous < MAX_JUDGE_LOOPS &&
    !dejaRendus.some((verdict) => verdict.loop === derniereBoucleTous)
  ) {
    const derniers = tousRendus.filter((verdict) => verdict.loop === derniereBoucleTous);
    const entendus = new Set(derniers.map((verdict) => verdict.judgeKey));
    if (juges.every((juge) => entendus.has(juge.key))) {
      const decision = decider(
        derniers.map((verdict) => ({
          judgeKey: verdict.judgeKey,
          blocking: juges.find((juge) => juge.key === verdict.judgeKey)?.blocking ?? false,
          passed: verdict.passed || verdict.humanOverride,
        })),
        derniereBoucleTous,
      );
      if (decision.kind === "rewrite") {
        const appliquees = new Set<RewritePass>();
        for (const pass of decision.passes) {
          const faite = await prisma.llmCall.findFirst({
            where: {
              runId,
              stepKey: clePasseChapitre(pass, chapterIndex, derniereBoucleTous),
              outcome: "ok",
            },
            select: { id: true },
          });
          if (faite !== null) appliquees.add(pass);
        }
        if (appliquees.size > 0) {
          const dues = decision.passes.filter((pass) => !appliquees.has(pass));
          log.info(
            { runId, targetId, boucle: derniereBoucleTous, dues },
            "tribunal : reprise — passes encore dues de la dernière boucle, rejouées avant de juger",
          );
          for (const pass of dues) {
            texte = await appliquerPasse(
              deps,
              runId,
              ctx,
              {
                piece: pieceDuChapitre(ctx, chapterIndex),
                cle: `chapitre:${chapterIndex}`,
                ctx: { ...ctx, step: { ...ctx.step, chapterIndex } },
              },
              pass,
              derniereBoucleTous,
              texte,
              derniers
                .filter((verdict) => decision.failedJudges.includes(verdict.judgeKey))
                .filter((verdict) => passeDe(verdict.judgeKey) === pass)
                .map((verdict) => ({
                  judgeKey: verdict.judgeKey,
                  payload: { charges: verdict.charges },
                })),
            );
          }
        }
      }
    }
  }

  /**
   * Un juge rend son verdict sur le texte courant, à cette boucle : appel, garde « un juge qui
   * n'a pas PU juger n'est pas un juge satisfait » (quota : pause du run, sinon l'étape échoue),
   * puis verdict écrit avec l'empreinte du texte jugé. Commun aux boucles et à la relecture
   * d'un texte retouché (3e passage, D1).
   */
  const rendreVerdict = async (juge: (typeof juges)[number], boucle: number) => {
    const outcome = await runJudge(gateway, {
      judge: juge,
      target: {
        targetType: "chapter_version",
        targetId,
        text: texte,
        // `clarte-1` : L12 et le lecteur lisent le texte seul ; la promesse va à X seulement.
        readingContract: !clarte || juge.key === "X-exactitude" ? readingContract(ctx) : undefined,
        calibrationExcerpts: juge.rubric.comparative ? calibrationExcerpts(ctx) : undefined,
        extraContext: clarte
          ? contexteDuJugeClarte(juge.key, ctx, chapterIndex)
          : contexteDuJuge(juge.key, ctx),
      },
      meta: { runId, stepKey: cleJugeChapitre(juge.key, chapterIndex, boucle) },
      threshold: juge.threshold,
    });

    // Un juge qui n'a pas PU juger n'est pas un juge satisfait : l'étape échoue (trois
    // tentatives, docs/06 §5) — SAUF sur quota, où le run se met en pause via le garde.
    exigerVerdict(
      outcome,
      `Le juge ${juge.key} n'a pas rendu de verdict exploitable (chapitre ${chapterIndex}, boucle ${boucle})`,
    );
    if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
      /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
      throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
    }

    await prisma.verdict.create({
      data: {
        runId,
        judgeKey: juge.key,
        language: juge.language,
        targetType: "chapter_version",
        targetId,
        loop: boucle,
        score: outcome.score,
        charges: outcome.payload.charges as never,
        passed: outcome.passed === true,
        textHash: empreinteTexte(texte),
      },
    });
    return { score: outcome.score, passed: outcome.passed === true, payload: outcome.payload };
  };

  // ------------------------------------------------------------------- les boucles
  //
  // Le point de départ est la dernière boucle INCOMPLÈTE s'il y en a une (salve coupée par
  // une pause quota) ; sinon la boucle suivant la dernière complète.
  const premiereBoucle =
    derniereBoucle > 0 && derniereBoucle === derniereBoucleTous && !boucleComplete(derniereBoucle)
      ? derniereBoucle
      : derniereBoucleTous + 1;
  if (clarte && premiereBoucle > MAX_JUDGE_LOOPS) {
    // `clarte-1` seulement : trois boucles sont consommées (verdicts périmés compris) et le texte
    // a changé depuis, ou une relecture est en cours. Le compteur ne repart pas de zéro.
    //
    // 3e passage, D1 : un texte n'est jugé que par des verdicts portant SON empreinte. Si un juge
    // bloquant n'a aucun verdict pour ce texte, UNE boucle de relecture, au numéro de boucle
    // suivant, appelle les seuls juges qui n'ont pas encore jugé ce texte — aucune correction ni
    // réécriture payée. Même s'il existait des refus sur l'ancien texte (Will a pu retoucher pour
    // y répondre) : un accord donné pour l'ancien texte ne compte pas. Une relecture par
    // empreinte au plus : seule une nouvelle retouche humaine peut en ouvrir une autre.
    const bloquants = juges.filter((juge) => juge.blocking).map((juge) => juge.key);
    const jugeSurCeTexte = (cle: string): boolean =>
      tousRendus.some(
        (verdict) => verdict.judgeKey === cle && verdict.textHash === empreinteCourante,
      );
    let boucleFinale = derniereBoucleTous;
    let rendusRelecture = 0;
    if (bloquants.some((cle) => !jugeSurCeTexte(cle))) {
      // Une relecture déjà entamée pour CE texte garde son numéro (reprise après coupure) ;
      // sinon c'est la boucle qui suit la dernière, tous textes confondus.
      const dejaOuverte = tousRendus
        .filter(
          (verdict) => verdict.textHash === empreinteCourante && verdict.loop > MAX_JUDGE_LOOPS,
        )
        .reduce((max, verdict) => Math.max(max, verdict.loop), 0);
      boucleFinale = dejaOuverte > 0 ? dejaOuverte : derniereBoucleTous + 1;
      log.info(
        { runId, targetId, boucle: boucleFinale },
        "tribunal : relecture du texte retouché (aucune correction)",
      );
      for (const juge of juges) {
        if (jugeSurCeTexte(juge.key)) continue;
        await rendreVerdict(juge, boucleFinale);
        rendusRelecture += 1;
      }
    }
    const apres = (
      await prisma.verdict.findMany({
        where: { runId, targetType: "chapter_version", targetId },
        orderBy: { loop: "asc" },
      })
    ).filter((verdict) => juges.some((juge) => juge.key === verdict.judgeKey));
    // Les juges nommés sont ceux dont l'état est `refuse` pour CE texte (fonction partagée avec
    // l'écran et le script) : chacun a un verdict qu'un humain peut accepter.
    const refus = verdictsArbitrables(apres, empreinteCourante, bloquants);
    if (refus.length === 0) {
      const etats = etatsDesJuges(apres, empreinteCourante, bloquants);
      if (!bloquants.every((cle) => etats[cle] === "accepte")) {
        // Ni refus à trancher ni accord complet : jamais une pause qui nomme des juges ayant
        // accepté. C'est une erreur de programme, dite comme telle.
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          `Chapitre ${chapterIndex} : arbitrage demandé sans aucun refus à trancher (état des juges : ${JSON.stringify(etats)}).`,
          { chapterIndex, etats },
        );
      }
      const finale = checkReadability(
        measureReadability({
          content: texte,
          chapterPosition: chapitre.position,
          glossaryTerms: ctx.glossary,
        }),
        bounds,
      );
      return {
        converged: true,
        loops: boucleFinale,
        readability: finale.metrics,
        readabilityBreaches: finale.breaches,
        verdictsRendered: rendusRelecture,
        failedJudges: [],
        arbitrated: apres.some(
          (verdict) =>
            verdict.humanOverride &&
            verdict.textHash === empreinteCourante &&
            bloquants.includes(verdict.judgeKey),
        ),
      };
    }
    const aArbitrer = refus.map((verdict) => verdict.judgeKey);
    await demanderArbitrage(
      deps,
      runId,
      targetId,
      aArbitrer,
      derniereBoucleTous,
      boucleFinale > MAX_JUDGE_LOOPS,
    );
    return {
      converged: false,
      loops: boucleFinale,
      readability: lisibilite.metrics,
      readabilityBreaches: lisibilite.breaches,
      verdictsRendered: rendusRelecture,
      failedJudges: aArbitrer,
      arbitrated: false,
    };
  }

  let verdictsRendered = 0;
  /**
   * Ce que valait le texte À CHAQUE BOUCLE : la note moyenne de la salve, et le texte jugé.
   * C'est la matière de `restaurerMeilleureVersion` (D-120).
   */
  const notesParBoucle: { boucle: number; moyenne: number; texte: string }[] = [];
  /**
   * L'arbitrage humain, tel que `decideLoop` le demande à la dernière boucle — ou, en `clarte-1`,
   * tout de suite quand une boucle ne changerait rien (5e passage, point 6).
   */
  const arbitrerMaintenant = async (
    boucle: number,
    failedJudges: readonly string[],
  ): Promise<TribunalResult> => {
    // D-120 : on rend à l'arbitre la MEILLEURE version, pas la dernière.
    texte = await restaurerMeilleureVersion(deps, ctx, chapterIndex, texte, notesParBoucle);
    // `clarte-1` (3e passage, D4) : la demande nomme exactement les juges dont le verdict peut
    // être accepté pour le texte GARDÉ ou restauré — pas ceux qui ont refusé la dernière boucle,
    // dont le texte n'est peut-être plus celui qu'on présente.
    let aArbitrer: string[] = [...failedJudges];
    if (clarte) {
      const chaine = (
        await prisma.verdict.findMany({
          where: { runId, targetType: "chapter_version", targetId },
        })
      ).filter((verdict) => juges.some((juge) => juge.key === verdict.judgeKey));
      aArbitrer = verdictsArbitrables(
        chaine,
        empreinteTexte(texte),
        juges.filter((juge) => juge.blocking).map((juge) => juge.key),
      ).map((verdict) => verdict.judgeKey);
      if (aArbitrer.length === 0) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          `Chapitre ${chapterIndex} : arbitrage demandé sans aucun refus à trancher sur le texte gardé.`,
          { chapterIndex },
        );
      }
    }
    await demanderArbitrage(deps, runId, targetId, aArbitrer);
    return {
      converged: false,
      loops: boucle,
      readability: lisibilite.metrics,
      readabilityBreaches: lisibilite.breaches,
      verdictsRendered,
      failedJudges: aArbitrer,
      arbitrated: false,
    };
  };

  for (let boucle = premiereBoucle; boucle <= MAX_JUDGE_LOOPS; boucle += 1) {
    const texteJuge = texte;
    const notes: number[] = [];
    const vues: VerdictView[] = [];
    const payloads = new Map<string, unknown>();
    // Ancienne chaîne : les verdicts de CETTE boucle. `clarte-1` (3e passage, point 6) : tout
    // verdict portant l'empreinte du texte courant, de n'importe quelle boucle (le plus récent
    // par juge) — un juge n'est jamais payé deux fois pour le même texte.
    //
    // Le texte a pu changer depuis le début de l'appel (une passe l'a réécrit) : en `clarte-1`
    // on relit donc en base les verdicts de l'empreinte du texte AU DÉBUT de cette boucle.
    const dejaCetteBoucle = new Map<string, (typeof dejaRendus)[number]>();
    const candidats = clarte
      ? await prisma.verdict.findMany({
          where: {
            runId,
            targetType: "chapter_version",
            targetId,
            textHash: empreinteTexte(texte),
            judgeKey: { in: juges.map((juge) => juge.key) },
          },
          orderBy: { loop: "asc" },
        })
      : dejaRendus.filter((verdict) => verdict.loop === boucle);
    for (const verdict of candidats) dejaCetteBoucle.set(verdict.judgeKey, verdict);

    for (const juge of juges) {
      // Idempotence par JUGE : un verdict déjà rendu dans cette boucle est relu, jamais
      // repayé. C'est ce qui rend la reprise après pause quota exacte au juge près.
      const archive = dejaCetteBoucle.get(juge.key);
      if (archive !== undefined) {
        // 4e passage, B1 : une boucle jouée laisse toujours sa trace en base, même quand ses
        // verdicts sont resservis. Sans ligne à CETTE boucle, `derniereBoucleTous` resterait en
        // arrière et une reprise repaierait W1 et W3. On recopie donc le verdict (note, charges,
        // passage, accord, empreinte) à la boucle courante, sans appel au modèle. Rejouable :
        // la copie devient le verdict le plus récent du juge, la reprise n'en refait pas.
        if (clarte && archive.loop < boucle) {
          await prisma.verdict.create({
            data: {
              runId,
              judgeKey: juge.key,
              language: archive.language,
              targetType: "chapter_version",
              targetId,
              loop: boucle,
              score: archive.score,
              charges: archive.charges as never,
              passed: archive.passed,
              humanOverride: archive.humanOverride,
              textHash: archive.textHash,
            },
          });
        }
        vues.push({
          judgeKey: juge.key,
          blocking: juge.blocking,
          passed: archive.passed || archive.humanOverride,
        });
        notes.push(archive.score);
        payloads.set(juge.key, { charges: archive.charges });
        continue;
      }

      const rendu = await rendreVerdict(juge, boucle);
      verdictsRendered += 1;
      notes.push(rendu.score);
      vues.push({ judgeKey: juge.key, blocking: juge.blocking, passed: rendu.passed });
      payloads.set(juge.key, rendu.payload);
    }

    if (notes.length > 0) {
      notesParBoucle.push({
        boucle,
        moyenne: notes.reduce((somme, note) => somme + note, 0) / notes.length,
        texte: texteJuge,
      });
    }

    const decision = decider(vues, boucle);
    if (decision.kind === "converged") {
      // Les métriques archivées décrivent le texte FINAL, pas la version d'avant les
      // boucles : W1/W2/W3 ont pu réécrire le chapitre, et le rapport du checkpoint doit
      // mesurer ce qui part en fabrication — docs/08 §1 bis parle de « toutes les versions,
      // y compris intermédiaires », et surtout jamais d'une version remplacée.
      const finale = checkReadability(
        measureReadability({
          content: texte,
          chapterPosition: chapitre.position,
          glossaryTerms: ctx.glossary,
        }),
        bounds,
      );
      return {
        converged: true,
        loops: boucle,
        readability: finale.metrics,
        readabilityBreaches: finale.breaches,
        verdictsRendered,
        failedJudges: [],
        // `clarte-1` : un accord de Will repris dans cette boucle reste dit « arbitré ».
        arbitrated: clarte && [...dejaCetteBoucle.values()].some((v) => v.humanOverride),
      };
    }
    if (decision.kind === "arbitration") {
      return arbitrerMaintenant(boucle, decision.failedJudges);
    }

    // Réécritures ciblées : les verdicts en échec partent aux passes, le texte est réécrit,
    // et la boucle suivante juge la NOUVELLE version.
    const verdictsEchec = decision.failedJudges.map((judgeKey) => ({
      judgeKey,
      payload: payloads.get(judgeKey),
    }));
    for (const pass of decision.passes) {
      /**
       * Chaque passe ne reçoit que les verdicts de SES juges — la table `PASS_BY_JUDGE`
       * qui décide quelles passes tournent décide aussi de qui parle à qui. Servir les
       * douze juges à chaque passe (2026-08-11) donnait à W1 cent reproches à opérer en
       * un tour : ni le prompt (179 476 caractères) ni la SORTIE — une chirurgie
       * documentée par reproche — ne tenaient dans une demi-heure d'appel. Et c'était
       * contraire au contrat des gabarits eux-mêmes : « les verdicts des juges de FOND »
       * (W1), « reproches de style » (W2), « Juge Enfant » (W3).
       */
      const verdictsDeLaPasse = verdictsEchec.filter((v) => passeDe(v.judgeKey) === pass);
      texte = await appliquerPasse(
        deps,
        runId,
        ctx,
        {
          piece: pieceDuChapitre(ctx, chapterIndex),
          cle: `chapitre:${chapterIndex}`,
          ctx: { ...ctx, step: { ...ctx.step, chapterIndex } },
        },
        pass,
        boucle,
        texte,
        verdictsDeLaPasse,
      );
    }

    // `clarte-1` (5e passage, point 6, décision du pilote : l'argent) : si, après les passes, le
    // texte est IDENTIQUE (toutes se sont abstenues, ou n'ont rien changé), la boucle suivante
    // rejugerait le même texte et rejouerait W1 et W3 pour rien : on demande l'arbitrage tout de
    // suite. L'ancienne chaîne garde son comportement.
    if (
      clarte &&
      decision.passes.length > 0 &&
      empreinteTexte(texte) === empreinteTexte(texteJuge)
    ) {
      return arbitrerMaintenant(boucle, decision.failedJudges);
    }
  }

  /* c8 ignore next 6 — `decideLoop` rend `arbitration` à MAX_JUDGE_LOOPS : inatteignable. */
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    `Boucle de Tribunal épuisée sans décision (chapitre ${chapterIndex}).`,
    { chapterIndex },
  );
}

/**
 * Réduit chaque verdict à ce qu'une passe de réécriture LIT : le juge, sa note globale, et
 * ses reproches (critère, gravité, citation, explication, suggestion). Une forme inattendue
 * passe entière — mieux vaut un prompt gros qu'un reproche perdu.
 */
/** Reproches par juge et par passe : la boucle est ITÉRATIVE, on opère le pire d'abord. */
const CHARGES_MAX_PAR_JUGE = 3;
/**
 * Et un plafond GLOBAL par passe : huit chirurgies par tour. Trois reproches par juge sur
 * huit juges de fond en font vingt-quatre, et vingt-quatre chirurgies sous contraintes
 * croisées (ancres verbatim, balises intactes, longueur tenue) ont fait délibérer W1 plus
 * de trente minutes sans rendre une ligne. Huit par boucle × trois boucles convergent.
 */
const CHARGES_MAX_PAR_PASSE = 8;

function chargesDesVerdicts(
  verdicts: readonly { judgeKey: string; payload: unknown }[],
): unknown[] {
  let budget = CHARGES_MAX_PAR_PASSE;
  return verdicts.map(({ judgeKey, payload }) => {
    const p = payload as { charges?: unknown; overall?: unknown; summary?: unknown } | null;
    if (!Array.isArray(p?.charges)) return { judgeKey, payload };
    /**
     * Au plus TROIS reproches par juge, les « majeur » d'abord. Une passe qui reçoit tout
     * doit tout opérer en un tour — c'est ce qui a pendu W1 deux fois. Trois boucles de
     * trois reproches convergent ; une boucle de cent reproches meurt au timeout, et le
     * chapitre ne s'améliore jamais.
     */
    const graves = [...p.charges].sort((a, b) => {
      const rang = (c: unknown): number =>
        (c as { severity?: unknown } | null)?.severity === "majeur" ? 0 : 1;
      return rang(a) - rang(b);
    });
    const retenues = graves.slice(0, Math.min(CHARGES_MAX_PAR_JUGE, Math.max(0, budget)));
    budget -= retenues.length;
    return {
      judgeKey,
      overall: p.overall,
      summary: p.summary,
      charges: retenues,
      chargesOmises: Math.max(0, graves.length - retenues.length),
    };
  });
}

/** La pièce du chapitre i, par POSITION (docs/04 : position = i + 1). */
function pieceDuChapitre(ctx: RunContext, chapterIndex: number): PieceEcrite {
  const piece = ctx.pieces.find(
    (candidate) => candidate.kind === "chapitre" && candidate.position === chapterIndex + 1,
  );
  if (piece === undefined) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le chapitre ${chapterIndex} n'est pas écrit : le Tribunal n'a rien à juger.`,
      { chapterIndex },
    );
  }
  return piece;
}

function factsDigest(ctx: RunContext): string | undefined {
  const r2 = ctx.outputs.get("R2");
  return r2 === undefined ? undefined : JSON.stringify(r2, null, 2);
}

/**
 * Les juges dont la GRILLE récompense la tension d'un chapitre à l'autre. Leurs ancres sont
 * écrites pour un livre qui se lit dans l'ordre ; sur un moule RÉPERTOIRE, elles notent
 * l'inverse de ce que le livre doit être.
 */
const JUGES_DE_LA_TENSION = new Set(["J15-tension", "J17-fluidite", "J10-structure"]);

/**
 * Les juges dont un critère porte sur une décision prise par S6 (D-117).
 *
 * `strategie.ts` les nomme explicitement dans les commentaires du schéma :
 * `forbiddenRepetitions` pour J5, `tensionDevices` pour J15, `storyRule` pour J6. Le
 * schéma savait à qui il parlait ; le câblage ne l'a jamais suivi.
 */
const JUGES_QUI_DEPENDENT_DE_S6 = new Set(["J5-anti-redondance", "J6-ennui", "J15-tension"]);

/**
 * LE MOULE RÉPERTOIRE, DIT AUX JUGES QUI LE PÉNALISENT SANS LE SAVOIR (D-116).
 *
 * `verdict.ts` pose en principe que le prompt d'un juge se construit UNIQUEMENT depuis sa
 * grille — c'est ce qui garantit son indépendance, et on n'y touche pas. Mais trois grilles
 * récompensent explicitement ce qu'un moule répertoire INTERDIT :
 *
 * - J15, critère « fins de chapitre en tremplin » : 3/10 pour « se termine par un résumé
 *   plat » — or `chapterEndingRule` PRESCRIT de finir sur un « À retenir » puis un pas
 *   d'action. Le livre conforme décroche l'ancre basse par construction ;
 * - J17, critère « promesse-tremplin » : 3/10 quand le chapitre suivant n'ouvre pas sur la
 *   promesse du précédent — or A4 interdit à une fin de renvoyer au chapitre suivant ;
 * - J10, critère « progression » : 3/10 si « l'ordre pourrait être permuté sans perte » —
 *   or la permutabilité EST la définition d'un répertoire.
 *
 * MESURÉ sur le livre pilote, même moule `guide` : 42 verdicts rendus par ces trois juges,
 * **zéro passage**. J15 tourne à 5,82 de moyenne pour un seuil de 7,5, et ses 21 verdicts
 * sont les 3 boucles maximales brûlées sur chacun des 7 chapitres — des réécritures qui ne
 * pouvaient pas aboutir, puis un arbitrage humain chapitre par chapitre. Le livre n'est
 * sorti que parce que Will a tranché à la main.
 *
 * On ne change donc NI la grille (juste pour les moules narratifs) NI le principe
 * d'indépendance : on donne au juge la seule information qui lui manquait, par le canal
 * déjà prévu (`extraContext`, docs/08 §1). Et on ne se contente pas d'énoncer la politique :
 * on dit comment noter avec — sans quoi la grille resterait sa seule consigne opératoire
 * (leçon de D-115).
 */
function politiqueDuMoule(ctx: RunContext): string | undefined {
  if (ctx.mold.structure.allowsCrossChapterTension) return undefined;
  return [
    `Ce livre est un RÉPERTOIRE (moule « ${ctx.mold.key} ») : chaque unité doit se suffire.`,
    "Un lecteur qui ouvre la septième sans avoir lu la troisième ne doit rien manquer.",
    "",
    "CE QUI N'EST DONC PAS UN DÉFAUT, et que tu ne dois jamais sanctionner :",
    "- une fin de chapitre qui ne renvoie pas au suivant et n'ouvre aucune boucle vers lui :",
    "  le livre l'INTERDIT à ses rédacteurs ;",
    "- une fin sur un encadré « À retenir » puis un pas d'action : c'est la clôture que le",
    "  moule PRESCRIT, pas un résumé plat faute de mieux ;",
    "- des chapitres dont l'ordre pourrait être permuté : c'est la définition d'un",
    "  répertoire, et c'est ce que le lecteur vient y chercher.",
    "",
    "CE QUE TU JUGES À LA PLACE — la tension À L'INTÉRIEUR de l'unité : la question posée en",
    "ouverture et refermée avant la fin, la promesse tenue dans la même unité, l'élan qui",
    "porte d'une section à la suivante, l'ennui d'un passage qui s'étire. Un chapitre qui se",
    "lit d'une traite mérite la note haute même s'il ne promet rien à celui qui suit.",
  ].join("\n");
}

/**
 * TOUT le contexte spécifique d'un juge, en UN seul endroit.
 *
 * La règle « J3 reçoit les faits » était recopiée à quatre endroits, celle de J17 à un
 * cinquième. Quatre copies d'une même décision finissent par diverger — défaut D-113, ici à
 * l'état latent. Une seule fonction, appelée par les cinq sites.
 */
export function contexteDuJuge(
  judgeKey: string,
  ctx: RunContext,
  coutures?: string,
): string | undefined {
  const blocs: string[] = [];
  if (judgeKey === "J3-exactitude") {
    const faits = factsDigest(ctx);
    if (faits !== undefined) blocs.push(faits);
    // D-117 : les VERDICTS de R3, et pas seulement les faits bruts de R2. Un fait que le
    // vérificateur croisé a marqué `refute` arrivait à J3 comme une entrée ordinaire de la
    // base : le juge validait l'affirmation « puisqu'elle figure dans la FactBase », et
    // l'erreur partait à l'impression.
    const recoupement = ctx.outputs.get("R3");
    if (recoupement !== undefined) {
      blocs.push(
        "VÉRIFICATION CROISÉE (R3) — le statut de chaque fait. Un fait marqué `refute` NE " +
          "peut PAS servir d'appui : figurer dans la base ne vaut pas confirmation. Un fait " +
          "`precaution` s'emploie avec sa réserve, jamais comme une certitude.\n" +
          JSON.stringify(recoupement, null, 2),
      );
    }
  }
  // D-117 : J8 note « la fidélité au style guide du persona » — c'est le premier critère de
  // sa grille — et ne recevait NI ce style guide NI les extraits d'étalonnage (`comparative`
  // n'est pas déclaré pour lui). Il jugeait la fidélité à une voix qu'il n'avait jamais lue,
  // donc à son idée d'un bon style.
  if (judgeKey === "J8-voix-auteur") {
    blocs.push(
      "VOIX DE L'AUTEUR — c'est CE style guide que le texte doit servir, et non le bon goût " +
        `général. Auteur : ${nomAuteurAffiche(ctx)}.\n` +
        JSON.stringify(ctx.persona.styleGuide, null, 2) +
        "\n\nEXTRAITS D'ÉTALONNAGE DE CET AUTEUR :\n" +
        JSON.stringify(ctx.persona.sampleTexts, null, 2),
    );
  }
  // D-117 : trois juges dont la grille dépend d'une décision prise par S6, et qui ne la
  // recevaient jamais. Le schéma de S6 les nomme pourtant un par un : `forbiddenRepetitions`
  // « porte à lui seul la frontière que J5 fait respecter », les boucles de `tensionDevices`
  // sont celles que J15 cherche, et `storyRule.maxWordsWithoutStory` est le seuil de J6.
  // Sans elle, J5 ne peut pas distinguer le mantra VOULU d'un tic de langage — et le faire
  // corriger fait réécrire la phrase-pivot du livre.
  if (JUGES_QUI_DEPENDENT_DE_S6.has(judgeKey)) {
    const mecaniques = ctx.outputs.get("S6");
    if (mecaniques !== undefined) {
      blocs.push(
        "MÉCANIQUES VOULUES DU LIVRE (S6) — ce que ce livre s'est engagé à faire. " +
          "La phrase clé du livre revient environ trois fois, au début, au milieu et à la fin, " +
          "chaque fois dans une situation neuve. Un rappel d'une phrase est permis dans tout " +
          "chapitre ; une histoire ou une explication entière répétée est une redite à corriger. " +
          "Seules les formulations listées dans `forbiddenRepetitions` sont " +
          "interdites. `tensionDevices` dit où chaque boucle s'ouvre et se referme.\n" +
          `Seuil d'histoire de CE livre, le même que celui donné au rédacteur : ${phraseSeuilHistoire(seuilHistoire(ctx.outputs))}\n` +
          JSON.stringify(mecaniques, null, 2),
      );
    } else if (judgeKey === "J6-ennui") {
      // Sa grille renvoie au seuil de S6 : sans S6, on le lui dit plutôt que de le laisser deviner.
      blocs.push(`Seuil d'histoire de CE livre : ${phraseSeuilHistoire(undefined)}`);
    }
  }
  // J17 reçoit EN PLUS chaque couture (docs/08 §1) — la matière de sa spécialité.
  if (judgeKey === "J17-fluidite" && coutures !== undefined && coutures.length > 0) {
    blocs.push(coutures);
  }
  if (JUGES_DE_LA_TENSION.has(judgeKey)) {
    const politique = politiqueDuMoule(ctx);
    if (politique !== undefined) blocs.push(politique);
  }
  return blocs.length === 0 ? undefined : blocs.join("\n\n");
}

/**
 * Applique UNE passe de réécriture ciblée (W1/W2/W3) au texte du chapitre.
 *
 * Le résultat devient une nouvelle `ChapterVersion` — l'historique diffable de docs/07 §5 —
 * et le texte rendu est celui que la boucle suivante juge. Une passe dont AUCUNE édition ne
 * s'applique fait échouer l'étape (`exigerApplication`) : un chapitre « corrigé » dont le
 * texte n'a pas bougé est le mensonge exact que la relecture du lot 3 a nommé.
 */
async function appliquerPasse(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  /**
   * LA PIÈCE OPÉRÉE — un chapitre, ou une liminaire.
   *
   * La passe recevait un `chapterIndex` et allait chercher le chapitre elle-même, ce qui la
   * réservait de fait aux chapitres. Aucune variable des gabarits W1/W2/W3 n'est pourtant
   * propre à un chapitre : elles demandent un TEXTE, ses verdicts et le cadre du livre. La
   * restriction n'était pas un contrat, c'était une commodité — et elle a laissé les pièces
   * liminaires sans aucune correction (D-060).
   */
  cible: { piece: PieceEcrite; cle: string; ctx: RunContext },
  pass: RewritePass,
  boucle: number,
  texte: string,
  verdictsEchec: readonly { judgeKey: string; payload: unknown }[],
): Promise<string> {
  const { prisma, gateway } = deps;
  const promptKey = PASS_TEMPLATES[pass];
  const template = deps.templates.get(promptKey);
  if (template === undefined) {
    throw new BookForgeError("CONFIG_INVALID", `Gabarit ${promptKey} introuvable au catalogue.`, {
      promptKey,
    });
  }
  const chapitre = cible.piece;

  // Les variables standard viennent de la table du contexte ; celles propres à la boucle
  // (texte courant, verdicts de la salve) sont injectées ICI — elles n'existent que
  // pendant la boucle et n'ont pas de place dans la table.
  const LOCALES_A_LA_BOUCLE = new Set([
    "chapterText",
    "verdicts",
    "wordCountBefore",
    "pieceTitle",
    "readability",
  ]);
  const standard = resolveVariables(
    template.variables.filter((name) => !LOCALES_A_LA_BOUCLE.has(name)),
    cible.ctx,
  );
  const values: Record<string, string> = {
    ...standard,
    chapterText: texte,
    /**
     * Les CHARGES seules — pas la comptabilité des juges. Le contrat des passes est
     * explicite (« chaque reproche porte une citation EXACTE… c'est là que tu as le droit
     * d'intervenir ») : le chirurgien lit les reproches, jamais les notes par critère, les
     * forces ni les résumés. Servir les verdicts ENTIERS a compilé W1 à 179 476 caractères
     * (112 759 de verdicts), et le tour unique — délibération + chapitre réécrit — n'a pas
     * fini en trente minutes : deux timeouts, zéro token. La troisième forme du défaut
     * D-054, à l'échelle du Tribunal.
     */
    verdicts: JSON.stringify(chargesDesVerdicts(verdictsEchec), null, 1),
    wordCountBefore: String(texte.split(/\s+/).length),
    pieceTitle: chapitre.title,
    readability: JSON.stringify(
      measureReadability({ content: texte, chapterPosition: chapitre.position }),
      null,
      2,
    ),
  };

  // « clarte-1 » (4a.4-B) : même bloc que les rédacteurs, version courte pour les passes.
  const sansRemarques = avecBloc(
    specialiser(compilePrompt(template, { values }), ctx.outputs.get("S2")),
    consignesClarte(`${pass}:${cible.cle}:boucle:${Math.max(1, boucle)}`, cible.ctx),
  );
  // Remarques de l'auteur sur CE chapitre (3.5-a) : la passe ne défait pas ce qu'elles ont
  // demandé. Les juges, eux, ne les reçoivent pas.
  const compiled = {
    ...sansRemarques,
    content: texteAvecRemarques(
      sansRemarques.content,
      remarquesPour(`E3:${cible.cle}`, ctx.remarques ?? cible.ctx.remarques ?? []),
      "passe",
    ),
  };
  // `clarte-1` : la W3 d'entrée (boucle 0) a sa propre clé ; la W3 de fin de boucle 1 garde la
  // clé de la boucle 1. Sans cela, une coupure sur la seconde passait pour déjà jouée (PR 64,
  // deuxième passage, M1). L'ancienne chaîne garde sa clé d'avant, à l'octet.
  const stepKey =
    boucle === 0 && estClarte(ctx.options)
      ? `${pass}:${cible.cle}:entree`
      : `${pass}:${cible.cle}:boucle:${Math.max(1, boucle)}`;
  // Avant de payer : le 2026-08-12, trois prompts W1 hors borne ont brûlé 75 minutes de
  // délai pour rendre des réponses vides, faute que ce chemin lise le garde-fou.
  exigerPromptConforme(template, compiled, stepKey);
  deps.log.info(
    { runId, stepKey, promptChars: compiled.content.length },
    "passe : appel passerelle",
  );
  const result = await gateway.run({
    promptKey,
    compiled: compiled.content,
    model: template.model,
    outputSchema: passOutputSchema(deps, promptKey),
    meta: { runId, stepKey, context: `Boucle qualité — ${stepKey}` },
    priority: "background",
    // Une passe EXÉCUTE des reproches déjà motivés — la conception a eu lieu chez les
    // juges. Sans cette borne, W1 a pensé plus de trente minutes par tour (flux
    // `thinking_tokens` mesuré, 2026-08-11) et n'a jamais rendu une ligne.
    effort: "medium",
  });
  if (!result.ok) {
    /**
     * LE QUOTA N'EST PAS UN ÉCHEC DE LA PASSE (docs/05 §3, docs/06 §5).
     *
     * C'était le DERNIER appel LLM du dépôt à ne pas faire cette distinction. Le banc
     * d'essai la fait, les visuels la font, les verdicts la font (`exigerVerdict`) — les
     * passes de réécriture, non, alors qu'elles partent jusqu'à trois fois par chapitre et
     * par boucle. Une fenêtre Max fermée pendant W1/W2/W3 remontait donc en
     * `LLM_OUTPUT_INVALID`, que `executeStep` ne reconnaît pas : l'étape gardait son bail
     * vingt minutes, la tentative était CONSOMMÉE, le run n'était pas mis en pause — et
     * trois fenêtres fermées d'affilée atteignaient le seuil d'échec et condamnaient le
     * chapitre. Pour une ressource qui revenait toute seule.
     */
    if (result.failure.kind === "quota_exhausted") {
      throw erreurQuota(
        // Le `kind` de la passerelle reste NOMMÉ : il part dans `StepState.error` et dans
        // l'écran Journal, et c'est lui qui relie une pause à l'appel qui l'a causée (ADR-7).
        `Quota atteint pendant la passe ${pass} (${stepKey}) : ${result.failure.message}`,
        { stepKey, promptKey },
        result.failure,
      );
    }
    throw new BookForgeError(
      "LLM_OUTPUT_INVALID",
      `La passe ${pass} a échoué (${stepKey}) : ${result.failure.kind} — ${result.failure.message}`,
      { stepKey },
    );
  }

  // Les éditions sont ancrées sur LA pièce en cours de correction : son titre est le seul
  // identifiant que `resoudrePiece` résout sans ambiguïté sur un manuscrit d'une pièce.
  const editions = extraireEditionsDePasse(result.data, chapitre.title);
  if (editions.length === 0) {
    /**
     * NE RIEN FAIRE N'EST PAS PAREIL QUE REFUSER EN LE DISANT (D-142).
     *
     * Le garde-fou d'origine était juste sur son motif — une passe qui ne change rien laisse
     * la boucle suivante rejouer les mêmes juges sur le même texte — et faux sur son
     * critère : il lisait le nombre d'éditions, donc il ne distinguait pas une passe muette
     * d'une passe qui a EXAMINÉ le reproche et conclu qu'elle ne pouvait pas le traiter.
     *
     * Il a tué la fabrication des liminaires sur ceci, rendu par W2 dans `unaddressed` :
     *
     *   « Corriger ce reproche exige d'insérer un chiffre d'inaction sourcé qui n'existe
     *     nulle part dans le texte reçu. L'inventer produirait une donnée fictive attribuée
     *     à une source elle aussi fictive […]. Un passage de style ne peut pas fabriquer un
     *     chiffrage : cela relève d'une décision de contenu. »
     *
     * C'est exactement ce que le dépôt demande partout ailleurs — ne pas inventer un chiffre,
     * et dire ce qu'on n'a pas corrigé plutôt que de le taire (le champ `unaddressed` existe
     * pour ça). La passe a obéi, et le contrôle l'a condamnée pour son obéissance.
     *
     * Le critère devient donc : une passe MUETTE échoue, une passe qui MOTIVE son abstention
     * rend la main. Le risque de tourner en rond est traité là où il se pose — la boucle
     * suivante, qui compare le texte assemblé avant/après les passes et va à l'arbitrage
     * plutôt que d'en relancer une de plus sur un texte identique (« boucle stérile », plus bas).
     */
    const abstentions = motifsDAbstention(result.data);
    if (abstentions.length === 0) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `La passe ${pass} n'a proposé aucune édition alors que des juges refusent, et n'a motivé ` +
          `aucune abstention : rien ne changerait à la boucle suivante.`,
        { stepKey },
      );
    }
    deps.log.info(
      { runId, stepKey, abstentions: abstentions.length, premier: abstentions[0] },
      "passe : abstention MOTIVÉE, le texte est rendu inchangé (D-142)",
    );
    return texte;
  }

  const pieceCourante: PieceEcrite = { ...chapitre, content: texte };
  const resultat = appliquerEditions([pieceCourante], editions, {
    langue: ctx.step.locale ?? "fr",
  });
  exigerApplication(`${pass} (boucle ${boucle})`, resultat);
  const nouveau = resultat.updated[0]?.content ?? texte;

  await upsertPiece(
    { prisma },
    {
      bookId: ctx.bookId,
      locale: ctx.step.locale ?? "fr",
      position: chapitre.position,
      kind: chapitre.kind,
      title: chapitre.title,
      content: nouveau,
      producedBy: promptKey,
      summary: chapitre.summary,
    },
  );
  // `clarte-1` : on rend le texte TEL QU'ENREGISTRÉ (`upsertPiece` normalise la typographie).
  // L'empreinte des verdicts se calcule dessus : sans cela, une apostrophe droite périmerait
  // tous les verdicts de la boucle à la reprise (PR 64, point 2). L'ancienne chaîne rend la
  // sortie brute de la passe, comme avant.
  return estClarte(ctx.options) ? normaliserTypographie(nouveau, ctx.step.locale ?? "fr") : nouveau;
}

/**
 * RENDRE À L'ARBITRE LA MEILLEURE VERSION, PAS LA DERNIÈRE (D-120).
 *
 * La boucle qualité réécrit le chapitre à chaque tour et laisse en place ce que la dernière
 * passe a produit. On supposait que réécrire améliore. **Mesuré, c'est faux** :
 *
 * ```
 *              boucle 1   boucle 2   boucle 3
 * livre pilote   6,64       6,42       6,79      (230 verdicts, ZÉRO passage)
 * « Le Second »  6,65       5,95       6,38
 * ```
 *
 * La boucle 2 est plus basse que la boucle 1 dans les DEUX livres. Sur le chapitre 1 de
 * « Le Second », J9-langue PASSAIT à 7,7 au premier jet ; après réécriture il tombe à 5,5.
 * La cause est mécanique : onze juges réclament chacun leurs corrections, et les appliquer
 * toutes sur 1 300 mots défait le texte plus qu'elle ne le répare.
 *
 * Le premier jet restait donc la meilleure version du chapitre, et c'est précisément celle
 * que le pipeline jetait : sept versions écrites, la septième conservée, la première
 * perdue. L'humain arbitrait ensuite le pire texte des sept, en croyant trancher sur le
 * dernier état d'un travail d'amélioration.
 *
 * On ne touche PAS à la boucle elle-même : ses passes servent quand elles servent, et c'est
 * le Tribunal qui doit dire laquelle a gagné. On rend simplement à l'arbitre le meilleur
 * état constaté — celui dont la salve a rendu la moyenne la plus haute. Si c'est déjà le
 * texte courant, rien n'est écrit.
 */
async function restaurerMeilleureVersion(
  deps: ExecutorDeps,
  ctx: RunContext,
  chapterIndex: number,
  texteCourant: string,
  notesParBoucle: readonly { boucle: number; moyenne: number; texte: string }[],
): Promise<string> {
  if (notesParBoucle.length < 2) return texteCourant;
  const meilleure = notesParBoucle.reduce((a, b) => (b.moyenne > a.moyenne ? b : a));
  const derniere = notesParBoucle[notesParBoucle.length - 1];
  if (derniere === undefined || meilleure.texte === texteCourant) return texteCourant;

  const chapitre = pieceDuChapitre(ctx, chapterIndex);
  await upsertPiece(
    { prisma: deps.prisma },
    {
      bookId: ctx.bookId,
      locale: ctx.step.locale ?? "fr",
      position: chapitre.position,
      kind: chapitre.kind,
      title: chapitre.title,
      content: meilleure.texte,
      // Le producteur DIT ce qui s'est passé : l'historique doit montrer une restauration,
      // pas une passe de réécriture qui n'a jamais eu lieu.
      producedBy: `restauration-boucle-${meilleure.boucle}`,
      summary: chapitre.summary,
    },
  );
  deps.log.info(
    {
      chapterIndex,
      boucleRetenue: meilleure.boucle,
      moyenneRetenue: Number(meilleure.moyenne.toFixed(2)),
      moyenneDerniere: Number(derniere.moyenne.toFixed(2)),
    },
    "tribunal : meilleure version restaurée avant arbitrage (D-120)",
  );
  return meilleure.texte;
}

const PASS_TEMPLATES: Readonly<Record<RewritePass, string>> = Object.freeze({
  W1: "W1-chirurgien-du-fond",
  W2: "W2-styliste",
  W3: "W3-simplificateur-radical",
});

function passOutputSchema(deps: ExecutorDeps, promptKey: string) {
  const template = deps.templates.get(promptKey);
  const schema = template === undefined ? undefined : PROMPT_OUTPUT_SCHEMAS[template.outputSchema];
  if (schema === undefined) {
    throw new BookForgeError("CONFIG_INVALID", `Schéma de sortie introuvable pour ${promptKey}.`, {
      promptKey,
    });
  }
  return schema;
}

/**
 * Les reproches que la passe a EXAMINÉS sans les traiter, avec leur raison (D-142).
 *
 * Les trois passes W déclarent cela sous des noms différents — `unaddressed` chez W1 et W2,
 * `untouched` chez W6 — parce qu'elles ont été écrites à des lots différents. Comme pour les
 * éditions, on lit les trois ici plutôt que de faire croire à un vocabulaire commun.
 *
 * Une entrée vide ne compte pas : un tableau de chaînes creuses serait un moyen trop facile
 * de contourner le garde-fou, et l'abstention ne vaut que par sa RAISON.
 */
export function motifsDAbstention(output: unknown): string[] {
  const source = output as { unaddressed?: unknown; untouched?: unknown } | null;
  const brutes = [
    ...(Array.isArray(source?.unaddressed) ? source.unaddressed : []),
    ...(Array.isArray(source?.untouched) ? source.untouched : []),
  ];
  return brutes
    .map((brut) => {
      const entree = brut as { reason?: unknown };
      return typeof entree?.reason === "string" ? entree.reason.trim() : "";
    })
    .filter((raison) => raison.length > 0);
}

/**
 * Convertit la sortie d'une passe W en éditions ancrées.
 *
 * Les trois familles nomment leurs champs différemment (`excerptBefore`/`excerptAfter` pour
 * W1, `before`/`after` pour W2, `original`/`simplified` pour W3 — lis les schémas) : cette
 * fonction est l'unique endroit qui connaît les trois, pour que l'application reste UNE
 * seule mécanique — celle des ancres vérifiables (docs/08 §2.1).
 */
export function extraireEditionsDePasse(output: unknown, chapterId: string): AnchoredEdit[] {
  const source = output as {
    changes?: unknown;
    rewrittenSentences?: unknown;
  } | null;
  const brutes: unknown[] = [
    ...(Array.isArray(source?.changes) ? source.changes : []),
    ...(Array.isArray(source?.rewrittenSentences) ? source.rewrittenSentences : []),
  ];

  const editions: AnchoredEdit[] = [];
  for (const brut of brutes) {
    const entree = brut as Record<string, unknown>;
    const before =
      (typeof entree.excerptBefore === "string" && entree.excerptBefore) ||
      (typeof entree.before === "string" && entree.before) ||
      (typeof entree.original === "string" && entree.original) ||
      undefined;
    const after =
      (typeof entree.excerptAfter === "string" && entree.excerptAfter) ||
      (typeof entree.after === "string" && entree.after) ||
      (typeof entree.simplified === "string" && entree.simplified) ||
      undefined;
    if (before === undefined || before.length === 0 || after === undefined) continue;
    editions.push({ chapterId, before, after });
  }
  return editions;
}

/**
 * `clarte-1` : la reprise après un accord de Will (PR 64, point 1, puis deuxième passage).
 *
 * L'accord ne conclut qu'à travers `suiteApresAccord` (packages/shared, fonction pure testée) :
 * - tant que la dernière boucle permise n'est pas épuisée et complète, le flux normal reprend
 *   (verdicts du même texte repris sans repayer, accord compté comme passé, seuls les juges
 *   manquants appelés) ;
 * - épuisée et complète, tous les juges bloquants `accepte` (dont un accord de Will valable pour
 *   ce texte) : convergence arbitrée ; sinon l'arbitrage est redemandé pour les seuls juges
 *   `refuse`, sans appel payé. Un accord donné sur un autre texte, ou sur un juge non bloquant,
 *   ne vaut rien.
 */
async function reprendreSurAccord(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  targetId: string,
  texte: string,
): Promise<Omit<TribunalResult, "readability" | "readabilityBreaches"> | undefined> {
  const { prisma } = deps;
  const locale = ctx.step.locale ?? "fr";
  const juges = await loadJudges(prisma, jugesDuChapitre(ctx.options), ctx.mold, locale, false);
  const tous = await prisma.verdict.findMany({
    where: { runId, targetType: "chapter_version", targetId },
    select: {
      judgeKey: true,
      loop: true,
      passed: true,
      humanOverride: true,
      textHash: true,
    },
  });
  // Même périmètre que le tribunal : les juges de la chaîne.
  const siens = tous.filter((verdict) => juges.some((juge) => juge.key === verdict.judgeKey));
  // Aucun accord de Will nulle part : rien à reprendre ici, le flux normal décide.
  if (!siens.some((verdict) => verdict.humanOverride)) return undefined;
  const bloquants = juges.filter((juge) => juge.blocking).map((juge) => juge.key);
  const suite = suiteApresAccord(siens, empreinteTexte(texte), bloquants, MAX_JUDGE_LOOPS);
  if (suite.kind === "continuer") return undefined;
  const boucles = siens.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  if (suite.kind === "converge") {
    return {
      converged: true,
      loops: boucles,
      verdictsRendered: 0,
      failedJudges: [],
      arbitrated: true,
    };
  }
  await demanderArbitrage(deps, runId, targetId, suite.juges, boucles);
  return {
    converged: false,
    loops: boucles,
    verdictsRendered: 0,
    failedJudges: suite.juges,
    arbitrated: false,
  };
}

/**
 * `clarte-1` : W3 d'entrée a-t-elle déjà joué pour ce chapitre dans ce run ? Vrai si son appel
 * est `ok` à la clé d'entrée, ou si le chapitre a déjà un verdict (la boucle est entamée).
 */
async function w3DEntreeDejaTraitee(
  deps: ExecutorDeps,
  runId: string,
  chapterIndex: number,
): Promise<boolean> {
  const { prisma } = deps;
  const passe = await prisma.llmCall.findFirst({
    where: { runId, stepKey: `W3:chapitre:${chapterIndex}:entree`, outcome: "ok" },
    select: { id: true },
  });
  if (passe !== null) return true;
  const verdict = await prisma.verdict.findFirst({
    where: { runId, targetType: "chapter_version", targetId: `chapitre:${chapterIndex}` },
    select: { id: true },
  });
  return verdict !== null;
}

/* ================================================================== l'arbitrage */

/**
 * Gèle le run en attente d'arbitrage humain (docs/08 §2.3, ADR-9).
 *
 * « L'UI montre le désaccord (texte, verdicts, historique) et vous tranchez
 * (`humanOverride`). AUCUN abaissement automatique de seuil, jamais. » Le run passe en
 * `paused_user` avec un motif explicite ; l'étape reste `pending` et sera rejouée après
 * l'arbitrage — la reprise relira les verdicts arbitrés et conclura sans repayer.
 */
async function demanderArbitrage(
  deps: ExecutorDeps,
  runId: string,
  targetId: string,
  failedJudges: readonly string[],
  /** Le vrai nombre de boucles consommées, et si une relecture du texte retouché a eu lieu. */
  boucles: number = MAX_JUDGE_LOOPS,
  relecture = false,
): Promise<void> {
  deps.log.warn({ runId, targetId, failedJudges }, "non-convergence : arbitrage humain requis");
  await markRun(
    deps.prisma,
    runId,
    "paused_user",
    `Arbitrage humain requis sur ${targetId} : ${failedJudges.join(", ")} refusent après ${Math.min(boucles, MAX_JUDGE_LOOPS)} boucles${relecture ? " et une relecture du texte retouché" : ""} (docs/08 §2.3).`,
  );
}

const CLES_CLARTE: ReadonlySet<string> = new Set(JUGES_CHAPITRE_CLARTE);

/**
 * L'empreinte du texte du chapitre tel qu'il est EN BASE : c'est ce que l'arbitre a sous les
 * yeux. `undefined` si la cible n'est pas un chapitre ou si le chapitre n'existe pas.
 */
async function empreinteDuTextePresente(
  prisma: PrismaClient,
  runId: string,
  targetId: string,
  language: string,
): Promise<string | undefined> {
  const index = /^chapitre:(\d+)$/.exec(targetId)?.[1];
  if (index === undefined) return undefined;
  const run = await prisma.pipelineRun.findUnique({
    where: { id: runId },
    select: { bookId: true },
  });
  if (run === null) return undefined;
  const chapitre = await prisma.chapter.findFirst({
    where: { bookId: run.bookId, language, position: Number(index) + 1 },
    select: { currentVersion: { select: { content: true } } },
  });
  const contenu = chapitre?.currentVersion?.content;
  return contenu === undefined ? undefined : empreinteTexte(contenu);
}

/**
 * L'API d'arbitrage (docs/08 §2.3) — le modèle de données existe (`Verdict.humanOverride`),
 * voici le geste. `accept: true` = « je passe outre le juge » : le verdict porte l'override
 * et le run peut repartir. `accept: false` = « le juge a raison » : rien n'est forcé, et la
 * reprise du run redemandera l'arbitrage — le blocage est le comportement voulu tant qu'un
 * humain n'a pas tranché POUR le texte.
 */
export async function arbitrateVerdicts(
  prisma: PrismaClient,
  input: {
    runId: string;
    targetId: string;
    judgeKeys: readonly string[];
    accept: boolean;
    /** Le verdict que l'écran ou le script a montré ; refusé s'il n'est plus décisif. */
    verdictId?: string;
  },
): Promise<{ overridden: number }> {
  if (!input.accept) return { overridden: 0 };
  const derniers = await prisma.verdict.findMany({
    where: {
      runId: input.runId,
      targetId: input.targetId,
      judgeKey: { in: [...input.judgeKeys] },
    },
    orderBy: { loop: "desc" },
  });
  // Un juge de la chaîne `clarte-1` est nommé, qu'il ait déjà un verdict ou non : sans verdict, la
  // demande est refusée plus bas (aucun bouton), jamais ignorée en silence.
  const jugeClarte = input.judgeKeys.some((cle) => CLES_CLARTE.has(cle))
    ? { language: derniers[0]?.language ?? "fr" }
    : undefined;
  // `clarte-1` : l'accord vaut pour le texte RÉELLEMENT présenté, celui de la base à cet
  // instant (la meilleure version restaurée, ou celle que Will a retouchée) — pas pour celui
  // que le verdict avait jugé. L'ancienne chaîne ne pose aucune empreinte (PR 64, point 1).
  const empreinte =
    jugeClarte === undefined
      ? undefined
      : await empreinteDuTextePresente(prisma, input.runId, input.targetId, jugeClarte.language);
  if (jugeClarte !== undefined && empreinte !== undefined) {
    // 3e passage, D3 : l'accord est posé sur le verdict que `verdictsArbitrables` rend — le même
    // que montrent l'écran et le script — jamais sur un verdict déjà accepté ni sur un verdict
    // qui n'est plus décisif pour le texte présent.
    const tous = await prisma.verdict.findMany({
      where: {
        runId: input.runId,
        targetId: input.targetId,
        judgeKey: { in: [...CLES_CLARTE] },
      },
    });
    const definitions = await prisma.judgeDefinition.findMany({
      where: { key: { in: [...CLES_CLARTE] }, language: jugeClarte.language },
      select: { key: true, blocking: true },
    });
    const bloquants = definitions.filter((juge) => juge.blocking).map((juge) => juge.key);
    const offerts = verdictsArbitrables(tous, empreinte, bloquants);
    const aPoser: typeof offerts = [];
    for (const judgeKey of new Set(input.judgeKeys)) {
      const offert = offerts.find((verdict) => verdict.judgeKey === judgeKey);
      if (offert === undefined) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          `Il n'y a aucun verdict à accepter pour ${judgeKey} sur le texte présent : il est déjà ` +
            `accepté, ou ce juge ne bloque pas, ou son verdict ne porte pas sur ce texte.`,
          { judgeKey, targetId: input.targetId },
        );
      }
      if (
        input.verdictId !== undefined &&
        input.verdictId !== offert.id &&
        tous.some((verdict) => verdict.id === input.verdictId && verdict.judgeKey === judgeKey)
      ) {
        throw new BookForgeError(
          "ILLEGAL_TRANSITION",
          `Le verdict ${input.verdictId} de ${judgeKey} n'est plus décisif pour le texte présent ` +
            `(le verdict à accepter est ${offert.id}) : rechargez la page qualité.`,
          { judgeKey, verdictId: input.verdictId },
        );
      }
      aPoser.push(offert);
    }
    for (const verdict of aPoser) {
      await prisma.verdict.update({
        where: { id: verdict.id },
        data: { humanOverride: true, textHash: empreinte },
      });
    }
    return { overridden: aPoser.length };
  }
  // Ancienne chaîne : le DERNIER verdict de chaque juge porte l'override — c'est lui que le
  // rapport et la reprise lisent (docs/08 §4 : « overrides humains » dans le rapport qualité).
  const vus = new Set<string>();
  let overridden = 0;
  for (const verdict of derniers) {
    if (vus.has(verdict.judgeKey)) continue;
    vus.add(verdict.judgeKey);
    await prisma.verdict.update({
      where: { id: verdict.id },
      data: { humanOverride: true },
    });
    overridden += 1;
  }
  return { overridden };
}

/* ===================================================== les pièces liminaires */

/**
 * « LEXIQUE → juges sur les nouvelles pièces » (docs/06 §2) : préambule, introduction,
 * conclusion, essentiel et lexique viennent d'être écrits et n'ont JAMAIS été jugés — les
 * boucles de chapitre ne les couvrent pas.
 *
 * Elles sont jugées EN BLOC, comme une cible unique : ces pièces sont courtes, se répondent
 * (l'intro promet, la conclusion récapitule, l'essentiel condense), et les juger une à une
 * multiplierait les salves pour perdre précisément ce que J4 doit y vérifier — leur
 * cohérence entre elles. Mêmes juges, mêmes boucles, même arbitrage que pour un chapitre.
 */
export async function runPiecesTribunal(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ converged: boolean; loops: number; failedJudges: string[] }> {
  const { prisma, gateway } = deps;
  const locale = ctx.step.locale ?? "fr";
  const targetId = "pieces:liminaires";

  const liminaires = ctx.pieces
    .filter((piece) => piece.kind !== "chapitre")
    .sort((a, b) => a.position - b.position);
  if (liminaires.length === 0) {
    // Un moule sans aucune pièce liminaire (fiction minimale) : rien à juger n'est pas un
    // échec — mais la sortie le DIT, elle ne fait pas semblant d'avoir jugé.
    return { converged: true, loops: 0, failedJudges: [] };
  }
  const juges = await loadJudges(prisma, CHAPTER_JUDGES, ctx.mold, locale);

  /**
   * REPRISE — et cette fois vraiment « comme la boucle de chapitre » (D-143).
   *
   * La version d'avant portait ce commentaire et ne portait pas le code. Elle demandait
   * l'arbitrage dès qu'elle trouvait UN refus, **quelle que soit la boucle**. Conséquence
   * mesurée le 2026-08-16 : le run s'est arrêté pendant les passes de la boucle 1 ; au
   * redémarrage, la reprise a vu douze refus de boucle 1 et a gelé le run pour arbitrage —
   * **les boucles 2 et 3 n'ont jamais eu lieu**. On allait demander à un humain de trancher
   * sur des liminaires que le pipeline n'avait jamais laissées se corriger.
   *
   * C'est le défaut que le Tribunal des chapitres documente à l'identique (« 2026-08-11 —
   * c'est arrivé, deux fois »), et il y était corrigé. Ici il ne l'était pas : le commentaire
   * affirmait la parité, personne ne l'avait vérifiée.
   *
   * Deux règles reprises telles quelles :
   *
   * - **arbitrage SEULEMENT à `MAX_JUDGE_LOOPS`** — avant, on reprend et on réécrit ;
   * - **idempotence par JUGE, pas par boucle** : une salve coupée en deux (pause quota,
   *   plantage) se termine, elle ne se déclare pas close. Sans cela, un Tribunal amputé de
   *   moitié conclurait en silence — précisément ce que la boucle de chapitre nomme.
   */
  const dejaRendus = await prisma.verdict.findMany({
    where: { runId, targetType: "book", targetId },
    orderBy: { loop: "asc" },
  });
  const derniereBoucle = dejaRendus.reduce((max, verdict) => Math.max(max, verdict.loop), 0);
  const boucleComplete = (boucle: number): boolean => {
    const rendus = new Set(
      dejaRendus.filter((verdict) => verdict.loop === boucle).map((verdict) => verdict.judgeKey),
    );
    return juges.every((juge) => rendus.has(juge.key));
  };
  const refusDe = (boucle: number) =>
    dejaRendus
      .filter((verdict) => verdict.loop === boucle)
      .filter((verdict) => {
        const juge = juges.find((candidate) => candidate.key === verdict.judgeKey);
        return (juge?.blocking ?? false) && !verdict.passed && !verdict.humanOverride;
      });

  if (derniereBoucle > 0 && boucleComplete(derniereBoucle)) {
    const refus = refusDe(derniereBoucle);
    if (refus.length === 0) return { converged: true, loops: derniereBoucle, failedJudges: [] };
    if (derniereBoucle >= MAX_JUDGE_LOOPS) {
      await demanderArbitrage(
        deps,
        runId,
        targetId,
        refus.map((verdict) => verdict.judgeKey),
      );
      return {
        converged: false,
        loops: derniereBoucle,
        failedJudges: refus.map((verdict) => verdict.judgeKey),
      };
    }
  }

  const courantes = liminaires.map((piece) => ({ ...piece }));

  /**
   * Les passes de la boucle coupée, rejouées AVANT d'ouvrir la suivante.
   *
   * Les passes vivent à la fin d'une boucle : reprendre « à la boucle suivante » les
   * sauterait, et la boucle n+1 rejugerait un texte inchangé. Les reproches sont en base
   * (`Verdict.charges`) — on les rejoue. L'idempotence est celle du Tribunal des chapitres :
   * une passe dont le journal porte déjà un appel `ok` pour cette boucle n'est pas repayée.
   */
  const premiereBoucle =
    derniereBoucle > 0 && !boucleComplete(derniereBoucle) ? derniereBoucle : derniereBoucle + 1;
  if (derniereBoucle > 0 && derniereBoucle < MAX_JUDGE_LOOPS && boucleComplete(derniereBoucle)) {
    const refusAReecrire = refusDe(derniereBoucle);
    if (refusAReecrire.length > 0) {
      deps.log.info(
        { runId, targetId, boucle: derniereBoucle, refus: refusAReecrire.length },
        "liminaires : reprise — rejeu des passes de la boucle coupée (D-143)",
      );
      const verdictsEchec = refusAReecrire.map((verdict) => ({
        judgeKey: verdict.judgeKey,
        payload: { charges: verdict.charges },
      }));
      const passes = new Set<RewritePass>();
      for (const verdict of refusAReecrire) {
        const pass = passForJudge(verdict.judgeKey);
        if (pass !== undefined) passes.add(pass);
      }
      for (const pass of passes) {
        const verdictsDeLaPasse = verdictsEchec.filter((v) => passForJudge(v.judgeKey) === pass);
        if (verdictsDeLaPasse.length === 0) continue;
        for (const [index, piece] of courantes.entries()) {
          const dejaAppliquee = await prisma.llmCall.findFirst({
            where: {
              runId,
              stepKey: clePassePiece(pass, piece.kind, derniereBoucle),
              outcome: "ok",
            },
            select: { id: true },
          });
          if (dejaAppliquee !== null) continue;
          const pourLaPiece = verdictsCiblant(verdictsDeLaPasse, piece.content);
          if (pourLaPiece.length === 0) continue;
          courantes[index] = {
            ...piece,
            content: await appliquerPasse(
              deps,
              runId,
              ctx,
              { piece, cle: `piece:${piece.kind}`, ctx },
              pass,
              derniereBoucle,
              piece.content,
              pourLaPiece,
            ),
          };
        }
      }
    }
  }

  for (let boucle = premiereBoucle; boucle <= MAX_JUDGE_LOOPS; boucle += 1) {
    const texte = assembler(courantes);
    const vues: VerdictView[] = [];
    const payloads = new Map<string, unknown>();

    for (const juge of juges) {
      const outcome = await runJudge(gateway, {
        judge: juge,
        target: {
          targetType: "book",
          targetId,
          text: texte,
          readingContract: readingContract(ctx),
          calibrationExcerpts: juge.rubric.comparative ? calibrationExcerpts(ctx) : undefined,
          // J3 « croise avec la FactBase » (annexe D.1) : sans elle, il jugerait l'exactitude
          // de mémoire — précisément ce qu'il existe pour empêcher.
          extraContext: contexteDuJuge(juge.key, ctx),
        },
        meta: { runId, stepKey: cleJugePieces(juge.key, boucle) },
        threshold: juge.threshold,
      });
      exigerVerdict(outcome, `Pièces liminaires : ${juge.key} n'a pas rendu de verdict`);
      if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
        /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
        throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
      }
      await prisma.verdict.create({
        data: {
          runId,
          judgeKey: juge.key,
          language: juge.language,
          targetType: "book",
          targetId,
          loop: boucle,
          score: outcome.score,
          charges: outcome.payload.charges as never,
          passed: outcome.passed === true,
          textHash: empreinteTexte(texte),
        },
      });
      vues.push({ judgeKey: juge.key, blocking: juge.blocking, passed: outcome.passed === true });
      payloads.set(juge.key, outcome.payload);
    }

    const decision = decideLoop(vues, boucle);
    if (decision.kind === "converged") {
      return { converged: true, loops: boucle, failedJudges: [] };
    }
    if (decision.kind === "arbitration") {
      await demanderArbitrage(deps, runId, targetId, decision.failedJudges);
      return { converged: false, loops: boucle, failedJudges: decision.failedJudges };
    }

    /**
     * LES PASSES, PIÈCE PAR PIÈCE.
     *
     * Les liminaires sont jugées EN BLOC — leur cohérence entre elles est précisément ce que
     * J4 vérifie — mais elles se RÉÉCRIVENT une par une : une passe opère un texte, et lui
     * servir les cinq pièces d'un coup reviendrait à lui demander de réécrire un livre.
     * Chaque reproche part donc vers la pièce dont il cite un passage. Un reproche dont la
     * citation ne se retrouve nulle part n'est pas perdu en silence : il est DIT.
     */
    const verdictsEchec = decision.failedJudges.map((judgeKey) => ({
      judgeKey,
      payload: payloads.get(judgeKey),
    }));
    for (const pass of decision.passes) {
      const verdictsDeLaPasse = verdictsEchec.filter((v) => passForJudge(v.judgeKey) === pass);
      if (verdictsDeLaPasse.length === 0) continue;

      const orphelines = chargesOrphelines(verdictsDeLaPasse, courantes);
      if (orphelines > 0) {
        deps.log.warn(
          { runId, targetId, pass, boucle, orphelines },
          "liminaires : des reproches ne citent aucune pièce et ne seront pas opérés",
        );
      }

      for (const [index, piece] of courantes.entries()) {
        const pourLaPiece = verdictsCiblant(verdictsDeLaPasse, piece.content);
        if (pourLaPiece.length === 0) continue;
        const reecrit = await appliquerPasse(
          deps,
          runId,
          ctx,
          { piece, cle: `piece:${piece.kind}`, ctx },
          pass,
          boucle,
          piece.content,
          pourLaPiece,
        );
        courantes[index] = { ...piece, content: reecrit };
      }
    }

    /**
     * UNE BOUCLE QUI N'A RIEN CHANGÉ NE MÉRITE PAS LA SUIVANTE (D-142).
     *
     * C'est la contrepartie du garde-fou assoupli plus haut. Une passe a désormais le droit
     * de s'abstenir en motivant son refus — ce qui est juste, et ce qui rouvre le risque que
     * l'ancien garde-fou couvrait de travers : si les trois passes s'abstiennent, le texte
     * est identique et la boucle suivante repaie quinze juges pour lire le même bloc et
     * rendre le même verdict.
     *
     * Le risque est traité ICI, où il se mesure vraiment : on compare le texte assemblé
     * AVANT et APRÈS les passes. Rien n'a bougé ⇒ on ne relance pas, on va à l'arbitrage
     * avec les juges qui refusent. C'est la bonne issue et non un échec : le Tribunal a bien
     * jugé, les passes ont bien répondu, et ce qu'elles disent — le reproche demande une
     * décision de contenu, pas une retouche — est précisément ce qu'un humain doit trancher.
     */
    if (assembler(courantes) === texte) {
      const refus = vues.filter((v) => v.blocking && !v.passed).map((v) => v.judgeKey);
      deps.log.warn(
        { runId, targetId, boucle, refus },
        "boucle stérile : aucune passe n'a modifié le texte, arbitrage humain plutôt qu'une " +
          "boucle de plus sur un bloc identique (D-142)",
      );
      await demanderArbitrage(deps, runId, targetId, refus);
      return { converged: false, loops: boucle, failedJudges: refus };
    }
  }

  /* c8 ignore next 5 — `decideLoop` rend `arbitration` à MAX_JUDGE_LOOPS : inatteignable. */
  throw new BookForgeError(
    "ILLEGAL_TRANSITION",
    "Boucle de Tribunal épuisée sans décision (pièces liminaires).",
    { targetId },
  );
}

/** Le bloc jugé : les liminaires dans l'ordre, chacune sous son titre. */
function assembler(pieces: readonly PieceEcrite[]): string {
  return pieces.map((piece) => `## ${piece.title}\n\n${piece.content}`).join("\n\n");
}

/** Les verdicts réduits aux reproches qui citent CETTE pièce — les autres ne la concernent pas. */
function verdictsCiblant(
  verdicts: readonly { judgeKey: string; payload: unknown }[],
  contenu: string,
): { judgeKey: string; payload: unknown }[] {
  const retenus: { judgeKey: string; payload: unknown }[] = [];
  for (const verdict of verdicts) {
    const charges = chargesDuPayload(verdict.payload).filter((charge) =>
      contenu.includes(charge.quote),
    );
    if (charges.length > 0) retenus.push({ judgeKey: verdict.judgeKey, payload: { charges } });
  }
  return retenus;
}

/** Combien de reproches ne retombent sur AUCUNE pièce — un silence qu'il faut pouvoir dire. */
function chargesOrphelines(
  verdicts: readonly { judgeKey: string; payload: unknown }[],
  pieces: readonly PieceEcrite[],
): number {
  let orphelines = 0;
  for (const verdict of verdicts) {
    for (const charge of chargesDuPayload(verdict.payload)) {
      if (!pieces.some((piece) => piece.content.includes(charge.quote))) orphelines += 1;
    }
  }
  return orphelines;
}

function chargesDuPayload(payload: unknown): { quote: string }[] {
  const brutes = (payload as { charges?: unknown })?.charges;
  if (!Array.isArray(brutes)) return [];
  return brutes.filter(
    (charge): charge is { quote: string } =>
      typeof (charge as { quote?: unknown })?.quote === "string" &&
      (charge as { quote: string }).quote.length > 0,
  );
}

/* ========================================================== re-jugement sur diff */

/**
 * REJUGEMENT-DIFF (docs/06 §2, N.5) : après les passes globales W4-W6, seuls les chapitres
 * dont le texte a CHANGÉ depuis leur dernier verdict repassent au Tribunal. Re-juger tout
 * paierait des salves entières pour des textes déjà jugés à l'identique.
 */
export async function runRejudgeDiff(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ rejudged: number[]; converged: boolean; failedJudges: string[] }> {
  const { prisma, gateway } = deps;
  const locale = ctx.step.locale ?? "fr";
  const juges = await loadJudges(prisma, CHAPTER_JUDGES, ctx.mold, locale);
  const chapitres = ctx.pieces.filter((piece) => piece.kind === "chapitre");

  const rejudged: number[] = [];
  const failedJudges: string[] = [];

  for (const chapitre of chapitres) {
    const chapterIndex = chapitre.position - 1;
    const targetId = `chapitre:${chapterIndex}`;

    // A-t-il changé depuis le dernier jugement ? Le Tribunal de chapitre a jugé une version ;
    // si la version COURANTE a été produite par une passe globale (W4/W5/W6), le texte jugé
    // n'est plus le texte du livre.
    const version = await prisma.chapter.findUnique({
      where: {
        bookId_language_position: {
          bookId: ctx.bookId,
          language: locale,
          position: chapitre.position,
        },
      },
      select: { currentVersion: { select: { producedBy: true } } },
    });
    const producedBy = version?.currentVersion?.producedBy ?? "";
    const modifie = [
      "W4-harmonisateur",
      "W5-verificateur-final-faits",
      "W6-polisseur-typographique",
    ].includes(producedBy);
    if (!modifie) continue;

    rejudged.push(chapterIndex);

    /**
     * IDEMPOTENCE PAR JUGE — la même que le Tribunal de chapitre, et elle manquait ICI.
     * Sans elle, chaque reprise re-jugeait TOUT (36 appels), écrivait de nouveaux refus,
     * re-pausait — et l'arbitrage relançait la roue : trois tours mesurés le 2026-08-11,
     * 108 puis 121 puis 143 verdicts arbitrés pour le même texte inchangé. Un verdict de
     * re-jugement déjà rendu est RELU ; un verdict arbitré vaut passage.
     */
    const dejaRendus = await prisma.verdict.findMany({
      where: { runId, targetType: "chapter_version", targetId, loop: MAX_JUDGE_LOOPS + 1 },
      orderBy: { createdAt: "asc" },
    });
    const parJuge = new Map<string, (typeof dejaRendus)[number]>();
    for (const verdict of dejaRendus) {
      const connu = parJuge.get(verdict.judgeKey);
      // Le meilleur état l'emporte : un verdict arbitré ou passé prime sur un refus.
      if (connu === undefined || verdict.passed || verdict.humanOverride) {
        parJuge.set(verdict.judgeKey, verdict);
      }
    }

    const vues: VerdictView[] = [];
    for (const juge of juges) {
      const archive = parJuge.get(juge.key);
      if (archive !== undefined) {
        vues.push({
          judgeKey: juge.key,
          blocking: juge.blocking,
          passed: archive.passed || archive.humanOverride,
        });
        continue;
      }
      const outcome = await runJudge(gateway, {
        judge: juge,
        target: {
          targetType: "chapter_version",
          targetId,
          text: chapitre.content,
          readingContract: readingContract(ctx),
          calibrationExcerpts: juge.rubric.comparative ? calibrationExcerpts(ctx) : undefined,
          extraContext: contexteDuJuge(juge.key, ctx),
        },
        meta: { runId, stepKey: cleJugeRejugement(juge.key, chapterIndex) },
        threshold: juge.threshold,
      });
      exigerVerdict(
        outcome,
        `Re-jugement : ${juge.key} n'a pas rendu de verdict (chapitre ${chapterIndex})`,
      );
      if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
        /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
        throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
      }
      await prisma.verdict.create({
        data: {
          runId,
          judgeKey: juge.key,
          language: juge.language,
          targetType: "chapter_version",
          targetId,
          // Boucle 4+ : le re-jugement s'empile APRÈS les boucles du Tribunal de chapitre,
          // pour que « dernier verdict = note finale » reste vrai dans le rapport.
          loop: MAX_JUDGE_LOOPS + 1,
          score: outcome.score,
          charges: outcome.payload.charges as never,
          passed: outcome.passed === true,
          textHash: empreinteTexte(chapitre.content),
        },
      });
      vues.push({ judgeKey: juge.key, blocking: juge.blocking, passed: outcome.passed === true });
    }
    failedJudges.push(
      ...vues.filter((vue) => vue.blocking && !vue.passed).map((vue) => vue.judgeKey),
    );
  }

  if (failedJudges.length > 0) {
    // Un refus APRÈS les passes globales est grave : le texte final du livre est en cause.
    // Pas de boucle ici — les W ciblées referaient dériver ce que W4-W6 viennent d'unifier.
    // Arbitrage humain directement.
    await markRun(
      deps.prisma,
      runId,
      "paused_user",
      `Re-jugement sur diff : ${[...new Set(failedJudges)].join(", ")} refusent le manuscrit final (N.5). ${PHRASE_ARBITRAGE}.`,
    );
  }

  return {
    rejudged,
    converged: failedJudges.length === 0,
    failedJudges: [...new Set(failedJudges)],
  };
}

/* ================================================================ double jury */

/**
 * DOUBLE-JURY (docs/08 §2.4) : « re-passage de J1/J4/J6/J7/J14/J15 sur le manuscrit COMPLET
 * assemblé (la version exacte qui part en fabrication — N.5), chapitres en ordre mélangé »
 * + les juges du manuscrit (docs/08 §3) : J5 inter-chapitres, J17 fluidité, J13 buzz.
 *
 * Écrit le rapport qualité sur l'Edition à la fin (docs/08 §4) — c'est le document de
 * confiance du checkpoint final.
 */
export async function runDoubleJury(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ passed: boolean; judgeKeys: string[]; failedJudges: string[] }> {
  const { prisma, gateway } = deps;
  const locale = ctx.step.locale ?? "fr";
  const chapitres = ctx.pieces.filter((piece) => piece.kind === "chapitre");

  const juryKeys = [...DOUBLE_JURY_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES];
  const juges = await loadJudges(prisma, juryKeys, ctx.mold, locale);
  const manuscritMelange = buildShuffledManuscript(ctx.pieces);
  const coutures = buildSeams(chapitres);

  /**
   * IDEMPOTENCE PAR JUGE — la même que le Tribunal de chapitre et le rejugement-diff, qui
   * manquait ici aussi : chaque reprise rejugeait les neuf juges du manuscrit (≈ 18 min
   * de quota), écrivait de nouveaux refus, re-pausait — la roue du 2026-08-11. Un verdict
   * déjà rendu est relu ; un verdict arbitré vaut passage.
   */
  const dejaRendusJury = await prisma.verdict.findMany({
    where: { runId, targetType: "book", targetId: "manuscrit", loop: 1 },
    orderBy: { createdAt: "asc" },
  });
  const parJugeJury = new Map<string, (typeof dejaRendusJury)[number]>();
  for (const verdict of dejaRendusJury) {
    const connu = parJugeJury.get(verdict.judgeKey);
    if (connu === undefined || verdict.passed || verdict.humanOverride) {
      parJugeJury.set(verdict.judgeKey, verdict);
    }
  }

  const vues: VerdictView[] = [];
  for (const juge of juges) {
    const archive = parJugeJury.get(juge.key);
    if (archive !== undefined) {
      vues.push({
        judgeKey: juge.key,
        blocking: juge.blocking,
        passed: archive.passed || archive.humanOverride,
      });
      continue;
    }
    const outcome = await runJudge(gateway, {
      judge: juge,
      target: {
        targetType: "book",
        targetId: "manuscrit",
        text: manuscritMelange,
        readingContract: readingContract(ctx),
        calibrationExcerpts: juge.rubric.comparative ? calibrationExcerpts(ctx) : undefined,
        extraContext: contexteDuJuge(juge.key, ctx, coutures),
      },
      meta: { runId, stepKey: cleJugeJury2(juge.key) },
      threshold: juge.threshold,
    });
    exigerVerdict(outcome, `Double jury : ${juge.key} n'a pas rendu de verdict`);
    if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
      /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
      throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
    }
    await prisma.verdict.create({
      data: {
        runId,
        judgeKey: juge.key,
        language: juge.language,
        targetType: "book",
        targetId: "manuscrit",
        loop: 1,
        score: outcome.score,
        charges: outcome.payload.charges as never,
        passed: outcome.passed === true,
        textHash: empreinteTexte(manuscritMelange),
      },
    });
    vues.push({ judgeKey: juge.key, blocking: juge.blocking, passed: outcome.passed === true });
  }

  const refus = vues.filter((vue) => vue.blocking && !vue.passed).map((vue) => vue.judgeKey);
  const passed = refus.length === 0;

  // ------------------------------------------------ le rapport qualité (docs/08 §4)
  await ecrireRapportQualite(deps, runId, ctx, {
    run: true,
    judgeKeys: juges.map((juge) => juge.key),
    passed,
  });

  if (!passed) {
    await markRun(
      deps.prisma,
      runId,
      "paused_user",
      `Double jury : ${refus.join(", ")} refusent le manuscrit assemblé (docs/08 §2.4). ${PHRASE_ARBITRAGE}.`,
    );
  }
  return { passed, judgeKeys: juges.map((juge) => juge.key), failedJudges: refus };
}

/**
 * La dernière mesure d'étalonnage, si `bookforge calibrate` a tourné (docs/08 §4 :
 * « comparaisons d'étalonnage » dans le rapport qualité). Absente ⇒ tableau vide — un
 * étalonnage jamais fait est une information, pas une erreur ; ILLISIBLE ⇒ avertissement
 * journalisé et tableau vide, car un fichier corrompu ne doit pas bloquer un livre.
 *
 * Exportée pour être testée contre le fichier que `calibrate` ÉCRIT VRAIMENT : les racines
 * temporaires des tests n'ayant jamais d'étalonnage, ce lecteur n'avait jamais lu un vrai
 * fichier avant le 2026-08-09 — et il en gardait les champs riches, que le schéma strict du
 * rapport refusait.
 */
export function lireEtalonnage(
  deps: ExecutorDeps,
  locale: "fr" | "en",
): { judgeKey: string; humanScore: number; judgeScore: number }[] {
  try {
    // PAR LANGUE : le rapport d'une édition française ne joint que l'étalonnage des juges
    // français. Le fichier unique d'avant se faisait écraser par `calibrate --lang en`,
    // et le rapport joignait alors l'écart d'un autre tribunal sans le dire. Le nom vit
    // dans `shared` — le CLI l'écrit, le worker le lit, une seule règle pour les deux.
    const chemin = getPaths().under(...calibrationFileSegments(locale));
    if (!existsSync(chemin)) return [];
    const brut = JSON.parse(readFileSync(chemin, "utf8")) as { entries?: unknown };
    if (!Array.isArray(brut.entries)) return [];
    return (
      brut.entries
        .map(
          (entree) => entree as { judgeKey?: unknown; humanScore?: unknown; judgeScore?: unknown },
        )
        .filter(
          (entree): entree is { judgeKey: string; humanScore: number; judgeScore: number } =>
            typeof entree.judgeKey === "string" &&
            typeof entree.humanScore === "number" &&
            typeof entree.judgeScore === "number",
        )
        // TAILLÉ aux trois champs, pas seulement filtré : `bookforge calibrate` écrit des
        // entrées RICHES (`sampleId`, `gap`), et le schéma strict du rapport qualité
        // refuse tout champ inconnu. Garder l'objet entier faisait échouer DOUBLE-JURY sur
        // toute machine où `calibrate` avait déjà tourné — et sur AUCUNE machine de test,
        // dont les racines temporaires n'ont jamais de fichier d'étalonnage. Trouvé par le
        // premier livre complet du produit réel, le 2026-08-09.
        .map(({ judgeKey, humanScore, judgeScore }) => ({ judgeKey, humanScore, judgeScore }))
    );
  } catch (error) {
    deps.log.warn({ err: error }, "étalonnage illisible : rapport qualité sans comparaisons");
    return [];
  }
}

/**
 * Agrège les verdicts du run en rapport qualité et l'écrit sur l'Edition (docs/08 §4).
 * Les métriques de lisibilité viennent des sorties des étapes TRIBUNAL — elles y ont été
 * archivées précisément pour ce moment.
 */
export async function ecrireRapportQualite(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  doubleJury: { run: boolean; judgeKeys: string[]; passed: boolean },
): Promise<void> {
  const { prisma } = deps;
  const locale = (ctx.step.locale ?? "fr") as "fr" | "en";
  /**
   * Les verdicts de CETTE langue, comme le fait `archiverRapportLocale`.
   *
   * Le rapport est écrit sur l'`Edition`, qui est par langue, et c'est LUI que l'humain lit
   * pour décider de publier (docs/08 §4, ADR-9). Sans ce filtre, un run bilingue versait les
   * verdicts anglais dans le rapport français : les totaux — juges passés, échecs bloquants,
   * reproches restants — auraient compté contre le livre français des refus appartenant à
   * l'anglais.
   *
   * Le défaut était LATENT, et c'est pour cela qu'il faut le dire : sur le run du
   * 2026-08-12, les quatre rapports en base ne contiennent chacun que leur propre langue,
   * parce que la branche anglaise ne rend ses verdicts qu'APRÈS le double jury français.
   * Rien ne garantit cet ordre — un `translate-sync`, ou un tribunal rejoué après la
   * traduction, suffit à le rompre. La fonction sœur filtrait déjà ; celle-ci ne le faisait
   * pas, et deux agrégats du même document ne peuvent pas répondre à deux règles.
   */
  const verdicts = await prisma.verdict.findMany({
    where: { runId, language: locale, NOT: { targetId: { contains: ":refus:" } } },
  });

  // `clarte-1` : les juges de la chaîne s'ajoutent à ceux d'avant, seuils et caractère bloquant
  // lus dans le registre (PR 64, point 7). Sans eux, leurs refus ne comptaient pour rien et leur
  // seuil retombait sur la valeur par défaut.
  const anciens = await loadJudges(
    prisma,
    [...new Set([...CHAPTER_JUDGES, ...DOUBLE_JURY_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES])],
    ctx.mold,
    locale,
  );
  // `clarte-1` : les juges de la chaîne s'ajoutent à ceux d'avant, seuils et caractère bloquant
  // lus dans le registre (PR 64, point 7). Sans eux, leurs refus ne comptaient pour rien et leur
  // seuil retombait sur la valeur par défaut.
  const tous = estClarte(ctx.options)
    ? [
        ...anciens,
        ...(await loadJudges(prisma, jugesDuChapitre(ctx.options), ctx.mold, locale, false)),
      ]
    : anciens;

  // Les métriques mécaniques archivées par chaque étape TRIBUNAL, converties vers le
  // miroir zod de la colonne (`readabilityMetricsSchema`) : le paquet tribunal mesure,
  // le schéma de la base archive — deux vocabulaires voisins, UNE conversion, ici.
  const readability: SharedReadabilityMetrics[] = [];
  for (const [stepKey, output] of ctx.outputs.entries()) {
    if (!stepKey.startsWith("TRIBUNAL:chapitre:")) continue;
    const sortie = output as {
      readability?: ReadabilityMetrics;
      readabilityBreaches?: string[];
    } | null;
    const metrics = sortie?.readability;
    if (metrics === undefined) continue;
    readability.push({
      chapterPosition: metrics.chapterPosition,
      averageSentenceWords: metrics.averageSentenceWords,
      longSentenceRatio: metrics.longSentenceRatio,
      averageWordLength: metrics.averageWordLength,
      rareWordRatio: metrics.rareWordRatio,
      newConceptsPerThousandWords: metrics.newConceptsPerThousandWords,
      readabilityIndex: metrics.fleschKandelMoles,
      outOfBounds: (sortie?.readabilityBreaches?.length ?? 0) > 0,
    });
  }

  const report = buildQualityReport({
    locale,
    calibration: lireEtalonnage(deps, locale),
    verdicts: verdicts.map((verdict) => ({
      judgeKey: verdict.judgeKey,
      language: verdict.language,
      loop: verdict.loop,
      score: verdict.score,
      passed: verdict.passed,
      humanOverride: verdict.humanOverride,
      charges: verdict.charges,
      targetType: verdict.targetType,
      targetId: verdict.targetId,
    })),
    thresholds: new Map(tous.map((juge) => [juge.key, juge.threshold])),
    blocking: new Set(tous.filter((juge) => juge.blocking).map((juge) => juge.key)),
    readability: readability.sort((a, b) => a.chapterPosition - b.chapterPosition),
    doubleJury,
    generatedAt: new Date(),
  });

  const run = await prisma.pipelineRun.findUniqueOrThrow({
    where: { id: runId },
    select: { editionId: true },
  });
  if (run.editionId === null) {
    // Un run sans édition n'a pas d'endroit où archiver le rapport : le dire vaut mieux que
    // de le perdre — le rapport est LE document du checkpoint final (ADR-9).
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Le run ${runId} n'est rattaché à aucune édition : le rapport qualité n'a nulle part où vivre (docs/08 §4).`,
      { runId },
    );
  }
  await prisma.edition.update({
    where: { id: run.editionId },
    data: { qualityReport: report as never },
  });
}

/* ================================================================ banc d'essai */

/**
 * BANC-ESSAI (annexe 99 L.3, docs/10 §5) : chaque `BookArtifact` du livre est réellement
 * exécuté sur les runners disponibles, ses sorties sont jugées par J16, et le livre affiche
 * honnêtement le périmètre testé.
 */
/**
 * Les runners du banc, périmètre réel compris (docs/10 §5).
 *
 * Fonction NOMMÉE et exportée, et non deux lignes écrites dans `runArtifactBench` : le seul
 * défaut possible ici est un branchement absent, et un branchement caché dans un exécuteur
 * qui exige Postgres, Redis et un livre en base n'est vérifiable par aucun test. Le dépôt a
 * payé six lots pour l'apprendre (`rearmerLesPausesQuota`, D-032).
 *
 * Les clés tierces sont chargées à CHAQUE banc, et non une fois au démarrage : déposer une
 * clé ne doit pas demander de redémarrer le worker, et le banc est une étape rare — deux
 * lectures de fichier n'y pèsent rien. Une clé absente reste le cas nominal ; une clé
 * déposée mais illisible LÈVE (docs/18 §1), parce qu'annoncer « non testé sur ChatGPT »
 * alors que le connecteur est configuré serait un périmètre affiché faux.
 */
export async function runnersDuBanc(gateway: ExecutorDeps["gateway"]): Promise<TestRunner[]> {
  const keys = await loadProviderKeys({ secretsDir: getPaths().secrets });
  return createBenchRunners({ gateway, keys });
}

export async function runArtifactBench(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
): Promise<{ tested: number; validated: number; failed: string[] }> {
  const { prisma, gateway } = deps;
  const locale = ctx.step.locale ?? "fr";
  const artifacts = await prisma.bookArtifact.findMany({ where: { bookId: ctx.bookId } });
  if (artifacts.length === 0) {
    // Un moule à banc d'essai sans artefact : rien à tester N'EST PAS un succès de test.
    // Le run continue (le livre peut légitimement ne pas encore avoir d'artefacts), mais la
    // sortie de l'étape le dit en clair.
    return { tested: 0, validated: 0, failed: [] };
  }

  const [j16] = await loadJudges(prisma, ["J16-banc-essai"], ctx.mold, locale);
  /* c8 ignore next — `loadJudges` lève si J16 manque. */
  if (j16 === undefined) throw new BookForgeError("CONFIG_INVALID", "J16 introuvable.", {});
  const runners = await runnersDuBanc(gateway);

  let validated = 0;
  const failed: string[] = [];

  for (const artifact of artifacts) {
    // Les cas de test viennent des tests DÉJÀ déclarés (rejouables, docs/15 L.4) ou, à
    // défaut, d'un cas générique dérivé du titre — deux minimum, exigés par le banc.
    const existants = await prisma.artifactTest.findMany({
      where: { artifactId: artifact.id },
      select: { input: true },
      distinct: ["input"],
    });
    const cases: BenchCase[] =
      existants.length >= 2
        ? existants.map((test) => ({
            input: test.input,
            expectation: `La sortie fait ce que « ${artifact.title} » promet.`,
          }))
        : [
            {
              input: `Cas nominal : applique « ${artifact.title} » à un exemple réaliste.`,
              expectation: `La sortie fait ce que « ${artifact.title} » promet.`,
            },
            {
              input: `Cas limite : applique « ${artifact.title} » à une entrée minimale ou ambiguë.`,
              expectation: "La sortie reste utilisable et signale l'ambiguïté au lieu d'inventer.",
            },
          ];

    const loop =
      ((
        await prisma.artifactTest.aggregate({
          where: { artifactId: artifact.id },
          _max: { loop: true },
        })
      )._max.loop ?? 0) + 1;

    const bench = await runBench(artifact, cases, runners, {
      runId,
      stepKey: cleBancJ16(artifact.id),
    });

    const texteJuge = buildBenchJudgeText(artifact, cases, bench);
    const outcome = await runJudge(gateway, {
      judge: j16,
      target: { targetType: "artifact", targetId: artifact.id, text: texteJuge },
      meta: { runId, stepKey: cleJugeJ16(artifact.id, loop) },
      threshold: j16.threshold,
    });
    exigerVerdict(outcome, `J16 n'a pas rendu de verdict sur « ${artifact.title} »`);
    if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
      /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
      throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
    }

    const passed = outcome.passed === true;
    await prisma.$transaction(async (tx) => {
      for (const execution of bench.executions) {
        await tx.artifactTest.create({
          data: {
            artifactId: artifact.id,
            targetModel: execution.targetModel,
            input: execution.input,
            output: execution.output,
            verdict: passed ? "pass" : "fail",
            loop,
          },
        });
      }
      await tx.verdict.create({
        data: {
          runId,
          judgeKey: j16.key,
          language: j16.language,
          targetType: "artifact",
          targetId: artifact.id,
          loop,
          score: outcome.score ?? 0,
          charges: (outcome.payload?.charges ?? []) as never,
          passed,
        },
      });
      await tx.bookArtifact.update({
        where: { id: artifact.id },
        data: {
          validated: passed,
          // docs/10 §5 : « testés sur Claude <version>, <date> » — les VRAIES valeurs.
          //
          // Ce champ portait jusqu'ici `bench.testedModels`, la matière BRUTE du banc : un
          // tableau nu que `testedModelsSchema` rejette, sans `locale` ni `disclosure`. La
          // phrase que le document fait imprimer dans le livre n'avait donc, littéralement,
          // aucun producteur — et la colonne se remplissait d'un JSON que plus personne
          // n'aurait su relire. `buildTestedModels` porte aussi le périmètre NON testé
          // (connecteur absent, connecteur en panne), qui disparaissait entièrement ici.
          testedModels: buildTestedModels(bench, { passed, locale }) as never,
        },
      });
    });

    if (passed) validated += 1;
    else failed.push(artifact.title);
  }

  return { tested: artifacts.length, validated, failed };
}

/* ===================================================== Tribunal d'une LOCALE (docs/12) */

/**
 * Le Tribunal COMPLET d'une langue traduite (docs/12 §1.4 : « Tribunal EN COMPLET —
 * 17 juges version EN ») : la salve des juges de texte, version de la locale, sur le
 * manuscrit traduit ENTIER. Idempotent par verdict, comme les autres salves.
 *
 * Pas de boucle de réécriture ici : les passes W sont des gabarits FRANÇAIS, et un
 * refus EN se corrige par T3/arbitrage humain (D-031) — un refus GÈLE la branche, il ne
 * tourne pas à vide.
 */
export async function runLocaleTribunal(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  locale: string,
): Promise<{ converged: boolean; failedJudges: string[]; verdictsRendered: number }> {
  const { prisma, gateway } = deps;
  if (ctx.pieces.length === 0) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `TRIBUNAL:${locale} : aucun manuscrit ${locale} — la traduction n'a rien produit.`,
      { runId },
    );
  }
  // `new Set` obligatoire : J5-anti-redondance figure dans les DEUX listes, et la
  // concaténation nue le faisait siéger deux fois — un appel LLM payé en trop à chaque
  // run réel (relecture lot 7, I2). Le double jury FR déduplique déjà, ligne 1098.
  const juges = await loadJudges(
    prisma,
    [...new Set([...CHAPTER_JUDGES, ...MANUSCRIPT_EXTRA_JUDGES])],
    ctx.mold,
    locale,
  );
  const manuscrit = [...ctx.pieces]
    .sort((a, b) => a.position - b.position)
    .map((piece) => `## ${piece.title}\n\n${piece.content}`)
    .join("\n\n");
  const targetId = `manuscrit:${locale}`;

  const dejaRendus = await prisma.verdict.findMany({
    where: { runId, targetType: "book", targetId },
    select: { judgeKey: true, passed: true, humanOverride: true },
  });
  const parJuge = new Map(dejaRendus.map((verdict) => [verdict.judgeKey, verdict]));

  let verdictsRendered = 0;
  const refus: string[] = [];
  for (const juge of juges) {
    const archive = parJuge.get(juge.key);
    if (archive !== undefined) {
      if (juge.blocking && !archive.passed && !archive.humanOverride) refus.push(juge.key);
      continue;
    }
    const outcome = await runJudge(gateway, {
      judge: juge,
      target: {
        targetType: "book",
        targetId,
        text: manuscrit,
        readingContract: readingContract(ctx),
        calibrationExcerpts: undefined,
        extraContext: contexteDuJuge(juge.key, ctx),
      },
      meta: { runId, stepKey: cleJugeDeLangue(juge.key, locale) },
      threshold: juge.threshold,
    });
    exigerVerdict(outcome, `Tribunal ${locale} : ${juge.key} n'a pas rendu de verdict`);
    if (!outcome.ok || outcome.payload === undefined || outcome.score === undefined) {
      /* c8 ignore next 2 — `exigerVerdict` a déjà levé sur tout échec. */
      throw new BookForgeError("LLM_OUTPUT_INVALID", "Verdict incomplet.", {});
    }
    await prisma.verdict.create({
      data: {
        runId,
        judgeKey: juge.key,
        language: juge.language,
        targetType: "book",
        targetId,
        loop: 1,
        score: outcome.score,
        charges: outcome.payload.charges as never,
        passed: outcome.passed === true,
      },
    });
    verdictsRendered += 1;
    if (juge.blocking && outcome.passed !== true) refus.push(juge.key);
  }

  // Le rapport qualité de l'ÉDITION TRADUITE (docs/12 §2 : « son propre checkpoint humain
  // — rapport qualité EN + 10 extraits ») : sans lui, les verdicts `manuscrit:en` ne sont
  // agrégés nulle part et l'écran de checkpoint EN du lot 8 n'aurait aucune matière
  // (relecture lot 7, I4).
  if (refus.length === 0) {
    await archiverRapportLocale(deps, runId, ctx, locale, juges);
  }

  return { converged: refus.length === 0, failedJudges: refus, verdictsRendered };
}

/** Agrège les verdicts d'une langue traduite sur SON édition (docs/12 §2). */
async function archiverRapportLocale(
  deps: ExecutorDeps,
  runId: string,
  ctx: RunContext,
  locale: string,
  juges: readonly ActiveJudge[],
): Promise<void> {
  const { prisma } = deps;
  // L'édition traduite naît ICI si elle n'existe pas encore — le Tribunal de la langue
  // est le premier à en avoir besoin, comme l'édition française naît avec le run
  // (D-026 §9). Sans cela, le rapport qualité EN n'aurait nulle part où vivre au moment
  // où il est produit, et le checkpoint EN (docs/12 §2) serait vide.
  const { editionPourLocale } = await import("./fabrication");
  const edition = await editionPourLocale(deps, runId, ctx);
  const verdicts = await prisma.verdict.findMany({
    where: { runId, language: locale, NOT: { targetId: { contains: ":refus:" } } },
    orderBy: { createdAt: "asc" },
  });
  const report = buildQualityReport({
    locale: locale === "en" ? "en" : "fr",
    calibration: lireEtalonnage(deps, locale === "en" ? "en" : "fr"),
    verdicts: verdicts.map((verdict) => ({
      judgeKey: verdict.judgeKey,
      language: verdict.language,
      loop: verdict.loop,
      score: verdict.score,
      passed: verdict.passed,
      humanOverride: verdict.humanOverride,
      charges: verdict.charges,
      targetType: verdict.targetType,
      targetId: verdict.targetId,
    })),
    thresholds: new Map(juges.map((juge) => [juge.key, juge.threshold])),
    blocking: new Set(juges.filter((juge) => juge.blocking).map((juge) => juge.key)),
    // La lisibilité mécanique est calée sur le FRANÇAIS (liste de fréquence française,
    // docs/08 §1 bis) : la mesurer sur de l'anglais rendrait un chiffre faux. Le rapport
    // traduit n'en porte donc pas — une absence assumée vaut mieux qu'un faux (D-031).
    readability: [],
    doubleJury: { run: false, passed: false, judgeKeys: [] },
    generatedAt: ctx.runDate,
  });
  await prisma.edition.update({
    where: { id: edition.id },
    data: { qualityReport: report as never },
  });
}
