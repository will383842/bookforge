import { describe, expect, it } from "vitest";
import { analyserSource } from "./correspondance";
import { evaluerSelection } from "./passage";

const SOURCE = [
  "Une phrase avec du **gras** ici.",
  "Voir [la fiche](https://exemple.fr/a) pour la suite.",
  "Le {{lexique:paillis}} protège le sol.",
  "Un paragraphe écrit\nsur deux lignes de source.",
  "Une phrase simple.",
].join("\n\n");

const eval_ = (selection: string) => {
  const a = analyserSource(SOURCE);
  return evaluerSelection(SOURCE, selection, a);
};

describe("sélection évaluée contre la source (point 1)", () => {
  it("refuse une sélection qui traverse du gras, avec une raison dédiée", () => {
    expect(eval_("phrase avec du gras ici.")).toEqual({ statut: "balisage" });
  });
  it("accepte le bloc entier et envoie son texte SOURCE exact (gras gardé)", () => {
    expect(eval_("Une phrase avec du gras ici.")).toEqual({
      statut: "ok",
      passage: "Une phrase avec du **gras** ici.",
    });
  });
  it("traite un lien : sélection partielle refusée, bloc entier = source", () => {
    expect(eval_("la fiche pour la suite.")).toEqual({ statut: "balisage" });
    expect(eval_("Voir la fiche pour la suite.")).toEqual({
      statut: "ok",
      passage: "Voir [la fiche](https://exemple.fr/a) pour la suite.",
    });
  });
  it("traite un terme de lexique", () => {
    expect(eval_("Le paillis protège")).toEqual({ statut: "balisage" });
    expect(eval_("Le paillis protège le sol.")).toEqual({
      statut: "ok",
      passage: "Le {{lexique:paillis}} protège le sol.",
    });
  });
  it("accepte un paragraphe écrit sur deux lignes dans la source", () => {
    expect(eval_("Un paragraphe écrit sur deux lignes de source.")).toEqual({
      statut: "ok",
      passage: "Un paragraphe écrit sur deux lignes de source.",
    });
  });
  it("accepte une phrase sans balisage, telle quelle", () => {
    expect(eval_("Une phrase simple.")).toEqual({ statut: "ok", passage: "Une phrase simple." });
    expect(eval_("Une phrase avec du").statut).toBe("ok"); // avant le balisage : dans la source telle quelle
  });
  it("un texte absent partout reste « absent »", () => {
    expect(eval_("Rien de tel ici.")).toEqual({ statut: "absent" });
  });
  it("sans analyse, seule la source compte (ancien comportement)", () => {
    expect(evaluerSelection("Un *mot* ici.", "Un mot ici.")).toEqual({ statut: "absent" });
  });
});
