/**
 * Le Banc d'Essai — la règle d'or des livres-artefacts (annexe 99 L.3, docs/10 §5).
 *
 * « Un prompt qui n'a pas été exécuté n'existe pas ; un skill qui n'a pas été validé
 * n'existe pas. » Chaque artefact est RÉELLEMENT exécuté sur les modèles cibles, sur 2-3
 * cas d'entrée ; un juge (J16) note les SORTIES obtenues — pas le prompt lui-même. Les
 * sorties d'exemple montrées dans le livre sont de VRAIES sorties, jamais inventées.
 *
 * docs/10 §5 fixe l'honnêteté de périmètre : sans clés OpenAI/Gemini, « les artefacts sont
 * testés sur Claude uniquement et le livre l'affiche honnêtement (« testés sur Claude
 * <version>, <date> ») — J16 adapte son verdict au périmètre réellement testé. » Les
 * runners OpenAI/Gemini arrivent au lot 10 ; l'INTERFACE est le contrat, comme pour la
 * passerelle (docs/05 §1).
 */

import { z } from "zod";
import { BookForgeError } from "@bookforge/shared";
import type { LlmGateway } from "@bookforge/llm";

/* ================================================================== l'interface */

/** Un modèle cible du banc (docs/10 §5) — `claude` toujours, les autres si clés. */
export interface TestRunner {
  /** Nom court affiché dans le livre : `claude`, `chatgpt`, `gemini`. */
  readonly targetModel: string;
  /** Faux quand la clé du fournisseur manque — le banc l'AFFICHE, il ne le tait pas. */
  readonly available: boolean;
  /**
   * Vrai pour les connecteurs TIERS (docs/10 §5 : « actifs seulement si clés fournies »).
   * Leur panne rend le modèle NON TESTÉ — elle ne condamne pas l'artefact. Faire échouer
   * une fabrication entière parce qu'un service qui n'est pas le nôtre a répondu 502
   * rendrait obligatoire ce que le document dit facultatif. Le runner Claude, lui, n'est
   * jamais optionnel : s'il tombe, l'artefact n'a été exécuté par personne (ADR-2).
   */
  readonly optional?: boolean;
  /** Exécute le corps de l'artefact avec une entrée de test, rend la sortie BRUTE. */
  run(input: {
    artifactBody: string;
    testInput: string;
    meta: { runId?: string; stepKey?: string };
  }): Promise<{ output: string; resolvedModel: string }>;
}

/**
 * La sortie du runner est du texte LIBRE — c'est le sens même du banc — mais la passerelle
 * valide du JSON. L'enveloppe `{output}` est donc un artifice DU RUNNER, documenté ici, et
 * jamais montré dans le livre : ce qui est montré est `output`, verbatim.
 */
export const benchOutputSchema = z.object({ output: z.string().min(1) }).strict();

/**
 * Le prompt EXACT soumis à un modèle du banc — le même pour tous les runners.
 *
 * L'artefact est exécuté TEL QUE PUBLIÉ : le corps copiable exact du livre, suivi de
 * l'entrée de test. Améliorer le prompt au passage fausserait le test — le lecteur, lui,
 * copiera le corps publié.
 *
 * Il est FACTORISÉ ici depuis l'arrivée des runners tiers (lot 10) : le banc COMPARE des
 * modèles sur un artefact. Un prompt qui varierait d'un fournisseur à l'autre — ne
 * serait-ce que par une phrase de consigne recopiée à peu près — ferait afficher « testé
 * sur ChatGPT » pour un texte qui n'est pas celui du livre, et la sortie montrée au lecteur
 * ne serait pas celle de ce qu'il copiera.
 */
export function buildBenchPrompt(artifactBody: string, testInput: string): string {
  return (
    `${artifactBody}\n\n---\nENTRÉE DE TEST :\n${testInput}\n\n---\n` +
    `Exécute la consigne ci-dessus sur cette entrée. Rends UNIQUEMENT un objet JSON ` +
    `{ "output": "<ta sortie complète>" } — le champ output contient ta réponse telle ` +
    `que tu la donnerais à l'utilisateur.`
  );
}

