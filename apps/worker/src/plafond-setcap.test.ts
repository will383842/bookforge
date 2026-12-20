/**
 * `set-cap` (3.3-b b1, D-203 §4 points 6 à 10) — argent : écrit AVANT le code.
 * Faux client : on vérifie ce qui est écrit, sous quel verrou, et ce qui ne l'est jamais.
 */
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@bookforge/db";
import { setCap } from "./plafond";

interface Etat {
  locales: string[];
  run: { id: string; maxCostUsd: string | null; costTokens: unknown } | null;
}

function faux(etat: Etat) {
  const appels: string[] = [];
  const ecrits: { id: string; data: Record<string, unknown> }[] = [];
  const tx = {
    $queryRaw: (c: TemplateStringsArray) => {
      appels.push(c.join("?").includes("FOR UPDATE") ? "verrou" : "lecture");
      return Promise.resolve([]);
    },
    book: { findUnique: () => Promise.resolve({ locales: etat.locales }) },
    pipelineRun: {
      findFirst: () =>
        Promise.resolve(
          etat.run === null
            ? null
            : {
                id: etat.run.id,
                maxCostUsd:
                  etat.run.maxCostUsd === null ? null : { toString: () => etat.run!.maxCostUsd },
                costTokens: etat.run.costTokens,
              },
        ),
      update: (a: { where: { id: string }; data: Record<string, unknown> }) => {
        appels.push("ecriture");
        ecrits.push({ id: a.where.id, data: a.data });
        return Promise.resolve({});
      },
    },
  };
  const prisma = {
    $transaction: (fn: (t: unknown) => unknown) => fn(tx),
  } as unknown as PrismaClient;
  return { prisma, appels, ecrits };
}
const deps = (prisma: PrismaClient) => ({ prisma, log: {} as never });
const P = (p: Record<string, unknown>) => ({ command: "set-cap", bookId: "b1", ...p }) as never;

describe("set-cap : total", () => {
  it("français = total − somme des langues (en à 15 $, es par défaut 20 $)", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr", "en", "es"],
      run: {
        id: "r1",
        maxCostUsd: "60.00",
        costTokens: { modeles: "nouveaux", plafondsLangues: { en: 1500 } },
      },
    });
    const r = await setCap(deps(prisma), P({ totalUsd: "100.00" }));
    expect(r.status).toBe("done");
    expect(ecrits).toHaveLength(1);
    // 100 − 15 − 20 = 65
    expect(ecrits[0]?.data["maxCostUsd"]).toBe("65.00");
  });
  it("français ≤ 0 : refusé, rien n'est écrit", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr", "en"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    const r = await setCap(deps(prisma), P({ totalUsd: "20.00" }));
    expect(r.status).toBe("failed");
    expect(r.message).toMatch(/plus petit que celui des autres langues/);
    expect(ecrits).toHaveLength(0);
  });
  it("au-dessus de 1 000 $ : refusé", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    const r = await setCap(deps(prisma), P({ totalUsd: "1000.01" }));
    expect(r.status).toBe("failed");
    expect(r.message).toMatch(/maximum permis/);
    expect(ecrits).toHaveLength(0);
  });
  it("ancien livre sans plafond (maxCostUsd nul) : le plafond est posé", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr"],
      run: { id: "r1", maxCostUsd: null, costTokens: null },
    });
    const r = await setCap(deps(prisma), P({ totalUsd: "40.00" }));
    expect(r.status).toBe("done");
    expect(ecrits[0]?.data["maxCostUsd"]).toBe("40.00");
  });
  it("baisser sous la dépense déjà faite est permis (la garde mettra en pause)", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    const r = await setCap(deps(prisma), P({ totalUsd: "1.00" }));
    expect(r.status).toBe("done");
    expect(ecrits[0]?.data["maxCostUsd"]).toBe("1.00");
  });
});

describe("set-cap : langue", () => {
  it("remplace le plafond de CETTE langue seulement, sans toucher maxCostUsd ni le reste", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr", "en", "es"],
      run: {
        id: "r1",
        maxCostUsd: "60.00",
        costTokens: { modeles: "nouveaux", plafondsLangues: { es: 3000 } },
      },
    });
    const r = await setCap(deps(prisma), P({ langue: "en", capUsd: "15.00" }));
    expect(r.status).toBe("done");
    expect(ecrits[0]?.data).toEqual({
      costTokens: { modeles: "nouveaux", plafondsLangues: { es: 3000, en: 1500 } },
    });
  });
  it("langue absente du livre : refusée", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr", "en"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    const r = await setCap(deps(prisma), P({ langue: "de", capUsd: "10.00" }));
    expect(r.status).toBe("failed");
    expect(ecrits).toHaveLength(0);
  });
  it("au-dessus de 200 $ pour une langue : refusé", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr", "en"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    const r = await setCap(deps(prisma), P({ langue: "en", capUsd: "200.01" }));
    expect(r.status).toBe("failed");
    expect(r.message).toMatch(/maximum permis/);
    expect(ecrits).toHaveLength(0);
  });
});

describe("set-cap : garde-fous", () => {
  it("aucun run : « Aucune écriture n'a encore été lancée. »", async () => {
    const { prisma, ecrits } = faux({ locales: ["fr"], run: null });
    const r = await setCap(deps(prisma), P({ totalUsd: "40.00" }));
    expect(r).toMatchObject({
      status: "failed",
      message: "Aucune écriture n'a encore été lancée.",
    });
    expect(ecrits).toHaveLength(0);
  });
  it("le verrou du livre est pris AVANT toute lecture du run et toute écriture", async () => {
    const { prisma, appels } = faux({
      locales: ["fr"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    await setCap(deps(prisma), P({ totalUsd: "40.00" }));
    expect(appels[0]).toBe("verrou");
    expect(appels.indexOf("verrou")).toBeLessThan(appels.indexOf("ecriture"));
  });
  it("ne relance rien et n'écrit jamais le statut du run", async () => {
    const { prisma, ecrits } = faux({
      locales: ["fr"],
      run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
    });
    let relance = 0;
    await setCap(
      {
        ...deps(prisma),
        relancer: () => {
          relance += 1;
          return Promise.resolve();
        },
      },
      P({ totalUsd: "40.00" }),
    );
    expect(relance).toBe(0);
    expect(Object.keys(ecrits[0]?.data ?? {})).toEqual(["maxCostUsd"]);
  });
  it("montants illisibles, nuls ou combinaisons incohérentes : refusés", async () => {
    for (const p of [
      { totalUsd: "abc" },
      { totalUsd: "0" },
      { langue: "en" },
      { capUsd: "5.00" },
      {},
      { totalUsd: "10.00", langue: "en", capUsd: "5.00" },
    ]) {
      const { prisma, ecrits } = faux({
        locales: ["fr", "en"],
        run: { id: "r1", maxCostUsd: "60.00", costTokens: {} },
      });
      const r = await setCap(deps(prisma), P(p));
      expect(r.status).toBe("failed");
      expect(ecrits).toHaveLength(0);
    }
  });
});
