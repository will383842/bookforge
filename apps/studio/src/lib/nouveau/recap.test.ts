import { describe, expect, it } from "vitest";
import { brouillonVide, type Brouillon } from "./brouillon";
import { estimerCout, resumeReponses } from "./recap";

const vide = (): Brouillon => brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001");
const valeur = (b: Brouillon, cle: string): string | undefined =>
  resumeReponses(b).find((l) => l.cle === cle)?.valeur;

describe("récapitulatif : toutes les formes de réponse", () => {
  it("dit « à choisir » pour ce qui manque, sans rien inventer", () => {
    const b = vide();
    expect(valeur(b, "type")).toBe("à choisir");
    expect(valeur(b, "style")).toBe("à choisir");
    expect(valeur(b, "sousTitre")).toBe("aucun");
  });
  it("accorde « histoire » au pluriel", () => {
    expect(valeur({ ...vide(), histoires: ["a"] }, "histoires")).toBe("1 histoire");
    expect(valeur({ ...vide(), histoires: ["a", "b", " "] }, "histoires")).toBe("2 histoires");
  });
  it("Axion-IA : place connue, place manquante, éteint", () => {
    expect(valeur({ ...vide(), axion: { actif: true, place: "fin" } }, "axion")).toMatch(
      /à la fin, dans la page de l'auteur/,
    );
    expect(valeur({ ...vide(), axion: { actif: true, place: null } }, "axion")).toMatch(
      /place à choisir/,
    );
    expect(valeur(vide(), "axion")).toMatch(/Non/);
  });
  it("style d'après un livre : titre et auteur, jamais cités", () => {
    const b = { ...vide(), styleCle: "d-apres-un-livre", styleModele: { titre: "T", auteur: "A" } };
    expect(valeur(b, "style")).toBe("D'après « T », de A (jamais cités dans le livre)");
  });
  it("papier et paiement inconnus : « à choisir »", () => {
    expect(valeur({ ...vide(), formatPapier: "?" }, "papier")).toBe("à choisir");
  });
});

describe("estimation", () => {
  it("reste en centimes entiers même pour une longueur qui ne tombe pas juste", () => {
    const e = estimerCout(12_345);
    expect(Number.isInteger(e.minCentimes) && Number.isInteger(e.maxCentimes)).toBe(true);
  });
});
