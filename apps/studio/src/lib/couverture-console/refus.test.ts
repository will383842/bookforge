import { describe, expect, it } from "vitest";
import { estEmpreintePerimee } from "./refus";

describe("estEmpreintePerimee", () => {
  it("reconnaît le refus de la source, pas les autres", () => {
    expect(
      estEmpreintePerimee("Le texte a changé depuis ta lecture : relis-le puis recommence."),
    ).toBe(true);
    expect(estEmpreintePerimee("Commande invalide.")).toBe(false);
  });
});
