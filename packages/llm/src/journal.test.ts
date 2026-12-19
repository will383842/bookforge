import { describe, expect, it } from "vitest";
import { createPrismaJournal, type LlmCallRecord } from "./journal";

const base: LlmCallRecord = {
  promptKey: "E3",
  model: "opus",
  request: "r",
  response: "x",
  durationMs: 5,
  outcome: "ok",
};

async function ecrit(extra: Partial<LlmCallRecord>): Promise<Record<string, unknown>> {
  let data: Record<string, unknown> = {};
  const journal = createPrismaJournal({
    llmCall: {
      create: (args) => {
        data = args.data;
        return Promise.resolve();
      },
    },
  });
  await journal({ ...base, ...extra });
  return data;
}

describe("journal Prisma : mesures", () => {
  it("enregistre mode, compte, jetons et coût quand ils sont connus", async () => {
    const d = await ecrit({
      mode: "api",
      compte: "B",
      language: "fr",
      inputTokens: 100,
      outputTokens: 50,
      cacheTokens: 0,
      costUsd: "0.000123",
    });
    expect(d).toMatchObject({
      mode: "api",
      compte: "B",
      language: "fr",
      inputTokens: 100,
      outputTokens: 50,
      cacheTokens: 0,
      costUsd: "0.000123",
    });
  });

  it("met nul, jamais 0, quand rien n'est mesuré", async () => {
    const d = await ecrit({});
    for (const k of [
      "mode",
      "compte",
      "language",
      "inputTokens",
      "outputTokens",
      "cacheTokens",
      "costUsd",
    ]) {
      expect(d[k]).toBeNull();
    }
  });

  it("n'écrit jamais une clé ni un extrait de clé, même collé dans `compte`", async () => {
    const cle = "sk-ant-api03-SECRET1234";
    const d = await ecrit({ compte: cle, mode: cle, language: cle, costUsd: cle });
    expect(JSON.stringify(d)).not.toContain("sk-ant");
    expect(d.compte).toBeNull();
    expect(d.mode).toBeNull();
  });

  it("refuse un coût flottant bizarre ou négatif et des jetons invalides", async () => {
    const d = await ecrit({ costUsd: "-1", inputTokens: -3, outputTokens: 1.5 });
    expect(d.costUsd).toBeNull();
    expect(d.inputTokens).toBeNull();
    expect(d.outputTokens).toBeNull();
  });
});
