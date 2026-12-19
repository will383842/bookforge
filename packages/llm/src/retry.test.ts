/**
 * TDD — retries et délai d'appel (CLAUDE.md : zone quota). Écrit avant `retry.ts`.
 * Contrat : docs/05 §4 — 3 tentatives exponentielles sur erreurs transitoires, puis
 * `failed` propre ; timeout par appel avec abandon propre ; jamais de crash du worker.
 */

import { APIConnectionError, APIConnectionTimeoutError } from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { assainir } from "./cles-anthropic";
import {
  MAX_NETWORK_ATTEMPTS,
  MAX_RETRY_AFTER_MS,
  isTransient,
  retryAfterMs,
  withRetry,
  withTimeout,
} from "./retry";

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

describe("annulation réelle du délai (signal)", () => {
  it("transmet un AbortSignal et l'annule au dépassement du délai", async () => {
    let signal: AbortSignal | undefined;
    const course = withTimeout(
      (s) => {
        signal = s;
        return new Promise<string>(() => {
          /* ne se résout jamais */
        });
      },
      20,
      "E3",
    );
    await expect(course).rejects.toThrow(/abandonné après/);
    expect(signal?.aborted).toBe(true);
  });

  it("n'annule pas un appel qui réussit", async () => {
    let signal: AbortSignal | undefined;
    await withTimeout(
      (s) => {
        signal = s;
        return Promise.resolve(1);
      },
      1_000,
      "ok",
    );
    expect(signal?.aborted).toBe(false);
  });
});

describe("erreurs structurées et retry-after", () => {
  it("reconnaît 429, 5xx et 529 par le STATUT, pas seulement par le texte", () => {
    for (const status of [429, 500, 502, 503, 504, 529]) {
      expect(isTransient(Object.assign(new Error("x"), { status })), String(status)).toBe(true);
    }
    for (const status of [400, 401, 402, 403, 404, 413]) {
      expect(isTransient(Object.assign(new Error("x"), { status })), String(status)).toBe(false);
    }
  });

  it("une erreur marquée enFlux n'est jamais transitoire (pas de renvoi automatique)", () => {
    expect(isTransient(Object.assign(new Error("ECONNRESET"), { enFlux: true }))).toBe(false);
  });

  it("lit retry-after en secondes, objet simple ou Headers, avec un plafond", () => {
    expect(retryAfterMs(Object.assign(new Error("x"), { headers: { "retry-after": "7" } }))).toBe(
      7_000,
    );
    const h = new Headers({ "retry-after": "3" });
    expect(retryAfterMs(Object.assign(new Error("x"), { headers: h }))).toBe(3_000);
    expect(
      retryAfterMs(Object.assign(new Error("x"), { headers: { "retry-after": "99999" } })),
    ).toBe(MAX_RETRY_AFTER_MS);
    expect(retryAfterMs(new Error("x"))).toBeUndefined();
    expect(
      retryAfterMs(Object.assign(new Error("x"), { headers: { "retry-after": "abc" } })),
    ).toBeUndefined();
  });

  it("withRetry attend au moins retry-after quand l'erreur le donne", async () => {
    const { sleep, delays } = fakeSleep();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error("x"), { status: 429, headers: { "retry-after": "5" } }),
      )
      .mockResolvedValue("ok");
    await withRetry(fn, { sleep });
    expect(delays).toEqual([5_000]);
  });
});

describe("coupure réseau du VRAI SDK (0.116.0) — réessayée, même après assainissement", () => {
  // Les classes du SDK ne posent pas `name` : il vaut « Error ». Aucun `name` posé à la main.
  const connexion = (): Error => new APIConnectionError({ cause: new TypeError("fetch failed") });
  const delai = (): Error => new APIConnectionTimeoutError();

  it("APIConnectionError et APIConnectionTimeoutError sont transitoires", () => {
    expect(connexion().name).toBe("Error");
    expect(isTransient(connexion())).toBe(true);
    expect(isTransient(delai())).toBe(true);
  });

  it("restent transitoires une fois assainies (nouvel Error simple)", () => {
    expect(isTransient(assainir(connexion(), ["sk-ant-x"]))).toBe(true);
    expect(isTransient(assainir(delai(), ["sk-ant-x"]))).toBe(true);
  });

  it("la cause « fetch failed » suffit, même sous un message neutre", () => {
    expect(isTransient(new Error("boom", { cause: new TypeError("fetch failed") }))).toBe(true);
  });

  it("un message qui ne fait que CONTENIR « connection error » plus loin n'est pas reconnu", () => {
    expect(isTransient(new Error("la validation a produit « Connection error. »"))).toBe(false);
  });

  it("withRetry relance une coupure réseau du SDK", async () => {
    const { sleep } = fakeSleep();
    let n = 0;
    const r = await withRetry(
      () => (++n < 2 ? Promise.reject(connexion()) : Promise.resolve("ok")),
      { sleep },
    );
    expect(r).toEqual({ value: "ok", attempts: 2 });
  });
});
