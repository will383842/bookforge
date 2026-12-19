/**
 * TDD (CLAUDE.md : argent et secrets) — écrit AVANT la réécriture de `api-key.ts`.
 * Un FAUX client dans tous les tests : aucun appel réel, aucune vraie clé.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApiKeyGateway, creerClientAnthropic, type MessagesClient } from "./api-key";
import type { CleAnthropic } from "./cles-anthropic";
import { isQuotaExhausted } from "./quota";
import type { LlmCallRecord } from "./journal";
import type { LlmRequest } from "./types";

const CLES: CleAnthropic[] = [
  { compte: "A", valeur: "sk-ant-api03-FAUSSE-A-aaaaaaaaaaaa" },
  { compte: "B", valeur: "sk-ant-api03-FAUSSE-B-bbbbbbbbbbbb" },
  { compte: "C", valeur: "sk-ant-api03-FAUSSE-C-cccccccccccc" },
];

type Bloc = { type: string; text?: string };
interface Message {
  content: Bloc[];
  stop_reason: string | null;
  usage?: Record<string, number>;
}

function message(
  texte: string,
  stop: string | null = "end_turn",
  usage: Record<string, number> = {},
): Message {
  return {
    content: texte === "" ? [] : [{ type: "text", text: texte }],
    stop_reason: stop,
    usage: {
      input_tokens: 100,
      output_tokens: 20,
      cache_creation_input_tokens: 5,
      cache_read_input_tokens: 7,
      ...usage,
    },
  };
}

function erreurHttp(status: number, texte: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(texte), { status, ...extra });
}

type Comportement =
  { message: Message } | { erreur: Error } | { erreurEnFlux: Error } | { pendre: true };

interface Appel {
  cle: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
}

/** Faux SDK : un comportement par clé, joué dans l'ordre ; le dernier se répète. */
function fauxSdk(parCompte: Record<string, Comportement[]>) {
  const appels: Appel[] = [];
  const index: Record<string, number> = {};
  const creerClient = (cle: CleAnthropic): MessagesClient => ({
    messages: {
      stream(body: Record<string, unknown>, options?: { signal?: AbortSignal }) {
        appels.push({ cle: cle.compte, body, signal: options?.signal });
        const liste = parCompte[cle.compte] ?? [];
        const i = Math.min(index[cle.compte] ?? 0, liste.length - 1);
        index[cle.compte] = (index[cle.compte] ?? 0) + 1;
        const comportement = liste[i];
        if (!comportement) throw new Error(`faux SDK : rien de prévu pour ${cle.compte}`);
        return {
          async *[Symbol.asyncIterator]() {
            if ("erreur" in comportement) throw comportement.erreur;
            if ("pendre" in comportement) {
              await new Promise<void>((_, rejet) => {
                options?.signal?.addEventListener("abort", () =>
                  rejet(new Error("Request was aborted.")),
                );
              });
            }
            yield { type: "message_start" };
            if ("erreurEnFlux" in comportement) throw comportement.erreurEnFlux;
            yield { type: "message_stop" };
          },
          finalMessage() {
            if ("message" in comportement) return Promise.resolve(comportement.message);
            return Promise.reject(new Error("finalMessage sans message"));
          },
        };
      },
    },
  });
  return { creerClient, appels };
}

const schema = z.object({ ok: z.boolean() });
const requete = (extra: Partial<LlmRequest> = {}): LlmRequest => ({
  promptKey: "E3-test",
  compiled: "Écris un chapitre.",
  model: "sonnet",
  outputSchema: schema,
  meta: { context: "test" },
  ...extra,
});

function monter(
  parCompte: Record<string, Comportement[]>,
  options: {
    cles?: CleAnthropic[];
    horloge?: { t: number };
    timeoutMs?: number;
    maxTokens?: number;
    availableModels?: string[];
  } = {},
) {
  const sdk = fauxSdk(parCompte);
  const horloge = options.horloge ?? { t: Date.parse("2027-01-01T00:00:00Z") };
  const logs: string[] = [];
  const journal: LlmCallRecord[] = [];
  const dormir: number[] = [];
  const gateway = createApiKeyGateway({
    cles: options.cles ?? CLES,
    creerClient: sdk.creerClient,
    now: () => new Date(horloge.t),
    sleep: (ms) => {
      dormir.push(ms);
      return Promise.resolve();
    },
    log: (m) => logs.push(m),
    journal: (entree) => {
      journal.push(entree);
      return Promise.resolve();
    },
    timeoutMs: options.timeoutMs,
    maxTokens: options.maxTokens,
    availableModels: options.availableModels,
  });
  return { gateway, sdk, horloge, logs, journal, dormir };
}

