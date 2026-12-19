/**
 * TDD (CLAUDE.md : argent et secrets) — écrit AVANT `cles-anthropic.ts`.
 * Aucune vraie clé : les valeurs ci-dessous sont des chaînes inventées.
 */

import { APIError } from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import {
  BasculeCles,
  DUREE_ECART_AUTH_MS,
  DUREE_ECART_CREDIT_MS,
  assainir,
  classerErreur,
  lireClesAnthropic,
  type CleAnthropic,
} from "./cles-anthropic";
import { isQuotaExhausted, parseResetHint } from "./quota";

const CLE_A = "sk-ant-api03-FAUSSE-A-aaaaaaaaaaaa";
const CLE_B = "sk-ant-api03-FAUSSE-B-bbbbbbbbbbbb";
const CLE_C = "sk-ant-api03-FAUSSE-C-cccccccccccc";

function erreurHttp(status: number, message: string, type?: string): Error {
  return Object.assign(new Error(message), {
    status,
    ...(type ? { error: { type: "error", error: { type, message } } } : {}),
  });
}

describe("lireClesAnthropic — ordre A, B, C", () => {
  it("lit ANTHROPIC_API_KEY, _2, _3 dans cet ordre", () => {
    const cles = lireClesAnthropic({
      ANTHROPIC_API_KEY: CLE_A,
      ANTHROPIC_API_KEY_2: CLE_B,
      ANTHROPIC_API_KEY_3: CLE_C,
    });
    expect(cles).toEqual([
      { compte: "A", valeur: CLE_A },
      { compte: "B", valeur: CLE_B },
      { compte: "C", valeur: CLE_C },
    ]);
  });

  it("ignore les valeurs vides ou blanches, et garde la lettre de la variable d'origine", () => {
    const cles = lireClesAnthropic({
      ANTHROPIC_API_KEY: "",
      ANTHROPIC_API_KEY_2: "   ",
      ANTHROPIC_API_KEY_3: ` ${CLE_C}\n`,
    });
    expect(cles).toEqual([{ compte: "C", valeur: CLE_C }]);
  });

  it("ignore les doublons : une même clé n'est jamais essayée deux fois", () => {
    const cles = lireClesAnthropic({
      ANTHROPIC_API_KEY: CLE_A,
      ANTHROPIC_API_KEY_2: CLE_A,
      ANTHROPIC_API_KEY_3: CLE_B,
    });
    expect(cles.map((c) => c.compte)).toEqual(["A", "C"]);
    expect(cles.map((c) => c.valeur)).toEqual([CLE_A, CLE_B]);
  });

  it("le secret « anthropic » sert de clé A SEULEMENT si la variable est absente", () => {
    expect(lireClesAnthropic({}, CLE_A)).toEqual([{ compte: "A", valeur: CLE_A }]);
    const env = { ANTHROPIC_API_KEY: CLE_B };
    expect(lireClesAnthropic(env, CLE_A)).toEqual([{ compte: "A", valeur: CLE_B }]);
  });

  it("aucune clé : liste vide", () => {
    expect(lireClesAnthropic({})).toEqual([]);
  });
});

describe("classerErreur — statut HTTP, puis type et message", () => {
  it.each([
    [402, "Payment required", undefined],
    [400, "Your credit balance is too low to access the Anthropic API.", "invalid_request_error"],
    [400, "insufficient_quota", undefined],
    [
      400,
      "You have reached your specified API usage limits. You will regain access on 2027-01-01.",
      "invalid_request_error",
    ],
  ])("%s %s → crédit écarté", (status, message, type) => {
    expect(classerErreur(erreurHttp(status, message, type)).categorie).toBe("credit");
  });

  it.each([401, 403])("%s → clé refusée", (status) => {
    expect(classerErreur(erreurHttp(status, "nope")).categorie).toBe("cle_refusee");
  });

  it.each([429, 500, 502, 503, 529])("%s → transitoire, même clé", (status) => {
    expect(classerErreur(erreurHttp(status, "busy")).categorie).toBe("transitoire");
  });

  it("réseau et délai dépassé → transitoire", () => {
    expect(classerErreur(new Error("fetch failed")).categorie).toBe("transitoire");
    expect(classerErreur(new Error("ECONNRESET")).categorie).toBe("transitoire");
    expect(classerErreur(new Error("Appel « E3 » abandonné après 900 s.")).categorie).toBe(
      "transitoire",
    );
  });

  it.each([400, 404, 413])("%s ordinaire → définitive", (status) => {
    expect(classerErreur(erreurHttp(status, "prompt is too long")).categorie).toBe("definitive");
  });

  it("lit le statut sur `statut` et sur `cause.status`", () => {
    expect(classerErreur(Object.assign(new Error("x"), { statut: 402 })).categorie).toBe("credit");
    const emballee = new Error("enveloppe", { cause: erreurHttp(401, "bad key") });
    expect(classerErreur(emballee).categorie).toBe("cle_refusee");
  });

  it("une erreur inconnue sans statut est définitive (prudence : pas de martèlement)", () => {
    expect(classerErreur(new TypeError("undefined is not a function")).categorie).toBe(
      "definitive",
    );
  });
});

