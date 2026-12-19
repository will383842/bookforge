/**
 * TDD (CLAUDE.md : argent) — ce que la garde de dépense garantit SANS base : options de la
 * transaction, rangement des étapes par langue, relevé illisible. Aucun appel payant.
 */

import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@bookforge/db";
import {
  PLAFOND_LANGUE_DEFAUT_NANO,
  TRANSACTION_MAX_WAIT_MS,
  TRANSACTION_TIMEOUT_MS,
  creerGardeDepense,
  langueDeLEtape,
} from "./garde-depense";
import { depenseDuLivre } from "./editions";

describe("transaction de la réserve : délais explicites", () => {
  it("`timeout` et `maxWait` sont passés à $transaction, bien au-dessus des défauts de Prisma", async () => {
    const options: unknown[] = [];
    const prisma = {
      $transaction: vi.fn((_fn: unknown, opt: unknown) => {
        options.push(opt);
        return Promise.reject(new Error("stop"));
      }),
    } as unknown as PrismaClient;
    const garde = creerGardeDepense(prisma, { bookId: "b1" });
    await garde
      .reserver({
        runId: "r1",
        promptKey: "p",
        compte: "A",
        model: "claude-sonnet-5-5",
        montantMax: 1n,
      })
      .catch(() => undefined);
    expect(options).toHaveLength(1);
    const opt = options[0] as { timeout?: number; maxWait?: number };
    expect(opt.timeout).toBe(TRANSACTION_TIMEOUT_MS);
    expect(opt.maxWait).toBe(TRANSACTION_MAX_WAIT_MS);
    // Prisma : 5 s de transaction et 2 s d'attente par défaut — trop court derrière un verrou.
    expect(TRANSACTION_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);
    expect(TRANSACTION_MAX_WAIT_MS).toBeGreaterThanOrEqual(10_000);
    expect(TRANSACTION_TIMEOUT_MS).toBeGreaterThanOrEqual(TRANSACTION_MAX_WAIT_MS);
  });
});

describe("langueDeLEtape : chaque étape est rangée dans SA langue", () => {
  it("traduction, juge natif, correction, buzz, maquette, tribunal et fabrication d'une langue", () => {
    for (const cle of [
      "T1:en",
      "T2:en:chapitre:3",
      "T2:en:piece:conclusion",
      "T3:en:correction:1",
      "T4:en:tour:2",
      "T5:en",
      "J18:en",
      "TRIBUNAL:en",
      "FABRICATION:en",
    ]) {
      expect(langueDeLEtape(null, cle), cle).toBe("en");
    }
    expect(langueDeLEtape(null, "T2:pt-BR:chapitre:1")).toBe("pt-BR");
    expect(langueDeLEtape(null, "T4:nb:tour:1")).toBe("nb");
  });

  it("tout le reste est français : étapes du livre, juges de passe, visuels, sans clé", () => {
    for (const cle of [
      "E3:1",
      "J5:chapitre:2:boucle:1",
      "J5:piece:preface:boucle:1",
      "J5:rediff:chapitre:1:boucle:1",
      "J5:jury2:boucle:1",
      "J11:fig1:essai:1",
      "I2:visuel:1",
      "T4-juge-natif",
      "FABRICATION:fr",
      "J18:fr",
    ]) {
      expect(langueDeLEtape(null, cle), cle).toBe("fr");
    }
    expect(langueDeLEtape(null, null)).toBe("fr");
  });

  it("la colonne `language`, quand elle est valide, l'emporte sur la clé", () => {
    expect(langueDeLEtape("de", "E3:1")).toBe("de");
    expect(langueDeLEtape("not valid!", "T1:en")).toBe("en");
  });

  it("plafond par défaut d'une langue autre que le français : 20 $", () => {
    expect(PLAFOND_LANGUE_DEFAUT_NANO).toBe(20n * 1_000_000_000n);
  });
});

describe("relevé de dépense : un montant illisible est une erreur claire", () => {
  const faux = (lignes: unknown[]): PrismaClient =>
    ({
      pipelineRun: { findMany: () => Promise.resolve([{ id: "r1" }]) },
      llmCall: { findMany: () => Promise.resolve(lignes) },
    }) as unknown as PrismaClient;

  it("un montant que personne ne sait lire fait ÉCHOUER le relevé, jamais ignoré", async () => {
    const ligne = {
      stepKey: "E3:1",
      language: null,
      compte: "A",
      costUsd: "abc",
      reservedUsd: "1",
    };
    await expect(depenseDuLivre(faux([ligne]), "b1")).rejects.toThrow(/illisible/i);
  });

  it("montant mesuré absent (null) : la réserve compte, jamais zéro", async () => {
    const ligne = {
      stepKey: "E3:1",
      language: null,
      compte: "A",
      costUsd: null,
      reservedUsd: "2.5",
    };
    const d = await depenseDuLivre(faux([ligne]), "b1");
    expect(d.total).toBe(2_500_000_000n);
  });

  it("une langue T5 ou J18 est rangée dans sa langue dans le relevé", async () => {
    const l = (stepKey: string) => ({
      stepKey,
      language: null,
      compte: "A",
      costUsd: "1",
      reservedUsd: "1",
    });
    const d = await depenseDuLivre(
      faux([l("T5:en"), l("J18:en"), l("TRIBUNAL:en"), l("E3:1")]),
      "b1",
    );
    expect(d.parLangue["en"]).toBe(3_000_000_000n);
    expect(d.parLangue["fr"]).toBe(1_000_000_000n);
  });
});
