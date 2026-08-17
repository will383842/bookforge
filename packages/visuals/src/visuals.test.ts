/**
 * Les briques PURES de l'atelier visuels (docs/11 §1) : couleur/contraste, garde des
 * faits, gabarit de secours, budget de poids, traduction Chart.js. Le navigateur a sa
 * propre suite (`render.integration.test.ts`) — ici, rien ne se lance, tout se calcule.
 */

import { describe, expect, it } from "vitest";
import { chartSpecSchema, type ChartSpec } from "@bookforge/shared";
import {
  chartConfigFromSpec,
  couleurAccent,
  couleurNeutre,
  couperEnLignes,
  formatValeur,
  indexRemarquable,
} from "./chart.js";
import {
  CONTRAST_THRESHOLD,
  grayscaleContrastRatio,
  melangeHex,
  hexToRgb,
  relativeLuminance,
  wcagContrastRatio,
} from "./color.js";
import { verifyChartFacts } from "./facts.js";
import { buildFallbackSvg } from "./fallback.js";
import { mermaidThemeVariables } from "./mermaid.js";
import { applyCharteToSvg } from "./postprocess.js";
import { weightReport } from "./weight.js";
import { charteDeTest } from "./__fixtures__/charte.js";

const charte = charteDeTest();

/* ================================================================= couleur */

