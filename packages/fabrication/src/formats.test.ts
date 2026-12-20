import { describe, expect, it } from "vitest";
import {
  A_CONFIRMER,
  FormatInconnuError,
  GouttiereInstableError,
  TRIM_FORMATS,
  TRIM_FORMAT_IDS,
  cssDuFormat,
  formatDuLivre,
  gouttiereIn,
  hauteurUtileIn,
  stabiliserGouttiere,
} from "./formats.js";
import { PREFACE_MOTS_MAX, contenuUtile, ordonnerDebutAllege } from "./debut-allege.js";

describe("table des formats", () => {
  it("quatre formats : 5×8, 5,5×8,5, 6×9 et le poche 11 × 18 cm", () => {
    expect([...TRIM_FORMAT_IDS]).toEqual(["5x8", "5.5x8.5", "6x9", "4.33x7.09"]);
    expect(TRIM_FORMATS["4.33x7.09"]).toMatchObject({
      libelle: "Poche, 11 × 18 cm",
      widthIn: 4.33,
      heightIn: 7.09,
    });
    expect(TRIM_FORMATS["5x8"]).toMatchObject({ widthIn: 5, heightIn: 8 });
    expect(TRIM_FORMATS["5.5x8.5"]).toMatchObject({ widthIn: 5.5, heightIn: 8.5 });
    expect(TRIM_FORMATS["6x9"]).toMatchObject({ widthIn: 6, heightIn: 9 });
  });

  it("valeur absente = ancien livre ; valeur inconnue = refus clair", () => {
    expect(formatDuLivre(null)).toBeUndefined();
    expect(formatDuLivre(undefined)).toBeUndefined();
    expect(formatDuLivre("6x9")).toBe(TRIM_FORMATS["6x9"]);
    expect(() => formatDuLivre("7x10")).toThrow(FormatInconnuError);
    expect(() => formatDuLivre("")).toThrow(/Formats acceptés/);
    expect(() => formatDuLivre("x".repeat(500))).toThrow(/« x{40} »/);
  });

  it("les noms hérités de l'objet (constructor, toString, __proto__) ne sont pas des formats", () => {
    for (const nom of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
      expect(() => formatDuLivre(nom), nom).toThrow(FormatInconnuError);
    }
  });

  it("le 6×9 garde le corps, l'interligne et les marges de l'ancien rendu", () => {
    expect(TRIM_FORMATS["6x9"]).toMatchObject({
      corpsPt: 10.5,
      lignePt: 18,
      marges: { topIn: 0.6, bottomIn: 0.75, outerIn: 0.5 },
    });
    expect(hauteurUtileIn(TRIM_FORMATS["6x9"])).toBe(7.4);
  });

  it("le CSS du format porte la taille de page, les marges miroir et les hauteurs", () => {
    const css = cssDuFormat(TRIM_FORMATS["5x8"], 0.625);
    expect(css).toContain("size: 5in 8in");
    expect(css).toContain("@page :left { margin-left: 0.4in; margin-right: 0.625in; }");
    expect(css).toContain("@page :right { margin-left: 0.625in; margin-right: 0.4in; }");
    expect(css).toContain("--gouttiere: 0.625in");
    expect(css).toContain(`min-height: ${String(hauteurUtileIn(TRIM_FORMATS["5x8"]))}in`);
  });
});

/** Minimums KDP (aide G201834180 et GVBQ3CMEQW3W2VL6, lues le 20/12/2026). */
const KDP = {
  largeurIn: [4, 8.5],
  hauteurIn: [6, 11.69],
  margeExterieureAvecFondPerduIn: 0.375,
  paliersReliure: [
    { de: 24, a: 150, min: 0.375 },
    { de: 151, a: 300, min: 0.5 },
    { de: 301, a: 500, min: 0.625 },
    { de: 501, a: 700, min: 0.75 },
    { de: 701, a: 828, min: 0.875 },
  ],
} as const;

