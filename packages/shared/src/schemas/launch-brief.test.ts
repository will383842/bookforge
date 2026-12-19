import { describe, expect, it } from "vitest";
import { launchBriefSchema } from "./launch-brief";

const valide = {
  version: 1,
  sujet: "Apprendre à dormir mieux",
  lecteur: "Une personne de 12 ans ou plus",
  promesse: "Dormir plus tôt dès la semaine prochaine",
  style: { cle: "histoires-et-lecons" },
  histoires: [{ texte: "Un soir, la lumière est restée allumée.", origine: "auteur" }],
  faits: [{ texte: "Le sommeil d'un adulte dure environ 8 heures.", origine: "document" }],
  mode: "api",
  nomAuteur: "Camille Exemple",
  biographie: { texte: "Une bio inventée.", versionFiche: "2026-12-19" },
};

function refus(valeur: unknown): { champ: string; message: string } | undefined {
  const r = launchBriefSchema.safeParse(valeur);
  if (r.success) return undefined;
  const i = r.error.issues[0]!;
  return { champ: i.path.join("."), message: i.message };
}

describe("launchBriefSchema", () => {
  it("accepte un bref valide, y compris le livre modèle", () => {
    expect(launchBriefSchema.safeParse(valide).success).toBe(true);
    const avecModele = { ...valide, style: { cle: "x", livreModele: { titre: "T", auteur: "A" } } };
    expect(launchBriefSchema.safeParse(avecModele).success).toBe(true);
  });

  it("refuse une version inconnue ou absente", () => {
    expect(refus({ ...valide, version: 2 })?.champ).toBe("version");
    const { version: _v, ...sans } = valide;
    expect(refus(sans)?.champ).toBe("version");
  });

  it("refuse un champ inconnu, y compris des comptes", () => {
    expect(refus({ ...valide, comptes: ["A", "B"] })?.message).toMatch(/comptes/);
  });

  it("refuse un mode inconnu", () => {
    expect(refus({ ...valide, mode: "gratuit" })?.champ).toBe("mode");
  });

  it("refuse un texte trop long", () => {
    expect(refus({ ...valide, sujet: "a".repeat(501) })?.champ).toBe("sujet");
    const long = { texte: "a".repeat(2001), origine: "auteur" };
    expect(refus({ ...valide, histoires: [long] })?.champ).toBe("histoires.0.texte");
    expect(refus({ ...valide, histoires: Array(31).fill(valide.histoires[0]) })?.champ).toBe(
      "histoires",
    );
  });

  it("refuse une histoire ou un fait sans origine", () => {
    expect(refus({ ...valide, faits: [{ texte: "Un fait." }] })?.champ).toBe("faits.0.origine");
    expect(refus({ ...valide, histoires: [{ texte: "x", origine: " " }] })?.champ).toBe(
      "histoires.0.origine",
    );
  });

  it("exige la version de la fiche avec la biographie copiée", () => {
    expect(refus({ ...valide, biographie: { texte: "bio" } })?.champ).toBe(
      "biographie.versionFiche",
    );
  });

  it("refuse un caractère NUL, avec un message clair", () => {
    const r = refus({ ...valide, sujet: "bon\u0000jour" });
    expect(r?.champ).toBe("sujet");
    expect(r?.message).toMatch(/NUL/);
    expect(refus({ ...valide, histoires: [{ texte: "a\u0000", origine: "auteur" }] })?.champ).toBe(
      "histoires.0.texte",
    );
    expect(
      refus({ ...valide, biographie: { texte: "bio\u0000", versionFiche: "1" } })?.message,
    ).toMatch(/NUL/);
  });

  it("refuse une biographie vide ou faite d'espaces", () => {
    for (const vide of ["", "   "]) {
      const r = refus({ ...valide, biographie: { texte: vide, versionFiche: "1" } });
      expect(r?.champ).toBe("biographie.texte");
      expect(r?.message).toMatch(/vide/);
    }
  });

  it("limite l'origine à la liste fermée ; la précision libre est un champ à part", () => {
    for (const origine of ["auteur", "document", "entretien"]) {
      expect(
        launchBriefSchema.safeParse({ ...valide, faits: [{ texte: "Un fait.", origine }] }).success,
      ).toBe(true);
    }
    expect(refus({ ...valide, faits: [{ texte: "Un fait.", origine: "wikipédia" }] })?.champ).toBe(
      "faits.0.origine",
    );
    const avecPrecision = {
      ...valide,
      faits: [{ texte: "Un fait.", origine: "document", precision: "rapport 2024, page 3" }],
    };
    expect(launchBriefSchema.safeParse(avecPrecision).success).toBe(true);
    expect(
      refus({ ...valide, faits: [{ texte: "x", origine: "document", precision: "a".repeat(201) }] })
        ?.champ,
    ).toBe("faits.0.precision");
  });

  it("accepte un ancien bref sans les clés de la chaîne claire (rien n'est ajouté à la lecture)", () => {
    const r = launchBriefSchema.safeParse(valide);
    expect(r.success).toBe(true);
    if (r.success) {
      expect("chaine" in r.data).toBe(false);
      expect("placeMarque" in r.data).toBe(false);
    }
  });

  it("accepte `chaine` et `placeMarque`, et refuse toute autre valeur", () => {
    expect(launchBriefSchema.safeParse({ ...valide, chaine: "clarte-1" }).success).toBe(true);
    expect(refus({ ...valide, chaine: "clarte-2" })?.champ).toBe("chaine");
    for (const place of ["aucune", "fin", "livre"]) {
      expect(launchBriefSchema.safeParse({ ...valide, placeMarque: place }).success).toBe(true);
    }
    expect(refus({ ...valide, placeMarque: "partout" })?.champ).toBe("placeMarque");
  });

  it("garde `version: 1` avec les nouvelles clés", () => {
    expect(refus({ ...valide, chaine: "clarte-1", version: 2 })?.champ).toBe("version");
  });

  it("accepte `accordPublication` et `nomsChanges` sur une histoire, jamais sur un fait", () => {
    const histoire = {
      texte: "Un soir, la lumière est restée allumée.",
      origine: "auteur",
      accordPublication: true,
      nomsChanges: false,
    };
    expect(launchBriefSchema.safeParse({ ...valide, histoires: [histoire] }).success).toBe(true);
    expect(refus({ ...valide, histoires: [{ ...histoire, accordPublication: "oui" }] })?.champ).toBe(
      "histoires.0.accordPublication",
    );
    expect(refus({ ...valide, faits: [{ ...histoire }] })?.message).toMatch(/accordPublication/);
  });
});
