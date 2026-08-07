/**
 * Connecteurs TIERS du banc d'essai (docs/10 §5) — OpenAI et Gemini.
 *
 * « Les tests multi-modèles (ChatGPT, Gemini) nécessitent des accès que l'abonnement Claude
 * ne couvre pas. […] `OpenAiRunner`/`GeminiRunner` actifs seulement si clés fournies. »
 * Ces transports ne servent QUE le banc d'essai : aucune ligne du livre n'est écrite par
 * eux. ADR-2 reste entier — la génération passe par l'abonnement Max, point.
 *
 * Ils réutilisent la POLITIQUE commune de `gateway.ts` (file sérialisée, délai, retries,
 * sortie structurée avec relance unique, journalisation) et n'apportent que la façon
 * d'obtenir du texte. C'est ce qui garantit qu'un service FACTURÉ À L'APPEL ne sera jamais
 * martelé autrement que le service de l'abonnement : la partie qui touche au coût est
 * écrite une seule fois, pour tout le monde.
 *
 * ZONE QUOTA (CLAUDE.md) : ce sont les seuls objets du dépôt capables d'émettre un appel
 * facturé à l'unité. Deux garde-fous structurels, tous deux testés :
 *  1. `fetch` est INJECTABLE — les tests n'utilisent jamais le `fetch` global ;
 *  2. une clé non vide est OBLIGATOIRE à la construction — sans clé, il n'existe aucun
 *     objet capable d'appeler quoi que ce soit, donc aucun oubli d'injection ne peut payer.
 */

import { BookForgeError } from "@bookforge/shared";
import type { ModelIntent } from "@bookforge/shared";
import { SYSTEM_PROMPT } from "./claude-max";
import { createGateway, type LlmTransport } from "./gateway";
import type { LlmJournal } from "./journal";
import type { ResolvedModel } from "./models";
import type { LlmQueue } from "./queue";
import type { LlmGateway, LlmRequest } from "./types";

/* ================================================================ le transport HTTP */

/**
 * Sous-ensemble de `fetch` réellement utilisé. Le déclarer plutôt que d'importer les types
 * DOM garde ce paquet compilable en `node` pur — et rend le client injectable, ce qu'exige
 * ADR-8 (« toute la chaîne doit tourner SANS appel réel »).
 */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface ThirdPartyOptions {
  /** Clé du fournisseur, lue dans `~/BookForge/secrets/` (docs/18 §1). Jamais en dur. */
  apiKey: string;
  /** Client HTTP injectable. Défaut : le `fetch` global de Node. */
  fetch?: FetchLike;
  /** Surcharge d'identifiant de modèle, si le mapping par défaut a vieilli. */
  model?: string;
  journal?: LlmJournal;
  queue?: LlmQueue;
  timeoutMs?: number;
  /** Sommeil injecté : les tests ne dorment pas entre deux relances. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Identifiants de modèles TIERS, par intention. Même doctrine que `models.ts` : un seul
 * endroit à corriger quand un fournisseur renomme sa gamme, et aucune chaîne de modèle
 * ailleurs dans le code. L'intention `sonnet` (celle du banc) vise le modèle de milieu de
 * gamme chez tous : comparer un modèle haut de gamme à un petit fausserait le banc.
 *
 * Le livre n'imprime JAMAIS ces constantes mais le `resolvedModel` réellement retourné :
 * si l'appel a été servi par autre chose, c'est cet autre chose qui est affiché.
 */
export const OPENAI_MODEL_BY_INTENT: Readonly<Record<ModelIntent, string>> = Object.freeze({
  opus: "gpt-5.1",
  sonnet: "gpt-5.1-mini",
});

export const GEMINI_MODEL_BY_INTENT: Readonly<Record<ModelIntent, string>> = Object.freeze({
  opus: "gemini-3-pro",
  sonnet: "gemini-3-flash",
});

/**
 * Masque une clé partout où elle apparaît. Les messages d'erreur d'un client HTTP citent
 * volontiers l'URL complète, et certains services renvoient la clé fautive dans leur corps
 * d'erreur. Sans ce filtre, cette chaîne partirait dans `LlmCall` (ADR-7), dans les logs
 * pino et dans le rapport qualité — trois endroits où docs/18 §1 interdit qu'elle soit.
 * Le logger a bien un filtre `sk-…`, mais il ne couvre ni les clés Google ni les futures :
 * on masque ce qu'on CONNAÎT, à la source, ce qui ne dépend d'aucun motif.
 */
export function redactKey(text: string, apiKey: string): string {
  if (apiKey.length < 8) return text;
  return text.split(apiKey).join("***");
}

/** Vérifie qu'une clé est exploitable. Une clé blanche n'authentifie rien. */
function requireKey(apiKey: string, provider: string): string {
  const clef = apiKey?.trim() ?? "";
  if (clef === "") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Connecteur ${provider} : aucune clé fournie. Un connecteur sans clé ne doit pas exister — ` +
        `le banc d'essai le déclare INDISPONIBLE et le livre l'affiche (docs/10 §5).`,
      { provider },
    );
  }
  return clef;
}

/** Délai d'abandon du transport lui-même : un appel payé et pendu doit être coupé. */
function abortSignal(timeoutMs: number | undefined): AbortSignal | undefined {
  if (timeoutMs === undefined) return undefined;
  const factory = (AbortSignal as { timeout?: (ms: number) => AbortSignal }).timeout;
  return typeof factory === "function" ? factory(timeoutMs) : undefined;
}

/** Le prompt envoyé : identique à celui de la passerelle Claude, correction comprise. */
function promptOf(input: { request: LlmRequest; correction?: string }): string {
  return input.correction
    ? `${input.request.compiled}\n\n---\nCORRECTION EXIGÉE : ${input.correction}`
    : input.request.compiled;
}

/**
 * Envoie la requête et rend le corps textuel, ou lève un message DÉJÀ MASQUÉ.
 *
 * Le statut HTTP est recopié dans le message : c'est lui que `quota.ts` (429) et
 * `retry.ts` (502/503/504) lisent pour classer l'échec. Un connecteur tiers rate-limité
 * doit donner `quota_exhausted` et non trois relances immédiates (ADR-10).
 */
async function httpText(
  fetchImpl: FetchLike,
  apiKey: string,
  provider: string,
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
): Promise<string> {
  let response: { ok: boolean; status: number; text(): Promise<string> };
  try {
    response = await fetchImpl(url, init);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Connecteur ${provider} : ${redactKey(message, apiKey)}`);
  }

  const corps = await response.text();
  if (!response.ok) {
    throw new Error(
      `Connecteur ${provider} : HTTP ${response.status} — ${redactKey(corps, apiKey).slice(0, 400)}`,
    );
  }
  return corps;
}