describe("wcagContrastRatio — le calcul unique du seuil 4.5:1", () => {
  it("noir sur blanc : 21:1, la borne haute WCAG", () => {
    expect(wcagContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
  });

  it("une couleur contre elle-même : 1:1", () => {
    expect(wcagContrastRatio("#3d6b9e", "#3d6b9e")).toBe(1);
  });

  it("est symétrique — un contraste n'a pas de sens orienté", () => {
    expect(wcagContrastRatio("#1f2430", "#f7f5f0")).toBe(wcagContrastRatio("#f7f5f0", "#1f2430"));
  });

  it("l'encre de la charte de test passe le seuil sur son fond", () => {
    expect(wcagContrastRatio("#1f2430", "#f7f5f0")).toBeGreaterThanOrEqual(CONTRAST_THRESHOLD);
  });

  it("refuse une couleur qui n'est pas un hex à six chiffres", () => {
    expect(() => wcagContrastRatio("rouge", "#ffffff")).toThrow();
  });

  it("relativeLuminance : le blanc vaut 1, le noir 0", () => {
    expect(relativeLuminance(hexToRgb("#ffffff"))).toBeCloseTo(1, 5);
    expect(relativeLuminance(hexToRgb("#000000"))).toBe(0);
  });
});

describe("grayscaleContrastRatio — deux populations séparées par Otsu, jamais min/max", () => {
  it("une image moitié encre moitié fond : ratio élevé", () => {
    const pixels = new Uint8Array(1000);
    pixels.fill(20, 0, 500);
    pixels.fill(240, 500);
    expect(grayscaleContrastRatio(pixels)).toBeGreaterThan(CONTRAST_THRESHOLD);
  });

  it("IGNORE les pixels extrêmes isolés — l'anticrénelage ne fabrique pas du contraste", () => {
    // 99,5 % de gris moyen homogène, 0,5 % de noir pur : min/max diraient « contraste
    // maximal », l'œil voit une image plate. Une population sous 1 % des pixels n'est pas
    // de l'encre.
    const pixels = new Uint8Array(1000).fill(128);
    pixels.fill(0, 0, 5);
    expect(grayscaleContrastRatio(pixels)).toBeCloseTo(1, 2);
  });

  it("une image UNIFORME est plate par définition", () => {
    expect(grayscaleContrastRatio(new Uint8Array(500).fill(200))).toBe(1);
  });

  it("détecte l'encre RARE d'un schéma au trait (≈ 2,5 % des pixels)", () => {
    // Le profil mesuré sur un rendu mermaid réel : encre à ~36, fond à ~245.
    const pixels = new Uint8Array(10_000).fill(245);
    pixels.fill(36, 0, 250);
    expect(grayscaleContrastRatio(pixels)).toBeGreaterThan(CONTRAST_THRESHOLD);
  });

  it("refuse une image vide", () => {
    expect(() => grayscaleContrastRatio(new Uint8Array(0))).toThrow(/vide/i);
  });
});

/* ============================================================ garde des faits */

const specGraphique = (): ChartSpec =>
  chartSpecSchema.parse({
    figKey: "graphique-causes-de-perte",
    chartType: "bar",
    beginAtZero: true,
    datasets: [
      {
        label: "Causes de perte de données",
        unit: "%",
        points: [
          { label: "Panne matérielle", value: 42, factId: "f04" },
          { label: "Erreur humaine", value: 31, factId: "f05" },
          { label: "Logiciel malveillant", value: 13, factId: "f08" },
        ],
      },
    ],
    axes: { xLabel: "Cause", yLabel: "Part des incidents (%)" },
    message: "La panne matérielle domine les pertes de données.",
    altText: "Diagramme en barres des causes de perte de données.",
    caption: "Causes de perte de données.",
    sourceNote: "FactBase du livre, faits f04, f05, f08.",
    factIds: ["f04", "f05", "f08"],
    rationale: "Des parts d'un même tout comparées : des barres.",
  });

describe("verifyChartFacts — les chiffres viennent EXCLUSIVEMENT de Fact (docs/11 §1.3)", () => {
  it("une spec entièrement sourcée : zéro violation", () => {
    expect(verifyChartFacts(specGraphique(), new Set(["f04", "f05", "f08"]))).toEqual([]);
  });

  it("un point citant un fait absent de la FactBase est une violation NOMMÉE", () => {
    const violations = verifyChartFacts(specGraphique(), new Set(["f04", "f05"]));
    expect(violations).toHaveLength(2); // le point ET le récapitulatif factIds
    expect(violations[0]).toContain("f08");
    expect(violations[0]).toContain("Logiciel malveillant");
  });

  it("une FactBase vide rejette tous les points — jamais un laissez-passer", () => {
    expect(verifyChartFacts(specGraphique(), new Set()).length).toBeGreaterThanOrEqual(3);
  });
});

/* ========================================================== gabarit de secours */

describe("buildFallbackSvg — jamais de trou dans le livre (docs/11 §1.4)", () => {
  // Depuis D-092 (chantier n°1, câblé le 2026-08-17), le gabarit ne compose plus ni titre
  // ni sous-titre : la légende du livre les porte déjà, et les répéter dans le dessin
  // débordait du cadre. Il ne reçoit plus que ses libellés.
  const entree = { labels: ["Trois copies", "Deux supports", "Une hors site"] };

  it("rend un SVG contenant chaque libellé, et rien d'autre à lire", () => {
    const svg = buildFallbackSvg(entree, charte);
    expect(svg).toContain("<svg");
    for (const label of entree.labels) expect(svg).toContain(label);
    expect(svg.toLowerCase()).not.toContain("ci-contre");
  });

  it("est DÉTERMINISTE — même entrée, même SVG au caractère près (golden files)", () => {
    expect(buildFallbackSvg(entree, charte)).toBe(buildFallbackSvg(entree, charte));
  });

  it("échappe le XML — un libellé avec <, & ou guillemets ne casse pas le document", () => {
    const svg = buildFallbackSvg({ labels: ['Copie "locale" <rapide> & sûre'] }, charte);
    expect(svg).toContain("&quot;locale&quot; &lt;rapide&gt; &amp; sûre");
    expect(svg).not.toContain("<rapide>");
  });

  it("REFUSE plus de sept éléments — la borne de l'annexe 99 F.2, pas une troncature", () => {
    expect(() =>
      buildFallbackSvg({ labels: ["a", "b", "c", "d", "e", "f", "g", "h"] }, charte),
    ).toThrow();
  });

  it("utilise l'encre et le fond de la charte", () => {
    const svg = buildFallbackSvg(entree, charte);
    expect(svg).toContain("#1f2430");
    expect(svg).toContain("#f7f5f0");
  });
});

/* ================================================================== poids */

describe("weightReport — le budget < 5 Mo par EPUB (annexe 99 K.3)", () => {
  it("total sous le budget : conforme, images triées du plus lourd au plus léger", () => {
    const rapport = weightReport([
      { figKey: "a", bytes: 1_000_000 },
      { figKey: "b", bytes: 2_000_000 },
    ]);
    expect(rapport.withinBudget).toBe(true);
    expect(rapport.images.map((image) => image.figKey)).toEqual(["b", "a"]);
  });

  it("le budget est STRICT : 5 Mo tout rond n'est pas « sous » 5 Mo", () => {
    expect(weightReport([{ figKey: "a", bytes: 5 * 1024 * 1024 }]).withinBudget).toBe(false);
  });

  it("refuse un poids négatif ou non entier — un octet ne se fractionne pas", () => {
    expect(() => weightReport([{ figKey: "a", bytes: -1 }])).toThrow();
    expect(() => weightReport([{ figKey: "a", bytes: 1.5 }])).toThrow();
  });
});

/* ======================================================= traduction Chart.js */

describe("chartConfigFromSpec — la spec I3 traduite, jamais réinterprétée", () => {
  it("reprend valeurs et libellés tels quels", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      type: string;
      data: { labels: string[]; datasets: { data: number[] }[] };
    };
    expect(config.type).toBe("bar");
    expect(config.data.labels).toEqual([
      "Panne matérielle",
      "Erreur humaine",
      "Logiciel malveillant",
    ]);
    expect(config.data.datasets[0]?.data).toEqual([42, 31, 13]);
  });

  it("porte beginAtZero jusque dans l'axe — le mensonge graphique refusé (I3)", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      options: { scales: { y: { beginAtZero: boolean } } };
    };
    expect(config.options.scales.y.beginAtZero).toBe(true);
  });

  it("désactive animation et réactivité — un rendu s'exécute une fois", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      options: { animation: boolean; responsive: boolean };
    };
    expect(config.options.animation).toBe(false);
    expect(config.options.responsive).toBe(false);
  });

  it("affiche l'unité dans la légende de série — un chiffre sans unité ne veut rien dire", () => {
    const config = chartConfigFromSpec(specGraphique(), charte) as {
      data: { datasets: { label: string }[] };
    };
    expect(config.data.datasets[0]?.label).toContain("%");
  });
});

