/**
 * `bookforge smoke` — éprouve la passerelle LLM de bout en bout (docs/17 §4, gate du lot 2).
 *
 * Deux modes, et la distinction est importante :
 *
 * - **sans `--real`** : passerelle MOCK (ADR-8). Ne consomme aucun quota, tourne partout,
 *   et vérifie que la chaîne complète — file, schéma, journal — fonctionne.
 * - **avec `--real`** : UN appel réel via l'abonnement Claude Max. **Consomme du quota**,
 *   se lance volontairement, et n'est JAMAIS exécuté en CI (docs/16 §1 : « tests réels
 *   (manuels assistés, hors CI) »). C'est ce qui valide l'intégration du SDK à chaque
 *   montée de version.
 */

import { z } from "zod";
import {
  createMockGateway,
  createPrismaJournal,
  type LlmGateway,
  type LlmJournal,
  type LlmResult,
} from "@bookforge/llm";

/** Le plus petit contrat qui prouve que la chaîne fonctionne : une sortie structurée. */
export const SMOKE_SCHEMA = z
  .object({
    salutation: z.string().min(1),
    mots: z.number().int().positive(),
  })
  .strict();

export const SMOKE_PROMPT_KEY = "smoke-integration";

export const SMOKE_PROMPT = [
  "Réponds UNIQUEMENT par un objet JSON, sans texte autour, de la forme exacte :",
  '{"salutation": "<une phrase de moins de dix mots>", "mots": <nombre entier de mots de la salutation>}',
].join("\n");

export interface SmokeDeps {
  /** Passerelle réelle, chargée seulement en mode `--real`. */
  loadRealGateway?: () => Promise<LlmGateway>;
  /** Passerelle injectée (tests). */
  gateway?: LlmGateway;
}

export interface SmokeReport {
  ok: boolean;
  mode: "mock" | "real";
  promptKey: string;
  durationMs: number;
  resolvedModel?: string;
  data?: unknown;
  error?: string;
  /** Rappel affiché en mode réel : ce test a coûté du quota. */
  consumedQuota: boolean;
}

/**
 * Charge la passerelle Claude Max. Le SDK est importé DYNAMIQUEMENT : il embarque un
 * binaire natif Claude Code et n'a aucune raison d'alourdir l'installation de quiconque
 * ne lance pas `--real` — tout le reste du projet tourne en mock (ADR-8).
 */
export async function loadClaudeMaxGateway(): Promise<LlmGateway> {
  const { createClaudeMaxGateway } = await import("@bookforge/llm");
  let sdk: { query: unknown };
  try {
    sdk = (await import("@anthropic-ai/claude-agent-sdk")) as unknown as { query: unknown };
  } catch {
    throw new Error(
      "Le Claude Agent SDK n'est pas installé. Lancez : pnpm add -w @anthropic-ai/claude-agent-sdk " +
        "(il réutilise la session de votre Claude Code déjà connecté — docs/05 §2, ADR-2).",
    );
  }
  if (typeof sdk.query !== "function") {
    throw new Error("Le Claude Agent SDK n'expose pas `query` : version incompatible.");
  }
  /**
   * LE JOURNAL (ADR-7). `smoke` est un appel HORS-RUN — docs/05 §1 le prévoit
   * explicitement, et `LlmCall.runId` est nullable pour cette raison — mais « chaque appel
   * LLM est journalisé » ne fait pas d'exception pour les petits.
   *
   * Le premier appel réel du projet a consommé du quota et n'a laissé AUCUNE trace : ni
   * prompt, ni réponse, ni modèle, ni durée. Il a fallu un appel réel pour le voir, parce
   * que les tests injectent leur propre passerelle.
   *
   * Base injoignable : on journalise dans le vide plutôt que d'empêcher le test
   * d'intégration de tourner. `smoke` sert justement à diagnostiquer une machine mal en
   * point, et exiger PostgreSQL pour vérifier Claude serait exiger la mauvaise chose.
   */
  let journal: LlmJournal | undefined;
  try {
    const { createPrismaClient } = await import("@bookforge/db");
    journal = createPrismaJournal(createPrismaClient(), (message) => console.warn(message));
  } catch {
    journal = undefined;
  }

  return createClaudeMaxGateway({
    query: sdk.query as Parameters<typeof createClaudeMaxGateway>[0]["query"],
    ...(journal === undefined ? {} : { journal }),
  });
}

export async function runSmoke(
  options: { real: boolean } & SmokeDeps = { real: false },
): Promise<SmokeReport> {
  const mode = options.real ? "real" : "mock";
  const started = Date.now();

  let gateway: LlmGateway;
  try {
    gateway =
      options.gateway ??
      (options.real
        ? await (options.loadRealGateway ?? loadClaudeMaxGateway)()
        : createMockGateway({
            fixtures: { [SMOKE_PROMPT_KEY]: { salutation: "Bonjour depuis BookForge", mots: 4 } },
          }));
  } catch (error) {
    return {
      ok: false,
      mode,
      promptKey: SMOKE_PROMPT_KEY,
      durationMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
      consumedQuota: false,
    };
  }

  // `try` autour de l'appel : la passerelle rend un `Result` et ne doit jamais lever, mais
  // une commande utilisateur ne se permet pas de PARIER là-dessus — un rejet non géré
  // afficherait une trace de pile au lieu d'un rapport.
  let result: LlmResult;
  try {
    result = await gateway.run({
      promptKey: SMOKE_PROMPT_KEY,
      compiled: SMOKE_PROMPT,
      model: "sonnet",
      outputSchema: SMOKE_SCHEMA,
      // Appel HORS-RUN : pas de `runId`. C'est exactement le cas que docs/05 §1 prévoit.
      meta: { context: `bookforge smoke (${mode})` },
      priority: "interactive",
    });
  } catch (error) {
    return {
      ok: false,
      mode,
      promptKey: SMOKE_PROMPT_KEY,
      durationMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
      consumedQuota: options.real,
    };
  }

  if (!result.ok) {
    return {
      ok: false,
      mode,
      promptKey: SMOKE_PROMPT_KEY,
      durationMs: result.usage.durationMs,
      resolvedModel: result.usage.resolvedModel,
      error: `${result.failure.kind} — ${result.failure.message}`,
      consumedQuota: options.real,
    };
  }

  return {
    ok: true,
    mode,
    promptKey: SMOKE_PROMPT_KEY,
    durationMs: result.usage.durationMs,
    resolvedModel: result.usage.resolvedModel,
    data: result.data,
    consumedQuota: options.real,
  };
}
