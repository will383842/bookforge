/**
 * `bookforge smoke` — gate du lot 2 : « `bookforge smoke --real` DOCUMENTÉ (non exécuté
 * en CI) ». Ces tests éprouvent le mode mock et le CHEMIN du mode réel sans jamais
 * consommer de quota : la passerelle réelle est injectée.
 */

import { describe, expect, it } from "vitest";
import { createMockGateway } from "@bookforge/llm";
import type { LlmGateway } from "@bookforge/llm";
import { SMOKE_PROMPT_KEY, SMOKE_SCHEMA, runSmoke } from "./smoke";
import { renderSmokeReport } from "../lib/render";

describe("mode mock (par défaut)", () => {
  it("réussit sans consommer de quota et rend une sortie conforme au schéma", async () => {
    const report = await runSmoke({ real: false });

    expect(report.ok).toBe(true);
    expect(report.mode).toBe("mock");
    expect(report.consumedQuota).toBe(false);
    expect(SMOKE_SCHEMA.safeParse(report.data).success).toBe(true);
  });

  it("n'affiche AUCUN avertissement de quota en mock", () => {
    const rendu = renderSmokeReport(
      { ok: true, mode: "mock", promptKey: SMOKE_PROMPT_KEY, durationMs: 1, consumedQuota: false },
      false,
    );
    expect(rendu).not.toMatch(/consommé du quota/);
    expect(rendu).toMatch(/aucun quota consommé/);
  });
});

describe("mode réel", () => {
  it("AVERTIT que l'appel a consommé du quota", async () => {
    // docs/16 §1 range ce test parmi les « tests réels (manuels assistés, HORS CI) » :
    // l'utilisateur doit savoir qu'il vient d'en dépenser, sans avoir à le deviner.
    const gateway: LlmGateway = createMockGateway({
      fixtures: { [SMOKE_PROMPT_KEY]: { salutation: "Bonjour", mots: 1 } },
    });
    const report = await runSmoke({ real: true, gateway });

    expect(report.ok).toBe(true);
    expect(report.mode).toBe("real");
    expect(report.consumedQuota).toBe(true);
    expect(renderSmokeReport(report, false)).toMatch(/consommé du quota/);
  });

  it("dit COMMENT installer le SDK quand il manque, au lieu de planter", async () => {
    const report = await runSmoke({
      real: true,
      loadRealGateway: () => Promise.reject(new Error("Le Claude Agent SDK n'est pas installé.")),
    });

    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/Claude Agent SDK/);
    // Rien n'a été appelé : aucun quota n'a pu être consommé.
    expect(report.consumedQuota).toBe(false);
  });

  it("remonte un échec de passerelle sans le déguiser en succès", async () => {
    const gateway: LlmGateway = createMockGateway({
      fixtures: { [SMOKE_PROMPT_KEY]: { salutation: "Bonjour", mots: 1 } },
      scenarios: { [SMOKE_PROMPT_KEY]: { quotaOnce: true } },
      sleep: () => Promise.resolve(),
    });
    const report = await runSmoke({ real: true, gateway });

    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/quota_exhausted/);
    expect(renderSmokeReport(report, false)).toMatch(/ÉCHEC/);
  });
});
