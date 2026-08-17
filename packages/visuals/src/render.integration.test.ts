/**
 * Rendus RÉELS dans Chromium (docs/11 §1.2-§1.3) : mermaid → SVG, Chart.js → PNG,
 * post-traitement sharp → PNG 300 DPI + variante e-ink. C'est la partie de la chaîne que
 * le gate exige « rendue », pas simulée — un mock de navigateur prouverait seulement que
 * le mock rend des images.
 */

import { afterAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { chartSpecSchema, diagramSpecSchema } from "@bookforge/shared";
import { closeRenderBrowser, getRenderBrowser } from "./browser.js";
import { couleurAccent, couleurNeutre, renderChartPng } from "./chart.js";
import { hexToRgb } from "./color.js";
import { renderMermaidSvg } from "./mermaid.js";
import { applyCharteToSvg, svgToPng, svgToPngViaNavigateur, toEinkVariant } from "./postprocess.js";
import { compressPng } from "./weight.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

const schema = diagramSpecSchema.parse({
  figKey: "schema-regle-3-2-1",
  diagramType: "flowchart",
  mermaid: `flowchart TD\n  A["3 copies"] --> B["2 supports"]\n  B --> C["1 hors site"]`,
  elementCount: 3,
  labels: ["3 copies", "2 supports", "1 hors site"],
  message: "La règle 3-2-1 en un coup d'œil.",
  altText: "Schéma en trois étapes de la règle 3-2-1 de sauvegarde.",
  caption: "La règle 3-2-1.",
});

const graphique = chartSpecSchema.parse({
  figKey: "graphique-causes-de-perte",
  chartType: "bar",
  beginAtZero: true,
  datasets: [
    {
      label: "Causes",
      unit: "%",
      points: [
        { label: "Panne", value: 42, factId: "f04" },
        { label: "Erreur", value: 31, factId: "f05" },
        { label: "Malveillance", value: 13, factId: "f08" },
      ],
    },
  ],
  axes: { xLabel: "Cause", yLabel: "Part (%)" },
  message: "La panne matérielle domine.",
  altText: "Barres comparant les causes de perte de données.",
  caption: "Causes de perte.",
  sourceNote: "Faits f04, f05, f08.",
  factIds: ["f04", "f05", "f08"],
  rationale: "Comparaison de parts : des barres.",
});

afterAll(async () => {
  await closeRenderBrowser();
});

describe("renderMermaidSvg — le schéma I2 rendu tel quel", () => {
  it("rend un SVG portant les trois libellés et les couleurs de la charte", async () => {
    const browser = await getRenderBrowser();
    const svg = await renderMermaidSvg(browser, schema, charte);
    expect(svg).toContain("<svg");
    // Le texte est cherché SANS LES BALISES : en SVG natif, mermaid répartit un libellé sur
    // plusieurs `<tspan>`, et « 3 copies » n'y est plus d'un seul tenant. Chercher la chaîne
    // brute reviendrait à exiger une mise en forme précise du moteur — c'est le CONTENU qui
    // est contractuel, pas le découpage.
    const texte = svg.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    expect(texte).toContain("3 copies");
    expect(texte).toContain("2 supports");
    expect(texte).toContain("1 hors site");
    // L'encre de la charte apparaît dans le rendu : le thème a bien été injecté.
    expect(svg.toLowerCase()).toContain("#1f2430");
  }, 60_000);

  /**
   * LE VERT MENTEUR QUE CE FICHIER PORTAIT, et la forme la plus fine rencontrée sur ce
   * projet : le test ci-dessus cherchait les libellés DANS LA CHAÎNE SVG. Ils y étaient —
   * à l'intérieur de `<foreignObject><div>`, la façon dont mermaid pose ses libellés par
   * défaut. Or aucun rasteriseur SVG ne rend un `foreignObject` : les boîtes et les
   * flèches (SVG pur) survivaient, le texte disparaissait. Tous les schémas de tous les
   * livres étaient des rectangles muets, dans l'EPUB comme dans le PDF, et le test restait
   * vert parce que la chaîne, elle, contenait bien les mots.
   *
   * *Vérifier une présence dans le format SOURCE ne prouve rien sur le format LIVRÉ.*
   * D'où deux contrôles qui portent sur ce qui arrive vraiment au lecteur.
   */
  it("écrit ses libellés en SVG natif — jamais en foreignObject, que rien ne rasterise", async () => {
    const browser = await getRenderBrowser();
    const svg = await renderMermaidSvg(browser, schema, charte);
    expect(svg).toContain("<text");
    expect(
      svg,
      "un libellé en foreignObject est invisible dès que le SVG est rasterisé",
    ).not.toContain("<foreignObject");
  }, 60_000);

  it("les libellés atteignent les PIXELS : un schéma étiqueté porte plus d'encre qu'un schéma nu", async () => {
    const browser = await getRenderBrowser();
    // Même géométrie, mêmes boîtes, mêmes flèches — seuls les libellés changent. Toute
    // différence d'encre vient donc du TEXTE, et d'aucune autre cause.
    const specSchema = (figKey: string, mermaid: string, labels: string[]) =>
      diagramSpecSchema.parse({
        figKey,
        diagramType: "flowchart",
        mermaid,
        elementCount: 3,
        labels,
        message: "Comparaison d'encre entre schéma nu et schéma étiqueté.",
        altText: "Trois boîtes reliées par des flèches.",
        caption: "Schéma de contrôle.",
      });
    const nu = specSchema("schema-nu", `flowchart TD\n  A[" "] --> B[" "]\n  B --> C[" "]`, [
      " ",
      " ",
      " ",
    ]);
    const etiquete = specSchema(
      "schema-etiquete",
      `flowchart TD\n  A["Trois copies au total"] --> B["Deux supports differents"]\n  B --> C["Une copie hors site"]`,
      ["Trois copies au total", "Deux supports differents", "Une copie hors site"],
    );

    const encre = async (spec: typeof nu): Promise<number> => {
      const png = await svgToPng(await renderMermaidSvg(browser, spec, charte));
      // Compte les pixels sombres : le texte est de l'encre, et rien d'autre ne bouge.
      const { data } = await sharp(png).grayscale().raw().toBuffer({ resolveWithObject: true });
      let sombres = 0;
      for (const valeur of data) if (valeur < 128) sombres += 1;
      return sombres;
    };

    const [sansTexte, avecTexte] = await Promise.all([encre(nu), encre(etiquete)]);
    expect(
      avecTexte,
      "le schéma étiqueté doit porter visiblement plus d'encre que le schéma nu",
    ).toBeGreaterThan(sansTexte * 1.2);
  }, 120_000);

  /**
   * L'ESPACEMENT, qui a failli passer inaperçu derrière le correctif précédent.
   *
   * En SVG natif, mermaid écrit un `<tspan>` par MOT et laisse le moteur de rendu calculer
   * où chacun se pose. `sharp`/resvg ne fait pas cette mise en page : il colle les mots, et
   * « Trois copies au total » se rasterisait en « Troiscopiesautotal » — parfaitement
   * lisible pour un test qui ne regarde que la présence d'encre, illisible pour un lecteur.
   *
   * La preuve tient sans OCR : à lettres IDENTIQUES, un libellé espacé occupe plus de
   * largeur qu'un libellé collé. Si les espaces disparaissent, les deux images ont le même
   * rapport de forme — et ce test tombe.
   *
   * ⚠️ LA MESURE PORTE SUR LE RAPPORT LARGEUR/HAUTEUR, PAS SUR LA LARGEUR (2026-08-17).
   * Depuis que `svgToPngViaNavigateur` NORMALISE chaque figure à 300 ppi sur la colonne
   * d'impression, toutes les captures sortent à la même largeur cible : comparer des
   * largeurs absolues ne mesurait plus l'espacement, mais l'efficacité de la normalisation.
   * Le rapport de forme, lui, est invariant par mise à l'échelle — c'est la grandeur que
   * l'espacement change réellement, et la seule que la normalisation ne peut pas effacer.
   */
  it("préserve les ESPACES entre les mots — la rasterisation refait la mise en page", async () => {
    const browser = await getRenderBrowser();
    const rapportDeForme = async (libelle: string): Promise<number> => {
      const spec = diagramSpecSchema.parse({
        figKey: "schema-espaces",
        diagramType: "flowchart",
        mermaid: `flowchart TD\n  A["${libelle}"]`,
        elementCount: 1,
        labels: [libelle],
        message: "Mesure de largeur d'un libellé.",
        altText: "Une boîte portant un libellé.",
        caption: "Mesure.",
      });
      const png = await svgToPngViaNavigateur(
        browser,
        await renderMermaidSvg(browser, spec, charte),
      );
      const meta = await sharp(png).metadata();
      return (meta.width ?? 0) / (meta.height ?? 1);
    };

    const [colle, espace] = await Promise.all([
      rapportDeForme("Troiscopiesautotal"),
      rapportDeForme("Trois copies au total"),
    ]);
    expect(
      espace,
      "un libellé espacé doit être plus large, à hauteur égale, que le même libellé collé",
    ).toBeGreaterThan(colle);
  }, 120_000);

  it("LÈVE sur un code mermaid invalide — le circuit de secours prend le relais", async () => {
    const browser = await getRenderBrowser();
    await expect(
      renderMermaidSvg(browser, { mermaid: "flowchart TD\n  A --> ] oops [" }, charte),
    ).rejects.toThrow();
  }, 60_000);
});

describe("renderChartPng — le graphique I3 rendu en 2x", () => {
  it("rend un PNG aux dimensions 2x du viewport", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(1800);
    expect(meta.height).toBe(1200);
  }, 60_000);

  it("le rendu n'est pas un canvas vide : l'image porte de l'encre", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const stats = await sharp(png).grayscale().stats();
    const canal = stats.channels[0];
    expect(canal).toBeDefined();
    // Un canvas uniforme aurait un écart-type nul.
    expect(canal?.stdev ?? 0).toBeGreaterThan(5);
  }, 60_000);
});

