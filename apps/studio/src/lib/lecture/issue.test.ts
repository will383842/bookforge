import { describe, expect, it } from "vitest";
import { estAncienLivre, estEmpreintePerimee, issueCommande } from "./issue";

describe("issueCommande", () => {
  it("en attente tant que la commande n'est pas traitée (état sans la liste, ou liste sans elle)", () => {
    expect(issueCommande({}, "cmd-1")).toEqual({ statut: "en_attente" });
    expect(issueCommande({ commandesTraitees: [] }, "cmd-1")).toEqual({ statut: "en_attente" });
    expect(issueCommande({ commandesTraitees: "n'importe quoi" }, "cmd-1")).toEqual({
      statut: "en_attente",
    });
  });
  it("acceptée", () => {
    const e = { commandesTraitees: [{ id: "cmd-1", resultat: "acceptee", raison: null }] };
    expect(issueCommande(e, "cmd-1")).toEqual({ statut: "acceptee" });
  });
  it("refusée avec sa raison", () => {
    const e = {
      commandesTraitees: [{ id: "cmd-1", resultat: "refusee", raison: "Texte changé." }],
    };
    expect(issueCommande(e, "cmd-1")).toEqual({ statut: "refusee", raison: "Texte changé." });
  });
  it("refusée sans raison : phrase par défaut", () => {
    const e = { commandesTraitees: [{ id: "cmd-1", resultat: "refusee" }] };
    expect(issueCommande(e, "cmd-1")).toMatchObject({ statut: "refusee" });
  });
  it("ne confond pas deux commandes", () => {
    const e = { commandesTraitees: [{ id: "cmd-2", resultat: "acceptee", raison: null }] };
    expect(issueCommande(e, "cmd-1")).toEqual({ statut: "en_attente" });
  });
});

describe("estAncienLivre", () => {
  it("reconnaît un identifiant cuid de la base locale", () => {
    expect(estAncienLivre("clx1abcd2efgh3ijkl4mnop5q")).toBe(true);
  });
  it("laisse les livres GitHub", () => {
    expect(estAncienLivre("ex-termine")).toBe(false);
    expect(estAncienLivre("le-second")).toBe(false);
  });
});

describe("estEmpreintePerimee", () => {
  it("reconnaît le refus de la source", () => {
    expect(
      estEmpreintePerimee("Le texte a changé depuis ta lecture : relis-le puis recommence."),
    ).toBe(true);
    expect(estEmpreintePerimee("Commande invalide.")).toBe(false);
  });
});
