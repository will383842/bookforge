import { describe, expect, it } from "vitest";
import { CSP_SVG, cspPage, estRouteFichier, jugerRequete } from "./requete";
import { enteteSecuriteFichier } from "./fichier-entetes";

const juge = (methode: string, h: Record<string, string>, port = "4780") =>
  jugerRequete({ methode, entetes: new Headers(h), port });

describe("Host (règle 2)", () => {
  it("accepte 127.0.0.1 et localhost avec le bon port", () => {
    expect(juge("GET", { host: "127.0.0.1:4780" }).ok).toBe(true);
    expect(juge("GET", { host: "localhost:4780" }).ok).toBe(true);
    expect(juge("GET", { host: "localhost:4782" }, "4782").ok).toBe(true);
  });
  it.each(["evil.test:4780", "localhost:3000", "127.0.0.1", "localhost.evil.test:4780"])(
    "refuse %s en 421",
    (host) => {
      expect(juge("GET", { host })).toEqual({ ok: false, status: 421 });
    },
  );
  it("refuse l'absence de Host en 421", () => {
    expect(juge("GET", {})).toEqual({ ok: false, status: 421 });
  });
  it("tolère x-forwarded-host identique, refuse un différent", () => {
    expect(juge("GET", { host: "localhost:4780", "x-forwarded-host": "localhost:4780" }).ok).toBe(
      true,
    );
    expect(juge("GET", { host: "localhost:4780", "x-forwarded-host": "evil.test" })).toEqual({
      ok: false,
      status: 421,
    });
  });
});

describe("Origin (règle 3)", () => {
  const h = { host: "127.0.0.1:4780" };
  it("accepte l'origine exacte en POST", () => {
    expect(juge("POST", { ...h, origin: "http://127.0.0.1:4780" }).ok).toBe(true);
  });
  it.each([
    ["étranger", "http://evil.test"],
    ["null", "null"],
    ["autre port", "http://localhost:3000"],
    ["autre hôte autorisé", "http://localhost:4780"],
    ["https", "https://127.0.0.1:4780"],
  ])("refuse en POST : %s", (_n, origin) => {
    expect(juge("POST", { ...h, origin })).toEqual({ ok: false, status: 403 });
  });
  it("refuse un POST sans Origin, ainsi que PUT, PATCH et DELETE", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(juge(m, h)).toEqual({ ok: false, status: 403 });
    }
  });
  it("n'exige pas d'Origin en GET et HEAD", () => {
    expect(juge("GET", h).ok).toBe(true);
    expect(juge("HEAD", h).ok).toBe(true);
  });
});

describe("Sec-Fetch-Site (règle 4)", () => {
  const h = { host: "127.0.0.1:4780" };
  it("refuse cross-site et same-site hors navigation", () => {
    expect(juge("GET", { ...h, "sec-fetch-site": "same-site" })).toEqual({
      ok: false,
      status: 403,
    });
    expect(juge("GET", { ...h, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" })).toEqual(
      {
        ok: false,
        status: 403,
      },
    );
  });
  it("accepte une navigation de document", () => {
    expect(
      juge("GET", {
        ...h,
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      }).ok,
    ).toBe(true);
  });
  it("refuse une navigation vers un iframe et tout POST cross-site même avec Origin juste", () => {
    expect(
      juge("GET", {
        ...h,
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "iframe",
      }).ok,
    ).toBe(false);
    expect(
      juge("POST", {
        ...h,
        origin: "http://127.0.0.1:4780",
        "sec-fetch-site": "same-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      }).ok,
    ).toBe(false);
  });
  it("accepte same-origin", () => {
    expect(juge("GET", { ...h, "sec-fetch-site": "same-origin" }).ok).toBe(true);
  });
});

describe("CSP (règles 6, 22, 23)", () => {
  it("contient les directives imposées", () => {
    const csp = cspPage({ nonce: "abc", portWs: 4781, dev: false });
    for (const d of [
      "default-src 'self'",
      "script-src 'self' 'nonce-abc' 'strict-dynamic'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "connect-src 'self' ws://localhost:4781",
      "frame-src 'self'",
      "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
    ]) {
      expect(csp).toContain(d);
    }
    expect(csp).not.toContain("unsafe-eval");
  });
  it("'unsafe-eval' en développement seulement", () => {
    expect(cspPage({ nonce: "a", portWs: 1, dev: true })).toContain("'unsafe-eval'");
  });
  it("SVG : CSP sans script, avec sandbox ; PNG et PDF : nosniff seul", () => {
    expect(enteteSecuriteFichier("image/svg+xml")["Content-Security-Policy"]).toBe(CSP_SVG);
    expect(enteteSecuriteFichier("image/svg+xml; charset=utf-8")["Content-Security-Policy"]).toBe(
      CSP_SVG,
    );
    expect(enteteSecuriteFichier("application/pdf")).toEqual({
      "X-Content-Type-Options": "nosniff",
    });
    expect(enteteSecuriteFichier("image/png")["X-Content-Type-Options"]).toBe("nosniff");
  });
  it("route de fichier reconnue", () => {
    expect(estRouteFichier("/fichier")).toBe(true);
    expect(estRouteFichier("/lecture")).toBe(true);
    expect(estRouteFichier("/livre/x")).toBe(false);
  });
});