/**
 * LA FIGURE DE LIVRE, MESURÉE SUR SES PIXELS (docs/11 §1.3).
 *
 * Toutes les assertions de cette section portent sur l'IMAGE, jamais sur la configuration
 * Chart.js — celle-ci a sa propre suite, pure, dans `visuals.test.ts`. La leçon a été payée
 * cher sur les schémas mermaid : des libellés bien présents dans la chaîne SVG et absents de
 * l'image livrée. Un titre présent dans un objet de configuration ne prouve rien non plus.
 *
 * Le procédé est le même partout : deux rendus qui ne diffèrent QUE par le texte à écrire, et
 * la comparaison de l'encre déposée dans la bande de l'image qui doit le porter.
 */
describe("renderChartPng — le message, la source et les valeurs ATTEIGNENT les pixels", () => {
  /** Compte les pixels franchement sombres d'une bande de lignes de l'image. */
  const encre = async (
    png: Buffer,
    bande: { de: number; a: number },
    seuil = 70,
  ): Promise<number> => {
    const { data, info } = await sharp(png).grayscale().raw().toBuffer({ resolveWithObject: true });
    let sombres = 0;
    const debut = Math.max(0, bande.de) * info.width;
    const fin = Math.min(info.height, bande.a) * info.width;
    for (let i = debut; i < fin; i += 1) if ((data[i] ?? 255) < seuil) sombres += 1;
    return sombres;
  };

  const variante = (surcharges: Partial<Record<string, unknown>>): typeof graphique =>
    chartSpecSchema.parse({ ...graphique, ...surcharges });

  it("le MESSAGE est écrit en titre : un message long noircit la bande du titre", async () => {
    const browser = await getRenderBrowser();
    // Seul `message` change : mêmes données, mêmes barres, même note de source.
    const [court, long] = await Promise.all([
      renderChartPng(browser, variante({ message: "Net." }), charte),
      renderChartPng(
        browser,
        variante({
          message:
            "La panne matérielle domine les pertes de données, loin devant l'erreur humaine et " +
            "les logiciels malveillants réunis.",
        }),
        charte,
      ),
    ]);
    // Les deux premières lignes du titre vivent dans les 120 premières lignes de pixels ;
    // le sous-titre et le tracé commencent plus bas.
    const [encreCourte, encreLongue] = await Promise.all([
      encre(court, { de: 0, a: 120 }),
      encre(long, { de: 0, a: 120 }),
    ]);
    expect(encreCourte, "un message court doit tout de même être écrit").toBeGreaterThan(0);
    expect(
      encreLongue,
      "le titre doit porter le message : deux lignes déposent plus d'encre qu'une",
    ).toBeGreaterThan(encreCourte * 1.5);
  }, 120_000);

  it("la NOTE DE SOURCE est écrite en pied : le bas de l'image la porte", async () => {
    const browser = await getRenderBrowser();
    const [minimale, complete] = await Promise.all([
      renderChartPng(browser, variante({ sourceNote: "." }), charte),
      renderChartPng(
        browser,
        variante({ sourceNote: "FactBase du livre, faits f04, f05 et f08, relevés en 2024." }),
        charte,
      ),
    ]);
    // Le pied de figure : les 50 dernières lignes de pixels, sous l'axe des catégories.
    // La note est écrite en gris de service, d'où un seuil plus permissif que l'encre pleine.
    const bande = { de: 1200 - 50, a: 1200 };
    const [encreMinimale, encreComplete] = await Promise.all([
      encre(minimale, bande, 170),
      encre(complete, bande, 170),
    ]);
    expect(
      encreComplete,
      "aucune encre dans le pied de figure : la note de source n'est pas rendue",
    ).toBeGreaterThan(0);
    expect(encreComplete).toBeGreaterThan(encreMinimale * 5);
  }, 120_000);

  it("les VALEURS sont écrites sur les marques : allonger l'unité noircit le tracé", async () => {
    const browser = await getRenderBrowser();
    const allonge = (unit: string): typeof graphique =>
      chartSpecSchema.parse({
        ...graphique,
        datasets: graphique.datasets.map((jeu) => ({ ...jeu, unit })),
      });
    // Une seule série : l'unité n'apparaît que dans les étiquettes de valeur (la légende est
    // masquée). Toute encre supplémentaire vient donc des étiquettes, et d'elles seules.
    const [bref, verbeux] = await Promise.all([
      renderChartPng(browser, allonge("%"), charte),
      renderChartPng(browser, allonge("pour cent des incidents"), charte),
    ]);
    const [encreBreve, encreVerbeuse] = await Promise.all([
      encre(bref, { de: 0, a: 1200 }),
      encre(verbeux, { de: 0, a: 1200 }),
    ]);
    expect(encreVerbeuse).toBeGreaterThan(encreBreve * 1.3);
  }, 120_000);

  it("UNE SEULE barre porte l'accent : les aires colorées suivent les valeurs", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    const compter = (hex: string): number => {
      const { r, g, b } = hexToRgb(hex);
      let total = 0;
      for (let i = 0; i + 2 < data.length; i += info.channels) {
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b) total += 1;
      }
      return total;
    };
    const aireAccent = compter(couleurAccent(charte));
    const aireNeutre = compter(couleurNeutre(charte));
    expect(
      aireAccent,
      "aucun pixel à l'accent : la barre remarquable n'est pas mise en avant",
    ).toBeGreaterThan(1000);
    expect(
      aireNeutre,
      "aucun pixel neutre : toutes les barres partagent le même aplat",
    ).toBeGreaterThan(1000);
    // Barres de même largeur : les aires sont dans le rapport des valeurs, 42 contre 31+13.
    expect(aireAccent / aireNeutre).toBeCloseTo(42 / 44, 1);
  }, 60_000);

  /**
   * LE CONTRÔLE QUI A REDESSINÉ LA PALETTE. Une première version peignait l'accent dans le
   * bleu brut de la charte et les autres barres dans un gris médian : à l'écran, une figure
   * très présentable ; à la mesure, 2,76:1 — sous le seuil, donc ILLISIBLE en niveaux de gris.
   * Les deux tons médians formaient une population intermédiaire que le seuil d'Otsu rangeait
   * avec l'encre. La règle « accent encré à 6:1, neutre pâle à 1,5:1 » sort de cet échec.
   * Valeur mesurée après correction sur ce jeu de test : 5,81:1.
   */
  it("la figure reste lisible en e-ink : contraste mesuré sur ses pixels ≥ 4.5:1", async () => {
    const browser = await getRenderBrowser();
    const eink = await toEinkVariant(await renderChartPng(browser, graphique, charte));
    expect(eink.readable).toBe(true);
    expect(eink.contrastRatio).toBeGreaterThanOrEqual(4.5);
  }, 60_000);

  it("les quatre types de graphique rendent une image encrée — anneau et nuage compris", async () => {
    const browser = await getRenderBrowser();
    const types = ["bar", "line", "scatter", "doughnut"] as const;
    for (const chartType of types) {
      const png = await renderChartPng(
        browser,
        // L'anneau n'accepte qu'une série et cinq parts ; le jeu de test en a trois.
        chartSpecSchema.parse({ ...graphique, chartType, beginAtZero: true }),
        charte,
      );
      const meta = await sharp(png).metadata();
      expect(meta.width, chartType).toBe(1800);
      const stats = await sharp(png).grayscale().stats();
      expect(stats.channels[0]?.stdev ?? 0, chartType).toBeGreaterThan(5);
    }
  }, 180_000);
});

