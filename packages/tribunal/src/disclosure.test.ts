/**
 * La PHRASE imprimée dans le livre (docs/10 §5, `BookArtifact.testedModels`).
 *
 * « Sans clés : les artefacts sont testés sur Claude uniquement et le livre l'affiche
 * honnêtement (« testés sur Claude <version>, <date> »). » Ces tests portent sur le seul
 * endroit du dépôt où cette honnêteté devient visible pour le lecteur : ce que le livre
 * dit du périmètre réellement testé, et ce qu'il dit de ce qui ne l'a PAS été.
 */

import { describe, expect, it } from "vitest";
import { testedModelsSchema } from "@bookforge/shared";
import { buildTestedModels } from "./disclosure";
import type { BenchResult } from "./bench";

const TESTE_LE = "2026-08-06T10:00:00.000Z";

function bench(overrides: Partial<BenchResult> = {}): BenchResult {
  return {
    executions: [
      { targetModel: "claude", input: "photos.zip", output: "a", resolvedModel: "claude-sonnet-5" },
      {
        targetModel: "claude",
        input: "comptes.ods",
        output: "b",
        resolvedModel: "claude-sonnet-5",
      },
    ],
    testedModels: [{ model: "claude", resolvedModel: "claude-sonnet-5", testedAt: TESTE_LE }],
    unavailableModels: ["chatgpt", "gemini"],
    failedModels: [],
    ...overrides,
  };
}

describe("buildTestedModels — le format que le livre imprime", () => {
  it("produit un objet CONFORME au schéma de `BookArtifact.testedModels`", () => {
    const tested = buildTestedModels(bench(), { passed: true });
    expect(testedModelsSchema.safeParse(tested).success).toBe(true);
    expect(tested.models).toEqual([
      {
        runner: "claude",
        model: "claude-sonnet-5",
        testedAt: TESTE_LE,
        casesRun: 2,
        passed: true,
      },
    ]);
    expect(tested.locale).toBe("fr");
  });

  it("compte les cas RÉELLEMENT exécutés par chaque runner, pas les cas déclarés", () => {
    // `casesRun` est une preuve, pas une intention : c'est le nombre d'exécutions archivées.
    const result = bench({
      executions: [
        ...bench().executions,
        { targetModel: "chatgpt", input: "photos.zip", output: "c", resolvedModel: "gpt-5.1" },
      ],
      testedModels: [
        { model: "claude", resolvedModel: "claude-sonnet-5", testedAt: TESTE_LE },
        { model: "chatgpt", resolvedModel: "gpt-5.1", testedAt: TESTE_LE },
      ],
      unavailableModels: ["gemini"],
    });
    const tested = buildTestedModels(result, { passed: true });
    expect(tested.models.map((m) => m.casesRun)).toEqual([2, 1]);
  });

  it("écrit la phrase de docs/10 §5 : testés sur Claude, avec version ET date", () => {
    const tested = buildTestedModels(bench(), { passed: true });
    expect(tested.disclosure).toContain("test");
    expect(tested.disclosure).toContain("Claude (claude-sonnet-5)");
    expect(tested.disclosure).toContain("6 août 2026");
    expect(tested.disclosure).toContain("2 cas");
  });

  it("NOMME les modèles non testés et pourquoi — un connecteur absent ne se tait pas", () => {
    const tested = buildTestedModels(bench(), { passed: true });
    expect(tested.disclosure).toMatch(/[Nn]on test/);
    expect(tested.disclosure).toContain("ChatGPT");
    expect(tested.disclosure).toContain("Gemini");
    expect(tested.disclosure).toContain("connecteur non configuré");
  });

  it("distingue « connecteur absent » de « connecteur en échec »", () => {
    // Les deux donnent « non testé », mais pas pour la même raison, et la seconde est un
    // incident : la confondre avec l'absence de clé masquerait une panne récurrente.
    const tested = buildTestedModels(
      bench({ unavailableModels: ["gemini"], failedModels: [{ model: "chatgpt", reason: "502" }] }),
      { passed: true },
    );
    expect(tested.disclosure).toContain("connecteur non configuré");
    expect(tested.disclosure).toMatch(/échec du connecteur/);
  });

  it("dit l'échec du juge de banc d'essai quand l'artefact n'est pas validé", () => {
    const tested = buildTestedModels(bench(), { passed: false });
    expect(tested.models.every((m) => m.passed === false)).toBe(true);
    expect(tested.disclosure).toMatch(/échec/);
  });

  it("écrit la phrase en anglais pour la locale EN (docs/12)", () => {
    const tested = buildTestedModels(bench(), { passed: true, locale: "en" });
    expect(tested.locale).toBe("en");
    expect(tested.disclosure).toContain("tested on");
    expect(tested.disclosure).toContain("August 6, 2026");
    expect(tested.disclosure).toContain("Not tested on");
    expect(tested.disclosure).not.toMatch(/testés/);
  });

  it("ne se tait pas quand RIEN n'a été testé", () => {
    // Cas limite : `models: []` est accepté par le schéma. Une divulgation vide serait le
    // pire des cas — le livre resterait muet sur le fait que rien n'a été validé.
    const tested = buildTestedModels(
      bench({ executions: [], testedModels: [], unavailableModels: ["chatgpt", "gemini"] }),
      { passed: false },
    );
    expect(tested.models).toEqual([]);
    expect(tested.disclosure).toMatch(/aucun modèle/i);
  });

  it("REFUSE un runner hors du contrat `claude|chatgpt|gemini`, en le nommant", () => {
    // L'énumération de `testedModelsSchema` EST le contrat du livre et de la base
    // (`ArtifactTest.targetModel`). Un runner maison qui s'y glisserait produirait un JSON
    // que plus personne ne saurait relire — et une ligne d'honnêteté invérifiable.
    const result = bench({
      testedModels: [{ model: "mistral", resolvedModel: "mistral-large", testedAt: TESTE_LE }],
    });
    expect(() => buildTestedModels(result, { passed: true })).toThrow(/hors du contrat du banc/);
  });

  it("REFUSE aussi un runner inconnu parmi les NON testés — là où le schéma ne voit rien", () => {
    // `unavailableModels` et `failedModels` ne traversent aucun schéma : ils ne servent qu'à
    // écrire la phrase. Un nom inconnu y produisait « undefined (connecteur non configuré) »
    // IMPRIMÉ DANS LE LIVRE — une divulgation cassée, donc pire qu'une divulgation absente.
    expect(() =>
      buildTestedModels(bench({ unavailableModels: ["mistral"] }), { passed: true }),
    ).toThrow(/hors du contrat du banc/);
    expect(() =>
      buildTestedModels(
        bench({ unavailableModels: [], failedModels: [{ model: "llama", reason: "x" }] }),
        {
          passed: true,
        },
      ),
    ).toThrow(/hors du contrat du banc/);
  });
});
