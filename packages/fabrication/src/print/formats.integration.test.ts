/**
 * Les trois formats dans la chaîne RÉELLE (HTML → Paged.js → Chromium → PDF) : taille de
 * chaque page, marges et gouttière MESURÉES sur les pages paginées, début allégé.
 */

import { afterAll, describe, expect, it } from "vitest";
import { closeRenderBrowser, getRenderBrowser } from "@bookforge/visuals";
import { ordonnerDebutAllege } from "../debut-allege.js";
import { TRIM_FORMATS, TRIM_FORMAT_IDS, gouttiereIn } from "../formats.js";
import {
  GARDE_EN_TETE_MM,
  MARGE_MIN_KDP_MM,
  buildPrintHtml,
  renderPrintPdf,
  type PrintInput,
} from "./pdf.js";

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

describe.each(TRIM_FORMAT_IDS)(
  "en-tête courant au format %s : garde de 1,5 mm sur le minimum KDP",
  (id) => {
    it("l'encre de l'en-tête (accent de « É » compris) reste à 1,5 mm au moins au-dessus de 6,35 mm", async () => {
      const browser = await getRenderBrowser();
      // Titres de chapitre ET titre du livre à capitale accentuée : le pire cas connu (D-… « Écrivez »).
      const livre: PrintInput = {
        ...LIVRE,
        title: "Écrire sans peur",
        pieces: LIVRE.pieces.map((p, i) =>
          p.kind === "chapitre" ? { ...p, title: `Écrivez l'avenant ${String(i)}` } : p,
        ),
      };
      const html = buildPrintHtml(livre, new Map(), {
        format: TRIM_FORMATS[id],
        pageCountOverride: 120,
      });
      const { enTetes } = await renderPrintPdf(browser, html);
      expect(enTetes.length, "aucun en-tête mesuré : le test ne prouverait rien").toBeGreaterThan(
        2,
      );
      expect(
        enTetes.some((e) => e.page % 2 === 1) && enTetes.some((e) => e.page % 2 === 0),
        "recto ET verso mesurés",
      ).toBe(true);
      for (const e of enTetes) {
        expect(e.hautMm, `page ${String(e.page)}`).toBeGreaterThanOrEqual(
          MARGE_MIN_KDP_MM + GARDE_EN_TETE_MM,
        );
      }
    }, 240_000);
  },
);

describe.each(TRIM_FORMAT_IDS)("folio, format %s (rendu réel)", (id) => {
  it("l'encre du folio est à 6,85 mm du bord bas au moins (minimum KDP + 0,5 mm)", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(LIVRE, new Map(), {
      format: TRIM_FORMATS[id],
      pageCountOverride: 120,
    });
    const { folios } = await renderPrintPdf(browser, html);
    expect(folios.length, "aucun folio mesuré : le test ne prouverait rien").toBeGreaterThan(2);
    expect(
      folios.some((f) => f.page % 2 === 1) && folios.some((f) => f.page % 2 === 0),
      "recto ET verso mesurés",
    ).toBe(true);
    console.log(`FOLIO ${id}: ${Math.min(...folios.map((f) => f.basMm)).toFixed(2)} mm`);
    for (const f of folios) {
      expect(f.basMm, `page ${String(f.page)}`).toBeGreaterThanOrEqual(6.85);
    }
  }, 240_000);
});

describe.each(TRIM_FORMAT_IDS)("gouttière au-delà de 150 pages, format %s (rendu réel)", (id) => {
  const format = TRIM_FORMATS[id];

  it.each([
    [200, 0.625],
    [450, 0.75],
  ])(
    "composé pour %i pages : gouttière mesurée de %f po sur chaque page",
    async (pages, attendue) => {
      expect(gouttiereIn(pages)).toBe(attendue);
      const browser = await getRenderBrowser();
      const html = buildPrintHtml(LIVRE, new Map(), { format, pageCountOverride: pages });
      const { geometrie, checks } = await renderPrintPdf(browser, html);
      expect(geometrie.length).toBeGreaterThan(4);
      // Aucun contrôle rouge non plus aux paliers de gouttière 200 et 450 pages.
      expect(
        checks.filter((c) => !c.ok && c.blocking !== false).map((c) => `${c.check} — ${c.detail}`),
      ).toEqual([]);
      for (const g of geometrie) {
        const interieur = g.page % 2 === 1 ? g.gaucheIn : g.droiteIn;
        expect(interieur, `gouttière page ${String(g.page)}`).toBeGreaterThan(
          attendue - TOLERANCE_IN,
        );
        expect(interieur, `gouttière page ${String(g.page)}`).toBeLessThan(attendue + TOLERANCE_IN);
      }
    },
    240_000,
  );
});

describe("poche au-delà de 700 pages (rendu réel)", () => {
  it("le contrôle d'empagement reste rouge et dit de choisir un format plus grand", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(LIVRE, new Map(), {
      format: TRIM_FORMATS["4.33x7.09"],
      pageCountOverride: 750,
    });
    const { checks } = await renderPrintPdf(browser, html);
    const empagement = checks.find((c) => c.check.startsWith("empagement"));
    expect(empagement?.ok).toBe(false);
    expect(empagement?.detail).toContain("trop long pour le format poche");
    expect(empagement?.detail).toContain("choisis un format plus grand");
  }, 240_000);

  it("à 700 pages, la colonne reste dans les bornes (50 signes au moins)", async () => {
    const browser = await getRenderBrowser();
    const html = buildPrintHtml(LIVRE, new Map(), {
      format: TRIM_FORMATS["4.33x7.09"],
      pageCountOverride: 700,
    });
    const { checks } = await renderPrintPdf(browser, html);
    const empagement = checks.find((c) => c.check.startsWith("empagement"));
    console.log(`SIGNES poche 700 pages: ${empagement?.detail ?? ""}`);
    expect(empagement?.ok).toBe(true);
  }, 240_000);
});
