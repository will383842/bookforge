/**
 * `ApiKeyGateway` — repli ADR-10, MÊME INTERFACE que `ClaudeMaxGateway`.
 *
 * « Si Anthropic fait évoluer les règles d'usage de l'Agent SDK sous abonnement, basculer
 * `ApiKeyGateway` est un changement de CONFIG, pas de code » (ADR-10, docs/19 R2). C'est
 * seulement ici qu'on parle à l'API facturée, et seulement sur décision explicite.
 *
 * Contrat de l'API Messages tel qu'il est aujourd'hui — et il a changé, d'où ces rappels :
 * `temperature`, `top_p`, `top_k` sont REFUSÉS (400) sur les modèles courants, et
 * `thinking.budget_tokens` aussi ; la profondeur de réflexion se règle par
 * `output_config.effort` avec `thinking: {type:"adaptive"}`.
 */

import { readFile } from "node:fs/promises";
import { BookForgeError } from "@bookforge/shared";
import { createGateway, type LlmTransport } from "./gateway";
import { imageMediaType } from "./claude-max";
import type { LlmJournal } from "./journal";
import type { LlmQueue } from "./queue";
import type { LlmGateway, LlmRequest } from "./types";
import { SYSTEM_PROMPT } from "./claude-max";

/**
 * Forme minimale du SDK API. Déclarée ici pour que `packages/llm` compile sans
 * `@anthropic-ai/sdk` installé : le repli ne doit pas imposer sa dépendance au cas nominal.
 */
export interface MessagesClient {
  messages: {
    create(body: Record<string, unknown>): Promise<{
      content: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
      stop_reason?: string | null;
    }>;
  };
}

export interface ApiKeyOptions {
  client: MessagesClient;
  journal?: LlmJournal;
  queue?: LlmQueue;
  availableModels?: readonly string[];
  timeoutMs?: number;
  maxTokens?: number;
}

export class ApiKeyTransport implements LlmTransport {
  readonly name = "api-key";
  readonly #client: MessagesClient;
  readonly #maxTokens: number;

  constructor(options: { client: MessagesClient; maxTokens?: number }) {
    this.#client = options.client;
    this.#maxTokens = options.maxTokens ?? 16_000;
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const { request } = input;
    const prompt = input.correction
      ? `${request.compiled}\n\n---\nCORRECTION EXIGÉE : ${input.correction}`
      : request.compiled;

    // Les images (J11, docs/05 §1) passent en blocs de contenu — une chaîne simple ne peut
    // pas les porter. Le texte vient EN PREMIER : c'est l'ordre recommandé pour que le
    // modèle sache ce qu'il doit faire des images qui suivent.
    const content: unknown[] = [{ type: "text", text: prompt }];
    for (const attachment of request.attachments ?? []) {
      content.push({
        type: "image",
        source: {
          type: "base64",
          media_type: imageMediaType(attachment.path),
          data: await readFile(attachment.path, { encoding: "base64" }),
        },
      });
    }

    const body: Record<string, unknown> = {
      model: input.model,
      max_tokens: this.#maxTokens,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: content.length === 1 ? prompt : content }],
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
    };
    if (request.tools?.includes("web_search")) {
      body.tools = [{ type: "web_search_20260209", name: "web_search" }];
    }

    const response = await this.#client.messages.create(body);

    // `refusal` arrive en HTTP 200 : lire `content[0]` sans vérifier casserait ici.
    if (response.stop_reason === "refusal") {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Le modèle a refusé de répondre à « ${request.promptKey} ».`,
        { promptKey: request.promptKey },
      );
    }

    const text = response.content
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");

    if (!text.trim()) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Réponse vide pour « ${request.promptKey} ».`,
        { promptKey: request.promptKey },
      );
    }

    const tokens =
      (response.usage?.input_tokens ?? 0) + (response.usage?.output_tokens ?? 0) || undefined;
    return { text, approxTokens: tokens };
  }
}

export function createApiKeyGateway(options: ApiKeyOptions): LlmGateway {
  return createGateway({
    transport: new ApiKeyTransport({ client: options.client, maxTokens: options.maxTokens }),
    journal: options.journal,
    queue: options.queue,
    availableModels: options.availableModels,
    timeoutMs: options.timeoutMs,
  });
}
