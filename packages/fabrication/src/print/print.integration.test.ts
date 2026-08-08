/**
 * La chaîne PDF print RÉELLE (docs/13 §2-§2 bis) : HTML print → Paged.js dans Chromium →
 * PDF 6×9. Ce que le test mesure : le compte de pages réel (l'autorité du full-wrap), la
 * discipline recto, les cotes physiques du PDF, et le rejet d'une couverture périmée.
 */

import { describe, expect, it, afterAll } from "vitest";
import { getRenderBrowser, closeRenderBrowser } from "@bookforge/visuals";
import {
  buildPrintHtml,
  coverPageCountMismatch,
  gutterIn,
  renderPrintPdf,
  type PrintInput,
} from "./pdf.js";

const livre: PrintInput = {
  title: "Guide de test",
  subtitle: "Sauvegarder ses fichiers",
  author: "Camille Verne",
  publisher: "Bee Éditions",
  language: "fr",
  year: "2026",
  aiMention: "Texte et images générés avec assistance d'une IA, sous supervision éditoriale.",
  pieces: [
    {
      position: 0,
      kind: "preambule",
      title: "Préambule",
      content: "Pourquoi ce livre existe.\n\n" + "Un paragraphe. ".repeat(60),
    },
    {
      position: 2,
      kind: "chapitre",
      title: "La règle 3-2-1",
      content:
        "## Le principe\n\n" +
        `${"Une phrase de texte courant qui remplit la page. ".repeat(180)}\n\n` +
        "{{aretenir}}\nTrois copies, deux supports, une ailleurs.\n{{/aretenir}}",
    },
    {
      position: 3,
      kind: "chapitre",
      title: "Restaurer",
      content: "## Le geste\n\n" + "Encore du texte courant pour paginer. ".repeat(200),
    },
  ],
  glossary: [{ term: "restauration", definition: "Le retour d'un fichier depuis sa copie." }],
};

afterAll(async () => {
  await closeRenderBrowser();
});

describe("buildPrintHtml", () => {
  it("porte titre, copyright avec mention IA (N.13), pièces et lexique", () => {
    const html = buildPrintHtml(livre, new Map());
    expect(html).toContain(`class="titre-livre"`);
    expect(html).toContain("assistance d&#39;une IA");
    expect(html).toContain(`data-kind="chapitre"`);
    expect(html).toContain(`data-kind="lexique"`);
    expect(html).toContain("--gouttiere");
  });

  it("gutterIn suit le pageCount — un dos épais mange la marge (docs/13 §2 bis)", () => {
    expect(gutterIn(100)).toBeLessThan(gutterIn(300));
    expect(gutterIn(300)).toBeLessThan(gutterIn(500));
  });
});

