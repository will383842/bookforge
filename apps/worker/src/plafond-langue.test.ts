/**
 * PLAFOND PAR LANGUE (3.3-b b1, D-203 §4) — argent : écrit AVANT le code.
 * Stockage sans migration : `PipelineRun.costTokens.plafondsLangues = { [langue]: centimes }`.
 */
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@bookforge/db";
import { ErreurGarde } from "@bookforge/llm";
import { creerGardeDepense, PLAFOND_LANGUE_DEFAUT_NANO } from "./garde-depense";
import { costTokensAvecPlafondsLangues, plafondLangueNano, plafondsLanguesDuRun } from "./plafond";

const USD = 1_000_000_000n;

/** Un faux client : le livre a déjà dépensé `lignes` ; le run porte `maxCostUsd` et `costTokens`. */
function fauxPrisma(opts: {
  maxCostUsd: string | null;
  costTokens: unknown;
  lignes: { stepKey: string; montant: string }[];
}): { prisma: PrismaClient; creees: unknown[] } {
  const creees: unknown[] = [];
  const tx = {
    $queryRaw: (chaines: TemplateStringsArray) => {
      const sql = chaines.join("?");
      if (sql.includes("FOR UPDATE")) return Promise.resolve([]);
      return Promise.resolve(opts.lignes.map((l) => ({ ...l, language: null })));
    },
    pipelineRun: {
      findFirst: () =>
        Promise.resolve({
          maxCostUsd: opts.maxCostUsd === null ? null : { toString: () => opts.maxCostUsd },
          costTokens: opts.costTokens,
        }),
    },
    llmCall: {
      create: (a: unknown) => {
        creees.push(a);
        return Promise.resolve({ id: "ligne" });
      },
    },
  };
  const prisma = {
    $transaction: (fn: (t: unknown) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  return { prisma, creees };
}

const demande = (stepKey: string, montantMax: bigint) => ({
  runId: "r1",
  stepKey,
  promptKey: "p",
  compte: "A",
  model: "claude-sonnet-5-5",
  montantMax,
});

describe("plafondLangueNano : centimes stockés -> nano-dollars", () => {
  it("15 $ = 1500 centimes", () => {
    expect(plafondLangueNano({ plafondsLangues: { en: 1500 } }, "en")).toBe(15n * USD);
  });
  it("absent, illisible ou négatif : le défaut de 20 $", () => {
    for (const ct of [
      null,
      {},
      { plafondsLangues: {} },
      { plafondsLangues: { en: -1 } },
      { plafondsLangues: { en: "15" } },
      { plafondsLangues: { en: 1.5 } },
      { plafondsLangues: [] },
    ]) {
      expect(plafondLangueNano(ct, "en")).toBe(PLAFOND_LANGUE_DEFAUT_NANO);
    }
  });
});

describe("plafondsLanguesDuRun / costTokensAvecPlafondsLangues", () => {
  it("lit seulement les langues valides, sans `fr`", () => {
    expect(
      plafondsLanguesDuRun({ plafondsLangues: { en: 1500, fr: 99, de: -3, es: 2000 } }),
    ).toEqual({
      en: 1500,
      es: 2000,
    });
  });
  it("pose les plafonds sans rien perdre du reste", () => {
    expect(costTokensAvecPlafondsLangues({ modeles: "nouveaux" }, { en: 1500 })).toEqual({
      modeles: "nouveaux",
      plafondsLangues: { en: 1500 },
    });
  });
});

describe("la garde : le plafond de CETTE langue", () => {
  it("l'anglais à 15 $ s'arrête à 15 $ (et non 20 $)", async () => {
    const { prisma } = fauxPrisma({
      maxCostUsd: "60.00",
      costTokens: { plafondsLangues: { en: 1500 } },
      lignes: [{ stepKey: "T2:en:chapitre:1", montant: "14.000000000" }],
    });
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await expect(garde.reserver(demande("T2:en:chapitre:2", 2n * USD))).rejects.toBeInstanceOf(
      ErreurGarde,
    );
    expect(garde.dernierRefus).toBe("plafond");
  });
  it("l'anglais à 15 $ passe tant que la réserve tient dans 15 $", async () => {
    const { prisma, creees } = fauxPrisma({
      maxCostUsd: "60.00",
      costTokens: { plafondsLangues: { en: 1500 } },
      lignes: [{ stepKey: "T2:en:chapitre:1", montant: "14.000000000" }],
    });
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await expect(garde.reserver(demande("T2:en:chapitre:2", 1n * USD))).resolves.toBe("ligne");
    expect(creees).toHaveLength(1);
  });
  it("une langue sans plafond propre garde les 20 $ par défaut", async () => {
    const { prisma } = fauxPrisma({
      maxCostUsd: "60.00",
      costTokens: { plafondsLangues: { en: 1500 } },
      lignes: [{ stepKey: "T2:es:chapitre:1", montant: "19.000000000" }],
    });
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await expect(garde.reserver(demande("T2:es:chapitre:2", 2n * USD))).rejects.toBeInstanceOf(
      ErreurGarde,
    );
  });
  it("le français ignore la dépense de l'anglais et reste limité par maxCostUsd", async () => {
    const { prisma } = fauxPrisma({
      maxCostUsd: "60.00",
      costTokens: { plafondsLangues: { en: 1500 } },
      lignes: [
        { stepKey: "T2:en:chapitre:1", montant: "14.000000000" },
        { stepKey: "E3:chapitre:1", montant: "58.000000000" },
      ],
    });
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await expect(garde.reserver(demande("E3:chapitre:2", 3n * USD))).rejects.toBeInstanceOf(
      ErreurGarde,
    );
    await expect(garde.reserver(demande("E3:chapitre:2", 2n * USD))).resolves.toBe("ligne");
  });
  it("un `plafondsLangues` ne change jamais le plafond français", async () => {
    const { prisma } = fauxPrisma({
      maxCostUsd: "5.00",
      costTokens: { plafondsLangues: { fr: 99999 } },
      lignes: [{ stepKey: "E3:chapitre:1", montant: "4.500000000" }],
    });
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await expect(garde.reserver(demande("E3:chapitre:2", 1n * USD))).rejects.toBeInstanceOf(
      ErreurGarde,
    );
  });
});
