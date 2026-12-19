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
import { imageMediaType, SYSTEM_PROMPT } from "./claude-max";
import { BasculeCles, assainir, type CleAnthropic } from "./cles-anthropic";
import type { LlmJournal } from "./journal";
import { plafondSortie } from "./models";
import { marquerFluxCommence } from "./retry";
import type { LlmQueue } from "./queue";
import type { LlmGateway, LlmRequest, LlmTokens } from "./types";

/** Message final du SDK (forme minimale : le repli ne doit pas imposer ses types). */
export interface ApiMessage {
  content: { type: string; text?: string }[];
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
  };
  stop_reason?: string | null;
  model?: string;
}

/** Flux du SDK : on l'itère (le premier évènement marque « le flux a commencé »), puis `finalMessage`. */
export interface MessagesStream extends AsyncIterable<unknown> {
  finalMessage(): Promise<ApiMessage>;
}

/**
 * Forme minimale du SDK API. Déclarée ici pour que `packages/llm` reste testable avec un FAUX
 * client : aucun test n'appelle l'API facturée.
 */
export interface MessagesClient {
  messages: {
    stream(body: Record<string, unknown>, options?: { signal?: AbortSignal }): MessagesStream;
  };
}

export interface ApiKeyOptions {
  /** Client unique (compte A, sans bascule). Compatibilité ; préférer `cles` + `creerClient`. */
  client?: MessagesClient;
  /** Clés A, B, C dans l'ordre (voir `lireClesAnthropic`). */
  cles?: readonly CleAnthropic[];
  /** Fabrique le client d'UNE clé (le SDK, avec `maxRetries: 0`). */
  creerClient?: (cle: CleAnthropic) => MessagesClient;
  /** État de bascule partagé entre passerelles du même processus ; sinon un état neuf. */
  bascule?: BasculeCles;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Journal technique de la bascule : ne reçoit que « A », « B » ou « C », jamais une clé. */
  log?: (message: string) => void;
  journal?: LlmJournal;
  queue?: LlmQueue;
  availableModels?: readonly string[];
  timeoutMs?: number;
  maxTokens?: number;
}

/** Continuations `pause_turn` autorisées après l'appel initial. */
export const MAX_PAUSE_TURN = 5;

interface ResultatConversation {
  text: string;
  approxTokens?: number;
  tokens: LlmTokens;
  stopReason: string;
}

const ZERO: LlmTokens = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreationTokens: 0,
  cacheReadTokens: 0,
};

function jetonsDe(message: ApiMessage, compte: string, modele: string): LlmTokens {
  return {
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
    cacheCreationTokens: message.usage?.cache_creation_input_tokens ?? 0,
    cacheReadTokens: message.usage?.cache_read_input_tokens ?? 0,
    model: message.model ?? modele,
    compte,
  };
}

function somme(a: LlmTokens, b: LlmTokens): LlmTokens {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    model: b.model ?? a.model,
    compte: b.compte ?? a.compte,
  };
}

/** Erreur « payée » : elle porte les jetons consommés pour que la passerelle les remonte. */
function erreurPayee(message: string, details: Record<string, unknown>, jetons: LlmTokens): Error {
  return Object.assign(new BookForgeError("LLM_OUTPUT_INVALID", message, details), {
    usage: jetons,
  });
}

export class ApiKeyTransport implements LlmTransport {
  readonly name = "api-key";
  /** Un délai dépassé se réessaie (borné par `retry.ts`) : c'est l'API facturée qui rame. */
  readonly retryOnTimeout = true;
  readonly #fournisseurs: ReadonlyMap<string, MessagesClient>;
  readonly #bascule: BasculeCles;
  readonly #maxTokens: number;

  constructor(options: {
    cles: readonly CleAnthropic[];
    creerClient: (cle: CleAnthropic) => MessagesClient;
    bascule?: BasculeCles;
    now?: () => Date;
    log?: (message: string) => void;
    maxTokens?: number;
  }) {
    const clients = new Map<string, MessagesClient>();
    for (const cle of options.cles) clients.set(cle.compte, options.creerClient(cle));
    this.#fournisseurs = clients;
    this.#bascule =
      options.bascule ??
      new BasculeCles({ cles: options.cles, now: options.now, log: options.log });
    this.#maxTokens = options.maxTokens ?? 16_000;
  }