/** Le runner Claude — toujours disponible : c'est la passerelle Max (ADR-2). */
export function createClaudeRunner(gateway: LlmGateway): TestRunner {
  return {
    targetModel: "claude",
    available: true,
    async run({ artifactBody, testInput, meta }) {
      const result = await gateway.run<z.output<typeof benchOutputSchema>>({
        promptKey: "banc-essai-execution",
        compiled: buildBenchPrompt(artifactBody, testInput),
        model: "sonnet",
        outputSchema: benchOutputSchema,
        meta: { ...meta, context: "Banc d'essai — exécution réelle d'un artefact (L.3)" },
        priority: "background",
      });
      if (!result.ok) {
        if (result.failure.kind === "quota_exhausted") {
          // Une fenêtre Max fermée n'est PAS un échec du banc : le run se met en pause et
          // reprend (docs/05 §3, docs/06 §5). Le code est celui que le worker sait
          // reconnaître (`LLM_QUOTA_REACHED` → `paused_quota`), et c'est déjà le traitement
          // du VERDICT J16 juste après (`exigerVerdict`). L'exécution qui le précède levait
          // une erreur générique : une fenêtre fermée au mauvais moment brûlait une
          // tentative d'étape, et trois d'affilée condamnaient la branche — pour une
          // ressource qui allait revenir toute seule.
          throw new BookForgeError(
            "LLM_QUOTA_REACHED",
            // Le `kind` de la passerelle reste NOMMÉ dans le message : il part dans
            // `StepState.error` et dans l'écran Journal, et c'est lui qui permet de relier
            // une pause à l'appel qui l'a provoquée (ADR-7).
            `Quota atteint pendant l'exécution du banc d'essai (${result.failure.kind}) : ${result.failure.message}`,
            {
              promptKey: "banc-essai-execution",
              ...(result.failure.motif === undefined ? {} : { motifGarde: result.failure.motif }),
            },
          );
        }
        throw new Error(`Exécution refusée : ${result.failure.kind} — ${result.failure.message}`);
      }
      return { output: result.data.output, resolvedModel: result.usage.resolvedModel };
    },
  };
}

/* ==================================================================== le banc */

export interface BenchCase {
  /** Entrée de test — « 2-3 cas d'entrée différents » (L.3). */
  input: string;
  /** Ce que la sortie doit accomplir, en une phrase — ce que J16 vérifie. */
  expectation: string;
}

export interface BenchExecution {
  targetModel: string;
  input: string;
  output: string;
  resolvedModel: string;
}

export interface BenchResult {
  executions: BenchExecution[];
  /** Modèles réellement testés — l'affichage honnête de docs/10 §5. */
  testedModels: { model: string; resolvedModel: string; testedAt: string }[];
  /** Runners déclarés mais indisponibles (clé absente) : le livre le DIT, il ne l'omet pas. */
  unavailableModels: string[];
  /**
   * Runners disponibles dont l'exécution a ÉCHOUÉ, avec la raison. Distinct de
   * `unavailableModels` : les deux donnent « non testé », mais pas pour la même cause, et
   * confondre une panne récurrente avec une absence de clé la rendrait invisible.
   */
  failedModels: { model: string; reason: string }[];
}

/**
 * Exécute un artefact sur tous les runners disponibles, sur chacun de ses cas de test.
 *
 * LÈVE si moins de deux cas : L.3 exige « 2-3 cas d'entrée différents », et un artefact
 * validé sur un seul cas est un artefact validé sur son cas d'exemple — le contraire d'un
 * test.
 */
