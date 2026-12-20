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
  it("refuse un fait qui contient deux dates : on ne change qu'un morceau, le détail le dit", () => {
    const refus = porteDuTemps(
      "Ouverte le 3 mars 2021.",
      "Ouverte le 4 mars 2021.",
      "fr",
      faits("Ouverte le 4 mars 2021, fermée le 9 juin 2025."),
    );
    expect(refus).toContain(MSG);
    expect(refus).toContain("n'est pas entièrement celle d'un fait qui ne contient qu'une date");
  });
  it("sans mot du temps : un nombre ajouté doit être suivi du même mot dans un fait", () => {
    expect(
      porteDuTemps("Il a 500 élèves.", "Il a 950 élèves.", "fr", faits("950 élèves.")),
    ).toBeNull();
    expect(
      porteDuTemps("Il a 500 élèves.", "Il a 950 profs.", "fr", faits("950 élèves.")),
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

describe("PR 56 cinquième passage, point 2 : 1000 à 2100 sans séparateur est une année", () => {
  it.each([
    ["de 1914 à 1917", "Il a servi de 1914 à 1917.", "Il a servi de 1914 à 1919.", "1919", "fr"],
    [
      "from 1914 to 1917",
      "He served from 1914 to 1917.",
      "He served from 1914 to 1919.",
      "1919",
      "en",
    ],
    [
      "entre 1850 et 1860,",
      "Né entre 1850 et 1860, il part.",
      "Né entre 1850 et 1865, il part.",
      "1865",
      "fr",
    ],
    [
      "La Constitution de 1958",
      "La Constitution de 1958 pose.",
      "La Constitution de 1962 pose.",
      "1962",
      "fr",
    ],
    [
      "tiré en 1500 exemplaires",
      "Tiré à 1500 exemplaires.",
      "Tiré à 2000 exemplaires.",
      "2000 exemplaires",
      "fr",
    ],
    [
      "1500 élèves vers 1950 élèves",
      "Elle compte 1500 élèves.",
      "Elle compte 1950 élèves.",
      "1950 élèves",
      "fr",
    ],
  ])("refuse : %s", (_nom, avant, apres, fait, langue) => {
    expect(porteDuTemps(avant, apres, langue, faits(`${fait}.`))).toContain(MSG);
  });
  it("refuse une quantité dont le mot suivant est vide (point, fin de texte)", () => {
    expect(porteDuTemps("Il en a 15.", "Il en a 16.", "fr", faits("Il en a 16."))).toContain(MSG);
    expect(porteDuTemps("Il en a 15", "Il en a 16", "fr", faits("Il en a 16"))).toContain(MSG);
  });
  it("une quantité de moins de quatre chiffres, même mot, reste acceptée", () => {
    expect(
      porteDuTemps(
        "Elle compte 150 élèves.",
        "Elle compte 195 élèves.",
        "fr",
        faits("195 élèves."),
      ),
    ).toBeNull();
    expect(
      porteDuTemps(
        "Elle compte 2 500 élèves.",
        "Elle compte 2 950 élèves.",
        "fr",
        faits("2 950 élèves."),
      ),
    ).toBeNull();
  });
});

describe("PR 56 cinquième passage, point 3 : tout mot du temps gèle son voisinage", () => {
  it.each([
    ["Dix ans plus tard", "Dix ans plus tard, il part.", "Dix ans plus tôt, il part.", "fr"],
    ["Two years later", "Two years later, he left.", "Two years earlier, he left.", "en"],
    [
      "une dizaine d'années",
      "Il y est resté une dizaine d'années.",
      "Il y est resté une vingtaine d'années.",
      "fr",
    ],
    [
      "une dizaine de jours",
      "Il est resté une dizaine de jours.",
      "Il est resté une quinzaine de jours.",
      "fr",
    ],
  ])("refuse : %s", (_nom, avant, apres, langue) => {
    expect(porteDuTemps(avant, apres, langue, [])).toContain(MSG);
  });
  it("un mot loin de tout mot du temps reste corrigeable", () => {
    expect(
      porteDuTemps(
        "Dupont a fondé à Lyon une école longtemps célèbre, puis après un détour il s'est tu.",
        "Dupont a fondé à Paris une école longtemps célèbre, puis après un détour il s'est tu.",
        "fr",
        [],
      ),
    ).toBeNull();
  });
});

describe("PR 56 cinquième passage, point 4 : lexique du temps élargi", () => {
  it.each([
    ["yesterday", "She left yesterday, quietly.", "She left tomorrow, quietly.", "en"],
    ["tomorrow", "Il part demain, sans bruit.", "Il part tomorrow, sans bruit.", "fr"],
    ["matin", "Il part le matin, très tôt.", "Il part le soir, très tôt.", "fr"],
    ["minuit", "Il part à minuit, très tôt.", "Il part à midi, très tôt.", "fr"],
    [
      "morning",
      "He left in the morning, quite early.",
      "He left in the evening, quite early.",
      "en",
    ],
    ["midnight", "He left at midnight, quite early.", "He left at noon, quite early.", "en"],
    ["récemment", "Il est parti récemment, sans bruit.", "Il est parti jadis, sans bruit.", "fr"],
    ["recently", "He left recently, without noise.", "He left jadis, without noise.", "en"],
    [
      "heures",
      "Il a attendu deux heures, sans bruit.",
      "Il a attendu deux minutes, sans bruit.",
      "fr",
    ],
    [
      "minutes",
      "Il a attendu des minutes, sans bruit.",
      "Il a attendu des secondes, sans bruit.",
      "fr",
    ],
    ["hours", "He waited for hours, without noise.", "He waited for minutes, without noise.", "en"],
    ["seconds", "He waited seconds, without noise.", "He waited hours, without noise.", "en"],
  ])("un mot changé à côté de « %s » est refusé", (_nom, avant, apres, langue) => {
    expect(porteDuTemps(avant, apres, langue, [])).toContain(MSG);
  });
});
