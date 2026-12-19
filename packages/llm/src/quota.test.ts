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

/* ----------------------------------------- le message que Claude Code envoie VRAIMENT */

/**
 * TUÉ EN PRODUCTION LE 2026-08-12, sur le run « L'IA pour vendre et prospecter ».
 *
 * 126 étapes terminées, 5 restantes. À `T3:en:correction:2`, la passerelle reçoit :
 *
 *     You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)
 *
 * Aucune des huit signatures ne matche — ni « usage limit » (le message dit « weekly
 * limit »), ni « limit reached » (il dit « limit · resets »), ni `\b429\b`. La passerelle
 * a donc classé la limite hebdomadaire d'abonnement en `refused`, le run est parti en
 * `failed` avec `pausedReason: null`, et les 126 étapes payées sont mortes avec lui.
 *
 * Tout le mécanisme de survie existait — `paused_quota`, la reprise planifiée, le réveil.
 * Il n'a jamais été appelé, parce qu'une liste de sous-chaînes ne connaissait pas la
 * phrase que le service envoie réellement.
 */
describe("la limite HEBDOMADAIRE de Claude Code (production, 2026-08-12)", () => {
  const REEL =
    "Claude Code returned an error result: You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)";

  it("reconnaît le message EXACT qui a tué le run des 126 étapes", () => {
    expect(isQuotaExhausted(new Error(REEL))).toBe(true);
  });

  it("reconnaît les variantes de fenêtre que le même service emploie", () => {
    // La phrase est la même à la fenêtre près : Claude Code annonce aussi bien une limite
    // de 5 heures qu'une limite hebdomadaire, et l'opus/sonnet a sa propre formulation.
    for (const message of [
      "You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)",
      "You've hit your 5-hour limit · resets 3pm",
      "You have hit your usage limit",
      "Weekly limit reached for Opus",
      "You've hit your limit · resets Sep 1, 10am (America/New_York)",
    ]) {
      expect(isQuotaExhausted(new Error(message)), message).toBe(true);
    }
  });

  it("ne prend TOUJOURS PAS une limite qui n'en est pas une pour un quota", () => {
    // La contrepartie du point précédent : élargir la détection ne doit pas transformer
    // le mot « limit » en signature. Un dépassement de taille de prompt ou une borne de
    // boucle mettrait sinon le run en pause un quart d'heure pour une erreur définitive.
    for (const message of [
      "TROP_LONG : Prompt compilé de 61278 caractères, maximum 56000",
      "invalid_request_error: max_tokens limit is 8192",
      "rate limiter disabled",
      "Character limit exceeded in title field",
      "boucle native : plafond de 4 tours atteint",
    ]) {
      expect(isQuotaExhausted(new Error(message)), message).toBe(false);
    }
  });
});

describe("l'heure de reprise ANNONCÉE dans le format réel de Claude Code", () => {
  // Le run est mort le 12 août à 16h19 (Paris). Le service annonçait sa reprise le 15 à 21h.
  const MORT = new Date("2026-08-12T14:19:19.000Z");

  it("lit « resets Aug 15, 9pm (Europe/Paris) » — sans « at », mois en toutes lettres, fuseau nommé", () => {
    // 21h à Paris en août = CEST = UTC+2, donc 19h00 UTC. Sans cette lecture, le run
    // retente à l'aveugle toutes les heures pendant TROIS JOURS avant que la fenêtre
    // ne rouvre — soit une soixantaine d'appels refusés, pour rien.
    const hint = parseResetHint(
      "You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)",
      MORT,
    );
    expect(hint?.toISOString()).toBe("2026-08-15T19:00:00.000Z");
  });

  it("comprend minuit et midi sans les inverser", () => {
    const base = new Date("2026-08-12T14:19:19.000Z");
    expect(parseResetHint("resets Aug 13, 12am (Europe/Paris)", base)?.toISOString()).toBe(
      "2026-08-12T22:00:00.000Z",
    );
    expect(parseResetHint("resets Aug 13, 12pm (Europe/Paris)", base)?.toISOString()).toBe(
      "2026-08-13T10:00:00.000Z",
    );
  });

  it("garde le plafond de sept jours sur ce format aussi", () => {
    // Le plafond de la relecture lot 2 protégeait `resets at 9999`. Il doit protéger
    // autant « resets Dec 31 » : une pause de quatre mois est un run mort, pas une pause.
    expect(parseResetHint("resets Dec 31, 9pm (Europe/Paris)", MORT)).toBeUndefined();
  });

  it("ignore une annonce déjà passée plutôt que de reprendre en boucle", () => {
    expect(parseResetHint("resets Aug 10, 9pm (Europe/Paris)", MORT)).toBeUndefined();
  });

  it("retombe sur la progression aveugle quand le fuseau est inconnu ou le texte abîmé", () => {
    // Un `undefined` ici n'est pas un échec : c'est le repli documenté vers 15/30/60 min.
    expect(parseResetHint("resets Aug 15, 9pm (Mars/Olympus)", MORT)).toBeUndefined();
    expect(parseResetHint("resets Aug 15, 9pm", MORT)).toBeUndefined();
    expect(parseResetHint("resets Foo 15, 9pm (Europe/Paris)", MORT)).toBeUndefined();
  });

  it("n'a rien cassé du format ISO déjà reconnu", () => {
    expect(parseResetHint("resets at 2026-08-04T11:30:00Z", T0)?.toISOString()).toBe(
      "2026-08-04T11:30:00.000Z",
    );
  });
});

describe("un 429 STRUCTURÉ de l'API n'est pas un quota d'abonnement", () => {
  it("429 avec statut = limitation de débit, à réessayer sur la même clé", () => {
    const erreur = Object.assign(new Error("429 rate_limit_error: slow down"), { status: 429 });
    expect(isQuotaExhausted(erreur)).toBe(false);
  });

  it("le texte seul garde son sens pour Claude Max (aucun statut structuré)", () => {
    expect(isQuotaExhausted(new Error("429 Too Many Requests"))).toBe(true);
  });

  it("mode forfait : une fin de quota écrite dans le texte reste reconnue sous un 429 structuré", () => {
    for (const message of [
      "You've hit your weekly limit · resets Aug 15, 9pm (Europe/Paris)",
      "Claude AI usage limit reached|1760000000",
      "Your 5-hour limit has been reached, resets at 3pm",
    ]) {
      const erreur = Object.assign(new Error(message), { status: 429 });
      expect(isQuotaExhausted(erreur), message).toBe(true);
    }
    // …sans rouvrir la porte au 429 ordinaire.
    const ordinaire = Object.assign(new Error("429 Too Many Requests: rate_limit_error"), {
      status: 429,
    });
    expect(isQuotaExhausted(ordinaire)).toBe(false);
  });

  it("toutesEpuisees est toujours un quota", () => {
    const erreur = Object.assign(new Error("clés indisponibles"), { toutesEpuisees: true });
    expect(isQuotaExhausted(erreur)).toBe(true);
  });
});
