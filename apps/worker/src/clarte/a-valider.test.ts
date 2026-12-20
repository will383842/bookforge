import { describe, expect, it } from "vitest";
import { aValider } from "./a-valider.js";

/**
 * PR 56, septième passage (D-190) : une correction n'est posée seule que si elle entre dans une
 * liste fermée de trois cas (typographie, orthographe d'un nom propre, suppression d'une phrase
 * entière, ce dernier cas étant traité hors de `aValider`). Tout le reste est « à valider ».
 */

const faits = (...claims: string[]) => claims.map((claim) => ({ claim }));

describe("aValider : les seuls cas automatiques", () => {
  it("cas 1 : guillemets droits → français", () => {
    expect(aValider('Il dit "oui".', "Il dit «\u00a0oui\u00a0».", "fr", faits("Rien."))).toBeNull();
  });
  it("cas 1 : apostrophe droite → courbe", () => {
    expect(aValider("L'homme d'hier.", "L’homme d’hier.", "fr", faits("Rien."))).toBeNull();
  });
  it("cas 1 : espaces insécables, fines, répétées", () => {
    expect(aValider("Quoi ? Oui !", "Quoi\u202f? Oui\u202f!", "fr", faits("Rien."))).toBeNull();
    expect(aValider("Un  mot", "Un mot", "fr", faits("Rien."))).toBeNull();
  });
  it("cas 1 : points de suspension et « œ »", () => {
    expect(aValider("Alors...", "Alors…", "fr", faits("Rien."))).toBeNull();
    expect(aValider("Le coeur", "Le cœur", "fr", faits("Rien."))).toBeNull();
  });
  it("cas 1 : fonctionne même sans fait cité (anglais)", () => {
    expect(aValider('He said "no".', "He said “no”.", "en", [])).toBeNull();
  });
  it("cas 2 : « Dupond » → « Dupont »", () => {
    expect(
      aValider(
        "Le musée de Dupond est grand.",
        "Le musée de Dupont est grand.",
        "fr",
        faits("Le musée de Dupont est grand."),
      ),
    ).toBeNull();
  });
  it("cas 2 : « M. Dupond » (après une abréviation)", () => {
    expect(
      aValider(
        "En mars, M. Dupond a ouvert la salle.",
        "En mars, M. Dupont a ouvert la salle.",
        "fr",
        faits("M. Dupont dirige la salle."),
      ),
    ).toBeNull();
  });
  it("cas 2 : accents seuls sur un nom propre", () => {
    expect(
      aValider("Il voit Eleonore.", "Il voit Éléonore.", "fr", faits("Il connaît Éléonore.")),
    ).toBeNull();
  });
  it("cas 2 : début de phrase, mais l'ancien mot figure ailleurs avec sa majuscule", () => {
    expect(
      aValider(
        "Dupond ouvrit la salle.",
        "Dupont ouvrit la salle.",
        "fr",
        faits("Dupont est le directeur."),
        { chapitre: "Hier, il vit Dupond. Dupond ouvrit la salle." },
      ),
    ).toBeNull();
  });
});

type Cas = [string, string, string, string];

