import { describe, expect, it } from "vitest";
import { detecterType, nomNettoye } from "./types-fichier";

const octets = (...n: number[]) => Uint8Array.from(n);
const texte = (t: string) => new TextEncoder().encode(t);

describe("detecterType : par les octets, jamais par le nom", () => {
  it("PNG, JPEG, PDF", () => {
    expect(detecterType(octets(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "a.txt")).toBe(
      "image/png",
    );
    expect(detecterType(octets(0xff, 0xd8, 0xff, 0xe0), "a.png")).toBe("image/jpeg");
    expect(detecterType(texte("%PDF-1.7 x"), "a.png")).toBe("application/pdf");
  });
  it("WebP : RIFF puis WEBP au bon endroit, sinon rien", () => {
    const ok = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(detecterType(ok, "a")).toBe("image/webp");
    expect(detecterType(octets(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 1, 2, 3, 4), "a")).toBeNull();
  });
  it("EPUB : zip ET nom en .epub", () => {
    const zip = octets(0x50, 0x4b, 0x03, 0x04, 1);
    expect(detecterType(zip, "Livre.EPUB")).toBe("application/epub+zip");
    expect(detecterType(zip, "livre.zip")).toBeNull();
  });
  it("SVG : avec prologue XML, commentaire, doctype, ou BOM", () => {
    expect(detecterType(texte("<svg xmlns='x'></svg>"), "a")).toBe("image/svg+xml");
    expect(detecterType(texte("\uFEFF  <?xml version='1.0'?><!-- c --><svg>"), "a")).toBe(
      "image/svg+xml",
    );
    expect(detecterType(texte("<!DOCTYPE svg PUBLIC 'x'><svg>"), "a")).toBe("image/svg+xml");
  });
  it("du HTML ou du texte n'est pas un SVG", () => {
    expect(detecterType(texte("<html><svg></svg></html>"), "a.svg")).toBeNull();
    expect(detecterType(texte("bonjour"), "a.svg")).toBeNull();
    expect(detecterType(new Uint8Array(0), "a")).toBeNull();
  });
});

describe("nomNettoye", () => {
  it("garde un nom propre", () => expect(nomNettoye("livre.pdf")).toBe("livre.pdf"));
  it("remplace guillemets, séparateurs et contrôles", () =>
    expect(nomNettoye('a"b/c\\d\n.pdf')).toBe("a_b_c_d_.pdf"));
  it("retire les points de tête, borne à 100, et jamais vide", () => {
    expect(nomNettoye("..cache")).toBe("cache");
    expect(nomNettoye("x".repeat(300))).toHaveLength(100);
    expect(nomNettoye("")).toBe("fichier");
    expect(nomNettoye("...")).toBe("fichier");
  });
});