  async send(input: {
    request: LlmRequest;
    model: string;
    correction?: string;
    signal?: AbortSignal;
  }): Promise<{
    text: string;
    approxTokens?: number;
    tokens?: LlmTokens;
    stopReason?: string;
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

    const amorce: Record<string, unknown>[] = [
      { role: "user", content: content.length === 1 ? prompt : content },
    ];
    const outils = request.tools?.includes("web_search")
      ? [{ type: "web_search_20260209", name: "web_search" }]
      : undefined;

    // Toute la conversation (relance `max_tokens`, continuations `pause_turn`) reste sur UNE
    // clé : la bascule ne rejoue que si la clé échoue pour une raison de compte.
    return this.#bascule.executer((cle) =>
      this.#conversation(cle, input.model, amorce, outils, input.signal, request.promptKey),
    );
  }

  /**
   * Garde-fou d'argent : si des appels de la conversation ont déjà ABOUTI (donc été payés), une
   * erreur ultérieure porte leurs jetons et est marquée `enFlux` — ni bascule, ni renvoi
   * automatique qui repaierait le travail déjà fait.
   */
  async #conversation(
    cle: CleAnthropic,
    model: string,
    amorce: Record<string, unknown>[],
    outils: unknown[] | undefined,
    signal: AbortSignal | undefined,
    promptKey: string,
  ): Promise<ResultatConversation> {
    const suivi = { jetons: { ...ZERO, model, compte: cle.compte } as LlmTokens, termines: 0 };
    try {
      return await this.#conversationBrute(cle, model, amorce, outils, signal, promptKey, suivi);
    } catch (erreur) {
      if (suivi.termines > 0 && typeof erreur === "object" && erreur !== null) {
        const e = erreur as { usage?: LlmTokens; enFlux?: boolean };
        e.usage ??= suivi.jetons;
        e.enFlux = true;
      }
      throw erreur;
    }
  }

  async #conversationBrute(
    cle: CleAnthropic,
    model: string,
    amorce: Record<string, unknown>[],
    outils: unknown[] | undefined,
    signal: AbortSignal | undefined,
    promptKey: string,
    suivi: { jetons: LlmTokens; termines: number },
  ): Promise<ResultatConversation> {
    const client = this.#fournisseurs.get(cle.compte);
    if (!client) throw new Error(`Compte ${cle.compte} : aucun client configuré.`);

    const messages = [...amorce];
    let maxTokens = this.#maxTokens;
    let relanceMaxTokens = false;
    let continuations = 0;
    let jetons: LlmTokens = suivi.jetons;

    for (;;) {
      const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        system: SYSTEM_PROMPT,
        messages,
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
      };
      if (outils) body.tools = outils;

      const message = await this.#appeler(client, body, signal);
      jetons = somme(jetons, jetonsDe(message, cle.compte, model));
      suivi.jetons = jetons;
      suivi.termines += 1;
      const arret = message.stop_reason ?? "";

      if (arret === "refusal") {
        throw erreurPayee(
          `Le modèle a refusé de répondre à « ${promptKey} » (refusal).`,
          { promptKey, stopReason: arret },
          jetons,
        );
      }

      if (arret === "pause_turn") {
        if (continuations >= MAX_PAUSE_TURN) {
          throw erreurPayee(
            `Le modèle est resté en pause (pause_turn) après ${MAX_PAUSE_TURN} continuations pour « ${promptKey} ».`,
            { promptKey, stopReason: arret },
            jetons,
          );
        }
        continuations += 1;
        // Le tour reprend là où il s'est arrêté : on renvoie le contenu reçu tel quel.
        messages.push({ role: "assistant", content: message.content });
        continue;
      }

      if (arret === "max_tokens") {
        // Réponse COUPÉE : jamais acceptée, même si le JSON semble complet. Une seule relance,
        // avec une limite plus haute, et seulement si le modèle le permet.
        const plafond = plafondSortie(model);
        if (!relanceMaxTokens && plafond !== undefined && maxTokens < plafond) {
          relanceMaxTokens = true;
          maxTokens = Math.min(plafond, maxTokens * 2);
          // On repart de la même demande : la réponse coupée n'est pas réutilisable.
          messages.length = amorce.length;
          continuations = 0;
          continue;
        }
        throw erreurPayee(
          `Réponse coupée (max_tokens) pour « ${promptKey} » : limite de ${maxTokens} jetons ` +
            (relanceMaxTokens
              ? "atteinte même après relance avec une limite plus haute."
              : "atteinte, et le modèle n'autorise pas de limite plus haute."),
          { promptKey, stopReason: arret, maxTokens },
          jetons,
        );
      }

      if (arret !== "end_turn" && arret !== "stop_sequence") {
        throw erreurPayee(
          `Arrêt inattendu (« ${arret || "absent"} ») pour « ${promptKey} » : réponse non acceptée.`,
          { promptKey, stopReason: arret },
          jetons,
        );
      }

      const text = message.content
        .filter((bloc) => bloc.type === "text" && typeof bloc.text === "string")
        .map((bloc) => bloc.text)
        .join("");
      if (!text.trim()) {
        throw erreurPayee(
          `Réponse vide pour « ${promptKey} ».`,
          { promptKey, stopReason: arret },
          jetons,
        );
      }
      return {
        text,
        approxTokens: jetons.inputTokens + jetons.outputTokens || undefined,
        tokens: jetons,
        stopReason: arret,
      };
    }
  }

  /** Un appel en flux. Toute erreur APRÈS le premier évènement est marquée `enFlux`. */
  async #appeler(
    client: MessagesClient,
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
  ): Promise<ApiMessage> {
    let flux = false;
    try {
      const stream = client.messages.stream(body, signal ? { signal } : undefined);
      for await (const _evenement of stream) {
        void _evenement;
        flux = true;
        marquerFluxCommence(signal);
      }
      return await stream.finalMessage();
    } catch (erreur) {
      if (flux && typeof erreur === "object" && erreur !== null) {
        // Pas de nouvel envoi automatique : une partie de la réponse est déjà facturée.
        (erreur as { enFlux?: boolean }).enFlux = true;
      }
      throw erreur;
    }
  }
}

