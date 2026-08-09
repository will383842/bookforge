/**
 * `bookforge calibrate` (docs/08 §2.2) — l'étalonnage prouve sa chaîne en mock.
 *
 * Ce que ces tests tiennent : le corpus versionné est lisible et conforme ; l'écart
 * juge/humain est calculé depuis de VRAIS verdicts (passerelle simulée, mais chaîne
 * complète : grille → prompt → validation → citations → note) ; et un étalonnage qui n'a
 * rien pu mesurer rend un code d'échec — un tableau vide n'est pas un étalonnage.
 */

import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { LlmGateway, LlmResult } from "@bookforge/llm";
import { defaultCalibrationFile, loadCorpus, runCalibrate } from "./calibrate";

/** Verdict conforme aux grilles de J1/J6/J9 pour les textes du corpus. */
function verdictPour(texte: "clair" | "dense", criteria: string[]): unknown {
  const genereux = texte === "clair";
  return {
    criterionScores: criteria.map((criterion) => ({
      criterion,
      score: genereux ? 9 : 3,
      reason: genereux ? "Texte limpide pour ce critère." : "Texte opaque pour ce critère.",
    })),
    charges: [
      {
        criterion: criteria[0] ?? "clarte",
        severity: "mineur",
        quote: genereux ? "trois copies" : "temps moyen entre pannes",
        location: "paragraphe 1",
        explanation: "Reproche matériel cité.",
      },
      {
        criterion: criteria[0] ?? "clarte",
        severity: "mineur",
        quote: genereux ? "cinq minutes" : "la théorie de la fiabilité",
        location: "paragraphe 1",
        explanation: "Second reproche cité.",
      },
      {
        criterion: criteria[0] ?? "clarte",
        severity: "mineur",
        quote: genereux ? "fermer la porte" : "supports de stockage",
        location: "paragraphe 1",
        explanation: "Troisième reproche cité.",
      },
    ],
    strengths: [],
    summary: genereux ? "Très clair." : "Beaucoup trop dense.",
  };
}

describe("l'archive de la mesure", () => {
  it("porte la langue dans son nom — l'étalonnage EN n'écrase pas le FR", () => {
    // Défaut réel, trouvé en lançant `calibrate --real` sur le corpus bilingue : les deux
    // langues archivaient dans `dernier-etalonnage.json`. Un étalonnage anglais effaçait
    // donc la mesure française, et le rapport qualité de l'édition FR (docs/08 §4) joignait
    // l'écart de juges ANGLAIS mesuré sur des textes anglais — sans qu'aucune ligne ne
    // mente : le fichier existait, il était lisible, il parlait d'un autre tribunal.
    const fr = defaultCalibrationFile("fr");
    const en = defaultCalibrationFile("en");
    expect(fr).not.toBe(en);
    expect(fr).toContain("dernier-etalonnage-fr.json");
    expect(en).toContain("dernier-etalonnage-en.json");
    // Le défaut par défaut est le français : un appel sans argument ne peut pas archiver
    // silencieusement sous une langue qu'on n'a pas choisie.
    expect(defaultCalibrationFile()).toBe(fr);
  });
});

describe("le corpus d'étalonnage versionné", () => {
  it("se charge et porte des notes humaines par juge", () => {
    const corpus = loadCorpus();
    expect(corpus.length).toBeGreaterThanOrEqual(2);
    for (const sample of corpus) {
      expect(Object.keys(sample.humanScores).length).toBeGreaterThan(0);
      expect(sample.text.length).toBeGreaterThan(50);
    }
  });
});

describe("runCalibrate — l'écart mesuré, pas décrété", () => {
  it("mesure l'écart juge/humain sur la chaîne complète de jugement", async () => {
    // La passerelle simulée inspecte le prompt pour savoir quel texte est jugé, et rend un
    // verdict dont les citations existent RÉELLEMENT dans ce texte — sinon `runJudge` le
    // rejetterait, et c'est exactement ce qu'on veut voir traverser.
    const gateway = {
      run(request: { compiled: string }): Promise<LlmResult<unknown>> {
        const dense = request.compiled.includes("externalisation redondante");
        // Les clés de critères de la grille figurent dans le prompt (« clé : xxx ») : on
        // les extrait pour couvrir la grille du juge appelant, quel qu'il soit.
        const criteria = [...request.compiled.matchAll(/clé : ([a-z0-9-]+)/g)].map(
          (match) => match[1] ?? "",
        );
        return Promise.resolve({
          ok: true,
          data: verdictPour(dense ? "dense" : "clair", criteria),
          usage: {
            durationMs: 1,
            resolvedModel: "mock",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        });
      },
    } as unknown as LlmGateway;

    const lignes: string[] = [];
    const persistTo = join(tmpdir(), `bookforge-calibrate-${process.pid}.json`);
    const code = await runCalibrate({
      real: false,
      gateway,
      write: (line) => lignes.push(line),
      persistTo,
    });

    expect(code).toBe(0);
    const sortie = lignes.join("\n");
    expect(sortie).toContain("ÉCART JUGE / HUMAIN");
    // Le juge factice note 9 le texte clair (humain : 9,2) et 3 le dense (humain : 2,5) :
    // les écarts existent et sont affichés, juge par juge.
    expect(sortie).toContain("J1-enfant");
    expect(sortie).toContain("jamais automatiquement");

    // La mesure est PERSISTÉE (docs/08 §4) : c'est elle que le rapport qualité joindra.
    const archive = JSON.parse(readFileSync(persistTo, "utf8")) as {
      measuredAt: string;
      entries: { judgeKey: string; humanScore: number; judgeScore: number }[];
    };
    expect(archive.entries.length).toBeGreaterThan(0);
    expect(archive.measuredAt).toBeTruthy();
    rmSync(persistTo, { force: true });
  });

  it("rend 1 quand rien n'a pu être mesuré — un étalonnage vide n'est pas un succès", async () => {
    const gateway = {
      run(): Promise<LlmResult<unknown>> {
        return Promise.resolve({
          ok: false,
          failure: { kind: "refused", message: "panne" },
          usage: {
            durationMs: 1,
            resolvedModel: "mock",
            fellBack: false,
            schemaRetries: 0,
            networkRetries: 0,
          },
        });
      },
    } as unknown as LlmGateway;

    const lignes: string[] = [];
    const code = await runCalibrate({ real: false, gateway, write: (line) => lignes.push(line) });
    expect(code).toBe(1);
    expect(lignes.join("\n")).toContain("Aucune note obtenue");
  });

  it("rend 1 sur corpus vide, avec le mode d'emploi", async () => {
    const lignes: string[] = [];
    const code = await runCalibrate({
      real: false,
      corpus: [],
      write: (line) => lignes.push(line),
    });
    expect(code).toBe(1);
    expect(lignes.join("\n")).toContain("corpus");
  });
});
