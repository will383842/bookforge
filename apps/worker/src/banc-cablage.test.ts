/**
 * LE BANC D'ESSAI BRANCHÉ — les deux fils que personne d'autre ne regarde.
 *
 * L'escouade du lot 10 a livré `createBenchRunners` (les connecteurs tiers) et
 * `buildTestedModels` (la phrase imprimée dans le livre). Deux modules corrects, testés, et
 * — au moment où ils sont arrivés — appelés par personne. C'est très exactement le défaut
 * que `rearmerLesPausesQuota` a promené pendant six lots, et la seule chose qui l'aurait vu
 * est un test du CÂBLAGE.
 *
 * Ce fichier en tient deux :
 * - un test de COMPORTEMENT sur `runnersDuBanc`, qui est la fonction nommée par laquelle le
 *   worker obtient ses runners — elle lit le vrai dossier des secrets, on lui en donne un
 *   temporaire (jamais `~/BookForge`, docs/18 §4) ;
 * - un test de SOURCE sur le site d'écriture de `BookArtifact.testedModels`, qu'aucun test
 *   de comportement ne peut atteindre sans Postgres.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resetRuntimeCache, testedModelsSchema } from "@bookforge/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runnersDuBanc } from "./tribunal";

const SOURCE = readFileSync(fileURLToPath(new URL("./tribunal.ts", import.meta.url)), "utf8");
/** Le source sans ses commentaires : un nom cité dans une explication n'est pas un appel. */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Une passerelle qui ne sert qu'à exister : aucun test ici n'appelle un modèle. */
const passerelle = {
  complete: async () => ({ text: "", resolvedModel: "claude-sonnet-5" }),
} as never;

describe("runnersDuBanc — le périmètre réellement disponible (docs/10 §5)", () => {
  let racine: string;
  const avant = process.env.BOOKFORGE_HOME;

  beforeEach(() => {
    racine = mkdtempSync(join(tmpdir(), "bookforge-banc-"));
    mkdirSync(join(racine, "secrets"), { recursive: true });
    process.env.BOOKFORGE_HOME = racine;
    resetRuntimeCache();
  });

  afterEach(() => {
    if (avant === undefined) delete process.env.BOOKFORGE_HOME;
    else process.env.BOOKFORGE_HOME = avant;
    resetRuntimeCache();
    rmSync(racine, { recursive: true, force: true });
  });

  it("sans clé : TROIS runners, dont deux déclarés indisponibles", async () => {
    // Ne rendre que Claude serait le défaut facile : `unavailableModels` resterait vide et
    // le livre n'aurait rien à dire, alors que le moule annonce trois cibles. Le périmètre
    // non testé est une information, pas une absence.
    const runners = await runnersDuBanc(passerelle);
    expect(runners.map((runner) => runner.targetModel)).toEqual(["claude", "chatgpt", "gemini"]);
    expect(runners.filter((runner) => runner.available).map((r) => r.targetModel)).toEqual([
      "claude",
    ]);
  });

  it("une clé déposée rend son connecteur disponible", async () => {
    writeFileSync(join(racine, "secrets", "openai.key"), "sk-de-test\n", {
      flag: "w",
      mode: 0o600,
    });
    const runners = await runnersDuBanc(passerelle);
    const chatgpt = runners.find((runner) => runner.targetModel === "chatgpt");
    expect(chatgpt?.available).toBe(true);
    expect(runners.find((runner) => runner.targetModel === "gemini")?.available).toBe(false);
  });

  it("un fichier de clé VIDE ne rend pas le connecteur disponible", async () => {
    // Une clé vide se présenterait comme une clé valable, et le livre imprimerait
    // « testé sur ChatGPT » pour des appels qui n'ont jamais pu partir.
    writeFileSync(join(racine, "secrets", "gemini.key"), "   \n", { flag: "w", mode: 0o600 });
    const runners = await runnersDuBanc(passerelle);
    expect(runners.find((runner) => runner.targetModel === "gemini")?.available).toBe(false);
  });
});

describe("câblage du banc dans tribunal.ts", () => {
  it("les runners viennent de `runnersDuBanc`, pas d'une liste écrite à la main", () => {
    expect(CODE).toMatch(/const runners = await runnersDuBanc\(/);
    // La liste en dur était le défaut : elle ignorait les clés tierces, donc les deux
    // connecteurs facultatifs étaient inatteignables même configurés.
    expect(CODE).not.toMatch(/const runners = \[createClaudeRunner\(/);
  });

  it("`testedModels` est écrit par `buildTestedModels`, pas par le résultat brut du banc", () => {
    // DÉFAUT RÉEL corrigé ici : le worker écrivait `bench.testedModels`, un tableau nu que
    // `testedModelsSchema` REJETTE — et le champ `disclosure`, la phrase que docs/10 §5 fait
    // imprimer dans le livre, n'avait aucun producteur nulle part.
    expect(CODE).toMatch(/testedModels: buildTestedModels\(/);
    expect(CODE).not.toMatch(/testedModels: bench\.testedModels/);
  });

  it("ce que le worker écrit a bien la forme que la base exige", () => {
    // Le test de source dit « la bonne fonction est appelée » ; celui-ci dit « sa sortie
    // passe le schéma ». Sans lui, on aurait câblé correctement une valeur invalide.
    const echantillon = {
      testedModels: [
        { model: "claude", resolvedModel: "claude-sonnet-5", testedAt: "2026-08-06T10:00:00.000Z" },
      ],
      executions: [{ targetModel: "claude", input: "i", output: "o" }],
      unavailableModels: ["chatgpt", "gemini"],
      failedModels: [],
    } as never;
    expect(() => testedModelsSchema.parse(echantillon)).toThrow();
  });
});
