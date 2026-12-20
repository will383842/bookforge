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

describe("PR 56 cinquième passage, point 1 : le fait subit la même rigueur que le livre", () => {
  const DETAIL = "n'est pas entièrement celle d'un fait";
  const fr = (fait: string, apres = "Ouverte le 5 mai 2021.") =>
    porteDuTemps("Ouverte le 5 mai 2020.", apres, "fr", faits(fait));
  it.each([
    ["plage « du 3 au 5 mai 2021 »", "Le salon s'est tenu du 3 au 5 mai 2021."],
    ["qualificatif « avant »", "Ouverte avant le 5 mai 2021."],
    ["qualificatif « fin »", "Ouverte fin mai 2021."],
    ["« après le »", "Ouverte après le 5 mai 2021."],
    ["« la veille du »", "Ouverte la veille du 5 mai 2021."],
    ["seconde année", "Fermé en 1990, le musée avait ouvert le 5 mai 2021."],
    ["« vers 1985 » dans le fait", "Ouverte le 5 mai 2021, vers 1985."],
  ])("fait refusé comme preuve : %s", (_nom, fait) => {
    expect(fr(fait)).toContain(DETAIL);
  });
  it("plage anglaise « from May 3 to May 5, 2021 »", () => {
    expect(
      porteDuTemps(
        "Opened on May 4, 2020.",
        "Opened on May 5, 2021.",
        "en",
        faits("The fair ran from May 3 to May 5, 2021."),
      ),
    ).toContain(DETAIL);
  });
  it("« en 1250 av. J.-C. » dans le fait ne prouve pas « en 1250 »", () => {
    expect(
      porteDuTemps("Fondée en 1200.", "Fondée en 1250.", "fr", faits("Fondée en 1250 av. J.-C.")),
    ).toContain(DETAIL);
  });
  it("« 1250 BC » dans le fait ne prouve pas « in 1250 »", () => {
    expect(
      porteDuTemps("Founded in 1200.", "Founded in 1250.", "en", faits("Founded 1250 BC.")),
    ).toContain(MSG);
  });
  it("un fait net, sans mot du temps, prouve toujours sa date", () => {
    expect(fr("Le salon a ouvert le 5 mai 2021.")).toBeNull();
  });
});
