import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const ouvrir = vi.fn();
vi.mock("../../lib/source/index", () => ({ source: () => ({ ouvrirFichier: ouvrir }) }));
import { GET } from "./route";

const flux = (o: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(o);
      c.close();
    },
  });
const appel = (q: string) => GET(new NextRequest(`http://127.0.0.1:4780/lecture?${q}`));
const Q = "livre=ex-termine&nature=couverture&cle=x";

describe("/lecture (règle 22)", () => {
  it("SVG : image, servi sous CSP sans script et sandbox", async () => {
    ouvrir.mockResolvedValueOnce({
      ok: true,
      valeur: {
        flux: flux(new TextEncoder().encode("<svg><script>alert(1)</script></svg>")),
        type: "image/svg+xml",
        nom: "a.svg",
      },
      lueLe: "x",
      depuisCache: false,
    });
    const r = await appel(Q);
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    expect(r.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-disposition")).toBeNull();
  });
  it("PDF et EPUB : en pièce jointe, nom nettoyé", async () => {
    for (const type of ["application/pdf", "application/epub+zip"]) {
      ouvrir.mockResolvedValueOnce({
        ok: true,
        valeur: { flux: flux(new Uint8Array([1])), type, nom: "a_b.pdf" },
        lueLe: "x",
        depuisCache: false,
      });
      const r = await appel(Q);
      expect(r.headers.get("content-disposition")).toBe('attachment; filename="a_b.pdf"');
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
  it("type inconnu : 415 ; introuvable : 404 ; limite : 429", async () => {
    ouvrir.mockResolvedValueOnce({
      ok: false,
      code: "reponse_invalide",
      message: "Type de fichier non pris en charge.",
    });
    expect((await appel(Q)).status).toBe(415);
    ouvrir.mockResolvedValueOnce({ ok: false, code: "introuvable", message: "x" });
    expect((await appel(Q)).status).toBe(404);
    ouvrir.mockResolvedValueOnce({ ok: false, code: "limite_atteinte", message: "x" });
    expect((await appel(Q)).status).toBe(429);
  });
  it("refuse un chemin, une nature inconnue ou un livre mal formé : 400, sans appel", async () => {
    ouvrir.mockClear();
    for (const q of [
      "livre=ex-termine&nature=couverture&cle=",
      "livre=ex-termine&nature=chemin&cle=a/b",
      "livre=../x&nature=couverture&cle=x",
      "nature=couverture&cle=x",
      "livre=ex-termine&nature=couverture",
    ]) {
      expect((await appel(q)).status).toBe(400);
    }
    expect(ouvrir).not.toHaveBeenCalled();
  });
});
