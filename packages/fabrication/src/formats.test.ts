import { describe, expect, it } from "vitest";
import {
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
  it("trois formats : 5×8, 5,5×8,5, 6×9", () => {
    expect([...TRIM_FORMAT_IDS]).toEqual(["5x8", "5.5x8.5", "6x9"]);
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
