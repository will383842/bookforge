/**
 * TDD (CLAUDE.md : argent) — la garde d'argent autour de CHAQUE appel payant de l'API facturée.
 * Faux client, fausse garde : aucun appel réel, aucune vraie clé.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiKeyTransport, createApiKeyGateway, type MessagesClient } from "./api-key";
import type { CleAnthropic } from "./cles-anthropic";
import {
  ErreurGarde,
  erreurPlafond,
  type DemandeReserve,
  type GardeDepense,
  type MotifGarde,
  type SoldeAppel,
} from "./garde";
import { isQuotaExhausted } from "./quota";
import { coutReel } from "./tarifs";
import type { LlmRequest } from "./types";

const CLES: CleAnthropic[] = [
  { compte: "A", valeur: "sk-ant-api03-FAUSSE-A-aaaaaaaaaaaa" },
  { compte: "B", valeur: "sk-ant-api03-FAUSSE-B-bbbbbbbbbbbb" },
];

type Msg = {
  content: { type: string; text?: string }[];
  stop_reason: string | null;
  usage?: Record<string, unknown>;
};
const msg = (texte: string, stop = "end_turn", usage: Record<string, unknown> = {}): Msg => ({
  content: texte === "" ? [] : [{ type: "text", text: texte }],
  stop_reason: stop,
  usage: {
    input_tokens: 100,
    output_tokens: 20,
    cache_creation_input_tokens: 5,
    cache_read_input_tokens: 7,
    ...usage,
  },
});
const http = (status: number, texte = "x"): Error => Object.assign(new Error(texte), { status });

type Comportement = { message: Msg } | { erreur: Error } | { fluxPuisErreur: Error };

function fauxSdk(parCompte: Record<string, Comportement[]>) {
  const appels: { cle: string; body: Record<string, unknown> }[] = [];
  const index: Record<string, number> = {};
  const creerClient = (cle: CleAnthropic): MessagesClient => ({
    messages: {
      stream(body: Record<string, unknown>) {
        appels.push({ cle: cle.compte, body });
        const liste = parCompte[cle.compte] ?? [];
        const i = Math.min(index[cle.compte] ?? 0, liste.length - 1);
        index[cle.compte] = (index[cle.compte] ?? 0) + 1;
        const c = liste[i];
        if (!c) throw new Error("faux SDK : rien de prévu");
        return {
          async *[Symbol.asyncIterator]() {
            if ("erreur" in c) throw c.erreur;
            yield { type: "message_start" };
            if ("fluxPuisErreur" in c) throw c.fluxPuisErreur;
            yield { type: "message_stop" };
          },
          finalMessage() {
            if ("message" in c) return Promise.resolve(c.message);
            return Promise.reject(new Error("pas de message"));
          },
        };
      },
    },
  });
  return { creerClient, appels };
}

/** Fausse garde : un reste en nano-dollars ; refuse en `plafond` quand la réserve le dépasse. */
function fausseGarde(reste: bigint, options: { echecReserve?: Error; echecSolde?: boolean } = {}) {
  const reservations: (DemandeReserve & { id: string })[] = [];
  const soldes: { id: string; solde: SoldeAppel }[] = [];
  let n = 0;
  let dernierRefus: MotifGarde | null = null;
  const garde: GardeDepense = {
    get dernierRefus() {
      return dernierRefus;
    },
    reserver(d) {
      if (options.echecReserve) return Promise.reject(options.echecReserve);
      if (d.montantMax > reste) {
        dernierRefus = "plafond";
        return Promise.reject(erreurPlafond(1n, 0n, d.montantMax));
      }
      reste -= d.montantMax;
      n += 1;
      const id = `r${n}`;
      reservations.push({ ...d, id });
      return Promise.resolve(id);
    },
    solder(id, solde) {
      if (options.echecSolde) return Promise.reject(new Error("base en panne : contenu privé"));
      soldes.push({ id, solde });
      return Promise.resolve();
    },
  };
  return { garde, reservations, soldes };
}

const schema = z.object({ ok: z.boolean() });
const requete = (extra: Partial<LlmRequest> = {}): LlmRequest => ({
  promptKey: "E3-test",
  compiled: "Écris un chapitre.",
  model: "sonnet",
  outputSchema: schema,
  meta: { runId: "run-1", stepKey: "E3:1", context: "test" },
  ...extra,
});
const MODELE = "claude-sonnet-5";
const GRAND = 10n ** 18n;