/* ============================================ la figure de livre (docs/11 §1.3) */

/** L'espace fine insécable que `formatValeur` pose entre le nombre et son unité (U+202F). */
const FINE = "\u202f";

/** La forme de la configuration, telle que les contrôles ci-dessous la lisent. */
interface ConfigLue {
  data: { datasets: { backgroundColor: string | string[] }[] };
  options: {
    scales?: Record<string, { display?: boolean; grid?: { display?: boolean } }>;
    plugins: {
      legend: { display: boolean };
      title: { display: boolean; text: string[] };
      subtitle: { text: string };
      bookforgeLabels: { display: boolean; marks: { text: string; color: string }[][] };
      bookforgeFooter: { text: string };
    };
  };
}

const lire = (spec: ChartSpec): ConfigLue => chartConfigFromSpec(spec, charte) as ConfigLue;

describe("chartConfigFromSpec — le titre porte le MESSAGE, pas le nom de la variable", () => {
  it("le message d'I3 devient le titre de la figure", () => {
    const titre = lire(specGraphique()).options.plugins.title;
    expect(titre.display).toBe(true);
    expect(titre.text.join(" ")).toBe("La panne matérielle domine les pertes de données.");
  });

  it("aucun titre d'axe ne redit ce que le titre dit déjà", () => {
    const scales = lire(specGraphique()).options.scales ?? {};
    for (const axe of Object.values(scales)) {
      expect((axe as { title?: { display: boolean } }).title?.display).toBe(false);
    }
  });

  it("le libellé de l'axe des valeurs survit en sous-titre — sinon l'unité serait perdue", () => {
    expect(lire(specGraphique()).options.plugins.subtitle.text).toBe("Part des incidents (%)");
  });

  it("des barres HORIZONTALES prennent le libellé de l'axe des x comme axe des valeurs", () => {
    const horizontal = chartSpecSchema.parse({ ...specGraphique(), indexAxis: "y" });
    expect(lire(horizontal).options.plugins.subtitle.text).toBe("Cause");
  });

  it("un message long est coupé en lignes, jamais tronqué", () => {
    const long =
      "Trois foyers sur quatre déclarent sauvegarder leurs fichiers, mais un sur dix seulement a " +
      "vérifié qu'une restauration fonctionne.";
    const titre = lire(chartSpecSchema.parse({ ...specGraphique(), message: long })).options.plugins
      .title;
    expect(titre.text.length).toBeGreaterThan(1);
    expect(titre.text.join(" ")).toBe(long);
  });
});

