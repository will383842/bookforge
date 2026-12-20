import { describe, expect, it } from "vitest";
import { chercherInspirations } from "./inspiration.js";

const t = (texte: string, ou = "chapitre 1") => [{ ou, texte }];

describe("chercherInspirations", () => {
  it("liste de noms indéfinie : non fait", () => {
    expect(chercherInspirations(t("Du texte."), undefined).etat).toBe("non_fait");
  });

  it("liste vide : réussi, rien à chercher", () => {
    const r = chercherInspirations(t("Du texte."), []);
    expect(r.etat).toBe("reussi");
    expect(r.detail).toBe("aucun nom à chercher");
  });

  it("aucun texte : non fait, jamais réussi", () => {
    expect(chercherInspirations([], ["Jean Dupont"]).etat).toBe("non_fait");
    expect(chercherInspirations([], []).etat).toBe("non_fait");
  });

  it("trouve un nom malgré la casse et les accents", () => {
    const r = chercherInspirations(t("Comme disait RENÉ Dupré."), ["René Dupré"]);
    expect(r.etat).toBe("echoue");
    expect(r.trouves).toEqual([{ nom: "René Dupré", ou: "chapitre 1" }]);
  });

  it("apostrophe courbe ou droite", () => {
    const r = chercherInspirations(t("Chez d’Artagnan, tout va bien."), ["d'Artagnan"]);
    expect(r.etat).toBe("echoue");
  });

  it("nom coupé par un retour à la ligne", () => {
    const r = chercherInspirations(t("Selon Jean\nDupont, oui."), ["Jean Dupont"]);
    expect(r.etat).toBe("echoue");
  });

  it("« Marc » absent de « marché » (mots entiers)", () => {
    const r = chercherInspirations(t("Le marché ouvre tôt."), ["Marc"]);
    expect(r.etat).toBe("reussi");
    expect(r.trouves).toEqual([]);
  });

  it("nom présent seulement dans la quatrième pièce", () => {
    const textes = [
      { ou: "a", texte: "Rien." },
      { ou: "b", texte: "Rien." },
      { ou: "c", texte: "Rien." },
      { ou: "d", texte: "Voir Jean Dupont." },
    ];
    const r = chercherInspirations(textes, ["Jean Dupont"]);
    expect(r.etat).toBe("echoue");
    expect(r.trouves).toEqual([{ nom: "Jean Dupont", ou: "d" }]);
  });

  it("nom contenant des caractères spéciaux de regex", () => {
    const r = chercherInspirations(t("Voir J.R. (Bob) Smith."), ["J.R. (Bob) Smith"]);
    expect(r.etat).toBe("echoue");
    expect(chercherInspirations(t("Voir JxR Bob Smith."), ["J.R. (Bob) Smith"]).etat).toBe(
      "reussi",
    );
  });

  it("nom vide ignoré", () => {
    expect(chercherInspirations(t("Du texte."), ["  "]).etat).toBe("reussi");
  });

  it("textes tous vides : non fait, jamais réussi", () => {
    const r = chercherInspirations(
      [
        { ou: "a", texte: "" },
        { ou: "b", texte: "  \n " },
      ],
      ["Jean Dupont"],
    );
    expect(r.etat).toBe("non_fait");
    expect(chercherInspirations(t(""), []).etat).toBe("non_fait");
  });

  it("un texte vide parmi d'autres non vides : recherche faite", () => {
    const textes = [
      { ou: "a", texte: "" },
      { ou: "b", texte: "Voir Jean Dupont." },
    ];
    expect(chercherInspirations(textes, ["Jean Dupont"]).etat).toBe("echoue");
    expect(chercherInspirations(textes, ["Paul Durand"]).etat).toBe("reussi");
  });

  it("tirets unifiés : trait d'union, insécable, demi-cadratin entre lettres", () => {
    for (const tiret of ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2212"]) {
      expect(chercherInspirations(t(`Voir Jean${tiret}Paul.`), ["Jean-Paul"]).etat).toBe("echoue");
      expect(chercherInspirations(t("Voir Jean-Paul."), [`Jean${tiret}Paul`]).etat).toBe("echoue");
    }
  });

  it("« œ » = « oe », « æ » = « ae »", () => {
    expect(chercherInspirations(t("Voir Mme Cœur."), ["Mme Coeur"]).etat).toBe("echoue");
    expect(chercherInspirations(t("Voir Mme Coeur."), ["Mme Cœur"]).etat).toBe("echoue");
    expect(chercherInspirations(t("Voir Œdipe."), ["Oedipe"]).etat).toBe("echoue");
    expect(chercherInspirations(t("Voir Æthelstan."), ["Aethelstan"]).etat).toBe("echoue");
  });

  it("« Marc » dans « Marc-Antoine » n'est pas une alerte ; « Marc » seul l'est", () => {
    expect(chercherInspirations(t("Voir Marc-Antoine."), ["Marc"]).etat).toBe("reussi");
    expect(chercherInspirations(t("Voir Jean-Marc."), ["Marc"]).etat).toBe("reussi");
    expect(chercherInspirations(t("Voir Marc - un ami."), ["Marc"]).etat).toBe("echoue");
    expect(chercherInspirations(t("Voir Marc, un ami."), ["Marc"]).etat).toBe("echoue");
  });

  it("« Jean Paul » et « Jean-Paul » sont le même nom", () => {
    expect(chercherInspirations(t("Voir Jean Paul."), ["Jean-Paul"]).etat).toBe("echoue");
    expect(chercherInspirations(t("Voir Jean-Paul."), ["Jean Paul"]).etat).toBe("echoue");
  });
});