/** JSON de réponse, ou erreur explicite : un corps illisible n'est pas une sortie. */
function parseJson(corps: string, provider: string): Record<string, unknown> {
  try {
    const valeur: unknown = JSON.parse(corps);
    if (typeof valeur === "object" && valeur !== null) return valeur as Record<string, unknown>;
  } catch {
    /* traité juste en dessous */
  }
  throw new BookForgeError(
    "LLM_OUTPUT_INVALID",
    `Connecteur ${provider} : réponse illisible (JSON attendu).`,
    { provider, preview: corps.slice(0, 200) },
  );
}

/* ==================================================================== OpenAI */

export class OpenAiTransport implements LlmTransport {
  readonly name = "openai";
  readonly #apiKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs?: number;

  constructor(options: { apiKey: string; fetch?: FetchLike; timeoutMs?: number }) {
    this.#apiKey = requireKey(options.apiKey, "OpenAI");
    this.#fetch = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.#timeoutMs = options.timeoutMs;
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const prompt = promptOf(input);
    const corps = await httpText(
      this.#fetch,
      this.#apiKey,
      "OpenAI",
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // En-tête, jamais query string : une clé dans une URL finit dans tous les
          // journaux d'accès traversés (docs/18 §1).
          authorization: `Bearer ${this.#apiKey}`,
        },
        body: JSON.stringify({
          model: input.model,
          // MÊME consigne système que la passerelle Claude : le banc compare des modèles
          // sur un artefact, pas des réglages de fournisseurs.
          instructions: SYSTEM_PROMPT,
          input: prompt,
        }),
        ...(abortSignal(this.#timeoutMs) ? { signal: abortSignal(this.#timeoutMs) } : {}),
      },
    );

    const payload = parseJson(corps, "OpenAI");
    const text = openAiText(payload);
    if (!text.trim()) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Connecteur OpenAI : aucune sortie textuelle pour « ${input.request.promptKey} ».`,
        { promptKey: input.request.promptKey },
      );
    }

    const usage = payload.usage as { input_tokens?: number; output_tokens?: number } | undefined;
    const tokens = (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0) || undefined;
    return { text, approxTokens: tokens };
  }
}

/**
 * Extrait le texte d'une réponse OpenAI. Deux formes coexistent : le raccourci
 * `output_text` et la liste `output[].content[].text`. N'en lire qu'une rendrait la
 * passerelle muette sur l'autre — et un appel muet est un appel payé pour rien.
 */
function openAiText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string") return payload.output_text;

  const output = Array.isArray(payload.output) ? payload.output : [];
  const morceaux: string[] = [];
  for (const bloc of output) {
    const contenu = (bloc as { content?: unknown })?.content;
    if (!Array.isArray(contenu)) continue;
    for (const part of contenu) {
      const texte = (part as { text?: unknown })?.text;
      if (typeof texte === "string") morceaux.push(texte);
    }
  }
  return morceaux.join("");
}

export function createOpenAiGateway(options: ThirdPartyOptions): LlmGateway {
  return createGateway({
    transport: new OpenAiTransport({
      apiKey: options.apiKey,
      fetch: options.fetch,
      timeoutMs: options.timeoutMs,
    }),
    journal: options.journal,
    queue: options.queue,
    timeoutMs: options.timeoutMs,
    sleep: options.sleep,
    modelResolver: (intent) =>
      resolveThirdPartyModel(OPENAI_MODEL_BY_INTENT, intent, options.model),
  });
}

/* ==================================================================== Gemini */

export class GeminiTransport implements LlmTransport {
  readonly name = "gemini";
  readonly #apiKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs?: number;

  constructor(options: { apiKey: string; fetch?: FetchLike; timeoutMs?: number }) {
    this.#apiKey = requireKey(options.apiKey, "Gemini");
    this.#fetch = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.#timeoutMs = options.timeoutMs;
  }

  async send(input: { request: LlmRequest; model: string; correction?: string }): Promise<{
    text: string;
    approxTokens?: number;
  }> {
    const prompt = promptOf(input);
    const corps = await httpText(
      this.#fetch,
      this.#apiKey,
      "Gemini",
      // `encodeURIComponent` sur l'identifiant de modèle : il vient d'une configuration, et
      // rien ne doit pouvoir s'échapper du chemin de l'URL.
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // L'API accepte aussi `?key=…` : c'est le piège à éviter (docs/18 §1).
          "x-goog-api-key": this.#apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        }),
        ...(abortSignal(this.#timeoutMs) ? { signal: abortSignal(this.#timeoutMs) } : {}),
      },
    );

    const payload = parseJson(corps, "Gemini");
    const blocage = (payload.promptFeedback as { blockReason?: unknown } | undefined)?.blockReason;
    if (typeof blocage === "string" && blocage !== "") {
      // Un blocage de sécurité arrive en HTTP 200 avec zéro candidat. Le confondre avec une
      // sortie vide donnerait « exécution ratée » sans raison lisible dans le rapport.
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Connecteur Gemini : réponse bloquée (${blocage}) pour « ${input.request.promptKey} ».`,
        { promptKey: input.request.promptKey, blockReason: blocage },
      );
    }

    const text = geminiText(payload);
    if (!text.trim()) {
      throw new BookForgeError(
        "LLM_OUTPUT_INVALID",
        `Connecteur Gemini : aucune sortie textuelle pour « ${input.request.promptKey} ».`,
        { promptKey: input.request.promptKey },
      );
    }

    const usage = payload.usageMetadata as { totalTokenCount?: number } | undefined;
    return { text, approxTokens: usage?.totalTokenCount };
  }
}

