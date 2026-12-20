import { describe, expect, it } from "vitest";
import { aValider } from "./a-valider.js";

/**
 * PR 56, huitième passage (D-190) : une correction n'est posée seule que dans deux cas, la
 * typographie et la suppression d'une phrase entière (traitée hors de `aValider`). Tout le reste,
 * noms propres compris, est « à valider ».
 */

describe("aValider : la typographie reste automatique", () => {
  it("guillemets droits → français", () => {
    expect(aValider('Il dit "oui".', "Il dit «\u00a0oui\u00a0».")).toBeNull();
  });
  it("apostrophe droite → courbe", () => {
    expect(aValider("L'homme d'hier.", "L’homme d’hier.")).toBeNull();
  });
  it("espaces insécables, fines, répétées", () => {
    expect(aValider("Quoi ? Oui !", "Quoi\u202f? Oui\u202f!")).toBeNull();
    expect(aValider("Un  mot", "Un mot")).toBeNull();
  });
  it("points de suspension", () => {
    expect(aValider("Alors...", "Alors…")).toBeNull();
  });
  it("sans aucun fait cité (anglais)", () => {
    expect(aValider('He said "no".', "He said “no”.")).toBeNull();
  });
});

type Cas = [string, string, string];

/** [avant, après, nom] : tous « à valider ». */
const A_VALIDER: Cas[] = [
  ["Smith isn't guilty.", "Smith is guilty.", "isn't retiré"],
  ["I can't go.", "I can go.", "can't → can"],
  ["He cannot swim.", "He can swim.", "cannot → can"],
  ["Il fait 5 degrés.", "Il fait -5 degrés.", "5 → -5"],
  ["Il fait -5 degrés.", "Il fait 5 degrés.", "-5 → 5 (signe retiré)"],
  ["Il pèse 1,5 kg.", "Il pèse 1-5 kg.", "1,5 → 1-5"],
  ["Il coûte 1,200.", "Il coûte 1.200.", "1,200 → 1.200"],
  ["Une cour de 30 m².", "Une cour de 30 m³.", "m² → m³"],
  ["Il boit ½ litre.", "Il boit ¼ litre.", "½ → ¼"],
  ["Un facteur 10⁶.", "Un facteur 10⁹.", "10⁶ → 10⁹"],
  ["Un score ≥ 5.", "Un score ≤ 5.", "≥ → ≤"],
  ["Il est peut-être coupable.", "Il est coupable.", "peut-être retiré"],
  ["Il est presque mort.", "Il est mort.", "presque retiré"],
  ["La fausse signature.", "La signature.", "fausse retiré"],
  ["The alleged killer fled.", "The killer fled.", "alleged retiré"],
  ["He hardly spoke.", "He spoke.", "hardly retiré"],
  ["Environ 300 soldats.", "300 soldats.", "environ retiré"],
  ["La plupart des élèves.", "Les élèves.", "la plupart des"],
  ["Nul témoin.", "Un témoin.", "nul → un"],
  ["Il y vit des 1950.", "Il y vit dès 1950.", "des → dès"],
  ["Un pêcheur.", "Un pécheur.", "pêcheur → pécheur"],
  ["Il l'a tué.", "Il l'a tue.", "tué → tue"],
  [
    "En 1450, M. Dupont a ouvert la salle.",
    "En 1450, M. Dupont a ouvert la halle.",
    "salle → halle",
  ],
  ["En 799 Dupont ouvrit la salle.", "En 799 Dupont ouvrit la halle.", "salle → halle (799)"],
  ["The eleventh century.", "The twelfth century.", "eleventh → twelfth"],
  ["In the twenties.", "In the thirties.", "twenties → thirties"],
  ["À Noël.", "À Pâques.", "Noël → Pâques"],
  ["Le Moyen Âge.", "La Renaissance.", "Moyen Âge → Renaissance"],
  ["Des morts.", "Des milliers de morts.", "des milliers"],
  ["Il court 30 km.", "Il court 30 m.", "km → m"],
  ["Il est riche et célèbre.", "Il est riche ou célèbre.", "et → ou"],
  ["Son père.", "Leur père.", "son → leur"],
  ["Dupont a battu Durand.", "Durand a battu Dupont.", "permutation"],
  ["Il vit à Paris.", "Il vit à Lyon.", "Paris → Lyon"],
  ["Oui, bien sûr.", "Oui. bien sûr.", "virgule → point"],
  ["Il a 250 euros.", "Il a 2500 euros.", "chiffre ajouté"],
  ["Elle court terriblement.", "Elle court tellement.", "mot commun"],
  ["Une bête.", "Une bête rare.", "mot ajouté"],
  ["Un chat noir.", "Un chat.", "mot retiré"],
  ["Il parle de la mer.", "Il parle de le mer.", "mot-outil changé"],
  ["Mars brille.", "Mari brille.", "mot du temps, début de phrase"],
  ["Elle fête Noel avec eux.", "Elle fête Noël avec eux.", "accent sur un mot du temps"],
  // PR 56 huitième passage : le nom propre n'est plus jamais automatique
  ["Le musée de Dupond est grand.", "Le musée de Dupont est grand.", "Dupond → Dupont"],
  ["En mars, M. Dupond a ouvert la salle.", "En mars, M. Dupont a ouvert la salle.", "M. Dupond"],
  ["Il voit Eleonore.", "Il voit Éléonore.", "accents sur un nom propre"],
  ["Dupond ouvrit la salle.", "Dupont ouvrit la salle.", "début de phrase"],
  ["— Votre frère.", "— Notre frère.", "tiret de dialogue"],
  ["« Votre frère » dit-il.", "« Notre frère » dit-il.", "guillemet fermant"],
  ["Il voit **Votre** frère.", "Il voit **Notre** frère.", "gras"],
  ["Voir le plan B. Suite.", "Voir le plan C. Suite.", "« plan B. »"],
  ["Au XVIIe siècle.", "Au XVIIIe siècle.", "siècle en chiffres romains"],
  ["Louis XIV régna.", "Louis XV régna.", "roi en chiffres romains"],
  ["Au XIVe siècle.", "Au XVe siècle.", "XIVe → XVe"],
  ["Un Million de morts.", "Un Billion de morts.", "Million → Billion"],
  ["M. Martin vint.", "M. Marlin vint.", "M. Martin"],
  ["Avant la guerre.", "Après la guerre.", "avant → après"],
  ["Built in 1205 BC.", "Built in 1250 BC.", "BC"],
  ["Zehn Jahre später.", "Zehn Jahre früher.", "allemand"],
  ["Le coefficient est bas.", "Le cœfficient est bas.", "oe → œ n'est plus de la typographie"],
  ["The poem is short.", "The pœm is short.", "poem"],
];

describe("aValider : tout le reste est « à valider »", () => {
  it.each(A_VALIDER)("%s → %s (%s)", (avant, apres) => {
    expect(aValider(avant, apres)).not.toBeNull();
  });

  it("typographie à côté d'un chiffre : à valider", () => {
    expect(aValider("Il a 1 200 euros.", "Il a 1\u00a0200 euros.")).not.toBeNull();
    expect(aValider("Il a 30 %.", "Il a 30\u202f%.")).not.toBeNull();
    expect(aValider("Il a 5...", "Il a 5…")).not.toBeNull();
  });
});
