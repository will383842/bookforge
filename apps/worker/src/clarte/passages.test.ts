import { describe, expect, it } from "vitest";
import {
  MOTS_PAR_BORD,
  chapitreDuReproche,
  couturesDuGroupe,
  texteDesCoutures,
  type ChapitreLu,
  type Couture,
} from "./passages.js";

/** `n` mots numérotés `prefixe1 prefixe2 …`, sans aucun texte réel. */
function mots(prefixe: string, n: number): string {
  return Array.from({ length: n }, (_, i) => `${prefixe}${i + 1}`).join(" ");
}

const chap = (position: number, texte: string): ChapitreLu => ({
  position,
  titre: `Titre ${position}`,
  texte,
});

const long = (position: number): ChapitreLu => chap(position, mots(`c${position}m`, 700));

describe("couturesDuGroupe", () => {
  it("expose 300 mots par bord", () => {
    expect(MOTS_PAR_BORD).toBe(300);
  });

  it("le groupe 2,3,4 contrôle 1→2, 2→3 et 3→4 (la couture avec le groupe précédent compte)", () => {
    const r = couturesDuGroupe([long(1), long(2), long(3), long(4)], [2, 3, 4]);
    expect(r.manquantes).toEqual([]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
  });

  it("le groupe 1,2,3 n'a pas de couture avant le chapitre 1", () => {
    const r = couturesDuGroupe([long(1), long(2), long(3)], [1, 2, 3]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([
      [1, 2],
      [2, 3],
    ]);
    expect(r.manquantes).toEqual([]);
  });

  it("prend 300 mots de fin et 300 mots de début", () => {
    const r = couturesDuGroupe([long(1), long(2)], [2]);
    const c = r.coutures[0] as Couture;
    expect(c.fin.split(/\s+/)).toHaveLength(300);
    expect(c.fin.startsWith("c1m401 ")).toBe(true);
    expect(c.fin.endsWith(" c1m700")).toBe(true);
    expect(c.debut.split(/\s+/)).toHaveLength(300);
    expect(c.debut.startsWith("c2m1 ")).toBe(true);
    expect(c.debut.endsWith(" c2m300")).toBe(true);
  });

  it("numérote par POSITION, jamais par rang : le chapitre 3 absent ne décale rien", () => {
    // Positions reçues 1, 2, 4, 5. Par rang, 4 serait lu comme « chapitre 3 ».
    const r = couturesDuGroupe([long(1), long(2), long(4), long(5)], [4, 5]);
    expect(r.manquantes).toEqual([{ de: 3, vers: 4 }]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([[4, 5]]);
    const c = r.coutures[0] as Couture;
    expect(c.fin.startsWith("c4m401")).toBe(true);
    expect(c.debut.startsWith("c5m1 ")).toBe(true);
  });

  it("chapitre 3 absent du groupe 2,3,4 : deux paires manquantes, la couture 1→2 reste", () => {
    const r = couturesDuGroupe([long(1), long(2), long(4)], [2, 3, 4]);
    expect(r.manquantes).toEqual([
      { de: 2, vers: 3 },
      { de: 3, vers: 4 },
    ]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([[1, 2]]);
  });

  it("chapitre précédant le groupe absent : la paire est manquante", () => {
    const r = couturesDuGroupe([long(2), long(3)], [2, 3]);
    expect(r.manquantes).toEqual([{ de: 1, vers: 2 }]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([[2, 3]]);
  });

  it("reçoit les chapitres en désordre et rend des coutures triées par position", () => {
    const r = couturesDuGroupe([long(4), long(2), long(1), long(3)], [4, 2, 3]);
    expect(r.coutures.map((c) => [c.de, c.vers])).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
  });

  it("un chapitre de moins de 300 mots est donné en entier, des deux côtés", () => {
    const court = chap(1, mots("a", 40));
    const suite = chap(2, mots("b", 12));
    const c = couturesDuGroupe([suite, court], [2]).coutures[0] as Couture;
    expect(c.fin).toBe(mots("a", 40));
    expect(c.debut).toBe(mots("b", 12));
  });

  it("garde les retours à la ligne du texte à l'intérieur du bord", () => {
    const texte = `${mots("x", 298)}\n\nPremier mot du bas\nDernier`;
    const c = couturesDuGroupe([chap(1, texte), chap(2, "Suite.\n\nAutre ligne.")], [2])
      .coutures[0] as Couture;
    expect(c.fin).toContain("\n\nPremier mot du bas\nDernier");
    expect(c.debut).toBe("Suite.\n\nAutre ligne.");
  });

  it("ne modifie pas ses entrées", () => {
    const chapitres = [long(2), long(1)];
    const groupe = [2];
    const avant = JSON.stringify([chapitres, groupe]);
    couturesDuGroupe(chapitres, groupe);
    expect(JSON.stringify([chapitres, groupe])).toBe(avant);
  });

  it("groupe vide ou sans chapitre : rien, sans exception", () => {
    expect(couturesDuGroupe([], [])).toEqual({ coutures: [], manquantes: [] });
    expect(couturesDuGroupe([long(1)], [1])).toEqual({ coutures: [], manquantes: [] });
  });

  it("un doublon dans le groupe ne double pas la couture", () => {
    const r = couturesDuGroupe([long(1), long(2)], [2, 2]);
    expect(r.coutures).toHaveLength(1);
  });
});

describe("texteDesCoutures", () => {
  it("rend une chaîne vide sans couture", () => {
    expect(texteDesCoutures([])).toBe("");
  });

  it("numérote chaque couture par position et sépare les paires", () => {
    const coutures = couturesDuGroupe([long(4), long(5), long(6)], [5, 6]).coutures;
    const t = texteDesCoutures(coutures);
    expect(t).toContain("Couture 4 → 5");
    expect(t).toContain("Couture 5 → 6");
    expect(t).toContain("c4m700");
    expect(t).toContain("c5m1 ");
    expect(t.indexOf("Couture 4 → 5")).toBeLessThan(t.indexOf("Couture 5 → 6"));
  });

  it("est déterministe", () => {
    const coutures = couturesDuGroupe([long(1), long(2)], [2]).coutures;
    expect(texteDesCoutures(coutures)).toBe(texteDesCoutures(coutures));
  });
});

describe("chapitreDuReproche", () => {
  const corps = (position: number, debut: string, fin: string): ChapitreLu =>
    chap(position, `${debut} ${mots(`m${position}x`, 700)} ${fin}`);

  function coutures(chapitres: ChapitreLu[], groupe: number[]): Couture[] {
    return couturesDuGroupe(chapitres, groupe).coutures;
  }

  it("rend le chapitre dont le bord contient la citation", () => {
    const chapitres = [
      corps(1, "Ouverture un", "Clôture un"),
      corps(2, "Ouverture deux", "Clôture deux"),
      corps(3, "Ouverture trois", "Clôture trois"),
    ];
    const cs = coutures(chapitres, [2, 3]);
    expect(chapitreDuReproche("Clôture deux", cs, [2, 3])).toEqual({ position: 2 });
    expect(chapitreDuReproche("Ouverture trois", cs, [2, 3])).toEqual({ position: 3 });
  });

  it("citation des deux côtés d'une même couture : le chapitre d'arrivée", () => {
    const chapitres = [
      corps(2, "Ouverture deux", "Il revint. La porte claqua."),
      corps(3, "La porte claqua. Puis le calme", "Clôture trois"),
    ];
    const cs = coutures(chapitres, [2, 3]);
    expect(chapitreDuReproche("La porte claqua.", cs, [2, 3])).toEqual({ position: 3 });
  });

  it("citation trouvée seulement dans un chapitre hors du groupe : introuvable", () => {
    const chapitres = [
      corps(1, "Ouverture un", "Fin du chapitre fermé"),
      corps(2, "Ouverture deux", "Clôture deux"),
    ];
    const cs = coutures(chapitres, [2]);
    expect(chapitreDuReproche("Fin du chapitre fermé", cs, [2])).toEqual({
      probleme: "introuvable",
    });
  });

  it("citation dans le chapitre 2 et dans le chapitre 4 : ambigu", () => {
    const chapitres = [
      corps(1, "Ouverture un", "Clôture un"),
      corps(2, "Ouverture deux", "Le même mot répété"),
      corps(3, "Ouverture trois", "Clôture trois"),
      corps(4, "Le même mot répété au début", "Clôture quatre"),
    ];
    const cs = coutures(chapitres, [2, 3, 4]);
    expect(chapitreDuReproche("Le même mot répété", cs, [2, 3, 4])).toEqual({
      probleme: "ambigu",
    });
  });

  it("citation à la fois hors groupe et dans le groupe, sur des coutures différentes : ambigu", () => {
    const chapitres = [
      corps(1, "Ouverture un", "Formule répétée"),
      corps(2, "Ouverture deux", "Clôture deux"),
      corps(3, "Formule répétée ici", "Clôture trois"),
    ];
    const cs = coutures(chapitres, [2, 3]);
    expect(chapitreDuReproche("Formule répétée", cs, [2, 3])).toEqual({ probleme: "ambigu" });
  });

  it("citation absente : introuvable", () => {
    const chapitres = [corps(1, "Un", "Deux"), corps(2, "Trois", "Quatre")];
    const cs = coutures(chapitres, [2]);
    expect(chapitreDuReproche("Phrase inconnue", cs, [2])).toEqual({ probleme: "introuvable" });
  });

  it("citation vide ou blanche : introuvable", () => {
    const chapitres = [corps(1, "Un", "Deux"), corps(2, "Trois", "Quatre")];
    const cs = coutures(chapitres, [2]);
    expect(chapitreDuReproche("", cs, [2])).toEqual({ probleme: "introuvable" });
    expect(chapitreDuReproche("  \n ", cs, [2])).toEqual({ probleme: "introuvable" });
  });

  it("sans couture : introuvable", () => {
    expect(chapitreDuReproche("n'importe", [], [2])).toEqual({ probleme: "introuvable" });
  });

  it("apostrophes droites et courbes sont équivalentes, dans les deux sens", () => {
    const chapitres = [
      corps(1, "Un", "Deux"),
      corps(2, "Elle n’avait rien dit à l’aube", "Clôture deux"),
      corps(3, "Ouverture trois", "L'ombre l'attendait"),
    ];
    const cs = coutures(chapitres, [2, 3]);
    expect(chapitreDuReproche("Elle n'avait rien dit à l'aube", cs, [2, 3])).toEqual({
      position: 2,
    });
    expect(chapitreDuReproche("L’ombre l’attendait", cs, [2, 3])).toEqual({ position: 3 });
  });

  it("ignore la différence d'espaces et de retours à la ligne", () => {
    const chapitres = [
      corps(1, "Un", "Deux"),
      chap(2, `Alpha beta\ngamma delta ${mots("z", 700)}`),
    ];
    const cs = coutures(chapitres, [2]);
    expect(chapitreDuReproche("beta   gamma", cs, [2])).toEqual({ position: 2 });
  });

  it("ne cherche que dans les bords, pas au milieu du chapitre", () => {
    const milieu = chap(2, `${mots("d", 400)} phrase du milieu unique ${mots("e", 400)}`);
    const cs = coutures([chap(1, mots("a", 400)), milieu], [2]);
    expect(chapitreDuReproche("phrase du milieu unique", cs, [2])).toEqual({
      probleme: "introuvable",
    });
  });

  it("ne modifie pas ses entrées", () => {
    const chapitres = [corps(1, "Un", "Deux"), corps(2, "Trois", "Quatre")];
    const cs = coutures(chapitres, [2]);
    const groupe = [2];
    const avant = JSON.stringify([cs, groupe]);
    chapitreDuReproche("Trois", cs, groupe);
    expect(JSON.stringify([cs, groupe])).toBe(avant);
  });
});
