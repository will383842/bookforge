import { describe, expect, it } from "vitest";
import { listerFichiers, urlTelechargement } from "./fichiers";

describe("listerFichiers", () => {
  it("garde le nom, l'empreinte donnée et un lien de téléchargement", () => {
    const l = listerFichiers("ex-1", [
      { nom: "Livre numérique", chemin: "publie/livre.epub", empreinte: "a".repeat(64) },
    ]);
    expect(l).toEqual([
      {
        nom: "Livre numérique",
        empreinte: "a".repeat(64),
        empreinteCourte: "aaaaaaaa…aaaaaaaa",
        href: "/livre/ex-1/amazon/fichier?nom=Livre%20num%C3%A9rique",
        type: "epub",
      },
    ]);
  });

  it("empreinte absente : « non mesuré », jamais inventée", () => {
    const l = listerFichiers("ex-1", [{ nom: "Couverture", chemin: "publie/couv.jpg" }]);
    expect(l[0]!.empreinte).toBeNull();
    expect(l[0]!.empreinteCourte).toBe("non mesuré");
  });

  it("ignore une entrée sans nom ou avec un chemin dangereux", () => {
    const l = listerFichiers("ex-1", [
      { nom: "", chemin: "a.epub" },
      { nom: "Mal", chemin: "../secret" },
      { nom: "Bien", chemin: "publie/a.pdf" },
      "pas un objet",
    ]);
    expect(l.map((f) => f.nom)).toEqual(["Bien"]);
  });

  it("l'adresse de téléchargement encode le nom", () => {
    expect(urlTelechargement("l 1", "a&b=c")).toBe("/livre/l%201/amazon/fichier?nom=a%26b%3Dc");
  });
});
