import { describe, expect, it } from "vitest";
import { evaluerSelection, MAX_PASSAGE } from "./passage";

const TEXTE =
  "Le sol doit rester humide. Arrose le soir. « C’est l’été\u00a0! » dit-il. Arrose le soir.";

describe("evaluerSelection", () => {
  it("accepte un passage unique et le rend à l'identique", () => {
    const r = evaluerSelection(TEXTE, "« C’est l’été\u00a0! » dit-il.");
    expect(r).toEqual({ statut: "ok", passage: "« C’est l’été\u00a0! » dit-il." });
  });
  it("ne perd ni accents ni guillemets", () => {
    const r = evaluerSelection("Où l’été éclôt, ‘ça’ « va ».", "l’été éclôt, ‘ça’ « va »");
    expect(r.statut).toBe("ok");
    if (r.statut === "ok") expect(r.passage).toBe("l’été éclôt, ‘ça’ « va »");
  });
  it("demande d'élargir un passage répété", () => {
    expect(evaluerSelection(TEXTE, "Arrose le soir.")).toEqual({ statut: "repete", nombre: 2 });
  });
  it("accepte le passage élargi", () => {
    expect(evaluerSelection(TEXTE, "humide. Arrose le soir.").statut).toBe("ok");
  });
  it("refuse une sélection vide ou faite d'espaces", () => {
    expect(evaluerSelection(TEXTE, "   \n ").statut).toBe("vide");
  });
  it("refuse un passage absent du chapitre", () => {
    expect(evaluerSelection(TEXTE, "Un autre texte").statut).toBe("absent");
  });
  it("tolère les retours à la ligne d'une sélection sur deux paragraphes", () => {
    const r = evaluerSelection("Fin du un.\n\nDébut du deux.", "Fin du un.\n\nDébut du deux.");
    expect(r.statut).toBe("ok");
  });
  it("nomme le dépassement d'un passage trop long", () => {
    const long = "a".repeat(MAX_PASSAGE + 7);
    expect(evaluerSelection(long, long)).toEqual({ statut: "trop_long", depasse: 7 });
  });
});

describe("message de la sélection traversant du balisage", () => {
  it("existe et propose une phrase plus courte ou le bloc entier", async () => {
    const { raisonSelection } = await import("./commandes");
    const m = raisonSelection({ statut: "balisage" }, "un passage");
    expect(m).toMatch(/mise en forme/);
    expect(m).toMatch(/plus courte/);
    expect(m).toMatch(/paragraphe entier|bloc entier/);
  });
});