/**
 * Charge `@anthropic-ai/sdk`, dépendance de CE paquet (version figée dans package.json).
 * Le chargement est dynamique : un mode qui n'utilise pas la clé d'API ne paie pas son import.
 */
export function chargerSdkAnthropic(): Promise<Record<string, unknown>> {
  return import("@anthropic-ai/sdk") as unknown as Promise<Record<string, unknown>>;
}

/**
 * Client d'UNE clé. `maxRetries: 0` : le SDK ne réessaie JAMAIS de lui-même — il y a une seule
 * couche de nouvelles tentatives, celle de `retry.ts`, qui sait ce qu'est un quota, un
 * `retry-after` et un flux commencé. Deux couches multiplieraient les essais (et la facture).
 */
export function creerClientAnthropic(
  sdk: Record<string, unknown>,
  cle: CleAnthropic,
): MessagesClient {
  const Anthropic = sdk["default"] ?? sdk["Anthropic"];
  if (typeof Anthropic !== "function") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Le paquet « @anthropic-ai/sdk » ne fournit pas de client Anthropic utilisable.",
    );
  }
  return new (Anthropic as new (o: { apiKey: string; maxRetries: number }) => MessagesClient)({
    apiKey: cle.valeur,
    maxRetries: 0,
  });
}

export function createApiKeyGateway(options: ApiKeyOptions): LlmGateway {
  const cles: readonly CleAnthropic[] =
    options.cles ?? (options.client ? [{ compte: "A", valeur: "" }] : []);
  const unique = options.client;
  const creerClient =
    options.creerClient ??
    ((): MessagesClient => {
      if (!unique) {
        throw new BookForgeError(
          "CONFIG_INVALID",
          "Passerelle clé d'API : ni `client` ni `creerClient` fourni.",
        );
      }
      return unique;
    });
  if (cles.length === 0) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      "Passerelle clé d'API : aucune clé Anthropic (ANTHROPIC_API_KEY, _2, _3 ou secret « anthropic »).",
    );
  }
  const log = options.log;
  return createGateway({
    transport: new ApiKeyTransport({
      cles,
      creerClient,
      bascule: options.bascule,
      now: options.now,
      log: log ? (m) => log(m) : undefined,
      maxTokens: options.maxTokens,
    }),
    journal: options.journal,
    queue: options.queue,
    availableModels: options.availableModels,
    timeoutMs: options.timeoutMs,
    now: options.now,
    sleep: options.sleep,
  });
}

// Réexport pratique pour l'assainissement des erreurs de configuration côté worker.
export { assainir };
