/**
 * `MockGateway` (ADR-8, docs/05 §5) : déterminisme par `promptKey` et simulation des trois
 * modes d'échec — erreur de schéma une fois puis succès, pause quota, timeout.
 *
 * C'est ce module qui rend le Livre d'Or possible (docs/16) : sans lui, aucun test de bout
 * en bout ne pourrait tourner sans consommer du quota réel.
 */

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createMockGateway } from "./mock";
import type { LlmRequest } from "./types";

const SCHEMA = z.object({ titre: z.string().min(1) }).strict();
const sansSommeil = () => Promise.resolve();

function requete(promptKey: string, overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    promptKey,
    compiled: `prompt de ${promptKey}`,
    model: "sonnet",
    outputSchema: SCHEMA,
    meta: { runId: "run_or", stepKey: promptKey, context: "livre d'or" },
    ...overrides,
  };
}

describe("déterminisme par promptKey (docs/05 §5)", () => {
  it("rend exactement la même réponse à chaque exécution", async () => {
    // C'est la condition des golden files de docs/16 : deux exécutions du Livre d'Or
    // doivent produire le même livre, sinon la comparaison ne veut rien dire.
    const fixtures = { "E3-redacteur-chapitre": { titre: "Chapitre trois" } };
    const a = createMockGateway({ fixtures });
    const b = createMockGateway({ fixtures });

    const un = await a.run(requete("E3-redacteur-chapitre"));
    const deux = await b.run(requete("E3-redacteur-chapitre"));

    expect(un.ok && deux.ok).toBe(true);
    if (!un.ok || !deux.ok) return;
    expect(un.data).toEqual(deux.data);
  });

  it("accepte une fixture calculée à partir de la requête", async () => {
    const gateway = createMockGateway({
      fixtures: { "E1-voix": (request: LlmRequest) => ({ titre: `vu: ${request.meta.stepKey}` }) },
    });
    const result = await gateway.run(requete("E1-voix"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual({ titre: "vu: E1-voix" });
  });

  it("DIT quelle fixture manque au lieu d'inventer une réponse", async () => {
    // Un mock qui improvise ferait passer un test qui ne prouve rien — et le lot 3 ne
    // saurait pas quelles fixtures écrire.
    const gateway = createMockGateway({ fixtures: {} });
    const result = await gateway.run(requete("R5-analogies"));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.message).toMatch(/R5-analogies/);
    expect(result.failure.message).toMatch(/fixture/i);
  });
});

describe("les trois modes d'échec simulés (docs/05 §5)", () => {
  it("erreur de schéma UNE FOIS, puis succès", async () => {
    const gateway = createMockGateway({
      fixtures: { "E5-relecture": { titre: "Conforme" } },
      scenarios: { "E5-relecture": { schemaErrorOnce: true } },
    });
    const result = await gateway.run(requete("E5-relecture"));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.usage.schemaRetries).toBe(1);
    expect(result.data).toEqual({ titre: "Conforme" });
  });

  it("pause quota simulée, avec heure de reprise", async () => {
    const gateway = createMockGateway({
      fixtures: { "A2-plan": { titre: "Plan" } },
      scenarios: { "A2-plan": { quotaOnce: true } },
      now: () => new Date("2026-08-04T10:00:00.000Z"),
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete("A2-plan"));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("quota_exhausted");
    expect(result.failure.retryAt?.toISOString()).toBe("2026-08-04T10:15:00.000Z");
  });

  it("timeout simulé", async () => {
    const gateway = createMockGateway({
      fixtures: { "W3-lisibilite": { titre: "ok" } },
      scenarios: { "W3-lisibilite": { timeoutOnce: true } },
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete("W3-lisibilite"));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("timeout");
  });

  it("erreurs transitoires absorbées par les retries", async () => {
    const gateway = createMockGateway({
      fixtures: { "S3-titres": { titre: "Titre" } },
      scenarios: { "S3-titres": { transientFailures: 2 } },
      sleep: sansSommeil,
    });
    const result = await gateway.run(requete("S3-titres"));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.usage.networkRetries).toBe(2);
  });
});

describe("reprise après pause quota (docs/06 §5)", () => {
  it("le MÊME appel rejoué après la pause réussit — rien n'est payé deux fois", async () => {
    // docs/19 R1 : « idempotence — rien n'est payé deux fois ». Après `paused_quota`, la
    // machine à états rejoue l'étape ; elle doit aboutir.
    const gateway = createMockGateway({
      fixtures: { "A2-plan": { titre: "Plan" } },
      scenarios: { "A2-plan": { quotaOnce: true } },
      sleep: sansSommeil,
    });

    const pause = await gateway.run(requete("A2-plan"));
    expect(pause.ok).toBe(false);

    const reprise = await gateway.run(requete("A2-plan"));
    expect(reprise.ok).toBe(true);
    if (!reprise.ok) return;
    expect(reprise.data).toEqual({ titre: "Plan" });
    expect(gateway.transport.callCount("A2-plan")).toBe(2);
  });
});