export async function runBench(
  artifact: { body: string },
  cases: readonly BenchCase[],
  runners: readonly TestRunner[],
  meta: { runId?: string; stepKey?: string },
  now: () => Date = () => new Date(),
): Promise<BenchResult> {
  if (cases.length < 2) {
    throw new Error(
      `${cases.length} cas de test : le banc en exige au moins 2 (annexe 99 L.3, « 2-3 cas d'entrée différents »).`,
    );
  }
  // « DIFFÉRENTS » est dans la phrase de L.3, et le compteur ne le lisait pas : deux cas à
  // l'entrée identique — un copier-coller dans une config de moule, un P2 qui rend deux
  // fois le même exemple — validaient l'artefact sur UN SEUL cas réel. Et par ricochet,
  // `buildBenchJudgeText` associant l'attente par `find(input)`, la seconde attente
  // n'était jamais montrée à J16.
  if (new Set(cases.map((benchCase) => benchCase.input)).size < 2) {
    throw new Error(
      "Les cas de test du banc portent la MÊME entrée : L.3 exige des cas d'entrée DIFFÉRENTS — " +
        "un artefact validé sur son seul cas d'exemple est le contraire d'un test.",
    );
  }
  const disponibles = runners.filter((runner) => runner.available);
  if (disponibles.length === 0) {
    // Aucun runner : l'artefact ne peut PAS être validé. Le dire est le comportement —
    // « un prompt qui n'a pas été exécuté n'existe pas ».
    throw new Error("Aucun runner disponible : l'artefact ne peut pas être testé (L.3).");
  }

  const executions: BenchExecution[] = [];
  const testedModels = new Map<
    string,
    { model: string; resolvedModel: string; testedAt: string }
  >();
  const failedModels: { model: string; reason: string }[] = [];

  for (const runner of disponibles) {
    // Les exécutions d'un runner sont accumulées À PART puis versées d'un bloc. Un modèle
    // testé sur 1 cas sur 2 n'est PAS testé au sens de L.3 (« 2-3 cas d'entrée ») : garder
    // la première sortie d'un connecteur tombé en cours de route reviendrait à montrer dans
    // le livre une preuve tronquée présentée comme complète.
    const duRunner: BenchExecution[] = [];
    try {
      for (const benchCase of cases) {
        const { output, resolvedModel } = await runner.run({
          artifactBody: artifact.body,
          testInput: benchCase.input,
          meta,
        });
        if (output.trim().length === 0) {
          // Le garde-fou est MÉCANIQUE, pas délégué au jugement de J16 : l'interface
          // `TestRunner` est le contrat des runners OpenAI/Gemini, et une sortie vide
          // archivée deviendrait une « vraie sortie » montrée dans le livre — une
          // exécution qui n'a rien produit présentée comme une preuve (L.3).
          throw new Error(
            `Le runner ${runner.targetModel} a rendu une sortie VIDE pour l'entrée ` +
              `« ${benchCase.input} » : rien à archiver, rien à montrer dans le livre.`,
          );
        }
        duRunner.push({
          targetModel: runner.targetModel,
          input: benchCase.input,
          output,
          resolvedModel,
        });
      }
    } catch (error) {
      // Un connecteur TIERS qui tombe rend son modèle non testé (docs/10 §5) ; la
      // passerelle Claude, elle, est le socle du banc : son échec est l'échec du banc.
      if (runner.optional !== true) throw error;
      failedModels.push({
        model: runner.targetModel,
        reason: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    executions.push(...duRunner);
    const dernier = duRunner[duRunner.length - 1];
    if (dernier !== undefined) {
      testedModels.set(runner.targetModel, {
        model: runner.targetModel,
        resolvedModel: dernier.resolvedModel,
        testedAt: now().toISOString(),
      });
    }
  }

  if (executions.length === 0) {
    // Tous les runners disponibles ont échoué. Rendre un banc vide laisserait J16 juger un
    // artefact que PERSONNE n'a exécuté — exactement ce que L.3 interdit.
    throw new Error(
      `Aucune exécution n'a abouti : ${failedModels
        .map((f) => `${f.model} (${f.reason})`)
        .join(" ; ")} — l'artefact n'a été testé par personne (L.3).`,
    );
  }

  return {
    executions,
    testedModels: [...testedModels.values()],
    unavailableModels: runners.filter((runner) => !runner.available).map((r) => r.targetModel),
    failedModels,
  };
}

/**
 * Le texte que J16 juge : les SORTIES réelles, mises en regard des attentes.
 *
 * « Un juge note les SORTIES obtenues (le résultat fait-il ce que le livre promet ?) — pas
 * le prompt lui-même » (L.3). Le corps de l'artefact figure en tête pour que J16 sache ce
 * qui était promis, mais la matière jugée est en dessous.
 */
export function buildBenchJudgeText(
  artifact: { title: string; body: string },
  cases: readonly BenchCase[],
  result: BenchResult,
): string {
  const blocs = [
    `# Artefact : ${artifact.title}`,
    `## Corps publié (ce que le lecteur copiera)\n${artifact.body}`,
    `## Périmètre réellement testé\n${result.testedModels
      .map((tested) => `- ${tested.model} (${tested.resolvedModel}), le ${tested.testedAt}`)
      .join("\n")}${
      result.unavailableModels.length > 0
        ? `\n- NON TESTÉ (connecteur absent) : ${result.unavailableModels.join(", ")}`
        : ""
    }${
      result.failedModels.length > 0
        ? `\n- NON TESTÉ (connecteur en échec) : ${result.failedModels
            .map((echec) => `${echec.model} — ${echec.reason}`)
            .join(" ; ")}`
        : ""
    }\n\nCe périmètre est celui RÉELLEMENT exécuté (docs/10 §5) : juge les sorties ` +
      `ci-dessous, et elles seules. N'attribue à aucun modèle non testé un résultat qu'il ` +
      `n'a pas produit, et ne reproche pas à l'artefact l'absence d'un connecteur : c'est ` +
      `une limite de l'outil, pas du prompt.`,
  ];

  for (const [index, execution] of result.executions.entries()) {
    const attendu = cases.find((c) => c.input === execution.input);
    blocs.push(
      `## Exécution ${index + 1} — ${execution.targetModel}\n` +
        `ATTENTE : ${attendu?.expectation ?? "(non déclarée)"}\n` +
        `ENTRÉE :\n${execution.input}\n` +
        `SORTIE RÉELLE :\n${execution.output}`,
    );
  }
  return blocs.join("\n\n");
}
