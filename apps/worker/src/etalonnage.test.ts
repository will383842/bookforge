/**
 * `lireEtalonnage` face au fichier que `bookforge calibrate` ÉCRIT VRAIMENT.
 *
 * Les racines temporaires des tests n'ont jamais d'étalonnage : ce lecteur n'avait donc
 * jamais lu un vrai fichier avant le 2026-08-09. Le vrai fichier porte des entrées RICHES
 * (`sampleId`, `gap`) ; le lecteur les filtrait sans les TAILLER, et le schéma strict du
 * rapport qualité refusait les champs surnuméraires — DOUBLE-JURY échouait sur toute
 * machine où `calibrate` avait tourné, et sur aucune machine de test.
 */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DATA_ROOT_ENV, calibrationFileSegments, resetRuntimeCache } from "@bookforge/shared";
import { createLogger } from "@bookforge/shared";
import { lireEtalonnage } from "./tribunal";
import type { ExecutorDeps } from "./execute";

let racine: string;
let precedent: string | undefined;

beforeEach(() => {
  racine = mkdtempSync(join(tmpdir(), "bookforge-etalonnage-"));
  precedent = process.env[DATA_ROOT_ENV];
  process.env[DATA_ROOT_ENV] = racine;
  resetRuntimeCache();
});

afterEach(() => {
  if (precedent === undefined) delete process.env[DATA_ROOT_ENV];
  else process.env[DATA_ROOT_ENV] = precedent;
  resetRuntimeCache();
});

const deps = (): ExecutorDeps =>
  ({ log: createLogger({ name: "etalonnage-test", level: "fatal" }) }) as unknown as ExecutorDeps;

function poserFichier(locale: "fr" | "en", contenu: unknown): void {
  const [dossier, fichier] = calibrationFileSegments(locale);
  mkdirSync(join(racine, dossier), { recursive: true });
  writeFileSync(join(racine, dossier, fichier), JSON.stringify(contenu), "utf8");
}

describe("lireEtalonnage — le fichier réel de `calibrate`, pas un fichier idéal", () => {
  it("TAILLE les entrées riches aux trois champs du rapport", () => {
    // Copie de la forme réellement écrite par `bookforge calibrate` le 2026-08-09.
    poserFichier("fr", {
      measuredAt: "2026-08-09T03:45:57.306Z",
      entries: [
        {
          judgeKey: "J1-enfant",
          sampleId: "etalon-academique-dense",
          humanScore: 0,
          judgeScore: 0.9,
          gap: 0.9,
        },
      ],
    });

    const entrees = lireEtalonnage(deps(), "fr");
    // Exactement les trois champs : un de plus, et le schéma strict du rapport qualité
    // fait échouer DOUBLE-JURY — c'est le défaut qui a tué le livre pilote.
    expect(entrees).toEqual([{ judgeKey: "J1-enfant", humanScore: 0, judgeScore: 0.9 }]);
  });

  it("rend un tableau vide quand `calibrate` n'a jamais tourné — une information, pas une erreur", () => {
    expect(lireEtalonnage(deps(), "fr")).toEqual([]);
  });

  it("écarte une entrée incomplète sans jeter le fichier entier", () => {
    poserFichier("fr", {
      entries: [
        { judgeKey: "J2-cadre", humanScore: 7, judgeScore: 6.5, gap: -0.5 },
        { judgeKey: "J3-sans-scores" },
      ],
    });
    expect(lireEtalonnage(deps(), "fr")).toEqual([
      { judgeKey: "J2-cadre", humanScore: 7, judgeScore: 6.5 },
    ]);
  });

  it("survit à un fichier corrompu : avertit et rend vide, ne bloque pas le livre", () => {
    poserFichier("en", "ceci n'est pas l'objet attendu");
    expect(lireEtalonnage(deps(), "en")).toEqual([]);
  });
});
