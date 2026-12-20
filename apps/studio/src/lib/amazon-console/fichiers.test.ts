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

  it("sans empreinte valide : l'entrée est ignorée, jamais « non mesuré » (le contrat l'exige)", () => {
    const l = listerFichiers("ex-1", [
      { nom: "Couverture", chemin: "publie/couv.jpg" },
      { nom: "Courte", chemin: "publie/c.jpg", empreinte: "abc" },
      { nom: "Bonne", chemin: "publie/b.jpg", empreinte: "b".repeat(64) },
    ]);
    expect(l.map((f) => f.nom)).toEqual(["Bonne"]);
    expect(l[0]!.empreinte).toBe("b".repeat(64));
  });

  it("ignore une entrée sans nom ou avec un chemin dangereux", () => {
    const l = listerFichiers("ex-1", [
      { nom: "", chemin: "a.epub", empreinte: "a".repeat(64) },
      { nom: "Mal", chemin: "../secret", empreinte: "a".repeat(64) },
      { nom: "Bien", chemin: "publie/a.pdf", empreinte: "a".repeat(64) },
      "pas un objet",
    ]);
    expect(l.map((f) => f.nom)).toEqual(["Bien"]);
  });

  it("l'adresse de téléchargement encode le nom", () => {
    expect(urlTelechargement("l 1", "a&b=c")).toBe("/livre/l%201/amazon/fichier?nom=a%26b%3Dc");
  });
});