describe("renderPrintPdf — Paged.js dans Chromium (docs/13 §2)", () => {
  it("pagine, imprime en 6×9, et rend le compte de pages RÉEL", async () => {
    const browser = await getRenderBrowser();
    const { pdf, pageCount, checks } = await renderPrintPdf(
      browser,
      buildPrintHtml(livre, new Map()),
    );

    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pageCount).toBeGreaterThanOrEqual(6);

    // Cotes physiques : 6×9 pouces = 432×648 points PostScript.
    const texte = pdf.toString("latin1");
    const mediaBox = /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(texte);
    expect(Number(mediaBox?.[1])).toBeCloseTo(432, 0);
    expect(Number(mediaBox?.[2])).toBeCloseTo(648, 0);
    // Autant de pages PDF que de pages paginées.
    expect((texte.match(/\/Type \/Page\b/g) ?? []).length).toBe(pageCount);

    // La discipline recto est MESURÉE, et verte : chaque pièce ouvre sur un recto.
    const recto = checks.find((check) => check.check.includes("recto"));
    expect(recto?.ok, recto?.detail).toBe(true);

    // Les fontes sont EMBARQUÉES (docs/13 §2) : un PDF print sans fontes s'imprime en
    // Courier de substitution chez l'imprimeur.
    expect(texte).toMatch(/\/FontFile2?/);
  }, 180_000);

  it("la pagination insère des blanches : jamais deux ouvertures sur la même parité par hasard", async () => {
    // Un livre à UNE pièce de une page + une pièce suivante : la seconde doit ouvrir en
    // recto (page impaire), donc une blanche s'insère si nécessaire.
    const petit: PrintInput = {
      ...livre,
      pieces: [
        { position: 0, kind: "preambule", title: "Préambule", content: "Court." },
        { position: 2, kind: "chapitre", title: "Chapitre", content: "Aussi court." },
      ],
    };
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, buildPrintHtml(petit, new Map()));
    expect(checks.find((check) => check.check.includes("recto"))?.ok).toBe(true);
  }, 180_000);

  /**
   * LE CONTRAT TYPOGRAPHIQUE DE docs/13 §2 bis, MESURÉ.
   *
   * Le thème déclarait `orphans`, `widows`, les en-têtes courants et l'empagement ; rien ne
   * vérifiait qu'ils ressortent de la pagination. Le document dit pourquoi cela compte :
   * « sans elle, "mise en page de grande qualité" n'est pas une exigence vérifiable ».
   */
  it("mesure la macro-typographie : veuves, intertitres et empagement sont VERTS", async () => {
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, buildPrintHtml(livre, new Map()));

    for (const attendu of ["veuve", "intertitre orphelin", "empagement"]) {
      const controle = checks.find((check) => check.check.includes(attendu));
      expect(controle, `contrôle « ${attendu} » absent du rapport`).toBeDefined();
      expect(controle?.ok, controle?.detail).toBe(true);
    }
  }, 180_000);

  it("DÉFAUT OUVERT : les en-têtes courants ne sortent PAS de la pagination", async () => {
    /**
     * CE TEST ANCRE UN DÉFAUT RÉEL, TROUVÉ PAR LE CONTRÔLE QU'IL VÉRIFIE.
     *
     * docs/13 §2 bis exige des en-têtes courants « verso = livre, recto = chapitre ». Le
     * thème les DÉCLARE — `string-set` sur les titres, `content: string(…)` dans les
     * `@top-center` de `@page :left` et `:right` — et la pagination les rend VIDES sur les
     * pages de corps. Le PDF s'ouvre, la pagination est juste, les marges aussi : rien ne
     * le montrait avant qu'on le mesure.
     *
     * La cause n'est pas établie. Deux hypothèses ont été essayées et écartées par la
     * mesure (la page nommée « ouverture » qui déborderait sur le corps ; la portée du
     * `string-set`), et diagnostiquer le support de `string()` par Paged.js demande un
     * temps qu'il vaut mieux prendre séparément que deviner une troisième fois.
     *
     * Le contrôle reste donc ROUGE dans `Export.checksLog` : il dit la vérité au moment de
     * la fabrication. Et ce test verrouille une ABSENCE, pas un comportement — il TOMBERA
     * le jour où les en-têtes sortiront, et ce sera le signal qu'il faut le réécrire à
     * l'endroit. C'est l'inverse du cliquet du lot 6, qui figeait un défaut d'argent en
     * bloquant sa propre correction (D-037 §4).
     */
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, buildPrintHtml(livre, new Map()));

    const entetes = checks.find((check) => check.check.includes("en-têtes courants"));
    expect(entetes, "le contrôle des en-têtes a disparu du rapport").toBeDefined();
    expect(entetes?.ok).toBe(false);
    expect(entetes?.detail).toMatch(/bandeau muet/);
  }, 180_000);

  it("l'empagement DEVIENT ROUGE si le bloc de texte part en pleine largeur", async () => {
    /**
     * Le contrôle du contrôle. Sans lui, « empagement conforme » pourrait être vert quoi
     * qu'il arrive, et personne ne le saurait avant de tenir le livre imprimé — une colonne
     * de 120 signes se lit mal sans qu'on sache dire pourquoi.
     *
     * On casse la mise en page comme un thème mal appliqué le ferait : marges à zéro et
     * corps minuscule, ce qui fait exploser le nombre de signes par ligne.
     */
    const html = buildPrintHtml(livre, new Map()).replace(
      "</style>",
      "section.piece p { font-size: 4pt; } @page { margin: 0; } </style>",
    );
    const browser = await getRenderBrowser();
    const { checks } = await renderPrintPdf(browser, html);

    const empagement = checks.find((check) => check.check.includes("empagement"));
    expect(empagement?.ok, empagement?.detail).toBe(false);
  }, 180_000);
});

describe("coverPageCountMismatch — l'ordre imposé de docs/13 §2", () => {
  it("accepte un écart sous la tolérance du dos (D-029 : 0,5 mm ≈ 9 pages)", () => {
    expect(coverPageCountMismatch(31, 35)).toBeUndefined();
  });

  it("REJETTE un full-wrap composé sur un compte périmé, avec le motif", () => {
    const motif = coverPageCountMismatch(31, 60);
    expect(motif).toContain("31");
    expect(motif).toContain("60");
    expect(motif).toContain("recomposée");
  });
});
