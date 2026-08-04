/**
 * TDD — zone quota (CLAUDE.md : « toute fonctionnalité touchant quota Claude = tests
 * obligatoires AVANT implémentation »). Écrit avant `quota.ts`.
 *
 * Ce que ces tests figent (docs/05 §3, docs/06 §5) : la détection d'une limite atteinte,
 * la progression de reprise 15 → 30 → 60 minutes, et l'heure de reprise que l'UI affiche.
 */

import { describe, expect, it } from "vitest";
import {
  QUOTA_BACKOFF_MINUTES,
  isQuotaExhausted,
  quotaRetryAt,
  quotaDelayMs,
  parseResetHint,
} from "./quota";

const T0 = new Date("2026-08-04T10:00:00.000Z");

describe("détection d'une limite de quota atteinte (docs/05 §3)", () => {
  it("reconnaît les formulations réelles d'une limite d'abonnement", () => {
    for (const message of [
      "Claude AI usage limit reached",
      "You've reached your usage limit for Claude",
      "rate_limit_error: too many requests",
      "429 Too Many Requests",
      "Your 5-hour limit has been reached, resets at 3pm",
      "quota exceeded",
    ]) {
      expect(isQuotaExhausted(new Error(message)), message).toBe(true);
    }
  });

  it("ne confond PAS une panne réseau ou une erreur de schéma avec un quota", () => {
    // Confondre les deux serait grave dans les deux sens : une panne réseau prise pour un
    // quota mettrait le run en pause 15 minutes pour rien ; un quota pris pour une panne
    // réseau déclencherait 3 relances immédiates, c'est-à-dire du martèlement (ADR-10).
    for (const message of [
      "ECONNRESET",
      "socket hang up",
      "getaddrinfo ENOTFOUND api.anthropic.com",
      "Unexpected token < in JSON",
      "invalid_request_error: max_tokens is required",
      "500 Internal Server Error",
    ]) {
      expect(isQuotaExhausted(new Error(message)), message).toBe(false);
    }
  });

  it("accepte une valeur qui n'est pas une Error sans lever", () => {
    expect(isQuotaExhausted("usage limit reached")).toBe(true);
    expect(isQuotaExhausted(undefined)).toBe(false);
    expect(isQuotaExhausted({ message: "usage limit reached" })).toBe(true);
  });
});

describe("progression de reprise 15 / 30 / 60 (docs/05 §3)", () => {
  it("suit exactement la progression annoncée par le doc", () => {
    expect(QUOTA_BACKOFF_MINUTES).toEqual([15, 30, 60]);
    expect(quotaDelayMs(0)).toBe(15 * 60_000);
    expect(quotaDelayMs(1)).toBe(30 * 60_000);
    expect(quotaDelayMs(2)).toBe(60 * 60_000);
  });

  it("PLAFONNE à 60 minutes au lieu de croître sans fin", () => {
    // Une progression exponentielle sans plafond finirait par attendre des jours : le run
    // paraîtrait mort. Le doc s'arrête à 60, la reprise reste horaire.
    expect(quotaDelayMs(3)).toBe(60 * 60_000);
    expect(quotaDelayMs(50)).toBe(60 * 60_000);
  });

  it("ne recule jamais, même sur un rang négatif ou absurde", () => {
    expect(quotaDelayMs(-1)).toBe(15 * 60_000);
    expect(quotaDelayMs(Number.NaN)).toBe(15 * 60_000);
  });

  it("rend une heure de reprise absolue, celle que l'UI affiche", () => {
    expect(quotaRetryAt(T0, 0).toISOString()).toBe("2026-08-04T10:15:00.000Z");
    expect(quotaRetryAt(T0, 1).toISOString()).toBe("2026-08-04T10:30:00.000Z");
    expect(quotaRetryAt(T0, 2).toISOString()).toBe("2026-08-04T11:00:00.000Z");
  });
});

describe("heure de réinitialisation annoncée par le service", () => {
  it("préfère l'heure ANNONCÉE à la progression aveugle quand elle est connue", () => {
    // docs/05 §3 : « avec l'heure de reprise estimée SI CONNUE ». Attendre 15 minutes quand
    // le service dit « resets at 11:00 » ferait rater la fenêtre puis réessayer pour rien.
    const hint = parseResetHint("Usage limit reached, resets at 2026-08-04T11:30:00Z", T0);
    expect(hint?.toISOString()).toBe("2026-08-04T11:30:00.000Z");
  });

  it("ignore une heure de réinitialisation déjà passée", () => {
    expect(parseResetHint("resets at 2026-08-04T09:00:00Z", T0)).toBeUndefined();
  });

  it("rend `undefined` quand aucune heure n'est annoncée, sans lever", () => {
    expect(parseResetHint("Claude AI usage limit reached", T0)).toBeUndefined();
    expect(parseResetHint("", T0)).toBeUndefined();
    expect(parseResetHint("resets at pas-une-date", T0)).toBeUndefined();
  });
});

/* ------------------------------------------- non-régressions de la relecture (lot 2) */

describe("faux positifs de quota (relecture lot 2)", () => {
  it("ne prend PAS un `429` noyé dans un identifiant pour une limite atteinte", () => {
    // `"429"` en sous-chaîne libre matchait `req_0114293ab` : une panne réseau de deux
    // secondes mettait le run en pause un quart d'heure, avec une raison fausse à l'écran.
    for (const message of [
      "Internal server error (request id req_0114293ab)",
      "fetch failed: 502 Bad Gateway 4290",
      "Overloaded (529)",
      "trace 1429837",
    ]) {
      expect(isQuotaExhausted(new Error(message)), message).toBe(false);
    }
  });

  it("reconnaît toujours un VRAI 429", () => {
    expect(isQuotaExhausted(new Error("HTTP 429 Too Many Requests"))).toBe(true);
    expect(isQuotaExhausted(new Error("status: 429"))).toBe(true);
  });
});

describe("plafond de l'heure de réinitialisation annoncée (relecture lot 2)", () => {
  it("REFUSE une heure de reprise absurde qui mettrait le run en pause des mois", () => {
    // `new Date("2027")` est une date valide : sans plafond, un message tronqué mettait le
    // run en pause cinq mois, et `resets at 9999` pour huit mille ans.
    expect(parseResetHint("usage limit reached, resets at 2027", T0)).toBeUndefined();
    expect(parseResetHint("resets at 9999", T0)).toBeUndefined();
  });

  it("accepte une fenêtre réelle, jusqu'à la limite hebdomadaire", () => {
    expect(parseResetHint("resets at 2026-08-04T14:00:00Z", T0)?.toISOString()).toBe(
      "2026-08-04T14:00:00.000Z",
    );
    expect(parseResetHint("resets at 2026-08-09T10:00:00Z", T0)?.toISOString()).toBe(
      "2026-08-09T10:00:00.000Z",
    );
  });

  it("`Infinity` donne le délai le plus LONG, pas le plus court", () => {
    expect(quotaDelayMs(Number.POSITIVE_INFINITY)).toBe(60 * 60_000);
  });
});