describe("post-traitement — PNG 300 DPI et variante e-ink (docs/11 §1.2)", () => {
  it("svgToPng produit un PNG dont la densité déclarée est 300 DPI", async () => {
    const browser = await getRenderBrowser();
    const svg = applyCharteToSvg(await renderMermaidSvg(browser, schema, charte), charte);
    const png = await svgToPng(svg);
    const meta = await sharp(png).metadata();
    expect(meta.format).toBe("png");
    expect(meta.density).toBeGreaterThanOrEqual(300);
    expect(meta.width ?? 0).toBeGreaterThan(0);
  }, 60_000);

  it("la variante e-ink est en niveaux de gris et son contraste passe 4.5:1", async () => {
    const browser = await getRenderBrowser();
    const png = await svgToPng(
      applyCharteToSvg(await renderMermaidSvg(browser, schema, charte), charte),
    );
    const eink = await toEinkVariant(png);
    expect(eink.readable).toBe(true);
    expect(eink.contrastRatio).toBeGreaterThanOrEqual(4.5);
    const meta = await sharp(eink.png).stats();
    // Niveaux de gris : les trois canaux d'un PNG gris re-décodé sont identiques.
    const [r, g, b] = meta.channels;
    if (r && g && b) {
      expect(r.mean).toBeCloseTo(g.mean, 1);
      expect(g.mean).toBeCloseTo(b.mean, 1);
    }
  }, 60_000);

  it("une image plate (fond uni) est déclarée ILLISIBLE en e-ink", async () => {
    const uni = await sharp({
      create: { width: 200, height: 200, channels: 3, background: "#888888" },
    })
      .png()
      .toBuffer();
    const eink = await toEinkVariant(uni);
    expect(eink.readable).toBe(false);
  });

  it("compressPng ne rend jamais un fichier plus lourd que l'original", async () => {
    const browser = await getRenderBrowser();
    const png = await renderChartPng(browser, graphique, charte);
    const resultat = await compressPng(png);
    expect(resultat.afterBytes).toBeLessThanOrEqual(resultat.beforeBytes);
    expect(resultat.resized).toBe(true); // 1800 px > 1600 px de largeur utile EPUB
    const meta = await sharp(resultat.png).metadata();
    expect(meta.width).toBe(1600);
  }, 60_000);
});
