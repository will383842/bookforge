import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { rectsOverlap, type CoverGeometry } from "@bookforge/shared";
import { expectedCoverGeometryForFormat } from "./geometry.js";
import { cotesFace } from "./face-seule.js";
import { assemblerCouverture, exporterEbookFaceSeule, type Face } from "./assembler-face.js";
import { frontOnlySvg } from "./exports.js";

const geo = (trimFormat: string, pageCount: number): CoverGeometry =>
  expectedCoverGeometryForFormat({ trimFormat, pageCount, paper: "white" }).geometry;

const IMG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const arriere = {
  accroche: "Comprendre la mer sans se noyer.",
  texte: "Un guide court et clair pour apprendre les marées, les courants et les vents.",
};
const incorpore: Face = { mode: "texte-incorpore", imageUri: IMG };
const sansTexte: Face = {
  mode: "fond-sans-texte",
  imageUri: IMG,
  titre: "Le Jardin des Marées",
  sousTitre: "Comprendre l'océan",
  auteur: "Camille Durand",
};

/** Le contenu des couches d'un panneau donné. */
function couches(svg: string, panneau: string): string[] {
  return [
    ...svg.matchAll(new RegExp(`<g id="layer:[^"]*" data-panel="${panneau}"[^>]*>.*?</g>`, "gs")),
  ].map((m) => m[0]);
}

describe("assemblerCouverture : les deux chemins complets jusqu'au SVG", () => {
  it.each(["5x8", "5.5x8.5", "6x9"])(
    "texte incorporé, %s : image sur la face, aucun texte posé",
    (f) => {
      const g = geo(f, 200);
      const c = assemblerCouverture(
        incorpore,
        g,
        { texte: "Le Jardin des Marées" },
        arriere,
        cotesFace(g),
      );
      expect(c.svg.startsWith("<svg")).toBe(true);
      expect(c.svg).toContain(IMG);
      expect(c.widthMm).toBe(g.widthMm);
      for (const couche of couches(c.svg, "front")) expect(couche).not.toContain("<text");
      expect(c.svg).not.toContain("layer:front.title");
      expect(c.svg).not.toContain("layer:front.author");
      // l'image ne couvre que la face (page + fond perdu extérieur)
      const x = g.bleedMm + g.pageWidthMm + g.spineMm;
      expect(c.svg).toMatch(new RegExp(`<image href="[^"]+" x="${x}" y="0"`));
    },
  );

  it("fond sans texte : titre, sous-titre et auteur posés par l'outil dans la surface de sécurité", () => {
    const g = geo("6x9", 200);
    const c = assemblerCouverture(sansTexte, g, null, arriere, cotesFace(g));
    const face = couches(c.svg, "front").join("");
    expect(face).toContain("Le Jardin des");
    expect(face).toContain("Marées");
    expect(face).toContain("Comprendre l&apos;océan");
    expect(face.toUpperCase()).toContain("CAMILLE DURAND");
    expect(c.svg).toContain("layer:front.title");
  });

  it("la face rendue est exportable en SVG de face", () => {
    const g = geo("5x8", 200);
    const c = assemblerCouverture(incorpore, g, null, arriere, cotesFace(g));
    expect(frontOnlySvg(c)).toContain("viewBox");
  });
});

