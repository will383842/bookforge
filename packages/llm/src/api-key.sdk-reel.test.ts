/**
 * Le VRAI SDK `@anthropic-ai/sdk` contre un FAUX serveur HTTP local (127.0.0.1, port éphémère).
 * Aucun appel réel, aucune vraie clé : les clés ci-dessous sont inventées. Ce que ces tests
 * prouvent, et que le faux client des autres tests ne peut pas prouver : les erreurs et les
 * flux que la passerelle voit sont ceux que fabrique réellement le SDK.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { chargerSdkAnthropic, createApiKeyGateway, creerClientAnthropic } from "./api-key";
import type { CleAnthropic } from "./cles-anthropic";
import type { LlmRequest } from "./types";

const CLE_A = "sk-ant-api03-FAUSSE-A-aaaaaaaaaaaa";
const CLE_B = "sk-ant-api03-FAUSSE-B-bbbbbbbbbbbb";
const CLES: CleAnthropic[] = [
  { compte: "A", valeur: CLE_A },
  { compte: "B", valeur: CLE_B },
];

type Reponse = (requete: IncomingMessage, reponse: ServerResponse, n: number) => void;

let serveur: Server;
let url = "";
let comportements: Record<string, Reponse[]> = {};
let vus: { cle: string; autorisation: string | undefined }[] = [];

beforeAll(async () => {
  serveur = createServer((requete, reponse) => {
    const cle = String(requete.headers["x-api-key"] ?? "");
    vus.push({ cle, autorisation: requete.headers["authorization"] as string | undefined });
    requete.resume();
    requete.on("end", () => {
      const liste = comportements[cle] ?? [];
      const n = vus.filter((v) => v.cle === cle).length - 1;
      const reponseVoulue = liste[Math.min(n, liste.length - 1)];
      if (!reponseVoulue) {
        reponse.writeHead(500).end("rien de prévu");
        return;
      }
      reponseVoulue(requete, reponse, n);
    });
  });
  await new Promise<void>((resolve) => serveur.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
});

afterAll(async () => {
  serveur.closeAllConnections();
  await new Promise<void>((resolve) => serveur.close(() => resolve()));
});

afterEach(() => {
  vi.unstubAllEnvs();
  comportements = {};
  vus = [];
});

function evenement(type: string, donnees: unknown): string {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...(donnees as object) })}\n\n`;
}

/** Flux SSE d'un message complet, tel que le rend l'API Messages. */
const succes =
  (texte: string): Reponse =>
  (_requete, reponse) => {
    reponse.writeHead(200, { "content-type": "text/event-stream" });
    reponse.write(
      evenement("message_start", {
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 120, output_tokens: 1 },
        },
      }),
    );
    reponse.write(
      evenement("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    );
    reponse.write(
      evenement("content_block_delta", { index: 0, delta: { type: "text_delta", text: texte } }),
    );
    reponse.write(evenement("content_block_stop", { index: 0 }));
    reponse.write(
      evenement("message_delta", {
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 33 },
      }),
    );
    reponse.end(evenement("message_stop", {}));
  };

const erreurJson =
  (statut: number, type: string, message: string, details?: unknown): Reponse =>
  (_requete, reponse) => {
    reponse.writeHead(statut, { "content-type": "application/json" });
    reponse.end(
      JSON.stringify({
        type: "error",
        error: { type, message, ...(details ? { details } : {}) },
        request_id: "req_fausse",
      }),
    );
  };

const coupure: Reponse = (requete) => {
  requete.socket.destroy();
};

/** En-têtes 200 partis, puis coupure (ou fin propre) avant le premier évènement. */
const enTetesPuis =
  (fin: "coupure" | "fin"): Reponse =>
  (requete, reponse) => {
    reponse.writeHead(200, { "content-type": "text/event-stream" });
    reponse.flushHeaders();
    if (fin === "fin") reponse.end();
    else setTimeout(() => requete.socket.destroy(), 30);
  };

/** La forme RÉELLE d'un flux interrompu : départ, texte, et jamais de `message_delta`. */
const texteReellementCoupe =
  (caracteres: number, fin: "coupure" | "surcharge" | "fin"): Reponse =>
  (requete, reponse) => {
    reponse.writeHead(200, { "content-type": "text/event-stream" });
    reponse.write(
      evenement("message_start", {
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 20_000, output_tokens: 1 },
        },
      }),
    );
    reponse.write(
      evenement("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    );
    reponse.write(
      evenement("content_block_delta", {
        index: 0,
        delta: { type: "text_delta", text: "a".repeat(caracteres) },
      }),
    );
    if (fin === "surcharge") {
      reponse.end(
        evenement("error", { error: { type: "overloaded_error", message: "Overloaded" } }),
      );
    } else if (fin === "fin") reponse.end();
    else setTimeout(() => requete.socket.destroy(), 50);
  };

const requete = (): LlmRequest => ({
  promptKey: "E3-sdk-reel",
  compiled: "Écris.",
  model: "sonnet",
  outputSchema: z.object({ ok: z.boolean() }),
  meta: { context: "test" },
});

async function monter() {
  // Le SDK lit ANTHROPIC_BASE_URL : on passe par la VRAIE fabrique `creerClientAnthropic`.
  vi.stubEnv("ANTHROPIC_BASE_URL", url);
  vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "jeton-FAUSSE-ne-doit-pas-partir");
  const sdk = await chargerSdkAnthropic();
  const logs: string[] = [];
  const dormir: number[] = [];
  const gateway = createApiKeyGateway({
    cles: CLES,
    creerClient: (cle) => creerClientAnthropic(sdk, cle),
    sleep: (ms) => {
      dormir.push(ms);
      return Promise.resolve();
    },
    log: (m) => logs.push(m),
  });
  return { gateway, logs, dormir };
}

