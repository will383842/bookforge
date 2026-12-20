import { describe, expect, it } from "vitest";
import {
  controlerCitations,
  SEUIL_COPIE_MOTS,
  type SourceEnregistree,
} from "./citations-sources.js";

const QUOTE = "Les abeilles butinent de très nombreuses fleurs au cours d'une seule journée d'été";
const src = (quote: string | null, factId = "f1"): SourceEnregistree => ({
  factId,
  url: `https://exemple.test/${factId}`,
  quote,
});
const t = (texte: string, ou = "chapitre 1") => [{ ou, texte }];
/** n mots distincts, inventés. */
const mots = (n: number, prefixe = "mot") =>
  Array.from({ length: n }, (_, i) => `${prefixe}${String.fromCharCode(97 + (i % 26))}${i}`).join(
    " ",
  );

describe("controlerCitations : citations", () => {
  it("citation exacte malgré apostrophe, guillemets et espaces différents", () => {
    const r = controlerCitations(
      t(
        "Il écrit : « Les  abeilles butinent de très nombreuses fleurs au cours d’une seule journée d’été ».",
      ),
      [src(QUOTE)],
    );
    expect(r.exactes).toBe(1);
    expect(r.deformees).toEqual([]);
    expect(r.etat).toBe("reussi");
  });

  it("guillemets droits, anglais et bloc > reconnus", () => {
    const r = controlerCitations(
      [
        { ou: "a", texte: `Il dit "${QUOTE}" puis part.` },
        { ou: "b", texte: `Il dit “${QUOTE}” puis part.` },
        { ou: "c", texte: `Avant.\n> ${QUOTE}\n> et rien de plus ici\nAprès.` },
      ],
      [src(`${QUOTE} et rien de plus ici`), src(QUOTE, "f2")],
    );
    expect(r.exactes).toBe(3);
  });

  it("un mot changé : déformée, avec le texte attendu", () => {
    const r = controlerCitations(
      t("« Les abeilles butinent de très rares fleurs au cours d'une seule journée d'été »"),
      [src(QUOTE)],
    );
    expect(r.exactes).toBe(0);
    expect(r.deformees).toHaveLength(1);
    expect(r.deformees[0]).toMatchObject({ factId: "f1", attendu: QUOTE, ou: "chapitre 1" });
    expect(r.etat).toBe("echoue");
  });

  it("« pas » retiré : déformée", () => {
    const q = "Le miel ne se conserve pas dans un endroit humide et chaud";
    const r = controlerCitations(t("« Le miel ne se conserve dans un endroit humide et chaud »"), [
      src(q),
    ]);
    expect(r.deformees).toHaveLength(1);
    expect(r.deformees[0]?.attendu).toBe(q);
  });

  it("les accents comptent", () => {
    const r = controlerCitations(
      t("« Les abeilles butinent de très nombreuses fleurs au cours d'une seule journee d'ete »"),
      [src(QUOTE)],
    );
    expect(r.exactes).toBe(0);
    expect(r.deformees).toHaveLength(1);
  });

  it("[…] : morceaux dans l'ordre exacts ; en désordre : pas exacte", () => {
    const long =
      "Premier morceau de la phrase citée ici. Au milieu du texte on ne cite rien. Dernier morceau bien précis";
    const ok = controlerCitations(
      t("« Premier morceau de la phrase citée ici […] Dernier morceau bien précis »"),
      [src(long)],
    );
    expect(ok.exactes).toBe(1);
    const ok2 = controlerCitations(
      t("« Premier morceau de la phrase citée ici [...] Dernier morceau bien précis »"),
      [src(long)],
    );
    expect(ok2.exactes).toBe(1);
    const ko = controlerCitations(
      t("« Dernier morceau bien précis […] Premier morceau de la phrase citée ici »"),
      [src(long)],
    );
    expect(ko.exactes).toBe(0);
  });

  it("dialogue inventé : non rattaché, état réussi", () => {
    const r = controlerCitations(
      t("« Viens voir ce que j'ai trouvé près de la rivière ce matin », dit-il."),
      [src(QUOTE)],
    );
    expect(r.nonRattachees).toHaveLength(1);
    expect(r.nonRattachees[0]).toMatchObject({ ou: "chapitre 1" });
    expect(r.deformees).toEqual([]);
    expect(r.etat).toBe("reussi");
  });

  it("passage de moins de 5 mots ignoré", () => {
    const r = controlerCitations(t("Le « miel de printemps » est doux."), [src(QUOTE)]);
    expect(r.exactes + r.nonRattachees.length + r.deformees.length).toBe(0);
  });

  it("garde la source la plus proche", () => {
    const r = controlerCitations(
      t("« Les abeilles butinent de très rares fleurs au cours d'une seule journée d'été »"),
      [src("Les abeilles butinent de très peu de fleurs en hiver", "loin"), src(QUOTE, "proche")],
    );
    expect(r.deformees[0]?.factId).toBe("proche");
  });
});

