import { describe, expect, it } from "vitest";
import {
  arretPrioritaire,
  chapitresVisibles,
  choisirVague,
  groupeDuChapitre,
  groupesDeChapitres,
  TAILLE_GROUPE,
  type Arret,
} from "./groupes.js";

describe("groupesDeChapitres", () => {
  it("la taille d'un groupe est trois", () => {
    expect(TAILLE_GROUPE).toBe(3);
  });

  it.each([
    [1, []],
    [2, [[2]]],
    [4, [[2, 3, 4]]],
    [5, [[2, 3, 4], [5]]],
    [11, [[2, 3, 4], [5, 6, 7], [8, 9, 10], [11]]],
  ])("total %i", (total, attendu) => {
    const groupes = groupesDeChapitres(total);
    expect(groupes.map((g) => [...g.chapitres])).toEqual(attendu);
    expect(groupes.map((g) => g.numero)).toEqual(attendu.map((_, i) => i + 1));
  });

  it("refuse un total invalide", () => {
    for (const mauvais of [0, -1, 1.5, Number.NaN, Infinity]) {
      expect(() => groupesDeChapitres(mauvais)).toThrow(RangeError);
    }
  });
});

describe("groupeDuChapitre", () => {
  it("le chapitre 1 n'a pas de groupe", () => {
    expect(groupeDuChapitre(1, 11)).toBeUndefined();
  });
  it("trouve le groupe d'un chapitre", () => {
    expect(groupeDuChapitre(4, 11)?.numero).toBe(1);
    expect(groupeDuChapitre(5, 11)?.numero).toBe(2);
    expect(groupeDuChapitre(11, 11)?.chapitres).toEqual([11]);
  });
  it("hors du livre : pas de groupe", () => {
    expect(groupeDuChapitre(12, 11)).toBeUndefined();
    expect(groupeDuChapitre(0, 11)).toBeUndefined();
  });
});

describe("chapitresVisibles", () => {
  it("tout ce qui précède le groupe du chapitre, pas son rang", () => {
    expect(chapitresVisibles(3, 11)).toEqual([1]);
    expect(chapitresVisibles(2, 11)).toEqual([1]);
    expect(chapitresVisibles(4, 11)).toEqual([1]);
    expect(chapitresVisibles(6, 11)).toEqual([1, 2, 3, 4]);
    expect(chapitresVisibles(11, 11)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("le chapitre 1 ne voit rien", () => {
    expect(chapitresVisibles(1, 11)).toEqual([]);
  });
  it("refuse un chapitre ou un total invalide", () => {
    expect(() => chapitresVisibles(0, 11)).toThrow(RangeError);
    expect(() => chapitresVisibles(12, 11)).toThrow(RangeError);
    expect(() => chapitresVisibles(2.5, 11)).toThrow(RangeError);
    expect(() => chapitresVisibles(2, 0)).toThrow(RangeError);
  });
});

describe("choisirVague", () => {
  const pretes = ["E2:chapitre:2", "E3:chapitre:3", "E4:chapitre:4", "TRIBUNAL:chapitre:5"];

  it("liste vide : rien", () => {
    expect(choisirVague([], 11, 3)).toEqual([]);
  });
  it("largeur 1 : une seule étape", () => {
    expect(choisirVague(pretes, 11, 1)).toEqual(["E2:chapitre:2"]);
  });
  it("largeur 3 : le même groupe, dans l'ordre reçu", () => {
    expect(choisirVague(pretes, 11, 3)).toEqual([
      "E2:chapitre:2",
      "E3:chapitre:3",
      "E4:chapitre:4",
    ]);
  });
  it("largeur 2 : s'arrête à la largeur", () => {
    expect(choisirVague(pretes, 11, 2)).toHaveLength(2);
  });
  it("jamais deux groupes mélangés", () => {
    const v = choisirVague(["E2:chapitre:4", "E2:chapitre:5", "E2:chapitre:6"], 11, 3);
    expect(v).toEqual(["E2:chapitre:4"]);
  });
  it("jamais deux étapes du même chapitre", () => {
    const v = choisirVague(["E2:chapitre:2", "E3:chapitre:2", "TRIBUNAL:chapitre:3"], 11, 3);
    expect(v).toEqual(["E2:chapitre:2", "TRIBUNAL:chapitre:3"]);
  });
  it("une étape hors groupe part seule", () => {
    expect(choisirVague(["PASSAGES", "E2:chapitre:2"], 11, 3)).toEqual(["PASSAGES"]);
    expect(choisirVague(["E2:chapitre:1", "E2:chapitre:2"], 11, 3)).toEqual(["E2:chapitre:1"]);
  });
  it("une clé avec suffixe ou langue part seule", () => {
    expect(choisirVague(["E2:chapitre:2:en", "E2:chapitre:3"], 11, 3)).toEqual([
      "E2:chapitre:2:en",
    ]);
    expect(choisirVague(["E2:chapitre:2:partie:1", "E2:chapitre:3"], 11, 3)).toEqual([
      "E2:chapitre:2:partie:1",
    ]);
  });
  it("les clés étrangères derrière la première sont ignorées", () => {
    expect(choisirVague(["E2:chapitre:2", "E5:chapitre:3", "E3:chapitre:3:fr"], 11, 3)).toEqual([
      "E2:chapitre:2",
    ]);
  });
  it("chapitre au-delà du livre : seul", () => {
    expect(choisirVague(["E2:chapitre:12", "E2:chapitre:13"], 11, 3)).toEqual(["E2:chapitre:12"]);
  });
  it("n'altère pas l'entrée", () => {
    const copie = [...pretes];
    choisirVague(pretes, 11, 3);
    expect(pretes).toEqual(copie);
  });
  it("refuse une largeur ou un total invalide", () => {
    for (const mauvais of [0, -1, 1.5, Number.NaN]) {
      expect(() => choisirVague(pretes, 11, mauvais)).toThrow(RangeError);
      expect(() => choisirVague(pretes, mauvais, 3)).toThrow(RangeError);
    }
  });
});

describe("arretPrioritaire", () => {
  it("aucun arrêt : rien", () => {
    expect(arretPrioritaire([])).toBeUndefined();
  });
  it("argent, puis question, puis attente", () => {
    expect(arretPrioritaire(["attente", "question"])).toBe("question");
    expect(arretPrioritaire(["question", "argent"])).toBe("argent");
    expect(arretPrioritaire(["attente"])).toBe("attente");
  });
  it("les six ordres des trois arrêts donnent le même choix", () => {
    const ordres: Arret[][] = [
      ["argent", "question", "attente"],
      ["argent", "attente", "question"],
      ["question", "argent", "attente"],
      ["question", "attente", "argent"],
      ["attente", "argent", "question"],
      ["attente", "question", "argent"],
    ];
    for (const o of ordres) expect(arretPrioritaire(o)).toBe("argent");
  });
});