describe("chartConfigFromSpec — étiquetage direct, et l'axe redondant retiré", () => {
  it("chaque point porte sa valeur ET son unité", () => {
    const marques = lire(specGraphique()).options.plugins.bookforgeLabels;
    expect(marques.display).toBe(true);
    expect(marques.marks[0]?.map((marque) => marque.text)).toEqual([
      `42${FINE}%`,
      `31${FINE}%`,
      `13${FINE}%`,
    ]);
  });

  it("les valeurs écrites font disparaître l'axe des valeurs et TOUTES les grilles", () => {
    const scales = lire(specGraphique()).options.scales ?? {};
    expect(scales.y?.display).toBe(false);
    expect(scales.y?.grid?.display).toBe(false);
    expect(scales.x?.grid?.display).toBe(false);
  });

  it("au-delà de 24 points, les valeurs ne sont plus écrites et l'axe REVIENT", () => {
    const points = Array.from({ length: 25 }, (_, i) => ({
      label: `p${i}`,
      value: i + 1,
      factId: "f04",
    }));
    const dense = chartSpecSchema.parse({
      ...specGraphique(),
      datasets: [{ label: "Série dense", unit: "%", points }],
      factIds: ["f04"],
    });
    const config = lire(dense);
    expect(config.options.plugins.bookforgeLabels.display).toBe(false);
    expect(config.options.scales?.y?.display).toBe(true);
    expect(config.options.scales?.y?.grid?.display).toBe(true);
  });

  it("la note de source est portée par la figure, préfixée une seule fois", () => {
    expect(lire(specGraphique()).options.plugins.bookforgeFooter.text).toBe(
      "Source : FactBase du livre, faits f04, f05, f08.",
    );
    const dejaPrefixee = chartSpecSchema.parse({
      ...specGraphique(),
      sourceNote: "Sources : INSEE 2024.",
    });
    expect(lire(dejaPrefixee).options.plugins.bookforgeFooter.text).toBe("Sources : INSEE 2024.");
  });
});

describe("chartConfigFromSpec — une seule marque en accent, le reste en neutre", () => {
  it("la barre la plus significative prend l'accent de la charte, les autres le neutre", () => {
    const remplissage = lire(specGraphique()).data.datasets[0]?.backgroundColor;
    expect(Array.isArray(remplissage)).toBe(true);
    expect(remplissage).toEqual([
      couleurAccent(charte),
      couleurNeutre(charte),
      couleurNeutre(charte),
    ]);
    // Et ces deux couleurs ne sont pas la même : c'était tout le défaut de l'aplat unique.
    expect(couleurAccent(charte)).not.toBe(couleurNeutre(charte));
  });

  it("indexRemarquable retient la plus grande amplitude, et départage par le premier indice", () => {
    expect(indexRemarquable(specGraphique())).toBe(0);
    const exAequo = chartSpecSchema.parse({
      ...specGraphique(),
      datasets: [
        {
          label: "Deux fois la même hauteur",
          unit: "%",
          points: [
            { label: "a", value: 40, factId: "f04" },
            { label: "b", value: 40, factId: "f05" },
          ],
        },
      ],
      factIds: ["f04", "f05"],
    });
    expect(indexRemarquable(exAequo)).toBe(0);
  });

  it("une valeur NÉGATIVE extrême est la marque remarquable — c'est l'amplitude qui compte", () => {
    const chute = chartSpecSchema.parse({
      ...specGraphique(),
      chartType: "line",
      datasets: [
        {
          label: "Écart",
          unit: "pts",
          points: [
            { label: "a", value: 5, factId: "f04" },
            { label: "b", value: -31, factId: "f05" },
          ],
        },
      ],
      factIds: ["f04", "f05"],
    });
    expect(indexRemarquable(chute)).toBe(1);
  });

  it("plusieurs séries : chacune garde SA couleur, la mise en avant ne s'applique plus", () => {
    const deux = chartSpecSchema.parse({
      ...specGraphique(),
      datasets: [
        {
          label: "A",
          unit: "%",
          points: [
            { label: "x", value: 1, factId: "f04" },
            { label: "y", value: 2, factId: "f05" },
          ],
        },
        {
          label: "B",
          unit: "%",
          points: [
            { label: "x", value: 3, factId: "f04" },
            { label: "y", value: 4, factId: "f05" },
          ],
        },
      ],
      factIds: ["f04", "f05"],
    });
    const config = lire(deux);
    expect(config.data.datasets[0]?.backgroundColor).toBe(couleurAccent(charte));
    expect(config.data.datasets[1]?.backgroundColor).toBe("#1f2430");
    // Une seule série se passe de légende ; deux ne le peuvent pas.
    expect(config.options.plugins.legend.display).toBe(true);
    expect(lire(specGraphique()).options.plugins.legend.display).toBe(false);
  });
});