describe("assainir — aucune clé ne sort", () => {
  it("masque le motif sk-ant-… et la valeur exacte, dans message, pile et cause", () => {
    const cause = new Error(`401 invalid x-api-key ${CLE_B}`);
    const erreur = new Error(`échec avec ${CLE_A} puis sk-ant-api03-INCONNUE-zzz`, { cause });
    const propre = assainir(erreur, [CLE_A, CLE_B]);
    const tout = JSON.stringify({
      m: propre.message,
      s: propre.stack,
      c: (propre.cause as Error | undefined)?.message,
      cs: (propre.cause as Error | undefined)?.stack,
    });
    for (const secret of [CLE_A, CLE_B, "INCONNUE-zzz"]) expect(tout).not.toContain(secret);
    expect(propre.message).toContain("[clé masquée]");
  });

  it("masque une clé qui n'a pas la forme sk-ant (valeur exacte)", () => {
    const etrange = "valeur-de-cle-sans-prefixe-123";
    const propre = assainir(new Error(`boom ${etrange}`), [etrange]);
    expect(propre.message).not.toContain(etrange);
  });

  it("conserve le statut, le nom et le drapeau enFlux", () => {
    const erreur = Object.assign(new Error(`x ${CLE_A}`), { status: 429, enFlux: true });
    const propre = assainir(erreur, [CLE_A]) as Error & { status?: number; enFlux?: boolean };
    expect(propre.status).toBe(429);
    expect(propre.enFlux).toBe(true);
  });

  it("supporte les causes circulaires et les valeurs non-Error", () => {
    const a = new Error(`a ${CLE_A}`);
    const b = new Error(`b ${CLE_B}`, { cause: a });
    (a as { cause?: unknown }).cause = b;
    expect(() => assainir(a, [CLE_A, CLE_B])).not.toThrow();
    expect(assainir(`texte ${CLE_A}`, [CLE_A]).message).not.toContain(CLE_A);
    expect(assainir(undefined, [CLE_A])).toBeInstanceOf(Error);
  });
});