describe("controlerCitations : copies", () => {
  it(`${SEUIL_COPIE_MOTS} mots copiés hors guillemets : échoue ; 24 : réussi`, () => {
    expect(SEUIL_COPIE_MOTS).toBe(25);
    const s25 = mots(25);
    const r25 = controlerCitations(t(`Début libre. ${s25}. Fin libre.`), [src(s25)]);
    expect(r25.etat).toBe("echoue");
    expect(r25.copies).toHaveLength(1);
    expect(r25.copies[0]).toMatchObject({ factId: "f1", mots: 25, ou: "chapitre 1" });
    const s24 = mots(24);
    const r24 = controlerCitations(t(`Début libre. ${s24}. Fin libre.`), [src(s24)]);
    expect(r24.copies).toEqual([]);
    expect(r24.etat).toBe("reussi");
  });

  it("seuil réglable", () => {
    const s = mots(10);
    const r = controlerCitations(t(s), [src(s)], { seuilCopieMots: 10 });
    expect(r.copies).toHaveLength(1);
  });

  it("les mêmes mots entre guillemets ne sont pas une copie", () => {
    const s = mots(30);
    const r = controlerCitations(t(`Il lit « ${s} » à voix haute.`), [src(s)]);
    expect(r.copies).toEqual([]);
    expect(r.exactes).toBe(1);
    expect(r.etat).toBe("reussi");
  });

  it("rend la plus longue suite, une seule fois", () => {
    const s = mots(40);
    const r = controlerCitations(t(`Intro. ${s}. Fin.`), [src(s), src(s, "f2")]);
    expect(r.copies).toHaveLength(1);
    expect(r.copies[0]?.mots).toBe(40);
  });

  it("une suite ne traverse ni balise {{…}} ni passage cité", () => {
    const a = mots(15, "alpha");
    const b = mots(15, "beta");
    const source = `${a} ${b}`;
    const avecBalise = controlerCitations(t(`${a} {{figure:1}} ${b}`), [src(source)]);
    expect(avecBalise.copies).toEqual([]);
    const avecCite = controlerCitations(t(`${a} « un passage cité tout à fait étranger » ${b}`), [
      src(source),
    ]);
    expect(avecCite.copies).toEqual([]);
  });
});

describe("controlerCitations : états", () => {
  it("sources indéfinies : non fait", () => {
    expect(controlerCitations(t("Texte."), undefined).etat).toBe("non_fait");
  });
  it("aucun texte : non fait", () => {
    expect(controlerCitations([], [src(QUOTE)]).etat).toBe("non_fait");
    expect(controlerCitations([], []).etat).toBe("non_fait");
  });
  it("sources vides : réussi", () => {
    const r = controlerCitations(t("Texte."), []);
    expect(r.etat).toBe("reussi");
    expect(r.detail).toBe("aucune source à comparer");
  });
  it("sources toutes sans citation : non fait, jamais réussi", () => {
    const r = controlerCitations(t("Texte."), [src(null), src("   ", "f2")]);
    expect(r.etat).toBe("non_fait");
    expect(r.sourcesSansCitation).toEqual(["f1", "f2"]);
  });
  it("réussi nomme le nombre de sources sans citation", () => {
    const r = controlerCitations(t("Texte."), [src(QUOTE), src(null, "f2")]);
    expect(r.etat).toBe("reussi");
    expect(r.sourcesSansCitation).toEqual(["f2"]);
    expect(r.detail).toContain("1 source sans citation");
  });
});