describe("couleurAccent et couleurNeutre — deux populations franches en niveaux de gris", () => {
  const clarte = (hex: string): number => relativeLuminance(hexToRgb(hex)) * 100;
  const claire = charteDeTest({
    palette: [
      { role: "fond", hex: "#ffffff", grayscaleLuminance: 100, usage: "Fond." },
      { role: "encre", hex: "#101010", grayscaleLuminance: 5, usage: "Encre." },
      { role: "accent", hex: "#f2c14e", grayscaleLuminance: 78, usage: "Accent solaire." },
    ],
  });

  it("l'accent est encré jusqu'à 6:1 sur le fond — c'est de l'encre, pas une teinte", () => {
    expect(wcagContrastRatio(couleurAccent(charte), "#f7f5f0")).toBeGreaterThanOrEqual(6);
    // Un jaune vif ne contraste que 1,6:1 sur du blanc : il est forcément foncé.
    expect(wcagContrastRatio("#f2c14e", "#ffffff")).toBeLessThan(6);
    expect(wcagContrastRatio(couleurAccent(claire), "#ffffff")).toBeGreaterThanOrEqual(6);
    expect(couleurAccent(claire)).not.toBe("#f2c14e");
  });

  it("la teinte de la charte survit à l'encrage — un bleu reste bleu", () => {
    const { r, g, b } = hexToRgb(couleurAccent(charte));
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
  });

  it("le neutre est un gris CLAIR : visible sur le fond, mais rangé de son côté", () => {
    const neutre = couleurNeutre(charte);
    expect(wcagContrastRatio(neutre, "#f7f5f0")).toBeGreaterThanOrEqual(1.5);
    // Le plafond compte autant que le plancher : un neutre trop encré forme une troisième
    // population que le seuil d'Otsu range avec l'encre, et la mesure e-ink s'effondre.
    expect(wcagContrastRatio(neutre, "#f7f5f0")).toBeLessThan(3);
  });

  it("accent et neutre s'écartent des 30 points de clarté exigés par les règles e-ink", () => {
    for (const [nom, c] of [
      ["charte de test", charte],
      ["charte à accent clair", claire],
    ] as const) {
      const separation = Math.abs(clarte(couleurNeutre(c)) - clarte(couleurAccent(c)));
      expect(separation, nom).toBeGreaterThanOrEqual(30);
    }
  });

  it("sont déterministes — la même charte rend les mêmes couleurs", () => {
    expect(couleurNeutre(charte)).toBe(couleurNeutre(charte));
    expect(couleurAccent(charte)).toBe(couleurAccent(charte));
  });
});

describe("formatValeur — le chiffre tel qu'il s'imprime, sans dépendre d'ICU", () => {
  it("colle l'unité par une espace fine insécable", () => {
    expect(formatValeur(42, "%")).toBe(`42${FINE}%`);
  });

  it("sépare les milliers par la même espace fine", () => {
    expect(formatValeur(1234567, "€")).toBe(`1${FINE}234${FINE}567${FINE}€`);
  });

  it("virgule décimale, deux décimales au plus, zéro final supprimé", () => {
    expect(formatValeur(3.5, "h")).toBe(`3,5${FINE}h`);
    expect(formatValeur(3.14159, "h")).toBe(`3,14${FINE}h`);
    expect(formatValeur(0.05, "h")).toBe(`0,05${FINE}h`);
  });

  it("le signe négatif est conservé — un écart qui recule n'est pas un écart qui avance", () => {
    expect(formatValeur(-12.5, "pts")).toBe(`-12,5${FINE}pts`);
  });
});

describe("couperEnLignes et melangeHex — les deux outils de mise en forme", () => {
  it("coupe aux mots et ne perd rien du texte", () => {
    const lignes = couperEnLignes("la sauvegarde est une habitude quotidienne", 20);
    expect(lignes.length).toBeGreaterThan(1);
    expect(lignes.join(" ")).toBe("la sauvegarde est une habitude quotidienne");
  });

  it("un mot plus long que la ligne ne se coupe pas en deux", () => {
    expect(couperEnLignes("anticonstitutionnellement", 5)).toEqual(["anticonstitutionnellement"]);
  });

  it("melangeHex interpole canal par canal, bornes comprises", () => {
    expect(melangeHex("#000000", "#ffffff", 1)).toBe("#000000");
    expect(melangeHex("#000000", "#ffffff", 0)).toBe("#ffffff");
    expect(melangeHex("#000000", "#ffffff", 0.5)).toBe("#808080");
  });
});

