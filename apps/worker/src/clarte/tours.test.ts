import { describe, expect, it } from "vitest";
import {
  TOURS_MAX,
  defautRepete,
  correctionsFaites,
  marqueCorrection,
  marqueRestauration,
  meilleureVersion,
  suiteApresJugement,
  type Etage,
  type Suite,
} from "./tours.js";

const REFUS = { bloquants: 1, autres: 0 };
const AUCUN = { bloquants: 0, autres: 0 };

describe("TOURS_MAX", () => {
  it("fixe 1, 1 et 2 tours", () => {
    expect(TOURS_MAX).toEqual({ chapitre: 1, groupe: 1, final: 2 });
  });
});

describe("suiteApresJugement : table complète", () => {
  const cas: [Etage, number, { bloquants: number; autres: number }, Suite][] = [
    ["chapitre", 0, AUCUN, { faire: "accepter" }],
    ["chapitre", 0, REFUS, { faire: "corriger", bloquantsSeulement: false }],
    ["chapitre", 0, { bloquants: 0, autres: 2 }, { faire: "corriger", bloquantsSeulement: false }],
    ["chapitre", 1, REFUS, { faire: "passer-au-groupe" }],
    ["chapitre", 1, AUCUN, { faire: "accepter" }],
    ["groupe", 0, AUCUN, { faire: "accepter" }],
    ["groupe", 0, REFUS, { faire: "corriger", bloquantsSeulement: false }],
    ["groupe", 1, REFUS, { faire: "demander" }],
    ["groupe", 1, { bloquants: 0, autres: 3 }, { faire: "demander" }],
    ["groupe", 1, AUCUN, { faire: "accepter" }],
    ["final", 0, AUCUN, { faire: "accepter" }],
    ["final", 0, REFUS, { faire: "corriger", bloquantsSeulement: false }],
    ["final", 0, { bloquants: 0, autres: 1 }, { faire: "corriger", bloquantsSeulement: false }],
    ["final", 1, REFUS, { faire: "corriger", bloquantsSeulement: true }],
    ["final", 1, { bloquants: 0, autres: 4 }, { faire: "accepter" }],
    ["final", 1, AUCUN, { faire: "accepter" }],
    ["final", 2, REFUS, { faire: "demander" }],
    ["final", 2, { bloquants: 0, autres: 4 }, { faire: "accepter" }],
    ["final", 2, AUCUN, { faire: "accepter" }],
    ["final", 5, REFUS, { faire: "demander" }],
  ];
  it.each(cas)("%s, %i corrections, %j", (etage, faites, refus, attendu) => {
    expect(suiteApresJugement(etage, faites, refus)).toEqual(attendu);
  });

  it("rejette les nombres négatifs ou non entiers", () => {
    expect(() => suiteApresJugement("chapitre", -1, REFUS)).toThrow(RangeError);
    expect(() => suiteApresJugement("chapitre", 0.5, REFUS)).toThrow(RangeError);
    expect(() => suiteApresJugement("chapitre", Number.NaN, REFUS)).toThrow(RangeError);
    expect(() => suiteApresJugement("groupe", 0, { bloquants: -1, autres: 0 })).toThrow(RangeError);
    expect(() => suiteApresJugement("final", 0, { bloquants: 0, autres: 1.5 })).toThrow(RangeError);
  });

  it("un relecteur qui refuse toujours fait au plus 1, 1 et 2 corrections", () => {
    for (const etage of ["chapitre", "groupe", "final"] as const) {
      let faites = 0;
      for (let i = 0; i < 10; i++) {
        const s = suiteApresJugement(etage, faites, REFUS);
        if (s.faire !== "corriger") break;
        faites++;
      }
      expect(faites).toBe(TOURS_MAX[etage]);
    }
  });
});

describe("meilleureVersion", () => {
  const v = (version: number, bloquants: number, moyenne: number) => ({
    version,
    textHash: `h${version}`,
    bloquants,
    moyenne,
  });
  it("rend undefined sans version", () => {
    expect(meilleureVersion([])).toBeUndefined();
  });
  it("une correction moins bonne laisse l'ancienne version", () => {
    expect(meilleureVersion([v(1, 1, 7), v(2, 2, 9)])?.version).toBe(1);
    expect(meilleureVersion([v(1, 1, 7), v(2, 1, 6)])?.version).toBe(1);
  });
  it("une meilleure correction gagne", () => {
    expect(meilleureVersion([v(1, 2, 7), v(2, 1, 5)])?.version).toBe(2);
    expect(meilleureVersion([v(1, 1, 6), v(2, 1, 8)])?.version).toBe(2);
  });
  it("à égalité, la plus ancienne, quel que soit l'ordre", () => {
    expect(meilleureVersion([v(3, 1, 7), v(1, 1, 7), v(2, 1, 7)])?.version).toBe(1);
  });
  it("une note illisible est refusée, jamais choisie en silence", () => {
    for (const mauvaise of [v(1, Number.NaN, 7), v(1, -1, 7), v(1, 0.5, 7), v(1, 0, Number.NaN)]) {
      expect(() => meilleureVersion([mauvaise, v(2, 0, 9)])).toThrow(RangeError);
      expect(() => meilleureVersion([v(2, 0, 9), mauvaise])).toThrow(RangeError);
    }
  });
  it("ne modifie pas l'entrée", () => {
    const e = [v(2, 1, 7), v(1, 1, 7)];
    const copie = structuredClone(e);
    meilleureVersion(e);
    expect(e).toEqual(copie);
  });
});

