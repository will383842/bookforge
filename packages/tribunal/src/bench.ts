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
import type { LlmGateway } from "@bookforge/llm";

/* ================================================================== l'interface */

/** Un modèle cible du banc (docs/10 §5) — `claude` toujours, les autres si clés. */
export interface TestRunner {
  /** Nom court affiché dans le livre : `claude`, `chatgpt`, `gemini`. */
  readonly targetModel: string;
  /** Faux quand la clé du fournisseur manque — le banc l'AFFICHE, il ne le tait pas. */
  readonly available: boolean;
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
const benchOutputSchema = z.object({ output: z.string().min(1) }).strict();

/** Le runner Claude — toujours disponible : c'est la passerelle Max (ADR-2). */
export function createClaudeRunner(gateway: LlmGateway): TestRunner {
  return {
    targetModel: "claude",
    available: true,
    async run({ artifactBody, testInput, meta }) {
      const result = await gateway.run<z.output<typeof benchOutputSchema>>({
        promptKey: "banc-essai-execution",
        // L'artefact est exécuté TEL QUE PUBLIÉ : le corps copiable exact du livre, suivi
        // de l'entrée de test. Améliorer le prompt au passage fausserait le test — le
        // lecteur, lui, copiera le corps publié.
        compiled:
          `${artifactBody}\n\n---\nENTRÉE DE TEST :\n${testInput}\n\n---\n` +
          `Exécute la consigne ci-dessus sur cette entrée. Rends UNIQUEMENT un objet JSON ` +
          `{ "output": "<ta sortie complète>" } — le champ output contient ta réponse telle ` +
          `que tu la donnerais à l'utilisateur.`,
        model: "sonnet",
        outputSchema: benchOutputSchema,
        meta: { ...meta, context: "Banc d'essai — exécution réelle d'un artefact (L.3)" },
        priority: "background",
      });
      if (!result.ok) {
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
  /** Runners déclarés mais indisponibles : le livre le DIT, il ne l'omet pas. */
  unavailableModels: string[];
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

  for (const runner of disponibles) {
    for (const benchCase of cases) {
      const { output, resolvedModel } = await runner.run({
        artifactBody: artifact.body,
        testInput: benchCase.input,
        meta,
      });
      if (output.trim().length === 0) {
        // Le garde-fou est MÉCANIQUE, pas délégué au jugement de J16 : l'interface
        // `TestRunner` est le contrat des futurs runners OpenAI/Gemini (lot 10), et une
        // sortie vide archivée deviendrait une « vraie sortie » montrée dans le livre —
        // une exécution qui n'a rien produit présentée comme une preuve (L.3).
        throw new Error(
          `Le runner ${runner.targetModel} a rendu une sortie VIDE pour l'entrée ` +
            `« ${benchCase.input} » : rien à archiver, rien à montrer dans le livre.`,
        );
      }
      executions.push({
        targetModel: runner.targetModel,
        input: benchCase.input,
        output,
        resolvedModel,
      });
      testedModels.set(runner.targetModel, {
        model: runner.targetModel,
        resolvedModel,
        testedAt: now().toISOString(),
      });
    }
  }

  return {
    executions,
    testedModels: [...testedModels.values()],
    unavailableModels: runners.filter((runner) => !runner.available).map((r) => r.targetModel),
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
    }`,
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
