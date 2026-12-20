import { describe, expect, it } from "vitest";
import { aValider } from "./a-valider.js";

const faits = (...claims: string[]) => claims.map((claim) => ({ claim }));

describe("aValider : ce qui reste automatique", () => {
  it("un nom propre corrigé d'après le fait cité", () => {
    expect(
      aValider("Le musée Dupond est grand.", "Le musée Dupont est grand.", "fr", [
        ...faits("Le musée Dupont est grand."),
      ]),
    ).toBeNull();
  });
  it("un nom propre corrigé dans une phrase qui parle du temps", () => {
    expect(
      aValider(
        "Dupond a ouvert la salle en mars.",
        "Dupont a ouvert la salle en mars.",
        "fr",
        faits("Le directeur est M. Dupont."),
      ),
    ).toBeNull();
  });
  it("un terme du fait cité, hors phrase du temps (anglais)", () => {
    expect(
      aValider(
        "The museum has a big hall.",
        "The museum has a vast hall.",
        "en",
        faits("A vast hall."),
      ),
    ).toBeNull();
  });
  it("accents seuls : typographie", () => {
    expect(aValider("Etat de Paris.", "État de Paris.", "fr", faits("Rien."))).toBeNull();
  });
});

const CAS: [string, string, string, string, string][] = [
  // [avant, après, fait cité, langue, nom]
  ["Imprimé en 1450.", "Imprimé en 1500.", "Tiré en 1500 exemplaires.", "fr", "année / tirage"],
  ["Le 4 mai.", "Le 5 mai.", "Du lundi 3 au mercredi 5 mai 2021.", "fr", "jour d'un intervalle"],
  [
    "Opened in March 2019.",
    "Opened in March 2021.",
    "It opened before March 2021.",
    "en",
    "before",
  ],
  ["Built in 1205.", "Built in 1250.", "Built in 1250 BC.", "en", "BC"],
  ["Built in 1205.", "Built in 1250.", "Built in 1250 B.C.", "en", "B.C."],
  ["Built in 1205.", "Built in 1250.", "Built in 1250 BCE.", "en", "BCE"],
  ["Built in 1205.", "Built in 1250.", "Built en -1250.", "en", "signe moins"],
  [
    "Deux ans et demi plus tard.",
    "Deux ans et demi plus tôt.",
    "Deux ans et demi plus tôt.",
    "fr",
    "plus tard",
  ],
  ["Ten years or so later.", "Ten years or so earlier.", "Ten years or so earlier.", "en", "later"],
  [
    "Une dizaine de longues années.",
    "Une trentaine de longues années.",
    "Une trentaine de longues années.",
    "fr",
    "dizaine",
  ],
  [
    "Elle n'a pas ouvert en mars 2021.",
    "Elle n'a jamais ouvert en mars 2021.",
    "Jamais ouvert en mars 2021.",
    "fr",
    "négation",
  ],
  ["Bulletin 4 (mars 2021).", "Bulletin 5 (mars 2021).", "Bulletin 5.", "fr", "numéro"],
  ["Du 3 au 2021-03-04.", "Du 3 au 2021-03-05.", "2021-03-05.", "fr", "date ISO"],
  ["Né en 799.", "Né en 800.", "Né en 800.", "fr", "799"],
  [
    "En mil neuf cent douze.",
    "En mil neuf cent treize.",
    "mil neuf cent treize.",
    "fr",
    "romain en lettres",
  ],
  ["Il faut 2 h.", "Il faut 3 h.", "3 h.", "fr", "heures"],
  ["Il faut 90 min.", "Il faut 95 min.", "95 min.", "fr", "minutes"],
  ["Après trois nuits.", "Après cinq nuits.", "cinq nuits.", "fr", "nuits"],
  ["Un quinquennat.", "Un septennat.", "Un septennat.", "fr", "quinquennat"],
  ["Zehn Jahre später.", "Zehn Jahre früher.", "früher.", "de", "allemand"],
  ["Elle compte 30 salles.", "Elle compte 40 salles.", "40 salles.", "fr", "quantité"],
  ["Au XIVe siècle.", "Au XVe siècle.", "XVe siècle.", "fr", "romain"],
  ["Coûte 30 €.", "Coûte 40 €.", "40 € coûte.", "fr", "symbole"],
  ["Avant la guerre.", "Après la guerre.", "Après la guerre.", "fr", "avant/après"],
  ["Le musée est ouvert.", "Le musée est ouvert mardi.", "ouvert mardi.", "fr", "jour ajouté"],
];

describe("aValider : les contre-exemples des passages précédents rendent « à valider »", () => {
  it.each(CAS)("%s → %s (fait « %s »)", (avant, apres, fait, langue) => {
    expect(aValider(avant, apres, langue, faits(fait))).not.toBeNull();
  });
});

describe("aValider : chaque condition du point 1 de D-190", () => {
  it("1. un nombre ou un mot du temps change", () => {
    expect(aValider("Il a 3 sœurs.", "Il a 4 sœurs.", "fr", faits("4 sœurs."))).not.toBeNull();
    expect(aValider("C'est hier.", "C'est demain.", "fr", faits("demain."))).not.toBeNull();
  });
  it("2. une phrase du temps ne change que par un nom propre", () => {
    expect(
      aValider(
        "Il a ouvert en mars la salle.",
        "Il a ouvert en mars la halle.",
        "fr",
        faits("La halle."),
      ),
    ).not.toBeNull();
    expect(
      aValider("Il a ouvert la salle.", "Il a ouvert la halle.", "fr", faits("La halle.")),
    ).toBeNull();
  });
  it("3. un mot ajouté plein absent du fait", () => {
    expect(aValider("Une salle.", "Une immense salle.", "fr", faits("Une salle."))).not.toBeNull();
    expect(
      aValider("Une salle.", "Une immense salle.", "fr", faits("Une immense salle.")),
    ).toBeNull();
  });
  it("4. un mot d'ordre ou de négation, même présent dans le fait", () => {
    expect(
      aValider("Il n'a pas parlé.", "Il n'a jamais parlé.", "fr", faits("Il n'a jamais parlé.")),
    ).not.toBeNull();
    expect(aValider("He did it.", "He did not.", "en", faits("He did not."))).not.toBeNull();
  });
  it("5. aucun fait cité, ou autre langue que le français et l'anglais", () => {
    expect(aValider("Dupond.", "Dupont.", "fr", [])).not.toBeNull();
    expect(aValider("Dupond.", "Dupont.", "de", faits("Dupont."))).not.toBeNull();
  });
});