describe("minimums KDP, tous les formats", () => {
  it.each(TRIM_FORMAT_IDS)("%s : taille personnalisée acceptée par KDP", (id) => {
    const f = TRIM_FORMATS[id];
    expect(f.widthIn).toBeGreaterThanOrEqual(KDP.largeurIn[0]);
    expect(f.widthIn).toBeLessThanOrEqual(KDP.largeurIn[1]);
    expect(f.heightIn).toBeGreaterThanOrEqual(KDP.hauteurIn[0]);
    expect(f.heightIn).toBeLessThanOrEqual(KDP.hauteurIn[1]);
  });

  it.each(TRIM_FORMAT_IDS)("%s : marges extérieures d'au moins 0,375 po (fond perdu)", (id) => {
    const { topIn, bottomIn, outerIn } = TRIM_FORMATS[id].marges;
    for (const m of [topIn, bottomIn, outerIn]) {
      expect(m).toBeGreaterThanOrEqual(KDP.margeExterieureAvecFondPerduIn);
    }
  });

  it("la gouttière respecte chaque palier de reliure, page par page", () => {
    for (const p of KDP.paliersReliure) {
      for (let pages = p.de; pages <= p.a; pages += 1) {
        expect(gouttiereIn(pages), `${String(pages)} pages`).toBeGreaterThanOrEqual(p.min);
      }
    }
  });

  it("ne garde pas à confirmer ce que les deux aides KDP prouvent", () => {
    const texte = A_CONFIRMER.join(" | ");
    expect(texte).not.toMatch(/Marges haute, basse et extérieure/);
    expect(texte).not.toMatch(/Bornes intermédiaires de la gouttière/);
    expect(texte).toMatch(/Nombre maximal de pages/);
    expect(texte).toMatch(/taille personnalisée/);
  });
});

describe("format poche : colonne et corps", () => {
  const poche = TRIM_FORMATS["4.33x7.09"];
  /** Même approximation que le contrôle d'empagement : 0,5 em par signe. */
  const signes = (f: typeof poche, pages: number): number =>
    ((f.widthIn - f.marges.outerIn - gouttiereIn(pages)) * 72) / (f.corpsPt * 0.5);

  it("corps de 9 pt au moins", () => {
    expect(poche.corpsPt).toBeGreaterThanOrEqual(9);
  });

  it.each([24, 150, 151, 300, 301, 500, 501, 700])(
    "%i pages : colonne d'au moins 50 signes",
    (pages) => {
      expect(signes(poche, pages)).toBeGreaterThanOrEqual(50);
    },
  );

  it("les autres formats gardent leur colonne d'avant (58 à 70 signes à 120 pages)", () => {
    for (const id of ["5x8", "5.5x8.5", "6x9"] as const) {
      const n = signes(TRIM_FORMATS[id], 120);
      expect(n, id).toBeGreaterThanOrEqual(58);
      expect(n, id).toBeLessThanOrEqual(70);
    }
  });

  it("les trois formats d'avant ne bougent pas", () => {
    expect(TRIM_FORMATS["5x8"]).toMatchObject({
      corpsPt: 10,
      lignePt: 16.5,
      marges: { topIn: 0.55, bottomIn: 0.7, outerIn: 0.4 },
      figureMaxIn: 4.9,
    });
    expect(TRIM_FORMATS["5.5x8.5"]).toMatchObject({
      corpsPt: 10.25,
      lignePt: 17.25,
      marges: { topIn: 0.575, bottomIn: 0.725, outerIn: 0.45 },
      figureMaxIn: 5.2,
    });
    expect(TRIM_FORMATS["6x9"]).toMatchObject({
      corpsPt: 10.5,
      lignePt: 18,
      marges: { topIn: 0.6, bottomIn: 0.75, outerIn: 0.5 },
      figureMaxIn: 5.5,
    });
  });
});

describe("gouttière : bornes exactes", () => {
  it.each([
    [1, 0.5],
    [24, 0.5],
    [150, 0.5],
    [151, 0.625],
    [400, 0.625],
    [401, 0.75],
    [700, 0.75],
    [701, 0.875],
    [828, 0.875],
  ])("%i pages → %f po", (pages, attendu) => {
    expect(gouttiereIn(pages)).toBe(attendu);
  });

  it("refuse un nombre de pages absurde", () => {
    expect(() => gouttiereIn(0)).toThrow();
    expect(() => gouttiereIn(-3)).toThrow();
    expect(() => gouttiereIn(12.5)).toThrow();
    expect(() => gouttiereIn(Number.NaN)).toThrow();
  });
});

