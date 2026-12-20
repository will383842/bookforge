import { describe, expect, it } from "vitest";
import { controlerImage, POIDS_MAX_OCTETS, POINTS_MAX } from "./controle-image";
import { fauxJpeg, faussePng } from "./images-test";

const COTES = { largeurPx: 3900, hauteurPx: 2850 };
const refus = (v: ReturnType<typeof controlerImage>) => {
  if (v.accepte) throw new Error("image acceptée à tort");
  return v;
};

describe("controlerImage : ce qui est accepté", () => {
  it("un PNG aux bonnes cotes", () => {
    const v = controlerImage(faussePng(3900, 2850), COTES);
    expect(v).toMatchObject({ accepte: true, format: "png", largeurPx: 3900, hauteurPx: 2850 });
  });
  it("un JPEG aux bonnes cotes", () => {
    expect(controlerImage(fauxJpeg(3900, 2850), COTES)).toMatchObject({
      accepte: true,
      format: "jpeg",
    });
  });
  it("12 Mo sont acceptés", () => {
    const v = controlerImage(faussePng(3900, 2850, 12 * 1024 * 1024), COTES);
    expect(v.accepte).toBe(true);
  });
  it("proportions dans la tolérance de 2 %", () => {
    expect(controlerImage(faussePng(3900, 2850 + 40), COTES).accepte).toBe(true);
  });
  it("sans cotes attendues : le contrôle des proportions est « non fait », jamais réussi", () => {
    const v = controlerImage(faussePng(3000, 2000), null);
    expect(v).toMatchObject({ accepte: true, proportions: "non fait" });
  });
  it("avec cotes : proportions « fait »", () => {
    expect(controlerImage(faussePng(3900, 2850), COTES)).toMatchObject({ proportions: "fait" });
  });
});

describe("controlerImage : ce qui est refusé, avec une raison claire", () => {
  it("un faux PNG (texte renommé) est refusé sur ses premiers octets", () => {
    const v = refus(controlerImage(Buffer.from("<html>pas une image</html>".repeat(50)), COTES));
    expect(v.code).toBe("format");
    expect(v.raison).toMatch(/JPEG|PNG/);
  });
  it("un fichier vide", () => {
    expect(refus(controlerImage(new Uint8Array(0), COTES)).code).toBe("vide");
  });
  it("un WebP est refusé : JPEG et PNG seulement", () => {
    const webp = Buffer.alloc(64);
    webp.write("RIFF", 0, "ascii");
    webp.write("WEBP", 8, "ascii");
    webp.write("VP8X", 12, "ascii");
    expect(refus(controlerImage(webp, COTES)).code).toBe("format");
  });
  it("un PNG tronqué (signature seule) est illisible", () => {
    const v = refus(
      controlerImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]), COTES),
    );
    expect(v.code).toBe("illisible");
  });
  it("un PNG dont l'en-tête n'est pas IHDR est illisible", () => {
    const png = faussePng(3900, 2850);
    png.write("XXXX", 12, "ascii");
    expect(refus(controlerImage(png, COTES)).code).toBe("illisible");
  });
  it("un JPEG sans marqueur de taille est illisible", () => {
    const v = refus(controlerImage(Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0]), COTES));
    expect(v.code).toBe("illisible");
  });
  it("une image trop petite dit ses cotes et le minimum", () => {
    const v = refus(controlerImage(faussePng(800, 600), null));
    expect(v.code).toBe("trop_petite");
    expect(v.raison).toContain("800");
    expect(v.raison).toContain("1200");
  });
  it("une cote nulle est illisible", () => {
    expect(refus(controlerImage(faussePng(0, 2850), COTES)).code).toBe("illisible");
  });
  it("une mauvaise proportion dit le rapport reçu et celui attendu", () => {
    const v = refus(controlerImage(faussePng(3900, 3900), COTES));
    expect(v.code).toBe("proportions");
    expect(v.raison).toContain("3900 × 3900");
    expect(v.raison).toContain("3900 × 2850");
  });
  it("une image trop lourde dit son poids et le maximum", () => {
    const v = refus(controlerImage(faussePng(3900, 2850, POIDS_MAX_OCTETS + 1), COTES));
    expect(v.code).toBe("trop_lourd");
    expect(v.raison).toMatch(/Mo/);
  });
  it("une image démesurée en cotes est refusée", () => {
    expect(refus(controlerImage(faussePng(60000, 40000), null)).code).toBe("trop_grande");
  });
  it("aucune raison ne montre de chemin, de nom de code ni de mot technique brut", () => {
    for (const octets of [
      Buffer.from("abc"),
      faussePng(10, 10),
      faussePng(3900, 3900),
      new Uint8Array(0),
    ]) {
      const v = controlerImage(octets, COTES);
      if (!v.accepte) expect(v.raison).not.toMatch(/undefined|Error|NaN|\/|\\|0x/);
    }
  });
});