describe("BasculeCles — écarts, horloge, jamais deux essais d'une clé par demande", () => {
  const cles: CleAnthropic[] = [
    { compte: "A", valeur: CLE_A },
    { compte: "B", valeur: CLE_B },
    { compte: "C", valeur: CLE_C },
  ];
  function creer() {
    let t = Date.parse("2027-01-01T00:00:00Z");
    const journal: string[] = [];
    const bascule = new BasculeCles({ cles, now: () => new Date(t), log: (m) => journal.push(m) });
    return {
      bascule,
      journal,
      avancer: (ms: number) => {
        t += ms;
      },
    };
  }

  it("A vide (402) puis B répond", async () => {
    const { bascule } = creer();
    const appels: string[] = [];
    const out = await bascule.executer((cle) => {
      appels.push(cle.compte);
      if (cle.compte === "A") return Promise.reject(erreurHttp(402, "payment"));
      return Promise.resolve("ok-" + cle.compte);
    });
    expect(out).toBe("ok-B");
    expect(appels).toEqual(["A", "B"]);
  });

  it("A et B vides puis C répond", async () => {
    const { bascule } = creer();
    const appels: string[] = [];
    const out = await bascule.executer((cle) => {
      appels.push(cle.compte);
      if (cle.compte !== "C") {
        return Promise.reject(
          erreurHttp(400, "Your credit balance is too low", "invalid_request_error"),
        );
      }
      return Promise.resolve("ok-C");
    });
    expect(out).toBe("ok-C");
    expect(appels).toEqual(["A", "B", "C"]);
  });

  it("A écartée 1 h sur 401 puis revient après 1 h ; 6 h sur crédit", async () => {
    const { bascule, avancer } = creer();
    await bascule.executer((cle) =>
      cle.compte === "A" ? Promise.reject(erreurHttp(401, "bad key")) : Promise.resolve("B"),
    );
    // A est écartée : la demande suivante part directement sur B.
    const vus: string[] = [];
    await bascule.executer((cle) => {
      vus.push(cle.compte);
      return Promise.resolve("x");
    });
    expect(vus).toEqual(["B"]);

    avancer(DUREE_ECART_AUTH_MS - 1);
    expect(bascule.disponibles().map((c) => c.compte)).toEqual(["B", "C"]);
    avancer(1);
    expect(bascule.disponibles().map((c) => c.compte)).toEqual(["A", "B", "C"]);

    // Crédit : 6 heures.
    await bascule.executer((cle) =>
      cle.compte === "A" ? Promise.reject(erreurHttp(402, "payment")) : Promise.resolve("B"),
    );
    avancer(DUREE_ECART_CREDIT_MS - 1);
    expect(bascule.disponibles().map((c) => c.compte)).not.toContain("A");
    avancer(1);
    expect(bascule.disponibles().map((c) => c.compte)).toContain("A");
    expect(DUREE_ECART_CREDIT_MS).toBe(6 * 3_600_000);
    expect(DUREE_ECART_AUTH_MS).toBe(3_600_000);
  });

  it("une erreur transitoire (429) remonte telle quelle : même clé, aucune bascule", async () => {
    const { bascule } = creer();
    const appels: string[] = [];
    await expect(
      bascule.executer((cle) => {
        appels.push(cle.compte);
        return Promise.reject(erreurHttp(429, "slow down"));
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(appels).toEqual(["A"]);
    expect(bascule.disponibles()).toHaveLength(3);
  });

  it("400 ordinaire : un seul appel, définitif", async () => {
    const { bascule } = creer();
    const appels: string[] = [];
    await expect(
      bascule.executer((cle) => {
        appels.push(cle.compte);
        return Promise.reject(erreurHttp(400, "max_tokens too large"));
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(appels).toEqual(["A"]);
  });

  it("erreur en cours de flux : un seul appel, aucune bascule, drapeau conservé", async () => {
    const { bascule } = creer();
    const appels: string[] = [];
    await expect(
      bascule.executer((cle) => {
        appels.push(cle.compte);
        return Promise.reject(Object.assign(erreurHttp(402, "payment"), { enFlux: true }));
      }),
    ).rejects.toMatchObject({ enFlux: true });
    expect(appels).toEqual(["A"]);
  });

  it("trois clés écartées : erreur reconnue comme quota, avec toutesEpuisees et reprise", async () => {
    const { bascule, journal } = creer();
    const appels: string[] = [];
    const erreur = await bascule
      .executer((cle) => {
        appels.push(cle.compte);
        return Promise.reject(
          cle.compte === "C" ? erreurHttp(401, "bad") : erreurHttp(402, "payment"),
        );
      })
      .catch((e: unknown) => e);
    expect(appels).toEqual(["A", "B", "C"]);
    expect(erreur).toMatchObject({ toutesEpuisees: true });
    expect((erreur as { motifIndisponibilite: string }).motifIndisponibilite).toMatch(/A.*B.*C/s);
    expect(isQuotaExhausted(erreur)).toBe(true);
    // L'heure de reprise est la plus proche fin d'écart : C (1 h) avant A et B (6 h).
    const maintenant = new Date("2027-01-01T00:00:00Z");
    const reprise = parseResetHint((erreur as Error).message, maintenant);
    expect(reprise?.toISOString()).toBe("2027-01-01T01:00:00.000Z");
    // Aucun essai de plus tant que tout est écarté.
    const second: string[] = [];
    await bascule
      .executer((cle) => {
        second.push(cle.compte);
        return Promise.resolve(1);
      })
      .catch(() => undefined);
    expect(second).toEqual([]);
    // Les journaux ne citent que A, B ou C.
    for (const ligne of journal) {
      for (const secret of [CLE_A, CLE_B, CLE_C]) expect(ligne).not.toContain(secret);
    }
    expect(journal.some((l) => /compte A/i.test(l))).toBe(true);
  });

  it("aucune clé n'apparaît dans l'erreur remontée", async () => {
    const { bascule } = creer();
    const erreur = (await bascule
      .executer(() => Promise.reject(erreurHttp(400, `bad request, clé ${CLE_A} et ${CLE_B}`)))
      .catch((e: unknown) => e)) as Error;
    expect(erreur.message).not.toContain(CLE_A);
    expect(erreur.message).not.toContain(CLE_B);
    expect(erreur.stack ?? "").not.toContain(CLE_A);
  });
});

describe("limites mensuelles de l'API : bascule (B2)", () => {
  const texte429 =
    "You have reached your API usage limits. You will regain access on 2027-02-01 at 00:00 UTC.";
  /** Forme réelle : 429 rate_limit_error, error_code dans `error.error.details`, sans retry-after. */
  const limite429 = (
    message = texte429,
    details: unknown = { error_code: "enforced_spend_limit_reached" },
  ) =>
    APIError.generate(
      429,
      { type: "error", error: { type: "rate_limit_error", message, details } },
      undefined,
      new Headers(),
    );

  it("429 « reached your API usage limits » → crédit", () => {
    expect(classerErreur(limite429()).categorie).toBe("credit");
    expect(classerErreur(assainir(limite429(), [])).categorie).toBe("credit");
  });

  it("429 avec error_code enforced_spend_limit_reached seul (texte neutre) → crédit, après assainir", () => {
    const e = limite429("Slow down.");
    expect(classerErreur(e).categorie).toBe("credit");
    expect(classerErreur(assainir(e, [])).categorie).toBe("credit");
  });

  it("400 « reached your specified workspace API usage limits » → crédit", () => {
    const e = erreurHttp(
      400,
      "You have reached your specified workspace API usage limits. You will regain access on 2027-02-01.",
      "invalid_request_error",
    );
    expect(classerErreur(e).categorie).toBe("credit");
  });

  it("un 429 ordinaire reste transitoire", () => {
    const e = APIError.generate(
      429,
      {
        type: "error",
        error: { type: "rate_limit_error", message: "Number of requests exceeded." },
      },
      undefined,
      new Headers({ "retry-after": "5" }),
    );
    expect(classerErreur(e).categorie).toBe("transitoire");
    expect(classerErreur(assainir(e, [])).categorie).toBe("transitoire");
  });

  it("A bascule vers B sur ces deux textes", async () => {
    for (const erreur of [
      limite429(),
      erreurHttp(
        400,
        "You have reached your specified workspace API usage limits.",
        "invalid_request_error",
      ),
    ]) {
      const bascule = new BasculeCles({
        cles: [
          { compte: "A", valeur: CLE_A },
          { compte: "B", valeur: CLE_B },
        ],
      });
      const appels: string[] = [];
      const out = await bascule.executer((cle) => {
        appels.push(cle.compte);
        return cle.compte === "A" ? Promise.reject(erreur) : Promise.resolve("ok");
      });
      expect(out).toBe("ok");
      expect(appels).toEqual(["A", "B"]);
    }
  });

  it("un 429 ordinaire ne bascule pas", async () => {
    const bascule = new BasculeCles({
      cles: [
        { compte: "A", valeur: CLE_A },
        { compte: "B", valeur: CLE_B },
      ],
    });
    const appels: string[] = [];
    await expect(
      bascule.executer((cle) => {
        appels.push(cle.compte);
        return Promise.reject(erreurHttp(429, "Number of requests exceeded."));
      }),
    ).rejects.toThrow();
    expect(appels).toEqual(["A"]);
  });
});
