/**
 * Runners TIERS du banc d'essai (docs/10 §5) — `OpenAiRunner` et `GeminiRunner`.
 *
 * « Interface `TestRunner` avec `ClaudeRunner` (passerelle Max — toujours disponible),
 * `OpenAiRunner`/`GeminiRunner` actifs seulement si clés fournies dans les réglages. Sans
 * clés : les artefacts sont testés sur Claude uniquement et le livre l'affiche
 * honnêtement. »
 *
 * Deux règles gouvernent tout ce fichier :
 *
 * 1. **Un runner absent est un runner NON EXÉCUTÉ.** Jamais omis de la liste, jamais réputé
 *    passé, jamais silencieux : il est DÉCLARÉ et marqué indisponible, pour que le banc le
 *    remonte, que le livre l'imprime et que J16 le sache. « Un contrôle absent n'est pas un
 *    contrôle vert. »
 * 2. **Sans clé, aucun objet capable d'appeler n'existe.** Le connecteur indisponible ne
 *    porte pas de passerelle : il n'a rien à quoi parler. C'est ce qui rend structurellement
 *    impossible qu'un test — ou un branchement distrait — paie un service tiers.
 */

import {
  createGeminiGateway,
  createOpenAiGateway,
  type FetchLike,
  type LlmGateway,
  type LlmJournal,
  type LlmQueue,
} from "@bookforge/llm";
import { buildBenchPrompt, createClaudeRunner, benchOutputSchema, type TestRunner } from "./bench";
import type { z } from "zod";

/** Réglages d'un connecteur tiers. `apiKey` ABSENTE = cas nominal (docs/10 §5). */
export interface ThirdPartyRunnerOptions {
  apiKey?: string;
  /** Client HTTP injectable — aucun test du dépôt n'utilise le `fetch` global. */
  fetch?: FetchLike;
  /** Surcharge d'identifiant de modèle si le mapping par défaut a vieilli. */
  model?: string;
  journal?: LlmJournal;
  queue?: LlmQueue;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Libellés des connecteurs, tels que le livre et `ArtifactTest.targetModel` les nomment. */
const CIBLES = { openai: "chatgpt", gemini: "gemini" } as const;

/**
 * Construit un runner adossé à une passerelle. Facteur commun des deux fournisseurs : ce
 * qui change entre OpenAI et Gemini vit dans `packages/llm`, pas ici.
 */
function runnerDePasserelle(target: string, gateway: LlmGateway): TestRunner {
  return {
    targetModel: target,
    available: true,
    // Tiers, donc OPTIONNEL : une panne de leur côté rend le modèle non testé, elle ne
    // condamne pas l'artefact (docs/10 §5 — ces connecteurs sont facultatifs).
    optional: true,
    async run({ artifactBody, testInput, meta }) {
      const result = await gateway.run<z.output<typeof benchOutputSchema>>({
        promptKey: "banc-essai-execution",
        // Rigoureusement le prompt du runner Claude : c'est ce qui rend le banc comparable.
        compiled: buildBenchPrompt(artifactBody, testInput),
        model: "sonnet",
        outputSchema: benchOutputSchema,
        meta: { ...meta, context: `Banc d'essai — exécution réelle sur ${target} (L.3)` },
        priority: "background",
      });
      if (!result.ok) {
        throw new Error(
          `Exécution ${target} refusée : ${result.failure.kind} — ${result.failure.message}`,
        );
      }
      return { output: result.data.output, resolvedModel: result.usage.resolvedModel };
    },
  };
}

/** Le runner indisponible : il EXISTE, il est nommé, et il refuse de faire semblant. */
function runnerIndisponible(target: string, fournisseur: string): TestRunner {
  return {
    targetModel: target,
    available: false,
    optional: true,
    run() {
      // Rendre une sortie vide ou un succès simulé serait le pire comportement possible :
      // le livre montrerait une « vraie sortie » que personne n'a produite (L.3).
      return Promise.reject(
        new Error(
          `Runner ${target} indisponible : aucune clé ${fournisseur} dans le dossier des secrets ` +
            `(docs/18 §1). Le banc l'affiche comme NON TESTÉ (docs/10 §5).`,
        ),
      );
    },
  };
}

/** `OpenAiRunner` (docs/10 §5) — cible `chatgpt`, actif seulement si une clé est fournie. */
export function createOpenAiRunner(options: ThirdPartyRunnerOptions): TestRunner {
  const clef = options.apiKey?.trim();
  if (!clef) return runnerIndisponible(CIBLES.openai, "OpenAI");
  return runnerDePasserelle(
    CIBLES.openai,
    createOpenAiGateway({
      apiKey: clef,
      fetch: options.fetch,
      model: options.model,
      journal: options.journal,
      queue: options.queue,
      timeoutMs: options.timeoutMs,
      sleep: options.sleep,
    }),
  );
}

/** `GeminiRunner` (docs/10 §5) — cible `gemini`, actif seulement si une clé est fournie. */
export function createGeminiRunner(options: ThirdPartyRunnerOptions): TestRunner {
  const clef = options.apiKey?.trim();
  if (!clef) return runnerIndisponible(CIBLES.gemini, "Gemini");
  return runnerDePasserelle(
    CIBLES.gemini,
    createGeminiGateway({
      apiKey: clef,
      fetch: options.fetch,
      model: options.model,
      journal: options.journal,
      queue: options.queue,
      timeoutMs: options.timeoutMs,
      sleep: options.sleep,
    }),
  );
}

export interface BenchRunnersOptions {
  /** La passerelle Max : le runner Claude, toujours disponible (ADR-2). */
  gateway: LlmGateway;
  /** Clés tierces déjà chargées (`loadProviderKeys`). Absentes = cas nominal. */
  keys?: { openai?: string; gemini?: string };
  fetch?: FetchLike;
  journal?: LlmJournal;
  queue?: LlmQueue;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * La liste des runners du banc : Claude, puis les deux tiers — TOUJOURS les trois.
 *
 * Ne pas retourner les connecteurs absents serait le défaut le plus facile à commettre ici,
 * et le plus grave : `unavailableModels` serait vide, le livre n'aurait rien à afficher, et
 * un lecteur conclurait que le prompt a été validé sur les trois modèles que le moule
 * annonce (`modelTargets`). Le périmètre non testé est une INFORMATION, pas une absence.
 */
export function createBenchRunners(options: BenchRunnersOptions): TestRunner[] {
  const commun = {
    fetch: options.fetch,
    journal: options.journal,
    queue: options.queue,
    timeoutMs: options.timeoutMs,
    sleep: options.sleep,
  };
  return [
    createClaudeRunner(options.gateway),
    createOpenAiRunner({ ...commun, apiKey: options.keys?.openai }),
    createGeminiRunner({ ...commun, apiKey: options.keys?.gemini }),
  ];
}
