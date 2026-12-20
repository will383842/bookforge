import { describe, expect, it } from "vitest";
import { jugerPages, type MesurePage } from "./juger-pages.js";

const saine = (numero: number): MesurePage => ({
  numero,
  blancheVoulue: false,
  tauxEncre: 0.2,
  debordements: [],
  enTeteDansMarge: true,
  corpsMinPt: 10,
  figures: [],
});
const livre = (n: number): MesurePage[] => Array.from({ length: n }, (_, i) => saine(i + 1));

describe("jugerPages", () => {
  it("200 pages saines : réussi", () => {
    const r = jugerPages("papier", 200, livre(200));
    expect(r.etat).toBe("reussi");
    expect(r.pagesControlees).toBe(200);
    expect(r.defauts).toEqual([]);
  });

  it("200 pages dont la seule 137 déborde : échoue, un seul défaut, sur la page 137", () => {
    const m = livre(200);
    m[136] = { ...saine(137), debordements: [{ element: "table.t1", depassementMm: 4 }] };
    const r = jugerPages("papier", 200, m);
    expect(r.etat).toBe("echoue");
    expect(r.defauts).toHaveLength(1);
    expect(r.defauts[0]).toMatchObject({ page: 137, code: "debordement", gravite: "bloquant" });
  });

  it("page vide non voulue : bloquant ; page blanche voulue : acceptée", () => {
    const m = livre(10);
    m[4] = { ...saine(5), tauxEncre: 0 };
    m[6] = { ...saine(7), tauxEncre: 0, blancheVoulue: true };
    const r = jugerPages("papier", 10, m);
    expect(r.etat).toBe("echoue");
    expect(r.defauts.map((d) => [d.page, d.code])).toEqual([[5, "page_vide"]]);
  });

  it("en-tête hors marge, police sous 7 pt, figure absente, image sous 300 DPI : tous bloquants", () => {
    const m = livre(5);
    m[0] = { ...saine(1), enTeteDansMarge: false };
    m[1] = { ...saine(2), corpsMinPt: 6.5 };
    m[2] = {
      ...saine(3),
      figures: [{ figKey: "f1", chargee: false, dpi: null, texteMinPt: null }],
    };
    m[3] = { ...saine(4), figures: [{ figKey: "f2", chargee: true, dpi: 150, texteMinPt: 9 }] };
    const r = jugerPages("papier", 5, m);
    expect(r.defauts.map((d) => d.code).sort()).toEqual(
      [
        "en_tete_hors_marge",
        "figure_absente",
        "image_basse_resolution",
        "police_trop_petite",
      ].sort(),
    );
    expect(r.defauts.every((d) => d.gravite === "bloquant")).toBe(true);
  });

  it("le seuil DPI est un paramètre", () => {
    const m = [{ ...saine(1), figures: [{ figKey: "f", chargee: true, dpi: 200, texteMinPt: 9 }] }];
    expect(jugerPages("papier", 1, m).etat).toBe("echoue");
    expect(jugerPages("papier", 1, m, { dpiMin: 150 }).etat).toBe("reussi");
  });

  it("une mesure manquante : non_fait et listée dans nonMesure", () => {
    const m = livre(10);
    m[2] = { ...saine(3), corpsMinPt: null };
    const r = jugerPages("papier", 10, m);
    expect(r.etat).toBe("non_fait");
    expect(r.nonMesure.length).toBeGreaterThan(0);
  });

  it("mesure manquante + défaut bloquant : échoue", () => {
    const m = livre(3);
    m[0] = { ...saine(1), corpsMinPt: null };
    m[1] = { ...saine(2), debordements: [{ element: "p", depassementMm: 1 }] };
    expect(jugerPages("papier", 3, m).etat).toBe("echoue");
  });

  it("nombre de pages différent, doublon, manquant ou zéro page : non_fait", () => {
    expect(jugerPages("papier", 10, livre(9)).etat).toBe("non_fait");
    const doublon = livre(3);
    doublon[2] = saine(2);
    expect(jugerPages("papier", 3, doublon).etat).toBe("non_fait");
    const trou = [saine(1), saine(2), saine(4)];
    expect(jugerPages("papier", 3, trou).etat).toBe("non_fait");
    expect(jugerPages("papier", 0, []).etat).toBe("non_fait");
  });

  it("EPUB : image non chargée bloque ; marge et DPI ignorés", () => {
    const m = livre(3);
    m[1] = {
      ...saine(2),
      enTeteDansMarge: false,
      figures: [
        { figKey: "a", chargee: false, dpi: null, texteMinPt: null },
        { figKey: "b", chargee: true, dpi: 72, texteMinPt: 9 },
      ],
    };
    const r = jugerPages("epub", 3, m);
    expect(r.etat).toBe("echoue");
    expect(r.defauts.map((d) => d.code)).toEqual(["figure_absente"]);
  });

  it("EPUB sans corpsMinPt : pas « non mesuré » ; papier sans corpsMinPt : non mesuré", () => {
    const m = [{ ...saine(1), corpsMinPt: null }];
    expect(jugerPages("epub", 1, m).etat).toBe("reussi");
    expect(jugerPages("papier", 1, m).etat).toBe("non_fait");
  });

  it("nombre non fini : non mesuré, jamais réussi", () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(jugerPages("papier", 1, [{ ...saine(1), corpsMinPt: v }]).etat).toBe("non_fait");
      expect(jugerPages("papier", 1, [{ ...saine(1), tauxEncre: v }]).etat).toBe("non_fait");
      const f = [{ figKey: "f", chargee: true, dpi: v, texteMinPt: 9 }];
      expect(jugerPages("papier", 1, [{ ...saine(1), figures: f }]).etat).toBe("non_fait");
      const t = [{ figKey: "f", chargee: true, dpi: 300, texteMinPt: v }];
      expect(jugerPages("papier", 1, [{ ...saine(1), figures: t }]).etat).toBe("non_fait");
      const d = [{ element: "p", depassementMm: v }];
      expect(jugerPages("papier", 1, [{ ...saine(1), debordements: d }]).etat).toBe("non_fait");
    }
  });

  it("débordement nul ou négatif : ne bloque pas", () => {
    const d = [
      { element: "a", depassementMm: 0 },
      { element: "b", depassementMm: -2 },
    ];
    expect(jugerPages("papier", 1, [{ ...saine(1), debordements: d }]).etat).toBe("reussi");
  });

  it("page blanche voulue qui porte de l'encre : signalée", () => {
    const r = jugerPages("papier", 1, [{ ...saine(1), blancheVoulue: true, tauxEncre: 0.3 }]);
    expect(r.etat).toBe("echoue");
    expect(r.defauts.map((x) => x.code)).toEqual(["page_blanche_encree"]);
  });
});
