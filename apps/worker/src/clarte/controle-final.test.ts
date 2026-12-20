import { describe, expect, it } from "vitest";
import {
  POINTS_CONTROLE,
  bilanFinal,
  livreALire,
  type PieceLue,
  type ResultatPoint,
  type SchemaLu,
} from "./controle-final.js";

const piece = (position: number, texte: string, titre = `Titre ${position}`): PieceLue => ({
  position,
  titre,
  texte,
});
const schema = (over: Partial<SchemaLu> = {}): SchemaLu => ({
  id: "s1",
  position: 1,
  ancre: "la balance",
  titre: "La balance",
  legende: "Deux plateaux.",
  etiquettes: ["gauche", "droite"],
  ...over,
});
const bloc = (id: string) => new RegExp(`\\n\\n\\[Schéma ${id}[^\\n]*\\]`, "g");

describe("livreALire", () => {
  it("met les pièces dans l'ordre croissant même si l'entrée est inversée", () => {
    const { texte } = livreALire([piece(3, "Trois."), piece(1, "Un."), piece(2, "Deux.")], []);
    expect(texte.indexOf("Un.")).toBeLessThan(texte.indexOf("Deux."));
    expect(texte.indexOf("Deux.")).toBeLessThan(texte.indexOf("Trois."));
  });

  it("place la description juste après le paragraphe de l'ancre", () => {
    const { texte, schemasNonPlaces } = livreALire(
      [piece(1, "Début.\n\nOn voit la balance ici.\n\nSuite.")],
      [schema()],
    );
    expect(schemasNonPlaces).toEqual([]);
    const i = texte.indexOf("On voit la balance ici.");
    const j = texte.indexOf("[Schéma s1");
    const k = texte.indexOf("Suite.");
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    expect(k).toBeGreaterThan(j);
    expect(texte).toContain("Deux plateaux.");
    expect(texte).toContain("gauche");
    expect(texte).toContain("droite");
  });

  it("retirer les descriptions rend exactement le texte sans schéma", () => {
    const pieces = [piece(2, "B un.\n\n\nla balance\n\nB deux."), piece(1, "A.\n\nSuite A.")];
    const sans = livreALire(pieces, []).texte;
    const avec = livreALire(pieces, [
      schema({ id: "x", position: 2 }),
      schema({ id: "y", position: 2, ancre: "B deux" }),
      schema({ id: "z", position: 1, ancre: "Suite A" }),
    ]);
    expect(avec.schemasNonPlaces).toEqual([]);
    expect(avec.texte).not.toBe(sans);
    expect(avec.texte.replace(bloc("x"), "").replace(bloc("y"), "").replace(bloc("z"), "")).toBe(
      sans,
    );
  });

  it("ancre absente : schéma non placé, jamais placé au hasard", () => {
    const pieces = [piece(1, "Rien ici.")];
    const r = livreALire(pieces, [schema({ ancre: "introuvable" })]);
    expect(r.schemasNonPlaces).toEqual(["s1"]);
    expect(r.texte).toBe(livreALire(pieces, []).texte);
  });

  it("ancre présente deux fois : schéma non placé", () => {
    const r = livreALire([piece(1, "la balance.\n\nEncore la balance.")], [schema()]);
    expect(r.schemasNonPlaces).toEqual(["s1"]);
    expect(r.texte).not.toContain("[Schéma");
  });

  it("deux pièces à la même position : schéma non placé", () => {
    const r = livreALire([piece(1, "la balance"), piece(1, "autre")], [schema()]);
    expect(r.schemasNonPlaces).toEqual(["s1"]);
  });

  it("fins de ligne Windows : la description suit le paragraphe de l'ancre", () => {
    const { texte } = livreALire([piece(1, "Ici la balance.\r\n\r\nSuite.")], [schema()]);
    expect(texte.indexOf("[Schéma s1")).toBeLessThan(texte.indexOf("Suite."));
  });

  it("ancre sur deux paragraphes : jamais coupée par la description", () => {
    const ancre = "la balance.\n\nElle penche";
    const { texte } = livreALire([piece(1, `Voici ${ancre} ici.\n\nSuite.`)], [schema({ ancre })]);
    expect(texte).toContain(ancre);
    expect(texte.indexOf("[Schéma s1")).toBeGreaterThan(texte.indexOf("Elle penche"));
    expect(texte.indexOf("[Schéma s1")).toBeLessThan(texte.indexOf("Suite."));
  });

  it("pièce du schéma inconnue : non placé", () => {
    const r = livreALire([piece(1, "la balance")], [schema({ position: 9 })]);
    expect(r.schemasNonPlaces).toEqual(["s1"]);
  });

  it("ne modifie pas ses entrées", () => {
    const pieces = [piece(2, "b"), piece(1, "la balance")];
    const schemas = [schema()];
    const copie = JSON.stringify([pieces, schemas]);
    livreALire(pieces, schemas);
    expect(JSON.stringify([pieces, schemas])).toBe(copie);
  });
});

