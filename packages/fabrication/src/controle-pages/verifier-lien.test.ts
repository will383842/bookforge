import { describe, expect, it, vi } from "vitest";
import { verifierLien, type OptionsLien } from "./verifier-lien.js";

const rep = (statut: number, location?: string): Response =>
  new Response(null, { status: statut, headers: location ? { location } : {} });
const opts = (requete: typeof fetch, extra: Partial<OptionsLien> = {}): OptionsLien => ({
  requete,
  hotesPermis: ["axion-ia.com"],
  delaiMs: 50,
  essais: 3,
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
    const f = vi
      .fn()
      .mockResolvedValueOnce(rep(301, "/page"))
      .mockResolvedValueOnce(rep(200));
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
});
