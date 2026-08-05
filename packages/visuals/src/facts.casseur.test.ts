/**
 * RELECTURE ADVERSARIALE — LA GARDE DES FAITS (docs/17 §5, rôle « casseur »).
 *
 * « Un graphique est la forme la plus crédible que peut prendre un chiffre inventé. »
 * Attaques : casse différente, espaces parasites, identifiants dupliqués, id fantôme dans
 * le récapitulatif alors que tous les points sont couverts. La garde doit être STRICTE :
 * au moindre doute, violation — jamais l'inverse.
 */

import { describe, expect, it } from "vitest";
import { chartSpecSchema, type ChartSpec } from "@bookforge/shared";
import { verifyChartFacts } from "./facts.js";

function spec(surcharges: Partial<ChartSpec> = {}): ChartSpec {
  return chartSpecSchema.parse({
    figKey: "graphique-pertes",
    chartType: "bar",
    beginAtZero: true,
    datasets: [
      {
        label: "Causes de perte",
        unit: "%",
        points: [
          { label: "Panne", value: 42, factId: "f04" },
          { label: "Erreur humaine", value: 31, factId: "f05" },
        ],
      },
    ],
    axes: { xLabel: "Cause", yLabel: "Part (%)" },
    message: "La panne domine.",
    altText: "Barres des causes de perte.",
    caption: "Causes de perte.",
    sourceNote: "FactBase, f04 et f05.",
    factIds: ["f04", "f05"],
    rationale: "Parts d'un même tout : des barres.",
    ...surcharges,
  });
}

describe("verifyChartFacts — la garde est stricte, jamais complaisante", () => {
  it("spec entièrement sourcée : zéro violation", () => {
    expect(verifyChartFacts(spec(), new Set(["f04", "f05"]))).toEqual([]);
  });

  it("CASSE : la FactBase connaît « F04 », le point cite « f04 » — violation, pas de rapprochement flou", () => {
    const violations = verifyChartFacts(spec(), new Set(["F04", "f05"]));
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.join(" ")).toContain("f04");
  });

  it("ESPACES : « f04 » n'est pas «  f04 » — un id avec espace parasite ne couvre rien", () => {
    const violations = verifyChartFacts(spec(), new Set([" f04", "f04 ", "f05"]));
    expect(violations.length).toBeGreaterThan(0);
  });

  it("chaque POINT fautif produit SA violation : deux points orphelins = deux entrées", () => {
    const violations = verifyChartFacts(spec(), new Set<string>());
    // 2 points + 2 ids du récapitulatif : 4 violations, rien d'agrégé en silence.
    expect(violations).toHaveLength(4);
  });

  it("id FANTÔME dans factIds alors que tous les points sont couverts : violation quand même", () => {
    const fantome = spec({ factIds: ["f04", "f05", "f99"] });
    const violations = verifyChartFacts(fantome, new Set(["f04", "f05"]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("f99");
  });

  it("le MÊME id cité par deux points est vérifié deux fois — une seule absence, deux violations", () => {
    const doublon = spec({
      datasets: [
        {
          label: "Série",
          unit: "%",
          points: [
            { label: "A", value: 1, factId: "f01" },
            { label: "B", value: 2, factId: "f01" },
          ],
        },
      ],
      factIds: ["f01"],
    });
    const violations = verifyChartFacts(doublon, new Set<string>());
    expect(violations).toHaveLength(3);
  });

  it("la violation NOMME le point, la valeur, l'unité et l'id — le message est actionnable", () => {
    const [violation] = verifyChartFacts(spec(), new Set(["f05"]));
    expect(violation).toContain("Panne");
    expect(violation).toContain("42");
    expect(violation).toContain("%");
    expect(violation).toContain("f04");
  });

  it("une FactBase VIDE ne fait pas planter la garde : tout est violation, rien ne passe", () => {
    expect(verifyChartFacts(spec(), new Set())).not.toHaveLength(0);
  });
});
