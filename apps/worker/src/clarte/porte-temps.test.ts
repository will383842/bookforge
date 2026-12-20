import { describe, expect, it } from "vitest";
import { porteDuTemps } from "./porte-temps.js";

const MSG = "date ou durée à vérifier à la main";
const faits = (...claims: string[]) => claims.map((claim) => ({ claim }));

describe("porteDuTemps : une fonction pure, une seule forme acceptée", () => {
  it("rend null pour une date canonique remplacée par la date exacte d'un fait", () => {
    expect(
      porteDuTemps(
        "Ouverte le 3 mars 2021.",
        "Ouverte le 4 mars 2021.",
        "fr",
        faits("Ouverte le 4 mars 2021."),
      ),
    ).toBeNull();
  });
  it("rend null quand la ligne ne change pas", () => {
    expect(porteDuTemps("Ouverte le 3 mars 2021.", "Ouverte le 3 mars 2021.", "fr", [])).toBeNull();
  });
  it("rend le motif quand la date n'est dans aucun fait", () => {
    expect(
      porteDuTemps("Ouverte le 3 mars 2021.", "Ouverte le 5 mars 2021.", "fr", faits("Rien.")),
    ).toContain(MSG);
  });
  it("refuse deux blocs, même si chaque date est dans un fait", () => {
    expect(
      porteDuTemps(
        "Ouverte le 3 mars 2020.",
        "Ouverte le 4 mars 2021.",
        "fr",
        faits("Ouverte le 4 mars 2021."),
      ),
    ).toContain(MSG);
  });
  it("refuse quand un mot du temps touche la date (deux mots de chaque côté)", () => {
    expect(
      porteDuTemps(
        "Ouverte depuis le 3 mars 2021.",
        "Ouverte depuis le 4 mars 2021.",
        "fr",
        faits("Le 4 mars 2021."),
      ),
    ).toContain(MSG);
  });
  it("refuse un fait dont la date est lisible de deux façons", () => {
    expect(
      porteDuTemps(
        "Opened on May 5, 2020.",
        "Opened on April 3, 2021.",
        "en",
        faits("03/04/2021."),
      ),
    ).toContain(MSG);
  });
  it("refuse un fait qui contient deux dates", () => {
    expect(
      porteDuTemps(
        "Ouverte le 3 mars 2020.",
        "Ouverte le 4 mars 2021.",
        "fr",
        faits("Ouverte le 4 mars 2021, fermée le 9 juin 2025."),
      ),
    ).toContain(MSG);
  });
  it("sans mot du temps : un nombre ajouté doit être suivi du même mot dans un fait", () => {
    expect(
      porteDuTemps("Il a 1500 élèves.", "Il a 1950 élèves.", "fr", faits("1950 élèves.")),
    ).toBeNull();
    expect(
      porteDuTemps("Il a 1500 élèves.", "Il a 1950 profs.", "fr", faits("1950 élèves.")),
    ).toContain(MSG);
  });
  it("les dates inchangées gardent leurs deux mots voisins", () => {
    expect(
      porteDuTemps(
        "Il ouvrit à Lyon, le 3 mars 2021.",
        "Il ouvrit à Lyon, ce 3 mars 2021.",
        "fr",
        [],
      ),
    ).toContain(MSG);
  });
});