const OK = { message: message('{"ok":true}') };

describe("bascule A → B → C par la passerelle", () => {
  it("A vide, puis B répond", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(402, "Payment required") }],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "B"]);
    expect(r.usage.compte).toBe("B");
  });

  it("A et B vides, puis C répond", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(400, "Your credit balance is too low") }],
      B: [{ erreur: erreurHttp(402, "x") }],
      C: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "B", "C"]);
    expect(r.usage.compte).toBe("C");
  });

  it("limite mensuelle sur A, puis B", async () => {
    const { gateway, sdk } = monter({
      A: [
        {
          erreur: erreurHttp(
            400,
            "You have reached your specified API usage limits. You will regain access on 2027-02-01.",
            { error: { error: { type: "invalid_request_error" } } },
          ),
        },
      ],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "B"]);
  });

  it("401 sur A puis B ; A revient après 1 h (horloge simulée)", async () => {
    const { gateway, sdk, horloge } = monter({
      A: [{ erreur: erreurHttp(401, "invalid x-api-key") }, OK],
      B: [OK],
    });
    expect((await gateway.run(requete())).ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "B"]);

    sdk.appels.length = 0;
    horloge.t += 3_600_000 - 1;
    await gateway.run(requete());
    expect(sdk.appels.map((a) => a.cle)).toEqual(["B"]);

    sdk.appels.length = 0;
    horloge.t += 1;
    const r = await gateway.run(requete());
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A"]);
    expect(r.usage.compte).toBe("A");
  });

  it("A revient après 6 h quand son crédit était épuisé", async () => {
    const { gateway, sdk, horloge } = monter({
      A: [{ erreur: erreurHttp(402, "payment") }, OK],
      B: [OK],
    });
    await gateway.run(requete());
    sdk.appels.length = 0;
    horloge.t += 6 * 3_600_000 - 1;
    await gateway.run(requete());
    expect(sdk.appels.map((a) => a.cle)).toEqual(["B"]);
    sdk.appels.length = 0;
    horloge.t += 1;
    await gateway.run(requete());
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A"]);
  });

  it("429 : même clé, nouvelle tentative après attente, aucune bascule", async () => {
    const { gateway, sdk, dormir } = monter({
      A: [{ erreur: erreurHttp(429, "rate_limit_error", { headers: { "retry-after": "7" } }) }, OK],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "A"]);
    // retry-after (7 s) respecté, au moins.
    expect(Math.max(...dormir)).toBeGreaterThanOrEqual(7_000);
    expect(r.usage.networkRetries).toBe(1);
  });

  it("429 persistant : trois essais au plus, jamais classé en quota", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(429, "rate_limit_error") }],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.kind).not.toBe("quota_exhausted");
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "A", "A"]);
  });

  it("529 (surcharge) est réessayé sur la même clé", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(529, "Overloaded") }, OK],
    });
    expect((await gateway.run(requete())).ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "A"]);
  });

  it("400 ordinaire : un seul appel, ni nouvel essai ni bascule", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(400, "messages: text content blocks must be non-empty") }],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(1);
  });

  it("erreur en cours de flux : un seul appel, pas de renvoi automatique", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreurEnFlux: erreurHttp(529, "Overloaded") }, OK],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(1);
  });

  it("trois clés écartées : quota reconnu par isQuotaExhausted, avec reprise", async () => {
    const { gateway, sdk } = monter({
      A: [{ erreur: erreurHttp(402, "x") }],
      B: [{ erreur: erreurHttp(402, "x") }],
      C: [{ erreur: erreurHttp(401, "x") }],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure.kind).toBe("quota_exhausted");
    expect(isQuotaExhausted(new Error(r.failure.message))).toBe(true);
    // Plus proche fin d'écart : C, 1 h.
    expect(r.failure.retryAt?.toISOString()).toBe("2027-01-01T01:00:00.000Z");
    expect(sdk.appels).toHaveLength(3);

    // Demande suivante : aucun appel tant que tout est écarté, même résultat.
    sdk.appels.length = 0;
    const r2 = await gateway.run(requete());
    expect(sdk.appels).toHaveLength(0);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.failure.kind).toBe("quota_exhausted");
  });

  it("doublons ignorés : une clé n'est jamais essayée deux fois", async () => {
    const { gateway, sdk } = monter(
      { A: [{ erreur: erreurHttp(402, "x") }], B: [{ erreur: erreurHttp(402, "x") }] },
      { cles: [CLES[0]!, CLES[1]!] },
    );
    await gateway.run(requete());
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "B"]);
  });
});