function passerelle(
  sdk: ReturnType<typeof fauxSdk>,
  garde: GardeDepense | undefined,
  extra: { log?: (m: string) => void; cles?: CleAnthropic[] } = {},
) {
  return createApiKeyGateway({
    cles: extra.cles ?? CLES,
    creerClient: sdk.creerClient,
    garde,
    sleep: () => Promise.resolve(),
    log: extra.log,
  });
}

describe("garde d'argent : réserve avant, solde après", () => {
  it("réserve avec la meta de l'appel, puis solde au coût réel", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(r.ok).toBe(true);
    expect(g.reservations).toHaveLength(1);
    expect(g.reservations[0]).toMatchObject({
      runId: "run-1",
      stepKey: "E3:1",
      promptKey: "E3-test",
      compte: "A",
      model: MODELE,
    });
    expect(g.reservations[0]!.montantMax > 0n).toBe(true);
    expect(g.soldes).toHaveLength(1);
    expect(g.soldes[0]!.id).toBe("r1");
    expect(g.soldes[0]!.solde.cout).toBe(
      coutReel(
        { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 5, cacheReadTokens: 7 },
        MODELE,
      ),
    );
  });

  it("effort : `high` par défaut, sinon celui de la demande", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    await passerelle(sdk, g.garde).run(requete({ effort: "low" }));
    const efforts = sdk.appels.map((a) => (a.body["output_config"] as { effort: string }).effort);
    expect(efforts).toEqual(["high", "low"]);
  });

  it("la recherche web est bornée à 5 usages", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete({ tools: ["web_search"] }));
    const outils = sdk.appels[0]!.body["tools"] as { max_uses?: number }[];
    expect(outils[0]!.max_uses).toBe(5);
  });

  it("trois recherches = 0,03 $ de plus", async () => {
    const usage = { server_tool_use: { web_search_requests: 3 } };
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}', "end_turn", usage) }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete({ tools: ["web_search"] }));
    const sans = coutReel(
      { inputTokens: 100, outputTokens: 20, cacheCreationTokens: 5, cacheReadTokens: 7 },
      MODELE,
    );
    expect(g.soldes[0]!.solde.cout).toBe(sans + 30_000_000n);
    expect(g.soldes[0]!.solde.recherchesWeb).toBe(3);
  });
});

describe("garde d'argent : refus avant l'appel", () => {
  it("garde qui refuse : le client n'est JAMAIS appelé, échec `quota_exhausted` avec le motif", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(0n);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(sdk.appels).toHaveLength(0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure.kind).toBe("quota_exhausted");
    expect(r.failure.motif).toBe("plafond");
    expect(r.failure.message).toContain("Rien n'a été envoyé");
  });

  it("refus de garde : aucune clé écartée, la suivante n'est pas essayée", async () => {
    const sdk = fauxSdk({
      A: [{ message: msg('{"ok":true}') }],
      B: [{ message: msg('{"ok":true}') }],
    });
    const g1 = fausseGarde(0n);
    const gw = passerelle(sdk, g1.garde);
    await gw.run(requete());
    await gw.run(requete());
    expect(sdk.appels).toHaveLength(0);
    // Une garde rouverte : la clé A (jamais écartée) répond.
    const g2 = fausseGarde(GRAND);
    const gw2 = createApiKeyGateway({
      cles: CLES,
      creerClient: sdk.creerClient,
      garde: g2.garde,
      bascule: undefined,
    });
    await gw2.run(requete());
    expect(sdk.appels[0]!.cle).toBe("A");
  });

  it("base en panne = `reserve_impossible`, client jamais appelé", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND, { echecReserve: new Error("connexion perdue") });
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(sdk.appels).toHaveLength(0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure.kind).toBe("quota_exhausted");
    expect(r.failure.motif).toBe("reserve_impossible");
    expect(r.failure.message).toBe(
      "La réserve d'argent n'a pas pu être enregistrée : aucun appel envoyé.",
    );
  });

  it("un refus de garde est reconnu comme quota et ne consomme pas la progression de reprise", async () => {
    const e = new ErreurGarde("plafond", "x");
    expect(isQuotaExhausted(e)).toBe(true);
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const gw = passerelle(sdk, fausseGarde(0n).garde);
    const a = await gw.run(requete());
    const b = await gw.run(requete());
    if (a.ok || b.ok) throw new Error("inattendu");
    expect(a.failure.retryAt).toBeUndefined();
    expect(b.failure.retryAt).toBeUndefined();
  });
});

