import { describe, expect, it } from "vitest";
import { detecterType, nomNettoye } from "./types-fichier";

const o = (...n: number[]) => new Uint8Array(n);
const t = (s: string) => new TextEncoder().encode(s);

describe("detecterType : les octets décident (règle 22)", () => {
  it("reconnaît PNG, JPEG, WebP, PDF, EPUB", () => {
    expect(detecterType(o(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "a.png")).toBe(
      "image/png",
    );
    expect(detecterType(o(0xff, 0xd8, 0xff, 0xe0), "a.jpg")).toBe("image/jpeg");
    expect(
      detecterType(o(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50), "a.webp"),
    ).toBe("image/webp");
    expect(detecterType(t("%PDF-1.7"), "a.pdf")).toBe("application/pdf");
    expect(detecterType(o(0x50, 0x4b, 0x03, 0x04, 0), "L.EPUB")).toBe("application/epub+zip");
  });
  it("un ZIP sans nom .epub, du HTML, du texte ou un RIFF non WebP sont refusés", () => {
    expect(detecterType(o(0x50, 0x4b, 0x03, 0x04), "a.zip")).toBeNull();
    expect(detecterType(t("<html><script>1</script></html>"), "a.png")).toBeNull();
    expect(detecterType(t("bonjour"), "a.svg")).toBeNull();
    expect(
      detecterType(o(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45), "a.webp"),
    ).toBeNull();
    expect(detecterType(new Uint8Array(0), "a.png")).toBeNull();
  });
  it("reconnaît un SVG (avec prologue, commentaire, BOM) mais pas du HTML contenant <svg> plus loin", () => {
    expect(detecterType(t('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), "a.svg")).toBe(
      "image/svg+xml",
    );
    expect(detecterType(t('\uFEFF<?xml version="1.0"?>\n<!-- c -->\n<svg></svg>'), "a.svg")).toBe(
      "image/svg+xml",
    );
    expect(detecterType(t("<html><body><svg></svg></body></html>"), "a.svg")).toBeNull();
  });
});

describe("nomNettoye", () => {
  it("neutralise guillemets, séparateurs, points de tête et longueur", () => {
    expect(nomNettoye('a"b/c\\d\r\n.pdf')).toBe("a_b_c_d__.pdf");
    expect(nomNettoye("..hidden")).toBe("hidden");
    expect(nomNettoye("....")).toBe("fichier");
    expect(nomNettoye("x".repeat(300))).toHaveLength(100);
  });
});