describe("controlerImage : lecture du JPEG segment par segment", () => {
  const sof = (l: number, h: number): number[] => [
    0xff,
    0xc0,
    0,
    17,
    8,
    h >> 8,
    h & 255,
    l >> 8,
    l & 255,
    3,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const entete = [0xff, 0xd8, 0xff, 0xe0];
  it("saute un segment d'application avant le marqueur de taille", () => {
    const app0 = [0xff, 0xe0, 0, 6, 1, 2, 3, 4];
    const o = Buffer.from([0xff, 0xd8, ...app0, ...sof(3900, 2850)]);
    expect(controlerImage(o, COTES)).toMatchObject({ accepte: true, largeurPx: 3900 });
  });
  it("ignore les octets de bourrage et les marqueurs sans longueur", () => {
    const o = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0x00, 0xff, 0xd0, ...sof(3900, 2850)]);
    expect(controlerImage(o, COTES)).toMatchObject({ accepte: true, hauteurPx: 2850 });
  });
  it("un segment de longueur absurde rend l'image illisible", () => {
    const o = Buffer.from([...entete, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(refus(controlerImage(o, COTES)).code).toBe("illisible");
  });
  it("un JPEG tronqué avant la taille est illisible", () => {
    expect(refus(controlerImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 2]), COTES)).code).toBe(
      "illisible",
    );
  });
  it("ne prend pas un marqueur de table (C4) pour un marqueur de taille", () => {
    const dht = [0xff, 0xc4, 0, 4, 0, 0];
    const o = Buffer.from([0xff, 0xd8, ...dht, ...sof(3900, 2850)]);
    expect(controlerImage(o, COTES)).toMatchObject({ accepte: true, largeurPx: 3900 });
  });
  it("une signature PNG trop courte n'est pas prise pour un PNG", () => {
    expect(refus(controlerImage(Buffer.from([0x89, 0x50, 0x4e, 0x47]), COTES)).code).toBe("format");
  });
  it("deux octets seulement : format refusé", () => {
    expect(refus(controlerImage(Buffer.from([0xff, 0xd8]), COTES)).code).toBe("format");
  });
});

describe("controlerImage : limite de pixels et longueur de l'en-tête PNG", () => {
  it("la limite de pixels est explicite et raisonnable", () => {
    expect(POINTS_MAX).toBe(80_000_000);
  });
  it("une image dont chaque côté passe mais dont le total dépasse la limite est refusée", () => {
    // 12 000 × 9 000 = 108 millions de points : chaque côté est sous 20 000 px.
    const v = refus(controlerImage(faussePng(12_000, 9_000), null));
    expect(v.code).toBe("trop_grande");
    expect(v.raison).toMatch(/millions de points/);
  });
  it("juste sous la limite : acceptée ; juste au-dessus : refusée", () => {
    expect(controlerImage(faussePng(10_000, 8_000), null).accepte).toBe(true); // = 80 M
    expect(refus(controlerImage(faussePng(10_000, 8_001), null)).code).toBe("trop_grande");
  });
  it("un PNG dont l'en-tête IHDR n'annonce pas 13 octets est illisible", () => {
    const png = faussePng(3900, 2850);
    png.writeUInt32BE(25, 8);
    expect(refus(controlerImage(png, COTES)).code).toBe("illisible");
  });
  it("un PNG dont l'en-tête annonce 0 octet est illisible", () => {
    const png = faussePng(3900, 2850);
    png.writeUInt32BE(0, 8);
    expect(refus(controlerImage(png, COTES)).code).toBe("illisible");
  });
});