describe("aucun secret ne sort", () => {
  it("ni message, ni pile, ni cause, ni journal, ni log", async () => {
    const fuite = `x-api-key ${CLES[0]!.valeur} refusé, essayé aussi ${CLES[1]!.valeur}`;
    const { gateway, logs, journal } = monter({
      A: [{ erreur: erreurHttp(400, fuite, { cause: new Error(fuite) }) }],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    const tout = JSON.stringify({ r, logs, journal });
    for (const cle of CLES) expect(tout).not.toContain(cle.valeur);
    expect(tout).not.toMatch(/sk-ant-[A-Za-z0-9_-]{8,}/);
  });
});

describe("annulation réelle sur délai dépassé", () => {
  it("le signal transmis au SDK est annulé quand le délai tombe", async () => {
    const { gateway, sdk } = monter({ A: [{ pendre: true }] }, { timeoutMs: 20 });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.kind).toBe("timeout");
    expect(sdk.appels.length).toBeGreaterThanOrEqual(1);
    for (const appel of sdk.appels) {
      expect(appel.signal).toBeDefined();
      expect(appel.signal?.aborted).toBe(true);
    }
  });

  it("délai dépassé APRÈS le début du flux : aucun renvoi automatique", async () => {
    const sdk = fauxSdk({ A: [{ pendre: true }] });
    // Variante : le flux démarre puis se fige.
    const creerClient = (cle: CleAnthropic): MessagesClient => ({
      messages: {
        stream(body: Record<string, unknown>, options?: { signal?: AbortSignal }) {
          sdk.appels.push({ cle: cle.compte, body, signal: options?.signal });
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: "message_start" };
              await new Promise<void>((_, rejet) => {
                options?.signal?.addEventListener("abort", () => rejet(new Error("aborted")));
              });
            },
            finalMessage: () => Promise.reject(new Error("jamais")),
          };
        },
      },
    });
    const gateway = createApiKeyGateway({
      cles: CLES,
      creerClient,
      timeoutMs: 20,
      sleep: () => Promise.resolve(),
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(1);
  });

  it("erreur après un appel déjà payé (pause_turn puis 402) : pas de bascule, jetons remontés", async () => {
    const pause: Message = {
      content: [{ type: "server_tool_use" }],
      stop_reason: "pause_turn",
      usage: { input_tokens: 10, output_tokens: 1 },
    };
    const { gateway, sdk } = monter({
      A: [{ message: pause }, { erreur: erreurHttp(402, "payment") }],
      B: [OK],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "A"]);
    expect(r.usage.inputTokens).toBe(10);
  });

  it("APIConnectionError du SDK (« Connection error. ») est réessayée sur la même clé", async () => {
    const connexion = Object.assign(new Error("Connection error."), {
      name: "APIConnectionError",
    });
    const { gateway, sdk } = monter({ A: [{ erreur: connexion }, OK] });
    expect((await gateway.run(requete())).ok).toBe(true);
    expect(sdk.appels.map((a) => a.cle)).toEqual(["A", "A"]);
  });

  it("408 est réessayé comme un délai dépassé", async () => {
    const { gateway, sdk } = monter({ A: [{ erreur: erreurHttp(408, "timeout") }, OK] });
    expect((await gateway.run(requete())).ok).toBe(true);
    expect(sdk.appels).toHaveLength(2);
  });

  it("le client du SDK est monté avec maxRetries: 0 (une seule couche : retry.ts)", () => {
    const vus: { apiKey: string; maxRetries: number }[] = [];
    class FauxAnthropic {
      messages = { stream: () => ({}) };
      constructor(options: { apiKey: string; maxRetries: number }) {
        vus.push(options);
      }
    }
    creerClientAnthropic({ default: FauxAnthropic }, CLES[1]!);
    expect(vus).toEqual([{ apiKey: CLES[1]!.valeur, maxRetries: 0 }]);
  });
});

