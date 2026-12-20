import { describe, expect, it, vi } from "vitest";
import { verifierLien, type OptionsLien } from "./verifier-lien.js";

const rep = (statut: number, location?: string, extra: Record<string, string> = {}): Response =>
  new Response(null, {
    status: statut,
    headers: { ...(location ? { location } : {}), ...extra },
  });
const opts = (requete: typeof fetch, extra: Partial<OptionsLien> = {}): OptionsLien => ({
  requete,
  hotesPermis: ["axion-ia.com"],
  delaiMs: 50,
  essais: 3,
  pause: async () => {},
  ...extra,
});
const U = "https://axion-ia.com/r/a1";

describe("verifierLien", () => {
  it("200 : réussi", async () => {
    const f = vi.fn(async () => rep(200));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r).toMatchObject({ etat: "reussi", statut: 200 });
  });

  it("404 : échoue, sans nouvel essai", async () => {
    const f = vi.fn(async () => rep(404));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r).toMatchObject({ etat: "echoue", statut: 404 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("HTTP simple ou hôte non permis : échoue sans aucune requête", async () => {
    const f = vi.fn(async () => rep(200));
    const o = opts(f as unknown as typeof fetch);
    expect((await verifierLien("http://axion-ia.com/r/a1", o)).etat).toBe("echoue");
    expect((await verifierLien("https://evil.example/r/a1", o)).etat).toBe("echoue");
    expect(f).not.toHaveBeenCalled();
  });

  it("redirection vers un autre hôte : échoue, sans requête vers cet hôte", async () => {
    const f = vi.fn(async () => rep(302, "https://evil.example/x"));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("echoue");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("redirection permise suivie à la main : réussi, adresse finale donnée", async () => {
    const f = vi.fn().mockResolvedValueOnce(rep(301, "/page")).mockResolvedValueOnce(rep(200));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r).toMatchObject({ etat: "reussi", adresseFinale: "https://axion-ia.com/page" });
  });

  it("plus de cinq redirections : échoue", async () => {
    const f = vi.fn(async () => rep(302, "/suite"));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("echoue");
    expect(f.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("405 sur HEAD : refait en GET", async () => {
    const f = vi.fn(async (_u: unknown, init?: RequestInit) =>
      init?.method === "HEAD" ? rep(405) : rep(200),
    );
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("reussi");
    expect(f.mock.calls.map((c) => (c[1] as RequestInit).method)).toEqual(["HEAD", "GET"]);
  });

  it("503 puis 200 : réussi après nouvel essai", async () => {
    const f = vi.fn().mockResolvedValueOnce(rep(503)).mockResolvedValueOnce(rep(200));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("reussi");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("trois délais dépassés : non_fait", async () => {
    const f = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new Error("abort")));
        }),
    );
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("non_fait");
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("panne réseau permanente : non_fait", async () => {
    const f = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    expect((await verifierLien(U, opts(f as unknown as typeof fetch))).etat).toBe("non_fait");
  });

  it("annule le corps de chaque réponse", async () => {
    const annule = vi.fn(async () => {});
    const corps = () => ({ status: 200, headers: new Headers(), body: { cancel: annule } });
    const f = vi.fn(async () => corps() as unknown as Response);
    await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(annule).toHaveBeenCalledTimes(1);
    const g = vi
      .fn()
      .mockResolvedValueOnce({ ...corps(), status: 503 })
      .mockResolvedValueOnce(corps());
    await verifierLien(U, opts(g as unknown as typeof fetch));
    expect(annule).toHaveBeenCalledTimes(3);
  });

  it("hôtes permis en majuscules : comparés en minuscules", async () => {
    const f = vi.fn(async () => rep(200));
    const r = await verifierLien(
      U,
      opts(f as unknown as typeof fetch, { hotesPermis: ["AXION-IA.com"] }),
    );
    expect(r.etat).toBe("reussi");
  });

  it("HEAD refusé en 403, 405 ou 501 : un essai en GET", async () => {
    for (const code of [403, 405, 501]) {
      const f = vi.fn(async (_u: unknown, init?: RequestInit) =>
        init?.method === "HEAD" ? rep(code) : rep(200),
      );
      const r = await verifierLien(U, opts(f as unknown as typeof fetch));
      expect(r.etat).toBe("reussi");
      expect(f.mock.calls.map((c) => (c[1] as RequestInit).method)).toEqual(["HEAD", "GET"]);
    }
  });

  it("403 aussi en GET : échoue", async () => {
    const f = vi.fn(async () => rep(403));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r).toMatchObject({ etat: "echoue", statut: 403 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("408 et 429 se réessaient", async () => {
    for (const code of [408, 429]) {
      const f = vi.fn().mockResolvedValueOnce(rep(code)).mockResolvedValueOnce(rep(200));
      const r = await verifierLien(U, opts(f as unknown as typeof fetch));
      expect(r.etat).toBe("reussi");
      expect(f).toHaveBeenCalledTimes(2);
    }
  });

  it("pause entre essais ; Retry-After respecté, plafonné à 10 s", async () => {
    const pause = vi.fn(async (_ms: number) => {});
    const f = vi
      .fn()
      .mockResolvedValueOnce(rep(429, undefined, { "retry-after": "3" }))
      .mockResolvedValueOnce(rep(429, undefined, { "retry-after": "999" }))
      .mockResolvedValueOnce(rep(503))
      .mockResolvedValueOnce(rep(200));
    await verifierLien(U, opts(f as unknown as typeof fetch, { pause, essais: 4 }));
    expect(pause.mock.calls.map((c) => c[0])).toEqual([3000, 10000, expect.any(Number)]);
    expect(pause.mock.calls[2]?.[0]).toBeLessThanOrEqual(10000);
  });

  it("pas de pause après le dernier essai", async () => {
    const pause = vi.fn(async (_ms: number) => {});
    const f = vi.fn(async () => rep(503));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch, { pause }));
    expect(r.etat).toBe("non_fait");
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("identifiant, mot de passe, port, IP, localhost : refusés sans requête, même listés", async () => {
    const f = vi.fn(async () => rep(200));
    const adresses: [string, string][] = [
      ["https://user@axion-ia.com/r", "axion-ia.com"],
      ["https://user:pw@axion-ia.com/r", "axion-ia.com"],
      ["https://axion-ia.com:8443/r", "axion-ia.com"],
      ["https://127.0.0.1/r", "127.0.0.1"],
      ["https://93.184.216.34/r", "93.184.216.34"],
      ["https://[::1]/r", "[::1]"],
      ["https://localhost/r", "localhost"],
    ];
    for (const [a, h] of adresses) {
      const r = await verifierLien(a, opts(f as unknown as typeof fetch, { hotesPermis: [h] }));
      expect(r.etat, a).toBe("echoue");
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("redirection de HTTPS vers HTTP : échoue", async () => {
    const f = vi.fn(async () => rep(302, "http://axion-ia.com/r/a1"));
    const r = await verifierLien(U, opts(f as unknown as typeof fetch));
    expect(r.etat).toBe("echoue");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
