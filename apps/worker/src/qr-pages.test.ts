import { describe, expect, it } from "vitest";
import { invitationPage5, pageAxionIa } from "./qr-pages.js";

const URL_APPEL = "https://axion-ia.com/c/abc?f=p&d=appel";
const PREUVE = "Preuve fournie : 12 équipes accompagnées en 2026.";

function textes(en: boolean, preuve?: string): string[] {
  const page = pageAxionIa({
    urlAppel: URL_APPEL,
    brand: "livre-de-marque" as never,
    en,
    ...(preuve === undefined ? {} : { preuve }),
  });
  return [page.title, page.content, invitationPage5("https://axion-ia.com/n", en)];
}

describe.each([
  ["fr", false],
  ["en", true],
])("page Axion-IA (%s)", (_nom, en) => {
  const sans = (): string =>
    pageAxionIa({ urlAppel: URL_APPEL, brand: "livre-de-marque" as never, en }).content;

  it("sans preuve : aucun chiffre, aucune phrase de remplacement, aucun paragraphe vide", () => {
    const c = sans();
    expect(c).not.toMatch(/\d/);
    expect(c).not.toMatch(/trois|third/i);
    expect(c).not.toContain("\n\n\n");
    expect(c.split("\n\n").every((p) => p.trim() !== "")).toBe(true);
    expect(c.split("\n\n")).toHaveLength(3);
  });

  it.each(["", "   ", "\n\t "])("preuve vide (%j) = même résultat que sans preuve", (vide) => {
    const a = pageAxionIa({
      urlAppel: URL_APPEL,
      brand: "livre-de-marque" as never,
      en,
      preuve: vide,
    });
    expect(a.content).toBe(sans());
  });

  it("preuve fournie : imprimée telle quelle, une seule fois", () => {
    const c = pageAxionIa({
      urlAppel: URL_APPEL,
      brand: "livre-de-marque" as never,
      en,
      preuve: PREUVE,
    }).content;
    expect(c.split(PREUVE)).toHaveLength(2);
    expect(c.split("\n\n")).toHaveLength(4);
  });

  it("jamais « Axion-IA » sans « .com », titres compris", () => {
    for (const t of [...textes(en), ...textes(en, PREUVE)]) {
      expect(t).not.toMatch(/Axion-IA(?!\.com)/);
    }
  });

  it("titre attendu", () => {
    const { title } = pageAxionIa({ urlAppel: URL_APPEL, brand: "livre-de-marque" as never, en });
    expect(title).toBe(en ? "About Axion-IA.com" : "À propos d'Axion-IA.com");
  });

  it("120 mots au plus (sans preuve)", () => {
    expect(sans().split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(120);
  });
});

describe("invitation page 5", () => {
  it("nomme Axion-IA.com et garde l'URL", () => {
    expect(invitationPage5("https://x.test/n", false)).toContain("Axion-IA.com");
    expect(invitationPage5("https://x.test/n", true)).toContain("https://x.test/n");
  });
});