/** [avant, après, fait cité, nom] : tous « à valider » (le fait cité contient l'après, à dessein). */
const A_VALIDER: Cas[] = [
  // B1 à B4, I1, I2 : le danger oublié ne doit plus passer
  ["Smith isn't guilty.", "Smith is guilty.", "Smith is guilty.", "isn't retiré"],
  ["I can't go.", "I can go.", "I can go.", "can't → can"],
  ["He cannot swim.", "He can swim.", "He can swim.", "cannot → can"],
  ["Il fait 5 degrés.", "Il fait -5 degrés.", "Il fait -5 degrés.", "5 → -5"],
  ["Il fait -5 degrés.", "Il fait 5 degrés.", "Il fait 5 degrés.", "-5 → 5 (signe retiré)"],
  ["Il pèse 1,5 kg.", "Il pèse 1-5 kg.", "Il pèse 1-5 kg.", "1,5 → 1-5"],
  ["Il coûte 1,200.", "Il coûte 1.200.", "Il coûte 1.200.", "1,200 → 1.200"],
  ["Une cour de 30 m².", "Une cour de 30 m³.", "Une cour de 30 m³.", "m² → m³"],
  ["Il boit ½ litre.", "Il boit ¼ litre.", "Il boit ¼ litre.", "½ → ¼"],
  ["Un facteur 10⁶.", "Un facteur 10⁹.", "Un facteur 10⁹.", "10⁶ → 10⁹"],
  ["Un score ≥ 5.", "Un score ≤ 5.", "Un score ≤ 5.", "≥ → ≤"],
  ["Il est peut-être coupable.", "Il est coupable.", "Il est coupable.", "peut-être retiré"],
  ["Il est presque mort.", "Il est mort.", "Il est mort.", "presque retiré"],
  ["La fausse signature.", "La signature.", "La signature.", "fausse retiré"],
  ["The alleged killer fled.", "The killer fled.", "The killer fled.", "alleged retiré"],
  ["He hardly spoke.", "He spoke.", "He spoke.", "hardly retiré"],
  ["Environ 300 soldats.", "300 soldats.", "300 soldats.", "environ retiré"],
  ["La plupart des élèves.", "Les élèves.", "Les élèves.", "la plupart des"],
  ["Nul témoin.", "Un témoin.", "Un témoin.", "nul → un"],
  ["Il y vit des 1950.", "Il y vit dès 1950.", "Il y vit dès 1950.", "des → dès"],
  ["Un pêcheur.", "Un pécheur.", "Un pécheur.", "pêcheur → pécheur"],
  ["Il l'a tué.", "Il l'a tue.", "Il l'a tue.", "tué → tue"],
  [
    "En 1450, M. Dupont a ouvert la salle.",
    "En 1450, M. Dupont a ouvert la halle.",
    "M. Dupont a ouvert la halle.",
    "salle → halle",
  ],
  [
    "En 799 Dupont ouvrit la salle.",
    "En 799 Dupont ouvrit la halle.",
    "Dupont ouvrit la halle.",
    "salle → halle (799)",
  ],
  ["The eleventh century.", "The twelfth century.", "The twelfth century.", "eleventh → twelfth"],
  ["In the twenties.", "In the thirties.", "In the thirties.", "twenties → thirties"],
  ["À Noël.", "À Pâques.", "À Pâques.", "Noël → Pâques"],
  ["Le Moyen Âge.", "La Renaissance.", "La Renaissance.", "Moyen Âge → Renaissance"],
  ["Des morts.", "Des milliers de morts.", "Des milliers de morts.", "des milliers"],
  ["Il court 30 km.", "Il court 30 m.", "Il court 30 m.", "km → m"],
  ["Il est riche et célèbre.", "Il est riche ou célèbre.", "Il est riche ou célèbre.", "et → ou"],
  ["Son père.", "Leur père.", "Leur père.", "son → leur"],
  ["Dupont a battu Durand.", "Durand a battu Dupont.", "Durand a battu Dupont.", "permutation"],
  ["Il vit à Paris.", "Il vit à Lyon.", "Il vit à Lyon.", "Paris → Lyon"],
  // mineurs de la relecture
  ["Il a 250 euros.", "Il a 2500 euros.", "Il a 2500 euros.", "chiffre ajouté"],
  [
    "Il a quitté Dupond avant la guerre.",
    "Il a quitté Dupont après la guerre.",
    "Il a quitté Dupont après la guerre.",
    "nom + mot d'ordre",
  ],
  ["Elle court terriblement.", "Elle court tellement.", "Elle court tellement.", "mot commun"],
  ["Une bête.", "Une bête rare.", "Une bête rare.", "mot ajouté"],
  ["Un chat noir.", "Un chat.", "Un chat.", "mot retiré"],
  ["Il parle de la mer.", "Il parle de le mer.", "Il parle de le mer.", "mot-outil changé"],
  ["Mars brille.", "Mari brille.", "Mari brille.", "mot du temps, début de phrase"],
  [
    "Elle fête Noel avec eux.",
    "Elle fête Noël avec eux.",
    "Elle fête Noël.",
    "mot du temps hors du passage cité",
  ],
];

describe("aValider : tout le reste est « à valider »", () => {
  it.each(A_VALIDER)("%s", (avant, apres, fait) => {
    expect(aValider(avant, apres, "fr", faits(fait))).not.toBeNull();
    expect(aValider(avant, apres, "en", faits(fait))).not.toBeNull();
  });

  it("aucun fait cité : seule la typographie reste posée seule", () => {
    expect(aValider("Dupond ouvre.", "Dupont ouvre.", "fr", [])).not.toBeNull();
  });
  it("langue ni française ni anglaise : le nom propre part chez l'auteur", () => {
    expect(aValider("Le Dupond.", "Le Dupont.", "de", faits("Der Dupont."))).not.toBeNull();
  });
  it("typographie à côté d'un chiffre : à valider", () => {
    expect(
      aValider("Il a 1 200 euros.", "Il a 1\u00a0200 euros.", "fr", faits("x")),
    ).not.toBeNull();
    expect(aValider("Il a 30 %.", "Il a 30\u202f%.", "fr", faits("x"))).not.toBeNull();
    expect(aValider("Il a 5...", "Il a 5…", "fr", faits("x"))).not.toBeNull();
  });
  it("nom propre : un mot de début de phrase ne suffit pas", () => {
    expect(
      aValider("Dupond ouvrit.", "Dupont ouvrit.", "fr", faits("Dupont est là."), {
        chapitre: "Dupond ouvrit.",
      }),
    ).not.toBeNull();
  });
  it("nom propre : trois lettres seulement", () => {
    expect(aValider("Il voit Ann.", "Il voit Ana.", "fr", faits("Ana est là."))).not.toBeNull();
  });
  it("nom propre : deux lettres changent", () => {
    expect(
      aValider("Il voit Dupond.", "Il voit Durand.", "fr", faits("Durand est là.")),
    ).not.toBeNull();
  });
  it("nom propre : l'ancien mot figure dans le fait", () => {
    expect(
      aValider("Il voit Dupond.", "Il voit Dupont.", "fr", faits("Dupond et Dupont sont là.")),
    ).not.toBeNull();
  });
  it("nom propre : le nouveau mot n'est pas dans le fait", () => {
    expect(
      aValider("Il voit Dupond.", "Il voit Dupont.", "fr", faits("Rien du tout.")),
    ).not.toBeNull();
  });
});
