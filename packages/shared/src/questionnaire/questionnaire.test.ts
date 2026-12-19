import { describe, expect, it } from "vitest";
import { MOLD_KEYS } from "../schemas/common";
import { launchBriefSchema } from "../schemas/launch-brief";
import { launchOptionsSchema } from "../schemas/launch";
import {
  STYLES,
  STYLE_D_APRES_UN_LIVRE,
  TYPES_DE_LIVRE,
  nombreAnnonce,
  questionnaireVersLivre,
  questionnaireSaisieSchema,
  type QuestionnaireSaisie,
} from "./index";

const saisie: QuestionnaireSaisie = {
  titre: "  Sept habitudes pour mieux dormir : guide à 12 ans & plus  ",
  type: "guide-pratique",
  style: { cle: "fable-a-deux-mentors" },
  sujet: "Apprendre à dormir mieux",
  lecteur: "Une personne de 12 ans ou plus",
  promesse: "Dormir plus tôt dès la semaine prochaine",
  mode: "api",
  nomAuteur: "Camille Exemple",
  biographie: { texte: "Une bio inventée.", versionFiche: "2026-12-19" },
  placeMarque: "aucune",
};

describe("TYPES_DE_LIVRE", () => {
  it("contient les six types attendus, sans fiction", () => {
    expect(TYPES_DE_LIVRE.map((t) => t.libelle)).toEqual([
      "Guide pratique",
      "Business direct",
      "Histoires et leçons",
      "Principes de vie",
      "Changer sa façon de voir",
      "Histoire vraie",
    ]);
    expect(TYPES_DE_LIVRE).toHaveLength(6);
  });

  it("n'utilise que des moules existants, `guide` et `essai`, jamais `fiction`", () => {
    for (const t of TYPES_DE_LIVRE) {
      expect(MOLD_KEYS).toContain(t.moule);
      expect(["guide", "essai"]).toContain(t.moule);
    }
    expect(TYPES_DE_LIVRE.filter((t) => t.moule === "guide")).toHaveLength(2);
    expect(TYPES_DE_LIVRE.filter((t) => t.moule === "essai")).toHaveLength(4);
  });

  it("a des clés stables et uniques", () => {
    const cles = TYPES_DE_LIVRE.map((t) => t.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const c of cles) expect(c).toMatch(/^[a-z0-9-]+$/);
  });
});

describe("STYLES", () => {
  it("a des clés stables et uniques, un libellé et un profil de narration", () => {
    const cles = STYLES.map((s) => s.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const s of STYLES) {
      expect(s.cle).toMatch(/^[a-z0-9-]+$/);
      expect(s.libelle.length).toBeGreaterThan(0);
      expect(s.profil.length).toBeGreaterThan(0);
    }
    expect(cles).toContain(STYLE_D_APRES_UN_LIVRE);
  });

  it("refuse le choix « d'après un livre » sans titre ni auteur", () => {
    const base = { ...saisie, style: { cle: STYLE_D_APRES_UN_LIVRE } };
    expect(questionnaireSaisieSchema.safeParse(base).success).toBe(false);
    const sansAuteur = {
      ...base,
      style: { cle: STYLE_D_APRES_UN_LIVRE, livreModele: { titre: "T" } },
    };
    expect(questionnaireSaisieSchema.safeParse(sansAuteur).success).toBe(false);
    const sansTitre = {
      ...base,
      style: { cle: STYLE_D_APRES_UN_LIVRE, livreModele: { auteur: "A" } },
    };
    expect(questionnaireSaisieSchema.safeParse(sansTitre).success).toBe(false);
    const complet = {
      ...base,
      style: { cle: STYLE_D_APRES_UN_LIVRE, livreModele: { titre: "T", auteur: "A" } },
    };
    expect(questionnaireSaisieSchema.safeParse(complet).success).toBe(true);
  });

  it("refuse un style inconnu", () => {
    expect(
      questionnaireSaisieSchema.safeParse({ ...saisie, style: { cle: "inconnu" } }).success,
    ).toBe(false);
  });
});