describe("POINTS_CONTROLE", () => {
  it("garde les clés et l'ordre de la consigne", () => {
    expect(POINTS_CONTROLE.map((p) => p.cle)).toEqual([
      "sujet-compris",
      "page-au-hasard",
      "lisible-12-ans",
      "pas-de-jargon",
      "faits-sources",
      "citations-fideles",
      "histoires",
      "pas-de-redite",
      "pas-de-contradiction",
      "une-chose-apprise",
      "style-respecte",
      "passages-decrochage",
      "aucun-nom-inspiration",
      "schemas-accord",
      "pages-verifiees",
      "fichiers-valides",
    ]);
  });

  it("compte 16 points aux clés uniques", () => {
    expect(POINTS_CONTROLE).toHaveLength(16);
    expect(new Set(POINTS_CONTROLE.map((p) => p.cle)).size).toBe(16);
  });
});

const tousReussis = (): ResultatPoint[] =>
  POINTS_CONTROLE.map((p) => ({ cle: p.cle, etat: "reussi", detail: "" }));
const cle = (n: number) => POINTS_CONTROLE[n - 1]!.cle;

describe("bilanFinal", () => {
  it("liste vide : 16 bloquants, pas prêt", () => {
    const b = bilanFinal([]);
    expect(b.pret).toBe(false);
    expect(b.bloquants).toHaveLength(16);
    expect(b.points).toHaveLength(16);
    expect(b.points.every((p) => p.etat === "non_fait")).toBe(true);
    expect(b.bloquants.every((m) => m.trim().length > 10)).toBe(true);
  });

  it("15 réussis et un absent : bloqué", () => {
    const b = bilanFinal(tousReussis().filter((p) => p.cle !== cle(7)));
    expect(b.pret).toBe(false);
    expect(b.bloquants).toHaveLength(1);
    expect(b.points[6]).toMatchObject({ cle: cle(7), etat: "non_fait" });
  });

  it("16 réussis : prêt", () => {
    const b = bilanFinal(tousReussis());
    expect(b.pret).toBe(true);
    expect(b.bloquants).toEqual([]);
  });

  it("rend les points dans l'ordre croissant même si l'entrée est inversée", () => {
    const b = bilanFinal([...tousReussis()].reverse());
    expect(b.points.map((p) => p.cle)).toEqual(POINTS_CONTROLE.map((p) => p.cle));
  });

  it("un échec bloque", () => {
    const r = tousReussis().map((p) =>
      p.cle === cle(5) ? { ...p, etat: "echoue" as const, detail: "Un fait sans source." } : p,
    );
    const b = bilanFinal(r);
    expect(b.pret).toBe(false);
    expect(b.bloquants).toHaveLength(1);
    expect(b.bloquants[0]).toContain("Un fait sans source.");
  });

  it("point 12 en échec : avertit sans bloquer", () => {
    const r = tousReussis().map((p) =>
      p.cle === cle(12) ? { ...p, etat: "echoue" as const, detail: "Page 40." } : p,
    );
    const b = bilanFinal(r);
    expect(b.pret).toBe(true);
    expect(b.bloquants).toEqual([]);
    expect(b.points[11]!.etat).toBe("echoue");
  });

  it("point 12 non fait : bloque", () => {
    const b = bilanFinal(tousReussis().filter((p) => p.cle !== cle(12)));
    expect(b.pret).toBe(false);
    expect(b.bloquants).toHaveLength(1);
  });

  it("clé en double : le pire état gagne, avec son détail", () => {
    const r: ResultatPoint[] = [
      ...tousReussis().filter((p) => p.cle !== cle(3)),
      { cle: cle(3), etat: "reussi", detail: "bon" },
      { cle: cle(3), etat: "echoue", detail: "trop dur" },
      { cle: cle(3), etat: "non_fait", detail: "pas lu" },
    ];
    const b = bilanFinal(r);
    expect(b.points[2]).toMatchObject({ etat: "echoue", detail: "trop dur" });
    const r2 = [
      ...tousReussis().slice(0, 15),
      { cle: cle(16), etat: "non_fait" as const, detail: "x" },
      { cle: cle(16), etat: "reussi" as const, detail: "y" },
    ];
    expect(bilanFinal(r2).points[15]).toMatchObject({ etat: "non_fait", detail: "x" });
  });

  it("échec ou non fait sans détail : phrase par défaut, jamais vide", () => {
    const r = tousReussis().map((p) =>
      p.cle === cle(2) ? { ...p, etat: "echoue" as const, detail: "  " } : p,
    );
    const b = bilanFinal(r);
    expect(b.points[1]!.detail.trim().length).toBeGreaterThan(0);
    expect(bilanFinal([]).points.every((p) => p.detail.trim().length > 0)).toBe(true);
  });

  it("réussi avec détail vide : permis", () => {
    expect(bilanFinal(tousReussis()).points[0]!.detail).toBe("");
  });

  it("chaque point en échec bloque, sauf le point 12", () => {
    for (const { cle: c } of POINTS_CONTROLE) {
      const b = bilanFinal(
        tousReussis().map((p) =>
          p.cle === c ? { ...p, etat: "echoue" as const, detail: "défaut" } : p,
        ),
      );
      expect(b.pret, c).toBe(c === cle(12));
    }
  });

  it("état inconnu : refusé, jamais « prêt », quel que soit l'ordre", () => {
    // La base peut rendre un état que le type ignore (« echec » au lieu de « echoue »).
    for (const etat of ["echec", "ECHOUE", "", "toString", null, undefined]) {
      const faux = { cle: cle(5), etat, detail: "x" } as unknown as ResultatPoint;
      const vrai: ResultatPoint = { cle: cle(5), etat: "echoue", detail: "vrai défaut" };
      const autres = tousReussis().filter((p) => p.cle !== cle(5));
      expect(() => bilanFinal([...autres, faux])).toThrow(RangeError);
      expect(() => bilanFinal([...autres, faux, vrai])).toThrow(RangeError);
      expect(() => bilanFinal([...autres, vrai, faux])).toThrow(RangeError);
    }
  });

  it("point 12 en double, échec et non fait : le non fait bloque, dans les deux ordres", () => {
    const echec: ResultatPoint = { cle: cle(12), etat: "echoue", detail: "Page 40." };
    const absent: ResultatPoint = { cle: cle(12), etat: "non_fait", detail: "pas lu" };
    const autres = tousReussis().filter((p) => p.cle !== cle(12));
    for (const doubles of [
      [echec, absent],
      [absent, echec],
    ]) {
      const b = bilanFinal([...autres, ...doubles]);
      expect(b.pret).toBe(false);
      expect(b.points[11]).toMatchObject({ etat: "non_fait", detail: "pas lu" });
    }
  });

  it("deux défauts sur le même point : les deux sont montrés, sans doublon ni vide", () => {
    const b = bilanFinal(
      ["A", "", "B", "A"].map((detail) => ({ cle: cle(5), etat: "echoue" as const, detail })),
    );
    expect(b.points[4]!.detail).toBe("A ; B");
  });

  it("clé inconnue : RangeError", () => {
    expect(() => bilanFinal([{ cle: "inconnue", etat: "reussi", detail: "" }])).toThrow(RangeError);
  });

  it("ne modifie pas ses entrées", () => {
    const r = tousReussis();
    const copie = JSON.stringify(r);
    bilanFinal(r);
    expect(JSON.stringify(r)).toBe(copie);
  });
});