describe("chartConfigFromSpec — l'anneau, ses gris ordonnés et ses étiquettes lisibles", () => {
  const anneau = (): ChartSpec =>
    chartSpecSchema.parse({
      ...specGraphique(),
      chartType: "doughnut",
      datasets: [
        {
          label: "Supports",
          unit: "%",
          points: [
            { label: "Disque", value: 54, factId: "f04" },
            { label: "Cloud", value: 31, factId: "f05" },
            { label: "Aucun", value: 15, factId: "f08" },
          ],
        },
      ],
    });

  /** La couleur réellement peinte sur la part d'indice `i` — la part 0 est la remarquable. */
  const aplat = (i: number): string =>
    i === 0 ? couleurAccent(charte) : melangeHex("#1f2430", "#f7f5f0", 0.9 - i * 0.16);

  it("les parts non désignées descendent une échelle de gris RÉGULIÈRE", () => {
    expect(lire(anneau()).data.datasets[0]?.backgroundColor).toEqual([
      aplat(0),
      aplat(1),
      aplat(2),
    ]);
    // Régulière veut dire ordonnée : chaque part suivante est plus claire que la précédente.
    const clarte = (hex: string): number => relativeLuminance(hexToRgb(hex));
    expect(clarte(aplat(2))).toBeGreaterThan(clarte(aplat(1)));
  });

  it("l'étiquette posée SUR une part prend la couleur qui contraste le plus avec elle", () => {
    const marques = lire(anneau()).options.plugins.bookforgeLabels.marks[0] ?? [];
    for (const [index, marque] of marques.entries()) {
      const autre = marque.color === "#1f2430" ? "#f7f5f0" : "#1f2430";
      expect(wcagContrastRatio(marque.color, aplat(index))).toBeGreaterThanOrEqual(
        wcagContrastRatio(autre, aplat(index)),
      );
    }
  });

  it("un anneau n'a pas d'axes — et garde sa légende, seul porteur des noms de parts", () => {
    const config = lire(anneau());
    expect(config.options.scales).toBeUndefined();
    expect(config.options.plugins.legend.display).toBe(true);
  });
});

/* ========================================================== thème et post-SVG */

describe("mermaidThemeVariables — la charte injectée au rendu", () => {
  it("fond, encre et police viennent de la charte", () => {
    const theme = mermaidThemeVariables(charte);
    expect(theme.background).toBe("#f7f5f0");
    expect(theme.primaryTextColor).toBe("#1f2430");
    expect(theme.lineColor).toBe("#1f2430");
    expect(theme.fontFamily).toBe("Source Sans 3");
  });
});

describe("applyCharteToSvg — marges et police", () => {
  it("élargit le viewBox pour ménager des marges", () => {
    const sortie = applyCharteToSvg(`<svg viewBox="0 0 100 50"><g/></svg>`, charte);
    expect(sortie).toContain(`viewBox="-24 -24 148 98"`);
  });

  it("impose la police de la charte quand le SVG n'en porte pas", () => {
    const sortie = applyCharteToSvg(`<svg viewBox="0 0 10 10"/>`, charte);
    expect(sortie).toContain(`font-family="Source Sans 3"`);
  });

  it("laisse la GÉOMÉTRIE intacte quand le SVG n'a pas de viewBox — on n'invente pas un cadre", () => {
    const svg = `<svg width="10" height="10" font-family="X"/>`;
    const sortie = applyCharteToSvg(svg, charte);
    expect(sortie).not.toContain("viewBox");
    expect(sortie).toContain(`width="10" height="10"`);
  });

  /**
   * La charte graphique et la police embarquée sont posées dans TOUS les cas — y compris
   * sur un SVG sans viewBox. C'est la correction du 2026-08-17 : la police n'était réclamée
   * que par son NOM, et une police réclamée par son nom sur une machine qui ne l'a pas est
   * un vœu. Vingt schémas sont sortis en Times pour cette raison.
   */
  it("embarque la police et impose la charte des schémas", () => {
    const sortie = applyCharteToSvg(`<svg viewBox="0 0 100 50"><g/></svg>`, charte);
    expect(sortie).toContain("@font-face");
    expect(sortie).toContain("font-weight:600!important");
    expect(sortie).toContain("rx:14px!important");
  });

  it("n'embarque la police QU'UNE fois, même appliqué deux fois", () => {
    const une = applyCharteToSvg(`<svg viewBox="0 0 100 50"><g/></svg>`, charte);
    const deux = applyCharteToSvg(une, charte);
    expect((deux.match(/@font-face/g) ?? []).length).toBe(
      (une.match(/@font-face/g) ?? []).length,
    );
  });
});
