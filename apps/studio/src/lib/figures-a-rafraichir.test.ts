import { describe, expect, it } from "vitest";
import { figuresARafraichir } from "./figures-a-rafraichir";

describe("figures proposées au rafraîchissement (PR 61, point 2)", () => {
  it("ne propose ni une figure écartée, ni une couverture, ni une A+", () => {
    expect(
      figuresARafraichir([
        { figKey: "schema-a", type: "schema" },
        { figKey: "schema-b", type: "schema_ecarte" },
        { figKey: "graphique-c", type: "chart_ecarte" },
        { figKey: "graphique-d", type: "chart" },
        { figKey: "fond", type: "cover_bg" },
        { figKey: "plus", type: "aplus" },
        { figKey: null, type: "schema" },
      ]),
    ).toEqual([
      { figKey: "schema-a", type: "schema" },
      { figKey: "graphique-d", type: "chart" },
    ]);
  });
});