describe("garde d'argent : solde selon la fin de l'appel", () => {
  it("refus du modèle : coût réel compté", async () => {
    const sdk = fauxSdk({ A: [{ message: msg("", "refusal") }] });
    const g = fausseGarde(GRAND);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(r.ok).toBe(false);
    expect(g.soldes).toHaveLength(1);
    expect(g.soldes[0]!.solde.cout > 0n).toBe(true);
  });

  it("réponse vide : coût réel compté", async () => {
    const sdk = fauxSdk({ A: [{ message: msg("", "end_turn") }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    expect(g.soldes).toHaveLength(1);
    expect(g.soldes[0]!.solde.cout > 0n).toBe(true);
  });

  it("réponse coupée : comptée ; la relance à 128 000 réserve de nouveau", async () => {
    const sdk = fauxSdk({
      A: [{ message: msg("{", "max_tokens") }, { message: msg('{"ok":true}') }],
    });
    const g = fausseGarde(GRAND);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(r.ok).toBe(true);
    expect(g.reservations).toHaveLength(2);
    expect(g.soldes).toHaveLength(2);
    expect(g.reservations[1]!.montantMax > g.reservations[0]!.montantMax).toBe(true);
  });

  it("relance à 128 000 refusée faute de reste = pause, sans tentative perdue", async () => {
    const sdk = fauxSdk({
      A: [{ message: msg("{", "max_tokens") }, { message: msg('{"ok":true}') }],
    });
    // Assez pour le 1er appel (16 000 de sortie), pas pour la relance (128 000).
    const g = fausseGarde(400_000_000n);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(sdk.appels).toHaveLength(1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.failure.kind).toBe("quota_exhausted");
    expect(r.failure.motif).toBe("plafond");
    // Le premier appel, payé, est bien soldé.
    expect(g.soldes).toHaveLength(1);
  });

  it("pause_turn : une réserve et un solde par appel", async () => {
    const sdk = fauxSdk({
      A: [{ message: msg("a", "pause_turn") }, { message: msg('{"ok":true}') }],
    });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    expect(g.reservations).toHaveLength(2);
    expect(g.soldes).toHaveLength(2);
  });

  it("HTTP 429, 400 et 529 reçus avant tout évènement : soldés à 0", async () => {
    for (const statut of [429, 400, 529]) {
      const sdk = fauxSdk({ A: [{ erreur: http(statut) }] });
      const g = fausseGarde(GRAND);
      await passerelle(sdk, g.garde).run(requete());
      expect(g.reservations.length).toBeGreaterThan(0);
      expect(g.soldes.length).toBe(g.reservations.length);
      expect(g.soldes.every((s) => s.solde.cout === 0n)).toBe(true);
    }
  });

  it("réseau, 5xx : PAS soldé, la réserve reste comptée", async () => {
    for (const erreur of [http(500), http(503), new Error("fetch failed")]) {
      const sdk = fauxSdk({ A: [{ erreur }] });
      const g = fausseGarde(GRAND);
      await passerelle(sdk, g.garde).run(requete());
      expect(g.reservations.length).toBeGreaterThan(0);
      expect(g.soldes).toHaveLength(0);
    }
  });

  it("coupure en plein flux : PAS soldé, la réserve reste comptée", async () => {
    const sdk = fauxSdk({ A: [{ fluxPuisErreur: new Error("connexion coupée") }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    expect(g.reservations).toHaveLength(1);
    expect(g.soldes).toHaveLength(0);
  });

  it("solde qui échoue : avertissement sans contenu privé, réponse conservée", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND, { echecSolde: true });
    const logs: string[] = [];
    const r = await passerelle(sdk, g.garde, { log: (m) => logs.push(m) }).run(requete());
    expect(r.ok).toBe(true);
    const avert = logs.filter((l) => /solde|réserve/i.test(l));
    expect(avert.length).toBeGreaterThan(0);
    expect(logs.join(" ")).not.toContain("contenu privé");
  });

  it("bascule A puis B : deux réservations, chacune avec son compte", async () => {
    const sdk = fauxSdk({
      A: [{ erreur: http(402, "credit balance is too low") }],
      B: [{ message: msg('{"ok":true}') }],
    });
    const g = fausseGarde(GRAND);
    const r = await passerelle(sdk, g.garde).run(requete());
    expect(r.ok).toBe(true);
    expect(g.reservations.map((x) => x.compte)).toEqual(["A", "B"]);
    expect(g.soldes).toHaveLength(2);
    expect(g.soldes[0]!.solde.cout).toBe(0n);
  });
});

describe("garde d'argent : rien n'a pu partir, ou réponse sans usage complet", () => {
  const codeReseau = (code: string): Error =>
    Object.assign(new Error("Connection error."), {
      cause: Object.assign(new Error(code), { code }),
    });

  it("adresse introuvable ou connexion refusée : la réserve est soldée à 0", async () => {
    for (const code of ["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"]) {
      const sdk = fauxSdk({ A: [{ erreur: codeReseau(code) }] });
      const g = fausseGarde(GRAND);
      await passerelle(sdk, g.garde).run(requete());
      expect(g.reservations.length).toBeGreaterThan(0);
      expect(g.soldes.length, code).toBe(g.reservations.length);
      expect(g.soldes.every((s) => s.solde.cout === 0n)).toBe(true);
    }
  });

  it("les autres pannes réseau (coupure, délai) gardent la réserve", async () => {
    for (const code of ["ECONNRESET", "ETIMEDOUT", "EPIPE"]) {
      const sdk = fauxSdk({ A: [{ erreur: codeReseau(code) }] });
      const g = fausseGarde(GRAND);
      await passerelle(sdk, g.garde).run(requete());
      expect(g.reservations.length).toBeGreaterThan(0);
      expect(g.soldes, code).toHaveLength(0);
    }
  });

  it("coupure en plein flux après adresse introuvable simulée : réserve gardée (le flux avait commencé)", async () => {
    const sdk = fauxSdk({ A: [{ fluxPuisErreur: codeReseau("ECONNREFUSED") }] });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    expect(g.soldes).toHaveLength(0);
  });

  it("annulation AVANT l'envoi : le client n'est pas appelé, réserve soldée à 0", async () => {
    const sdk = fauxSdk({ A: [{ message: msg('{"ok":true}') }] });
    const g = fausseGarde(GRAND);
    const controleur = new AbortController();
    controleur.abort();
    const transport = new ApiKeyTransport({
      cles: CLES,
      creerClient: sdk.creerClient,
      garde: g.garde,
    });
    await expect(
      transport.send({ request: requete(), model: MODELE, signal: controleur.signal }),
    ).rejects.toBeDefined();
    expect(sdk.appels).toHaveLength(0);
    expect(g.reservations).toHaveLength(1);
    expect(g.soldes).toHaveLength(1);
    expect(g.soldes[0]!.solde.cout).toBe(0n);
  });

  it("réponse reçue SANS usage : la réserve est gardée, jamais soldée à 0", async () => {
    const sdk = fauxSdk({
      A: [
        { message: { content: [{ type: "text", text: '{"ok":true}' }], stop_reason: "end_turn" } },
      ],
    });
    const g = fausseGarde(GRAND);
    const logs: string[] = [];
    const r = await passerelle(sdk, g.garde, { log: (m) => logs.push(m) }).run(requete());
    expect(r.ok).toBe(true);
    expect(g.reservations).toHaveLength(1);
    expect(g.soldes).toHaveLength(0);
    expect(logs.join(" ")).toMatch(/usage/i);
  });

  it("usage incomplet (sortie absente ou non numérique) : réserve gardée", async () => {
    for (const usage of [
      { input_tokens: 10 },
      { output_tokens: 5 },
      { input_tokens: "10", output_tokens: 5 },
    ]) {
      const sdk = fauxSdk({
        A: [
          {
            message: {
              content: [{ type: "text", text: '{"ok":true}' }],
              stop_reason: "end_turn",
              usage,
            },
          },
        ],
      });
      const g = fausseGarde(GRAND);
      await passerelle(sdk, g.garde).run(requete());
      expect(g.soldes, JSON.stringify(usage)).toHaveLength(0);
    }
  });

  it("usage complet avec champs de cache absents : soldé normalement", async () => {
    const sdk = fauxSdk({
      A: [
        {
          message: {
            content: [{ type: "text", text: '{"ok":true}' }],
            stop_reason: "end_turn",
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        },
      ],
    });
    const g = fausseGarde(GRAND);
    await passerelle(sdk, g.garde).run(requete());
    expect(g.soldes).toHaveLength(1);
  });
});