/** Texte du PREMIER candidat, parts concaténées dans l'ordre rendu par le service. */
function geminiText(payload: Record<string, unknown>): string {
  const candidats = Array.isArray(payload.candidates) ? payload.candidates : [];
  const premier = candidats[0] as { content?: { parts?: unknown } } | undefined;
  const parts = Array.isArray(premier?.content?.parts) ? premier.content.parts : [];
  return parts
    .map((part) => (part as { text?: unknown })?.text)
    .filter((texte): texte is string => typeof texte === "string")
    .join("");
}

export function createGeminiGateway(options: ThirdPartyOptions): LlmGateway {
  return createGateway({
    transport: new GeminiTransport({
      apiKey: options.apiKey,
      fetch: options.fetch,
      timeoutMs: options.timeoutMs,
    }),
    journal: options.journal,
    queue: options.queue,
    timeoutMs: options.timeoutMs,
    sleep: options.sleep,
    modelResolver: (intent) =>
      resolveThirdPartyModel(GEMINI_MODEL_BY_INTENT, intent, options.model),
  });
}

/**
 * Résolution intention → modèle tiers. `fellBack` reste faux : il signale, chez Claude, un
 * repli vers un modèle moins capable que celui demandé (docs/05 §3). Ici il n'y a pas de
 * repli — le mapping est direct, et une surcharge explicite reste un choix, pas un repli.
 */
function resolveThirdPartyModel(
  mapping: Readonly<Record<ModelIntent, string>>,
  intent: ModelIntent,
  override?: string,
): ResolvedModel {
  return { id: override ?? mapping[intent] ?? mapping.sonnet, fellBack: false };
}
