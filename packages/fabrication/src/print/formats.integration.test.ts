/**
 * Les trois formats dans la chaîne RÉELLE (HTML → Paged.js → Chromium → PDF) : taille de
 * chaque page, marges et gouttière MESURÉES sur les pages paginées, début allégé.
 */

import { afterAll, describe, expect, it } from "vitest";
import { closeRenderBrowser, getRenderBrowser } from "@bookforge/visuals";
import { ordonnerDebutAllege } from "../debut-allege.js";
import { TRIM_FORMATS, TRIM_FORMAT_IDS, gouttiereIn } from "../formats.js";
import { buildPrintHtml, renderPrintPdf, type PrintInput } from "./pdf.js";

afterAll(async () => {
  await closeRenderBrowser();
});

function paragraphes(phrase: string, nombre: number): string {
  const blocs: string[] = [];
  for (let i = 0; i < nombre; i += 8) blocs.push(phrase.repeat(Math.min(8, nombre - i)).trim());
  return blocs.join("\n\n");
}

const LIVRE: PrintInput = {
  title: "Guide de test",
  subtitle: "Sauvegarder ses fichiers",
  author: "Camille Verne",
  publisher: "Bee Éditions",
  language: "fr",
  year: "2026",
  aiMention: "Texte généré avec assistance d'une IA.",
  pieces: [
    {
      position: 0,
      kind: "chapitre",
      title: "La règle 3-2-1",
      content:
        "## Le principe\n\n" +
        paragraphes("Une phrase de texte courant qui remplit la page. ", 420),
    },
    {
      position: 1,
      kind: "chapitre",
      title: "Restaurer",
      content: "## Le geste\n\n" + paragraphes("Encore du texte courant pour paginer. ", 420),
    },
    {
      position: 2,
      kind: "avertissement",
      title: "Avertissement",
      content: "Rien ici ne remplace un conseil.",
    },
    {
      position: 3,
      kind: "message-aux-lecteurs",
      title: "Message aux lecteurs",
      content: "Merci.\n\nBonne lecture.",
    },
  ],
  glossary: [],
};

const TOLERANCE_IN = 0.02;

describe.each(TRIM_FORMAT_IDS)("format %s (rendu réel)", (id) => {
  const format = TRIM_FORMATS[id];

  it("chaque page a la taille du format, les marges et la gouttière attendues", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(LIVRE, new Map(), { format, pageCountOverride: 120 });
    const { pdf, pageCount, geometrie, checks } = await renderPrintPdf(browser, html);

    const texte = pdf.toString("latin1");
    const boite = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(texte);
    expect(Number(boite?.[1])).toBeCloseTo(format.widthIn * 72, 0);
    expect(Number(boite?.[2])).toBeCloseTo(format.heightIn * 72, 0);
    expect((texte.match(/\/Type \/Page\b/g) ?? []).length).toBe(pageCount);
    expect(geometrie).toHaveLength(pageCount);

    const gouttiere = gouttiereIn(120);
    for (const g of geometrie) {
      expect(g.largeurIn, `largeur page ${String(g.page)}`).toBeCloseTo(format.widthIn, 1);
      expect(g.hauteurIn, `hauteur page ${String(g.page)}`).toBeCloseTo(format.heightIn, 1);
      // Recto (impair) : gouttière à gauche ; verso (pair) : gouttière à droite.
      const [interieur, exterieur] =
        g.page % 2 === 1 ? [g.gaucheIn, g.droiteIn] : [g.droiteIn, g.gaucheIn];
      expect(Math.abs(interieur - gouttiere), `gouttière page ${String(g.page)}`).toBeLessThan(
        TOLERANCE_IN,
      );
      expect(
        Math.abs(exterieur - format.marges.outerIn),
        `marge extérieure page ${String(g.page)}`,
      ).toBeLessThan(TOLERANCE_IN);
      expect(
        Math.abs(g.hautIn - format.marges.topIn),
        `marge haute page ${String(g.page)}`,
      ).toBeLessThan(TOLERANCE_IN);
      expect(
        Math.abs(g.basIn - format.marges.bottomIn),
        `marge basse page ${String(g.page)}`,
      ).toBeLessThan(TOLERANCE_IN);
    }

    const rouges = checks
      .filter((c) => !c.ok && c.blocking !== false)
      .map((c) => `${c.check} — ${c.detail}`);
    expect(rouges).toEqual([]);
  }, 240_000);

  it("début allégé : titre, légale, sommaire, puis le texte en 6 pages au plus", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(LIVRE, new Map(), {
      format,
      debutAllege: true,
      pageCountOverride: 120,
    });
    expect(html).not.toContain("faux-titre belle-page");
    const { checks } = await renderPrintPdf(browser, html);
    const mesure = checks.find((c) => c.check.includes("début allégé"));
    expect(mesure?.ok, mesure?.detail).toBe(true);
  }, 240_000);
});

describe("début allégé : le contrôle rougit quand le texte arrive trop tard", () => {
  it("quatre préfaces longues devant le texte : plus de 6 pages avant le premier chapitre", async () => {
    const browser = await getRenderBrowser();
    const longue = paragraphes("Une préface qui n'en finit pas, phrase après phrase. ", 200);
    const livre: PrintInput = {
      ...LIVRE,
      pieces: [
        ...[0, 1, 2, 3].map((i) => ({
          position: i,
          kind: "preface",
          title: `Préface ${String(i)}`,
          content: longue,
        })),
        ...LIVRE.pieces.map((p, i) => ({ ...p, position: 10 + i })),
      ],
    };
    const html = buildPrintHtml(livre, new Map(), {
      format: TRIM_FORMATS["6x9"],
      debutAllege: true,
      pageCountOverride: 120,
    });
    const { checks } = await renderPrintPdf(browser, html);
    const mesure = checks.find((c) => c.check.includes("début allégé"));
    expect(mesure?.ok).toBe(false);
  }, 240_000);
});

describe("début allégé : une préface de trois pages ne bloque plus la fabrication", () => {
  it("rangée par le début allégé, elle finit le livre et le texte s'ouvre en 6 pages au plus", async () => {
    const browser = await getRenderBrowser();
    // ~1 000 mots : trois pages en 6×9. Trop longue pour rester devant le texte.
    const longue = paragraphes("Une préface qui n'en finit pas, phrase après phrase. ", 120);
    const rangees = ordonnerDebutAllege([
      { position: 0, kind: "preface", title: "Préface", content: longue },
      ...LIVRE.pieces,
    ]).map((p, i) => ({ ...p, position: i }));
    expect(rangees[rangees.length - 1]?.kind).toBe("preface");
    const html = buildPrintHtml({ ...LIVRE, pieces: rangees }, new Map(), {
      format: TRIM_FORMATS["6x9"],
      debutAllege: true,
      pageCountOverride: 120,
    });
    const { checks } = await renderPrintPdf(browser, html);
    const mesure = checks.find((c) => c.check.includes("début allégé"));
    expect(mesure?.ok, mesure?.detail).toBe(true);
  }, 240_000);
});
