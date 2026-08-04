/**
 * TDD — retries et délai d'appel (CLAUDE.md : zone quota). Écrit avant `retry.ts`.
 * Contrat : docs/05 §4 — 3 tentatives exponentielles sur erreurs transitoires, puis
 * `failed` propre ; timeout par appel avec abandon propre ; jamais de crash du worker.
 */

import { describe, expect, it, vi } from "vitest";
import { MAX_NETWORK_ATTEMPTS, withRetry, withTimeout } from "./retry";

/** Sommeil instantané : les tests ne dorment pas, ils vérifient les délais DEMANDÉS. */
function fakeSleep(): { sleep: (ms: number) => Promise<void>; delays: number[] } {
  const delays: number[] = [];
  return {
    delays,
    sleep: (ms: number) => {
      delays.push(ms);
      return Promise.resolve();
    },
  };
}

describe("retries réseau (docs/05 §4)", () => {
  it("réussit sans délai quand le premier essai passe", async () => {
    const { sleep, delays } = fakeSleep();
    const result = await withRetry(() => Promise.resolve("ok"), { sleep });
    expect(result).toEqual({ value: "ok", attempts: 1 });
    expect(delays).toEqual([]);
  });

  it("réessaie une erreur transitoire et rend le résultat du succès", async () => {
    const { sleep, delays } = fakeSleep();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValue("enfin");

    const result = await withRetry(fn, { sleep });
    expect(result).toEqual({ value: "enfin", attempts: 3 });
    expect(fn).toHaveBeenCalledTimes(3);
    // Exponentiel : chaque attente double la précédente.
    expect(delays).toEqual([1_000, 2_000]);
  });

  it("s'arrête à TROIS tentatives et relaie la dernière erreur", async () => {
    // « un même stepKey qui échoue 3 fois passe en failed » — au-delà, c'est du
    // martèlement, explicitement interdit (docs/05 §4).
    const { sleep } = fakeSleep();
    const fn = vi.fn().mockRejectedValue(new Error("ECONNRESET"));

    await expect(withRetry(fn, { sleep })).rejects.toThrow("ECONNRESET");
    expect(fn).toHaveBeenCalledTimes(MAX_NETWORK_ATTEMPTS);
    expect(MAX_NETWORK_ATTEMPTS).toBe(3);
  });

  it("NE réessaie PAS une erreur jugée non transitoire", async () => {
    // Réessayer une erreur de schéma ou un refus consommerait du quota pour rien.
    const { sleep } = fakeSleep();
    const fn = vi.fn().mockRejectedValue(new Error("invalid_request_error"));

    await expect(
      withRetry(fn, { sleep, isRetryable: (error) => String(error).includes("ECONN") }),
    ).rejects.toThrow("invalid_request_error");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("n'attend jamais après la DERNIÈRE tentative", async () => {
    // Dormir après le dernier essai retarde l'échec sans rien tenter : le run resterait
    // « en cours » pour rien.
    const { sleep, delays } = fakeSleep();
    const fn = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    await expect(withRetry(fn, { sleep })).rejects.toThrow();
    expect(delays).toHaveLength(MAX_NETWORK_ATTEMPTS - 1);
  });
});

describe("délai par appel (docs/05 §4)", () => {
  it("rend la valeur quand l'appel tient dans le délai", async () => {
    await expect(withTimeout(Promise.resolve("vite"), 1_000, "test")).resolves.toBe("vite");
  });

  it("abandonne proprement au-delà du délai, avec un message exploitable", async () => {
    vi.useFakeTimers();
    try {
      const lent = new Promise<string>(() => {
        /* ne se résout jamais */
      });
      const course = withTimeout(lent, 900_000, "E3-redacteur-chapitre");
      vi.advanceTimersByTime(900_001);
      await expect(course).rejects.toThrow(/E3-redacteur-chapitre/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ne laisse pas de minuteur pendu quand l'appel réussit", async () => {
    // Un `setTimeout` non nettoyé retient la boucle d'événements : le worker ne rendrait
    // jamais la main, et `pnpm gate` resterait suspendu à la fin des tests.
    vi.useFakeTimers();
    try {
      await withTimeout(Promise.resolve("ok"), 900_000, "test");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
