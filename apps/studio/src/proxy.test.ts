import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const req = (url: string, init: { method?: string; headers: Record<string, string> }) =>
  new NextRequest(url, init);

describe("proxy.ts (règles 2 à 6)", () => {
  it("421 sur Host étranger, avec les en-têtes de sécurité", () => {
    const r = proxy(req("http://evil.test:4780/", { headers: { host: "evil.test:4780" } }));
    expect(r.status).toBe(421);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it("403 sur POST sans Origin", () => {
    const r = proxy(
      req("http://127.0.0.1:4780/", { method: "POST", headers: { host: "127.0.0.1:4780" } }),
    );
    expect(r.status).toBe(403);
  });
  it("laisse passer un GET légitime avec CSP à nonce et en-têtes", () => {
    const r = proxy(req("http://127.0.0.1:4780/", { headers: { host: "127.0.0.1:4780" } }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(r.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(r.headers.get("referrer-policy")).toBe("same-origin");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });
  it("ne pose pas la CSP des pages sur /fichier", () => {
    const r = proxy(
      req("http://127.0.0.1:4780/fichier?chemin=x", { headers: { host: "127.0.0.1:4780" } }),
    );
    expect(r.headers.get("content-security-policy")).toBeNull();
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
  });
  it("403 sur Sec-Fetch-Site same-site pour /lecture", () => {
    const r = proxy(
      req("http://127.0.0.1:4780/lecture", {
        headers: { host: "127.0.0.1:4780", "sec-fetch-site": "same-site" },
      }),
    );
    expect(r.status).toBe(403);
  });
  it("aucun en-tête CORS", () => {
    const r = proxy(req("http://127.0.0.1:4780/", { headers: { host: "127.0.0.1:4780" } }));
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});