describe("boucle gouttière / pages", () => {
  it("se stabilise dès la première passe quand le palier est le bon", async () => {
    const r = await stabiliserGouttiere(120, async () => ({ pageCount: 130 }));
    expect(r.passes).toBe(1);
  });

  it("se stabilise à la deuxième passe quand l'estimation se trompe de palier", async () => {
    const appels: number[] = [];
    const r = await stabiliserGouttiere(140, async (suppose) => {
      appels.push(suppose);
      // sous 0,5 po de gouttière : 152 pages ; avec 0,625 : 150 pages
      return { pageCount: gouttiereIn(suppose) === 0.5 ? 152 : 153 };
    });
    expect(appels).toEqual([140, 152]);
    expect(r.passes).toBe(2);
    expect(r.resultat.pageCount).toBe(153);
  });

  it("refuse une oscillation : 150 pages avec 0,625 po, 151 avec 0,5 po", async () => {
    await expect(
      stabiliserGouttiere(140, async (suppose) => ({
        pageCount: gouttiereIn(suppose) === 0.5 ? 151 : 150,
      })),
    ).rejects.toThrow(GouttiereInstableError);
  });

  it("refuse après le plafond de passes, jamais en boucle infinie", async () => {
    let n = 0;
    await expect(
      stabiliserGouttiere(100, async () => ({ pageCount: [160, 420, 720, 1000][n++ % 4]! }), 3),
    ).rejects.toThrow(/aucun accord/);
    expect(n).toBe(3);
  });

  it("refuse un plafond de passes invalide", async () => {
    await expect(stabiliserGouttiere(100, async () => ({ pageCount: 100 }), 0)).rejects.toThrow(
      RangeError,
    );
  });
});

describe("début allégé : rangement des pièces", () => {
  const p = (kind: string, content = "mot ".repeat(100)) => ({ kind, content });

  it("le liminaire sans contenu utile passe à la fin, dans l'ordre", () => {
    const sortie = ordonnerDebutAllege([
      p("message-aux-lecteurs"),
      p("avertissement"),
      p("resume"),
      p("chapitre"),
      p("conclusion"),
      p("bio-auteur"),
    ]);
    // Le message aux lecteurs (page 5) reste au début ; le reste du liminaire part à la fin.
    expect(sortie.map((x) => x.kind)).toEqual([
      "message-aux-lecteurs",
      "chapitre",
      "conclusion",
      "bio-auteur",
      "avertissement",
      "resume",
    ]);
  });

  it("le message aux lecteurs reste en tête, même court, après une dédicace", () => {
    const sortie = ordonnerDebutAllege([
      p("dedicace", "À Léa"),
      p("message-aux-lecteurs", "Merci."),
      p("chapitre"),
    ]);
    expect(sortie.map((x) => x.kind)).toEqual(["dedicace", "message-aux-lecteurs", "chapitre"]);
  });

  it("une préface de trois pages passe en fin de livre au lieu de bloquer", () => {
    const longue = "mot ".repeat(1_200);
    const sortie = ordonnerDebutAllege([
      p("preface", longue),
      p("chapitre"),
      p("conclusion"),
      p("bio-auteur"),
    ]);
    expect(sortie.map((x) => x.kind)).toEqual(["chapitre", "conclusion", "bio-auteur", "preface"]);
    // À la limite : 350 mots restent en tête, 351 partent.
    expect(contenuUtile(p("preface", "mot ".repeat(PREFACE_MOTS_MAX)))).toBe(true);
    expect(contenuUtile(p("preface", "mot ".repeat(PREFACE_MOTS_MAX + 1)))).toBe(false);
  });

  it("une dédicace et une préface utiles restent en tête, une préface creuse part", () => {
    expect(
      ordonnerDebutAllege([p("dedicace", "À Léa"), p("preface"), p("chapitre")]).map((x) => x.kind),
    ).toEqual(["dedicace", "preface", "chapitre"]);
    expect(ordonnerDebutAllege([p("preface", "Merci."), p("chapitre")]).map((x) => x.kind)).toEqual(
      ["chapitre", "preface"],
    );
    expect(contenuUtile(p("dedicace", "   "))).toBe(false);
    expect(contenuUtile(p("avertissement"))).toBe(false);
  });

  it("sans texte du tout, rien ne bouge", () => {
    const entree = [p("avertissement"), p("resume")];
    expect(ordonnerDebutAllege(entree)).toEqual(entree);
  });

  it("ne modifie pas son entrée", () => {
    const entree = [p("resume"), p("chapitre")];
    ordonnerDebutAllege(entree);
    expect(entree[0]?.kind).toBe("resume");
  });
});