describe("dos, arrière et code-barres", () => {
  it("dos épais : le texte de dos est posé ; dos fin : aucun texte de dos", () => {
    const epais = assemblerCouverture(
      incorpore,
      geo("6x9", 300),
      { texte: "Mon livre" },
      arriere,
      cotesFace(geo("6x9", 300)),
    );
    expect(couches(epais.svg, "spine").join("")).toContain("Mon livre");
    const fin = assemblerCouverture(
      incorpore,
      geo("6x9", 40),
      { texte: "Mon livre" },
      arriere,
      cotesFace(geo("6x9", 40)),
    );
    expect(couches(fin.svg, "spine").join("")).not.toContain("<text");
    expect(fin.svg).not.toContain("Mon livre");
  });

  it("dos nul : aucun texte de dos", () => {
    const c = assemblerCouverture(
      sansTexte,
      geo("6x9", 300),
      null,
      arriere,
      cotesFace(geo("6x9", 300)),
    );
    expect(couches(c.svg, "spine").join("")).not.toContain("<text");
  });

  it("zone du code-barres : couche vide, et aucun texte ne la touche", () => {
    const g = geo("6x9", 200);
    const c = assemblerCouverture(incorpore, g, null, arriere, cotesFace(g));
    expect(c.svg).toMatch(/<g id="layer:back\.barcode-safe" data-panel="back"><\/g>/);
    expect(c.svg).toContain('id="layer:barcode-cartouche"');
    const zone = g.barcodeZone;
    const textes = [...c.svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"/g)];
    for (const [, x, y, corps] of textes) {
      const rect = {
        xMm: Number(x) - 40,
        yMm: Number(y) - Number(corps),
        widthMm: 80,
        heightMm: Number(corps),
      };
      if (Number(x) < g.bleedMm + g.pageWidthMm) {
        // texte de la 4e : sa ligne de base reste au-dessus de la zone
        expect(rectsOverlap({ ...rect, xMm: zone.xMm, widthMm: zone.widthMm }, zone)).toBe(false);
      }
    }
  });

  it("arrière trop long : erreur, jamais coupé", () => {
    const long = { accroche: "Accroche", texte: "Beaucoup de mots dans ce texte. ".repeat(200) };
    expect(() =>
      assemblerCouverture(incorpore, geo("5x8", 200), null, long, cotesFace(geo("5x8", 200))),
    ).toThrow(/arrière/i);
  });

  it("arrière vide : erreur", () => {
    expect(() =>
      assemblerCouverture(
        incorpore,
        geo("5x8", 200),
        null,
        { accroche: "", texte: "" },
        cotesFace(geo("5x8", 200)),
      ),
    ).toThrow(/arrière/i);
  });

  it("refuse une image qui n'est pas une URI de données", () => {
    expect(() =>
      assemblerCouverture(
        { mode: "texte-incorpore", imageUri: 'x" onload="y' },
        geo("5x8", 200),
        null,
        arriere,
        cotesFace(geo("5x8", 200)),
      ),
    ).toThrow(/image/i);
  });

  it("fond sans texte : un titre démesuré est refusé, pas coupé", () => {
    const f: Face = { ...sansTexte, titre: "Mot ".repeat(200) };
    expect(() =>
      assemblerCouverture(f, geo("5x8", 200), null, arriere, cotesFace(geo("5x8", 200))),
    ).toThrow(/titre|face/i);
  });
});

describe("exporterEbookFaceSeule", () => {
  async function png(l: number, h: number): Promise<string> {
    const b = await sharp({ create: { width: l, height: h, channels: 3, background: "#cc3300" } })
      .png()
      .toBuffer();
    return `data:image/png;base64,${b.toString("base64")}`;
  }

  it("6×9 : 1600×2560, bandes blanches en haut et en bas au lieu d'un recadrage, contour gris", async () => {
    const g = geo("6x9", 200);
    const c = assemblerCouverture(
      { mode: "texte-incorpore", imageUri: await png(184, 278) },
      g,
      null,
      arriere,
      cotesFace(g),
    );
    const jpg = await exporterEbookFaceSeule(c);
    const meta = await sharp(jpg).metadata();
    expect([meta.width, meta.height]).toEqual([1600, 2560]);
    const { data, info } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number): number[] => {
      const i = (y * info.width + x) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    };
    // haut : bande blanche (la face 6×9 est plus large que 1600×2560) ; milieu : la couleur de l'image
    expect(px(800, 5).every((v) => v > 240)).toBe(true);
    const milieu = px(800, 1280);
    expect(milieu[0]!).toBeGreaterThan(150);
    expect(milieu[2]!).toBeLessThan(80);
  });

  it("5×8 : même rapport que l'ebook, l'image remplit le cadre", async () => {
    const g = geo("5x8", 200);
    const c = assemblerCouverture(
      { mode: "texte-incorpore", imageUri: await png(154, 248) },
      g,
      null,
      arriere,
      cotesFace(g),
    );
    const meta = await sharp(await exporterEbookFaceSeule(c)).metadata();
    expect([meta.width, meta.height]).toEqual([1600, 2560]);
  });
});

describe("jugement de l'image avant assemblage (7.1-A, point 2)", () => {
  it("image trop petite : refusée, jamais assemblée", () => {
    const g = geo("6x9", 200);
    expect(() =>
      assemblerCouverture(incorpore, g, null, arriere, { largeurPx: 1024, hauteurPx: 1546 }),
    ).toThrow(/trop petite/i);
  });

  it("proportions incompatibles : refusée, jamais recadrée en silence", () => {
    const g = geo("6x9", 200);
    expect(() =>
      assemblerCouverture(incorpore, g, null, arriere, { largeurPx: 2775, hauteurPx: 1838 }),
    ).toThrow(/proportions/i);
  });

  it("image aux cotes exactes : assemblée", () => {
    const g = geo("5x8", 200);
    expect(() => assemblerCouverture(incorpore, g, null, arriere, cotesFace(g))).not.toThrow();
  });
});