describe("stop_reason", () => {
  it("end_turn et stop_sequence sont acceptés", async () => {
    for (const stop of ["end_turn", "stop_sequence"]) {
      const { gateway } = monter({ A: [{ message: message('{"ok":true}', stop) }] });
      expect((await gateway.run(requete())).ok).toBe(true);
    }
  });

  it("max_tokens n'est JAMAIS accepté, même si le JSON est complet", async () => {
    const { gateway } = monter({ A: [{ message: message('{"ok":true}', "max_tokens") }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
  });

  it("max_tokens : relancé UNE fois avec une limite plus haute, puis accepté", async () => {
    const { gateway, sdk } = monter(
      {
        A: [{ message: message('{"ok":', "max_tokens") }, OK],
      },
      { maxTokens: 8_000 },
    );
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels).toHaveLength(2);
    expect(sdk.appels[1]!.body.max_tokens as number).toBeGreaterThan(
      sdk.appels[0]!.body.max_tokens as number,
    );
    // Les deux réponses sont payées : les jetons s'additionnent.
    expect(r.usage.inputTokens).toBe(200);
  });

  it("max_tokens deux fois : erreur claire, pas de troisième appel", async () => {
    const { gateway, sdk } = monter({
      A: [{ message: message('{"ok":', "max_tokens") }],
    });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(2);
    if (!r.ok) expect(r.failure.message).toMatch(/max_tokens|coupée/i);
  });

  it("max_tokens avec la limite déjà au plafond du modèle : erreur claire, un seul appel", async () => {
    const { gateway, sdk } = monter(
      { A: [{ message: message('{"ok":', "max_tokens") }] },
      { maxTokens: 1_000_000 },
    );
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(1);
  });

  it("refusal : erreur dédiée, jetons remontés", async () => {
    const { gateway } = monter({ A: [{ message: message("Je ne peux pas.", "refusal") }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.message).toMatch(/refus/i);
    expect(r.usage).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      cacheCreationTokens: 5,
      cacheReadTokens: 7,
      compte: "A",
    });
  });

  it("réponse vide : erreur, jetons remontés", async () => {
    const { gateway } = monter({ A: [{ message: message("", "end_turn") }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(r.usage.inputTokens).toBeGreaterThan(0);
    expect(r.usage.compte).toBe("A");
  });

  it("réponse coupée : jetons remontés aussi", async () => {
    const { gateway } = monter({ A: [{ message: message('{"ok":', "max_tokens") }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(r.usage.outputTokens).toBe(40);
  });

  it("pause_turn : le tour continue en renvoyant le contenu reçu", async () => {
    const pause: Message = {
      content: [{ type: "server_tool_use" }],
      stop_reason: "pause_turn",
      usage: { input_tokens: 10, output_tokens: 1 },
    };
    const { gateway, sdk } = monter({ A: [{ message: pause }, OK] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(sdk.appels).toHaveLength(2);
    const messages = sdk.appels[1]!.body.messages as { role: string; content: unknown }[];
    expect(messages.at(-1)).toEqual({ role: "assistant", content: pause.content });
  });

  it("pause_turn : cinq continuations au plus", async () => {
    const pause: Message = { content: [{ type: "server_tool_use" }], stop_reason: "pause_turn" };
    const { gateway, sdk } = monter({ A: [{ message: pause }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(sdk.appels).toHaveLength(6); // l'appel initial + 5 continuations
  });
});

describe("jetons séparés et modèle", () => {
  it("remonte entrée, sortie, cache création, cache lecture, modèle et compte ; garde le total", async () => {
    const { gateway } = monter({ A: [OK] });
    const r = await gateway.run(requete());
    expect(r.usage).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      cacheCreationTokens: 5,
      cacheReadTokens: 7,
      approxTokens: 120,
      compte: "A",
    });
    expect(r.usage.model).toBe(r.usage.resolvedModel);
  });
});

describe("troncature : la décision vient de stop_reason, pas d'un JSON non refermé", () => {
  it("un JSON invalide en end_turn n'est PAS présenté comme « coupé »", async () => {
    const { gateway } = monter({ A: [{ message: message('{"ok": tru', "end_turn") }] });
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.message).not.toMatch(/COUPÉE/);
  });
});