describe("vrai SDK contre faux serveur local", () => {
  it("succès en flux : texte, jetons et compte", async () => {
    comportements = { [CLE_A]: [succes('{"ok":true}')] };
    const { gateway } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(r.usage).toMatchObject({ inputTokens: 120, outputTokens: 33, compte: "A" });
    // Flux allé au bout : le compte du service, pas une estimation.
    expect(r.usage.sortieEstimee).toBeUndefined();
    // `authToken: null` : le jeton d'authentification de l'environnement ne part pas.
    expect(vus[0]!.autorisation).toBeUndefined();
  });

  it("connexion coupée : l'erreur du SDK est réessayée sur la même clé, puis réussit", async () => {
    comportements = { [CLE_A]: [coupure, succes('{"ok":true}')] };
    const { gateway, dormir } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(vus.map((v) => v.cle)).toEqual([CLE_A, CLE_A]);
    expect(dormir).toHaveLength(1);
  });

  it("connexion coupée à chaque fois : trois essais au plus, échec réseau", async () => {
    comportements = { [CLE_A]: [coupure] };
    const { gateway } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.kind).toBe("network_error");
    expect(vus).toHaveLength(3);
  });

  it.each(["coupure", "fin"] as const)(
    "en-têtes reçus puis %s avant le premier évènement : réessayé sur la même clé",
    async (fin) => {
      comportements = { [CLE_A]: [enTetesPuis(fin), succes('{"ok":true}')] };
      const { gateway, dormir } = await monter();
      const r = await gateway.run(requete());
      expect(r.ok).toBe(true);
      expect(vus.map((v) => v.cle)).toEqual([CLE_A, CLE_A]);
      expect(dormir).toHaveLength(1);
    },
  );

  it.each(["coupure", "surcharge", "fin"] as const)(
    "%s en plein texte, sans message_delta : la sortie reçue est estimée, jamais comptée 1",
    async (fin) => {
      comportements = { [CLE_A]: [texteReellementCoupe(3_000, fin)] };
      const { gateway } = await monter();
      const r = await gateway.run(requete());
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.failure.kind).toBe("network_error");
      expect(r.usage).toMatchObject({ inputTokens: 20_000, outputTokens: 1_000, compte: "A" });
      expect(r.usage.sortieEstimee).toBe(true);
      expect(vus).toHaveLength(1);
    },
  );

  it("coupure avant tout caractère visible (réflexion non transmise) : marquée estimée", async () => {
    comportements = { [CLE_A]: [texteReellementCoupe(0, "coupure")] };
    const { gateway } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    expect(r.usage).toMatchObject({ inputTokens: 20_000, outputTokens: 1, sortieEstimee: true });
    expect(vus).toHaveLength(1);
  });

  it("crédit épuisé (400) sur A : bascule sur B", async () => {
    comportements = {
      [CLE_A]: [
        erreurJson(
          400,
          "invalid_request_error",
          "Your credit balance is too low to access the Anthropic API.",
        ),
      ],
      [CLE_B]: [succes('{"ok":true}')],
    };
    const { gateway, logs } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(r.usage.compte).toBe("B");
    expect(vus.map((v) => v.cle)).toEqual([CLE_A, CLE_B]);
    expect(JSON.stringify(logs)).not.toContain(CLE_A);
  });

  it("limite mensuelle (429 enforced_spend_limit_reached, sans retry-after) sur A : bascule sur B", async () => {
    comportements = {
      [CLE_A]: [
        erreurJson(
          429,
          "rate_limit_error",
          "You have reached your API usage limits: contactez l'administrateur.",
          { error_code: "enforced_spend_limit_reached" },
        ),
      ],
      [CLE_B]: [succes('{"ok":true}')],
    };
    const { gateway } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(true);
    expect(vus.map((v) => v.cle)).toEqual([CLE_A, CLE_B]);
  });

  it("limite d'espace de travail (400) sur A : bascule sur B", async () => {
    comportements = {
      [CLE_A]: [
        erreurJson(
          400,
          "invalid_request_error",
          "You have reached your specified workspace API usage limits.",
        ),
      ],
      [CLE_B]: [succes('{"ok":true}')],
    };
    const { gateway } = await monter();
    expect((await gateway.run(requete())).ok).toBe(true);
    expect(vus.map((v) => v.cle)).toEqual([CLE_A, CLE_B]);
  });

  it("crédit épuisé sur A et B : quota, sans clé dans le résultat", async () => {
    const vide = erreurJson(
      400,
      "invalid_request_error",
      "Your credit balance is too low to access the Anthropic API.",
    );
    comportements = { [CLE_A]: [vide], [CLE_B]: [vide] };
    const { gateway } = await monter();
    const r = await gateway.run(requete());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.kind).toBe("quota_exhausted");
    const tout = JSON.stringify(r);
    expect(tout).not.toContain(CLE_A);
    expect(tout).not.toContain(CLE_B);
  });
});