describe("controlerCitations : robustesse", () => {
  it("guillemet ouvert jamais fermé : pas de plantage, le reste est contrôlé", () => {
    const s = mots(30);
    const r = controlerCitations(t(`Il dit « et ne finit jamais. ${s}. Fin.`), [src(s)]);
    expect(r.copies).toHaveLength(1);
    const r2 = controlerCitations(t(`Il dit "oups. ${s}.`), [src(s)]);
    expect(r2.copies).toHaveLength(1);
  });

  it("n'altère pas ses entrées", () => {
    const textes = t(`« ${QUOTE} »`);
    const sources = [src(QUOTE)];
    const copie = JSON.stringify([textes, sources]);
    controlerCitations(textes, sources);
    expect(JSON.stringify([textes, sources])).toBe(copie);
  });

  it("livre de 25 000 mots et 100 sources : moins de 5 secondes", () => {
    const sources = Array.from({ length: 100 }, (_, i) => src(`${mots(60, `s${i}x`)}`, `f${i}`));
    const paragraphes: string[] = [];
    for (let i = 0; i < 1000; i++) {
      paragraphes.push(`${mots(24, `l${i}y`)}. « ${mots(8, `d${i}z`)} » dit-il.`);
    }
    paragraphes.push(`« ${mots(60, "s7x")} »`);
    const debut = Date.now();
    const r = controlerCitations(t(paragraphes.join("\n\n")), sources);
    expect(Date.now() - debut).toBeLessThan(5000);
    expect(r.exactes).toBe(1);
  });

  it("50 000 mots de texte libre en longs paragraphes et 100 sources de 60 mots : moins de 5 secondes", () => {
    const sources = Array.from({ length: 100 }, (_, i) => src(mots(60, `s${i}x`), `f${i}`));
    const paragraphes: string[] = [];
    for (let i = 0; i < 100; i++) paragraphes.push(`${mots(500, `p${i}q`)}.`);
    paragraphes.push(mots(60, "s42x"));
    const debut = Date.now();
    const r = controlerCitations(t(paragraphes.join("\n\n")), sources);
    expect(Date.now() - debut).toBeLessThan(5000);
    expect(r.copies).toHaveLength(1);
    expect(r.copies[0]).toMatchObject({ factId: "f42", mots: 60 });
  });
});

describe("controlerCitations : une copie, un constat", () => {
  it("un passage inclus dans une copie plus longue au même endroit n'est pas signalé en plus", () => {
    const longue = mots(40, "aa");
    const courte = longue.split(" ").slice(5, 35).join(" ");
    const r = controlerCitations(t(`Début. ${longue}. Fin.`), [
      src(courte, "court"),
      src(longue, "long"),
    ]);
    expect(r.copies).toHaveLength(1);
    expect(r.copies[0]).toMatchObject({ factId: "long", mots: 40 });
  });

  it("deux copies de la même source à deux endroits restent deux constats", () => {
    const s = mots(30, "bb");
    const r = controlerCitations(t(`${s}. Un texte libre au milieu.\n\n${s}. Fin.`), [src(s)]);
    expect(r.copies).toHaveLength(2);
  });

  it("deux copies de deux sources dans le même paragraphe : deux constats", () => {
    const a = mots(30, "cc");
    const b = mots(30, "dd");
    const r = controlerCitations(t(`${a}. Milieu libre. ${b}.`), [src(a, "fa"), src(b, "fb")]);
    expect(r.copies.map((c) => c.factId).sort()).toEqual(["fa", "fb"]);
  });
});

describe("controlerCitations : seuilCopieMots invalide", () => {
  it.each([0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "%s : RangeError en français",
    (v) => {
      expect(() => controlerCitations(t("un texte"), [src(QUOTE)], { seuilCopieMots: v })).toThrow(
        RangeError,
      );
      expect(() => controlerCitations(t("un texte"), [src(QUOTE)], { seuilCopieMots: v })).toThrow(
        /seuilCopieMots/,
      );
    },
  );

  it("l'erreur est levée même sans source lisible", () => {
    expect(() => controlerCitations(t("un texte"), undefined, { seuilCopieMots: 0 })).toThrow(
      RangeError,
    );
  });
});