describe("questionnaireVersLivre", () => {
  it("rend le titre au caractère près (espaces, accents et symboles compris)", () => {
    const { options, brief } = questionnaireVersLivre(saisie);
    expect(options.title).toBe(saisie.titre);
    expect(brief.sujet).toBe("Apprendre à dormir mieux");
  });

  it("donne `chaine: clarte-1` à tout nouveau livre, dans les options ET dans le bref", () => {
    const { options, brief } = questionnaireVersLivre(saisie);
    expect(options.chaine).toBe("clarte-1");
    expect(brief.chaine).toBe("clarte-1");
    expect(brief.version).toBe(1);
  });

  it("rend des options et un bref valides pour leurs schémas", () => {
    const { options, brief } = questionnaireVersLivre(saisie);
    expect(launchOptionsSchema.safeParse(options).success).toBe(true);
    expect(launchBriefSchema.safeParse(brief).success).toBe(true);
  });

  it("choisit le moule du type", () => {
    for (const t of TYPES_DE_LIVRE) {
      const { options } = questionnaireVersLivre({ ...saisie, type: t.cle });
      expect(options.mold).toBe(t.moule);
    }
  });

  it("place `aucune` : brand aucune", () => {
    const { options, brief } = questionnaireVersLivre({ ...saisie, placeMarque: "aucune" });
    expect(options.brand).toBe("aucune");
    expect(brief.placeMarque).toBe("aucune");
  });

  it("place `fin` : mention-discrete et brandMentions 0", () => {
    const { options, brief } = questionnaireVersLivre({ ...saisie, placeMarque: "fin" });
    expect(options.brand).toBe("mention-discrete");
    expect(options.brandMentions).toBe(0);
    expect(brief.placeMarque).toBe("fin");
  });

  it("place `livre` : livre-de-marque", () => {
    const { options, brief } = questionnaireVersLivre({ ...saisie, placeMarque: "livre" });
    expect(options.brand).toBe("livre-de-marque");
    expect(brief.placeMarque).toBe("livre");
  });

  it("garde la clé du style et le livre modèle dans le bref", () => {
    const { brief } = questionnaireVersLivre({
      ...saisie,
      style: { cle: STYLE_D_APRES_UN_LIVRE, livreModele: { titre: "T", auteur: "A" } },
    });
    expect(brief.style).toEqual({
      cle: STYLE_D_APRES_UN_LIVRE,
      livreModele: { titre: "T", auteur: "A" },
    });
  });

  it("transmet les histoires avec accord de publication et noms changés", () => {
    const { brief } = questionnaireVersLivre({
      ...saisie,
      histoires: [
        { texte: "Une histoire.", origine: "auteur", accordPublication: true, nomsChanges: false },
      ],
    });
    expect(brief.histoires[0]).toMatchObject({ accordPublication: true, nomsChanges: false });
  });

  it("refuse une saisie invalide par une exception claire, sans rien rendre", () => {
    expect(() => questionnaireVersLivre({ ...saisie, titre: "" })).toThrow();
    expect(() => questionnaireVersLivre({ ...saisie, type: "fiction" as never })).toThrow();
  });

  it("refuse un titre ou un sous-titre blanc ou contenant un NUL, sans rogner un titre valide", () => {
    for (const mauvais of ["   ", "\u0020\u0020\u0020", "A\u0000B"]) {
      expect(() => questionnaireVersLivre({ ...saisie, titre: mauvais })).toThrow(/titre/i);
      expect(() => questionnaireVersLivre({ ...saisie, sousTitre: mauvais })).toThrow(
        /sous-titre/i,
      );
    }
    const { options } = questionnaireVersLivre({ ...saisie, titre: "  Sept…  " });
    expect(options.title).toBe("  Sept…  ");
  });

  it("refuse un livre modèle sur un style qui n'est pas « d'après un livre »", () => {
    const r = questionnaireSaisieSchema.safeParse({
      ...saisie,
      style: { cle: "voix-de-l-auteur", livreModele: { titre: "X", auteur: "Y" } },
    });
    expect(r.success).toBe(false);
  });

  it("refuse les valeurs hors bornes de la saisie", () => {
    expect(questionnaireSaisieSchema.safeParse({ ...saisie, targetWords: 10 }).success).toBe(false);
    expect(questionnaireSaisieSchema.safeParse({ ...saisie, targetWords: 5_000_000 }).success).toBe(
      false,
    );
    const histoires = Array.from({ length: 31 }, () => ({
      texte: "H.",
      origine: "auteur" as const,
      accordPublication: true,
      nomsChanges: false,
    }));
    expect(questionnaireSaisieSchema.safeParse({ ...saisie, histoires }).success).toBe(false);
  });

  it("n'accepte aucun champ inconnu dans la saisie", () => {
    expect(questionnaireSaisieSchema.safeParse({ ...saisie, brand: "aucune" }).success).toBe(false);
  });
});

describe("nombreAnnonce", () => {
  it.each([
    ["7 habitudes pour mieux dormir", 7],
    ["Les 12 lois de la confiance", 12],
    ["Sept habitudes pour mieux dormir", 7],
    ["Les dix erreurs du débutant", 10],
    ["Vingt-cinq idées pour changer de vie", 25],
    ["Vingt et un conseils simples", 21],
    ["Quatre-vingt-dix leçons de vie", 90],
    ["Trois histoires vraies", 3],
    ["Les 3 piliers", 3],
  ])("« %s » annonce %i", (titre, attendu) => {
    expect(nombreAnnonce(titre)).toBe(attendu);
  });

  it.each([
    "Dormir mieux",
    "Le guide 2024 du sommeil",
    "En 2025, dormir autrement",
    "Un livre facile à lire dès 12 ans",
    "Le sommeil expliqué aux enfants de 12 ans",
    "Changer de vie en 30 jours",
    "Gagner 10 000 euros",
    "Un homme, une idée",
    "Les deux mentors",
    "1 secret",
    "3 millions de lecteurs",
    "13 mètres de haut",
    "5 kilos en 30 jours",
    "40 degrés à l'ombre",
    "Les 4 litres du matin",
    "20 pourcent de mieux",
    "",
  ])("« %s » n'annonce aucun nombre", (titre) => {
    expect(nombreAnnonce(titre)).toBeNull();
  });

  it("garde le premier nombre annoncé quand une année suit", () => {
    expect(nombreAnnonce("7 habitudes de 2024")).toBe(7);
  });

  it("passe un âge placé avant le nombre annoncé", () => {
    expect(nombreAnnonce("Dès 12 ans : 7 habitudes")).toBe(7);
  });

  it("ignore l'année même suivie d'un nom, et prend le nombre annoncé ensuite", () => {
    expect(nombreAnnonce("En 2024 : 5 règles d'or")).toBe(5);
  });
});
