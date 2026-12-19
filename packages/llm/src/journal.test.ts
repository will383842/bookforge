import { describe, expect, it } from "vitest";
import { arrondirMontantUsd, createPrismaJournal, type LlmCallRecord } from "./journal";

const base: LlmCallRecord = {
  promptKey: "E3",
  model: "opus",
  request: "r",
  response: "x",
  durationMs: 5,
  outcome: "ok",
};

let avertissements: string[] = [];

async function ecrit(extra: Partial<LlmCallRecord>): Promise<Record<string, unknown>> {
  let data: Record<string, unknown> = {};
  avertissements = [];
  const journal = createPrismaJournal(
    {
      llmCall: {
        create: (args) => {
          data = args.data;
          return Promise.resolve();
        },
      },
    },
    (message) => avertissements.push(message),
  );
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
      cacheWriteTokens: 7,
      cacheReadTokens: 0,
      costUsd: "0.000123",
      reservedUsd: "0.5",
    });
    expect(d).toMatchObject({
      mode: "api",
      compte: "B",
      language: "fr",
      inputTokens: 100,
      outputTokens: 50,
      cacheWriteTokens: 7,
      cacheReadTokens: 0,
      costUsd: "0.000123",
      reservedUsd: "0.5",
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
      "cacheWriteTokens",
      "cacheReadTokens",
      "costUsd",
      "reservedUsd",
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

  it("un coût négatif ou texte devient null (jamais 0) ET un avertissement, sans la valeur", async () => {
    for (const mauvais of ["-1", "abc", "1e", "1e5000", "9999999999", ""]) {
      const d = await ecrit({ costUsd: mauvais });
      expect(d.costUsd).toBeNull();
      expect(avertissements).toHaveLength(1);
      expect(avertissements[0]).not.toContain(mauvais === "" ? "\u0000" : mauvais);
    }
  });

  it("des jetons invalides ou plus grands que la base redeviennent nuls", async () => {
    const d = await ecrit({ inputTokens: -3, outputTokens: 1.5, cacheReadTokens: 2_147_483_648 });
    expect(d.inputTokens).toBeNull();
    expect(d.outputTokens).toBeNull();
    expect(d.cacheReadTokens).toBeNull();
    expect((await ecrit({ inputTokens: 2_147_483_647 })).inputTokens).toBe(2_147_483_647);
  });

  it("la langue est un code BCP 47 strict : une clé collée là est refusée", async () => {
    const d = await ecrit({ language: "sk-ant-api03-ABC" });
    expect(d.language).toBeNull();
    expect(avertissements).toHaveLength(1);
    expect(JSON.stringify([d, avertissements])).not.toContain("sk-ant");
    for (const ok of ["fr", "en", "pt-BR", "nb", "zh-Hant-TW"]) {
      expect((await ecrit({ language: ok })).language).toBe(ok);
    }
    for (const ko of ["f", "français", "fr_FR", "fr-", "sk-ant-api03-ABC"]) {
      expect((await ecrit({ language: ko })).language).toBeNull();
    }
  });
});

describe("arrondirMontantUsd : vers le haut à 9 décimales, décimal exact", () => {
  it.each([
    ["0", "0"],
    ["0.000123", "0.000123"],
    ["0.0004948", "0.0004948"],
    ["0.1234567", "0.1234567"],
    ["0.0000004", "0.0000004"],
    ["1e-7", "0.0000001"],
    ["0.0000000001", "0.000000001"],
    ["1000000", "1000000"],
    ["0.1234567891", "0.123456790"],
    ["1.5e3", "1500"],
    ["123456789.999999999", "123456789.999999999"],
  ])("%s → %s", (entree, attendu) => {
    expect(arrondirMontantUsd(entree)).toBe(
      attendu.includes(".") ? attendu.replace(/0+$/, "") : attendu,
    );
  });

  it.each(["-1", "-0.5", "abc", "", "1e", "NaN", "Infinity", "1000000000", "1e50", "1e-9999999"])(
    "%s est refusé",
    (entree) => {
      expect(arrondirMontantUsd(entree)).toBeNull();
    },
  );
});