describe("marques et correctionsFaites", () => {
  const ecrit = (version: number) => ({ version, producedBy: "E3-redaction" });
  const corr = (version: number, etage: Etage, run: string, n = 1) => ({
    version,
    producedBy: marqueCorrection(etage, n, run),
  });
  const resto = (version: number, run: string) => ({
    version,
    producedBy: marqueRestauration(run),
  });

  it("marques distinctes selon étage, numéro et run", () => {
    const m = new Set([
      marqueCorrection("chapitre", 1, "r1"),
      marqueCorrection("groupe", 1, "r1"),
      marqueCorrection("chapitre", 2, "r1"),
      marqueCorrection("chapitre", 1, "r2"),
      marqueRestauration("r1"),
    ]);
    expect(m.size).toBe(5);
  });

  it("refuse un numéro de correction qui ne serait jamais compté", () => {
    for (const n of [0, -1, 1.5, Number.NaN]) {
      expect(() => marqueCorrection("chapitre", n, "r1")).toThrow(RangeError);
    }
  });

  it("ignore une marque dont le numéro n'est pas un entier à partir de 1", () => {
    for (const n of ["0", "-1", "1.5", "x", ""]) {
      const vs = [ecrit(1), { version: 2, producedBy: `correction:chapitre:${n}:r1` }];
      expect(correctionsFaites(vs, "chapitre", "r1")).toBe(0);
    }
  });

  it("compte les corrections de l'étage et du run", () => {
    expect(correctionsFaites([ecrit(1)], "chapitre", "r1")).toBe(0);
    expect(correctionsFaites([ecrit(1), corr(2, "chapitre", "r1")], "chapitre", "r1")).toBe(1);
    expect(correctionsFaites([ecrit(1), corr(2, "chapitre", "r1")], "groupe", "r1")).toBe(0);
  });

  it("ne compte pas la marque d'un autre run", () => {
    expect(correctionsFaites([ecrit(1), corr(2, "chapitre", "r0")], "chapitre", "r1")).toBe(0);
  });

  it("correction, restauration puis écriture = 0", () => {
    const vs = [ecrit(1), corr(2, "chapitre", "r1"), resto(3, "r1")];
    expect(correctionsFaites(vs, "chapitre", "r1")).toBe(1);
    expect(correctionsFaites([...vs, ecrit(4)], "chapitre", "r1")).toBe(0);
  });

  it("ne dépend pas de l'ordre du tableau", () => {
    const vs = [corr(2, "chapitre", "r1"), ecrit(1)];
    expect(correctionsFaites(vs, "chapitre", "r1")).toBe(1);
    expect(
      correctionsFaites(
        [resto(3, "r1"), ecrit(4), corr(2, "chapitre", "r1"), ecrit(1)],
        "chapitre",
        "r1",
      ),
    ).toBe(0);
  });

  it("deux corrections de l'étage final sont comptées", () => {
    const vs = [ecrit(1), corr(2, "final", "r1", 1), corr(3, "final", "r1", 2)];
    expect(correctionsFaites(vs, "final", "r1")).toBe(2);
  });

  it("sans aucune écriture, compte depuis le début", () => {
    expect(correctionsFaites([corr(1, "groupe", "r1")], "groupe", "r1")).toBe(1);
  });
});

describe("defautRepete", () => {
  const r = (position: number, judgeKey: string, critere: string) => ({
    position,
    judgeKey,
    critere,
  });
  it("rien sous trois chapitres", () => {
    expect(defautRepete([])).toBeUndefined();
    expect(defautRepete([r(1, "J", "c"), r(2, "J", "c")])).toBeUndefined();
  });
  it("le même critère deux fois dans un chapitre compte une fois", () => {
    expect(defautRepete([r(1, "J", "c"), r(1, "J", "c"), r(2, "J", "c")])).toBeUndefined();
  });
  it("trois chapitres différents", () => {
    expect(defautRepete([r(3, "J", "c"), r(1, "J", "c"), r(1, "J", "c"), r(2, "J", "c")])).toEqual({
      judgeKey: "J",
      critere: "c",
      positions: [1, 2, 3],
    });
  });
  it("même juge et même critère exigés", () => {
    expect(defautRepete([r(1, "J", "c"), r(2, "K", "c"), r(3, "J", "d")])).toBeUndefined();
    expect(defautRepete([r(1, "J", "c"), r(2, "K", "c"), r(3, "L", "c")])).toBeUndefined();
    expect(defautRepete([r(1, "J", "c"), r(2, "J", "d"), r(3, "J", "e")])).toBeUndefined();
  });
  it("à plusieurs candidats, le plus répandu puis l'ordre alphabétique", () => {
    const refus = [
      r(1, "B", "x"),
      r(2, "B", "x"),
      r(3, "B", "x"),
      r(1, "A", "y"),
      r(2, "A", "y"),
      r(3, "A", "y"),
      r(4, "A", "y"),
    ];
    expect(defautRepete(refus)?.judgeKey).toBe("A");
    expect(defautRepete(refus.slice(0, 3))?.judgeKey).toBe("B");
    expect(defautRepete(refus.slice(0, 6))?.judgeKey).toBe("A");
    expect(defautRepete(refus.slice(0, 6).reverse())?.judgeKey).toBe("A");
  });
});
