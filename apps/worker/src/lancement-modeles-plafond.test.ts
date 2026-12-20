/**
 * LANCEMENT D'UN RUN (2.4-b) — marqueur de modèles et plafond, fonctions pures.
 *
 * Argent : écrit AVANT le code. « Un run sans plafond est impossible » ; « un livre neuf prend
 * les nouveaux modèles, un livre commencé garde les siens » ; une valeur choisie n'est jamais
 * écrasée.
 */

import { describe, expect, it } from "vitest";
import {
  PLAFOND_DEFAUT_USD,
  costTokensAvecModeles,
  generationDeModeles,
  modelesDuRunDepuisBase,
  plafondDuRun,
} from "./run";

describe("generationDeModeles — décidée au PREMIER run du livre", () => {
  it("aucun run encore = livre neuf = nouveaux", () => {
    expect(generationDeModeles(null)).toBe("nouveaux");
  });
  it("premier run marqué « nouveaux » = nouveaux", () => {
    expect(generationDeModeles({ costTokens: { modeles: "nouveaux" } })).toBe("nouveaux");
  });
  it("premier run sans marqueur (livre d'avant) = anciens", () => {
    expect(generationDeModeles({ costTokens: null })).toBe("anciens");
    expect(generationDeModeles({ costTokens: {} })).toBe("anciens");
    expect(generationDeModeles({ costTokens: { totals: { quotaPauses: 2 } } })).toBe("anciens");
  });
  it("marqueur absurde = anciens (jamais un changement de modèle par accident)", () => {
    for (const bizarre of ["Nouveaux", 1, null, [], {}, "opus"]) {
      expect(generationDeModeles({ costTokens: { modeles: bizarre } })).toBe("anciens");
    }
    expect(generationDeModeles({ costTokens: "texte" })).toBe("anciens");
  });
});

describe("costTokensAvecModeles — pose le marqueur sans rien perdre", () => {
  it("conserve les compteurs existants", () => {
    const base = { byStep: { S1: { calls: 1 } }, totals: { quotaPauses: 3 } };
    expect(costTokensAvecModeles(base, "nouveaux")).toEqual({ ...base, modeles: "nouveaux" });
  });
  it("part de zéro sur un contenu absent ou absurde", () => {
    expect(costTokensAvecModeles(null, "anciens")).toEqual({ modeles: "anciens" });
    expect(costTokensAvecModeles([1], "nouveaux")).toEqual({ modeles: "nouveaux" });
  });
});

describe("plafondDuRun — toujours posé, jamais écrasé", () => {
  it("par défaut 60,00 $", () => {
    expect(PLAFOND_DEFAUT_USD).toBe("60.00");
    expect(plafondDuRun(undefined, null)).toBe("60.00");
    expect(plafondDuRun(undefined, undefined)).toBe("60.00");
  });
  it("une valeur choisie l'emporte sur tout", () => {
    expect(plafondDuRun("25", "80.00")).toBe("25.00");
    expect(plafondDuRun(12.5, null)).toBe("12.50");
    expect(plafondDuRun("100.00", null)).toBe("100.00");
  });
  it("sans valeur choisie, le plafond du dernier run du livre est repris", () => {
    expect(plafondDuRun(undefined, "80.00")).toBe("80.00");
    expect(plafondDuRun(undefined, { toString: () => "35.5" })).toBe("35.50");
  });
  it("une valeur choisie illisible, nulle ou négative est REFUSÉE (pas de repli silencieux)", () => {
    for (const mauvais of ["", "abc", "0", "0.00", "-5", "1.234", "NaN", 0, -1, Number.NaN, 1e12]) {
      expect(() => plafondDuRun(mauvais, null)).toThrow(/plafond/i);
    }
  });
  it("un plafond ancien illisible en base = défaut, pas d'erreur", () => {
    expect(plafondDuRun(undefined, "n'importe quoi")).toBe("60.00");
  });
});

describe("modelesDuRunDepuisBase — lu dans le run, mémorisé", () => {
  function fauxPrisma(parRun: Record<string, unknown>) {
    let lectures = 0;
    const prisma = {
      pipelineRun: {
        findUnique: async ({ where }: { where: { id: string } }) => {
          lectures += 1;
          return where.id in parRun ? { costTokens: parRun[where.id] } : null;
        },
      },
    } as never;
    return { prisma, lectures: () => lectures };
  }
  it("rend la génération marquée sur le run, anciens sinon", async () => {
    const { prisma } = fauxPrisma({ a: { modeles: "nouveaux" }, b: null, c: {} });
    const choix = modelesDuRunDepuisBase(prisma);
    expect(await choix("a")).toBe("nouveaux");
    expect(await choix("b")).toBe("anciens");
    expect(await choix("c")).toBe("anciens");
    expect(await choix("inconnu")).toBe("anciens");
    expect(await choix(undefined)).toBe("anciens");
  });
  it("une étape reprise relit le même marqueur (et la lecture est mémorisée)", async () => {
    const { prisma, lectures } = fauxPrisma({ a: { modeles: "nouveaux" } });
    const choix = modelesDuRunDepuisBase(prisma);
    expect(await choix("a")).toBe("nouveaux");
    expect(await choix("a")).toBe("nouveaux");
    expect(lectures()).toBe(1);
  });
  it("une panne de lecture n'est PAS mémorisée et remonte (la passerelle retombe sur anciens)", async () => {
    let appels = 0;
    const prisma = {
      pipelineRun: {
        findUnique: async () => {
          appels += 1;
          if (appels === 1) throw new Error("base en panne");
          return { costTokens: { modeles: "nouveaux" } };
        },
      },
    } as never;
    const choix = modelesDuRunDepuisBase(prisma);
    await expect(choix("a")).rejects.toThrow();
    expect(await choix("a")).toBe("nouveaux");
  });
});
