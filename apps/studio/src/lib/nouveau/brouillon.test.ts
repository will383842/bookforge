import { describe, expect, it } from "vitest";
import {
  ECRANS,
  brouillonVide,
  brouillonSchema,
  conseilTitre,
  erreursEcran,
  ecranBloquant,
  messageTropLong,
  type Brouillon,
} from "./brouillon";

const base = (): Brouillon => brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001");

function complet(): Brouillon {
  return {
    ...base(),
    titre: "Le prix du silence",
    auteurNom: "Camille Essai",
    sujet: "Apprendre à négocier sans se justifier.",
    lecteur: "Un indépendant qui vend ses services.",
    typeCle: "histoires-et-lecons",
    styleCle: "voix-de-l-auteur",
  };
}

describe("brouillon", () => {
  it("compte neuf écrans, dans l'ordre de la console, sans question de langue", () => {
    expect(ECRANS.map((e) => e.cle)).toEqual([
      "titre",
      "sujet",
      "type",
      "style",
      "histoires",
      "axion",
      "longueur",
      "paiement",
      "recap",
    ]);
    expect(
      JSON.stringify(brouillonVide("b-x1234567", "2026-12-19T10:00:00.000Z", "c-x1234567")),
    ).not.toMatch(/langue|locale/i);
  });

  it("démarre avec les défauts : Axion-IA éteint, plafond 60 $, crédits API", () => {
    const b = base();
    expect(b.axion).toEqual({ actif: false, place: null });
    expect(b.plafondCentimes).toBe(6000);
    expect(b.paiement).toBe("credits_api");
    expect(b.etape).toBe(0);
    expect(brouillonSchema.safeParse(b).success).toBe(true);
  });

  it("refuse un champ inconnu (schéma strict)", () => {
    expect(brouillonSchema.safeParse({ ...base(), clef: "x" }).success).toBe(false);
  });

  describe("conseil sur le titre", () => {
    it("ne dit rien d'un titre clair", () => {
      expect(conseilTitre("Le prix du silence")).toBeNull();
    });
    it("prévient quand le titre contient un nombre, sans bloquer", () => {
      expect(conseilTitre("Les 7 règles de la vente")).toMatch(/nombre/);
      expect(erreursEcran({ ...complet(), titre: "Les 7 règles" }, "titre")).toEqual({});
    });
    it("prévient quand le titre est peu clair", () => {
      expect(conseilTitre("Ok")).toMatch(/court|clair/);
      expect(conseilTitre("...")).toMatch(/clair/);
    });
    it("ne propose aucune réécriture", () => {
      expect(conseilTitre("Les 7 règles")).not.toMatch(/Les 7 règles/);
    });
  });

  describe("validation par écran", () => {
    it("exige un titre et un auteur", () => {
      expect(Object.keys(erreursEcran(base(), "titre")).sort()).toEqual(["auteurNom", "titre"]);
    });
    it("nomme le dépassement d'un titre trop long", () => {
      const e = erreursEcran({ ...complet(), titre: "a".repeat(230) }, "titre");
      expect(e.titre).toBe(messageTropLong(230, 200));
      expect(e.titre).toContain("30 de trop");
      expect(e.titre).toContain("maximum 200");
    });
    it("compte comme la commande : espaces autour ignorés", () => {
      expect(erreursEcran({ ...complet(), titre: `  ${"a".repeat(200)}  ` }, "titre")).toEqual({});
    });
    it("nomme le dépassement du sujet et du lecteur", () => {
      const e = erreursEcran(
        { ...complet(), sujet: "s".repeat(2100), lecteur: "l".repeat(2001) },
        "sujet",
      );
      expect(e.sujet).toContain("100 de trop");
      expect(e.lecteur).toContain("1 de trop");
    });
    it("exige un type, puis un style", () => {
      expect(erreursEcran(base(), "type").typeCle).toBeDefined();
      expect(erreursEcran(base(), "style").styleCle).toBeDefined();
    });
    it("style « d'après un livre » : titre et auteur du livre exigés", () => {
      const b = { ...complet(), styleCle: "d-apres-un-livre" };
      expect(Object.keys(erreursEcran(b, "style")).sort()).toEqual([
        "styleModele.auteur",
        "styleModele.titre",
      ]);
      const ok = { ...b, styleModele: { titre: "Un livre", auteur: "Quelqu'un" } };
      expect(erreursEcran(ok, "style")).toEqual({});
    });
    it("n'exige jamais d'histoires, mais nomme une histoire trop longue", () => {
      expect(erreursEcran(complet(), "histoires")).toEqual({});
      const e = erreursEcran({ ...complet(), histoires: ["ok", "h".repeat(5003)] }, "histoires");
      expect(e["histoires.1"]).toContain("3 de trop");
    });
    it("limite à 50 histoires", () => {
      const e = erreursEcran(
        { ...complet(), histoires: Array.from({ length: 51 }, () => "x") },
        "histoires",
      );
      expect(e.histoires).toBeDefined();
    });
    it("Axion-IA allumé sans place : refusé ; éteint : rien à dire", () => {
      expect(erreursEcran(complet(), "axion")).toEqual({});
      const e = erreursEcran({ ...complet(), axion: { actif: true, place: null } }, "axion");
      expect(e.axionPlace).toBeDefined();
    });
    it("longueur dans les bornes du moteur ; format papier connu", () => {
      expect(erreursEcran({ ...complet(), longueur: 4000 }, "longueur").longueur).toBeDefined();
      expect(erreursEcran({ ...complet(), longueur: 60_000 }, "longueur").longueur).toBeDefined();
      expect(
        erreursEcran({ ...complet(), formatPapier: "inconnu" }, "longueur").formatPapier,
      ).toBeDefined();
      expect(erreursEcran(complet(), "longueur")).toEqual({});
    });
    it("plafond : au-dessus du maximum, le message parle du maximum et non du minimum", () => {
      const m = erreursEcran(
        { ...complet(), plafondCentimes: 100_000_100 },
        "paiement",
      ).plafondCentimes;
      expect(m).toMatch(/1 000 000 \$/);
      expect(m).not.toMatch(/au moins/);
      expect(
        erreursEcran({ ...complet(), plafondCentimes: 100_000_000 }, "paiement").plafondCentimes,
      ).toBeUndefined();
      expect(
        erreursEcran({ ...complet(), plafondCentimes: 50 }, "paiement").plafondCentimes,
      ).toMatch(/au moins 1 \$/);
    });

    it("plafond : au moins 1 $, entier de centimes", () => {
      expect(
        erreursEcran({ ...complet(), plafondCentimes: 50 }, "paiement").plafondCentimes,
      ).toBeDefined();
      expect(
        erreursEcran({ ...complet(), plafondCentimes: 12.5 }, "paiement").plafondCentimes,
      ).toBeDefined();
      expect(erreursEcran(complet(), "paiement")).toEqual({});
    });
  });

  it("repère le premier écran bloquant avant le lancement", () => {
    expect(ecranBloquant(complet())).toBeNull();
    expect(ecranBloquant({ ...complet(), typeCle: null })).toBe("type");
    expect(ecranBloquant(base())).toBe("titre");
  });
});

describe("valeurs de départ venues des réglages", () => {
  it("sans valeurs de départ : les valeurs actuelles", () => {
    const b = brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001");
    expect(b.plafondCentimes).toBe(6000);
    expect(b.formatPapier).toBe("5.5x8.5");
    expect(b.paiement).toBe("credits_api");
    expect(b.auteurId).toBeNull();
    expect(b.auteurNom).toBe("");
  });
  it("les valeurs données remplacent seulement ce qu'elles nomment", () => {
    const b = brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001", {
      plafondCentimes: 4500,
      formatPapier: "6x9",
      paiement: "forfait_max",
      auteurId: "a-1",
      auteurNom: "Will",
    });
    expect(b).toMatchObject({
      plafondCentimes: 4500,
      formatPapier: "6x9",
      paiement: "forfait_max",
      auteurId: "a-1",
      auteurNom: "Will",
      longueur: 25_000,
    });
  });
  it("un ancien brouillon à clé de style d'avant ne plante pas : style à redemander", () => {
    const b = { ...base(), styleCle: "franc-qui-bouscule" };
    expect(erreursEcran(b, "style").styleCle).toMatch(/n'existe plus/);
    expect(erreursEcran({ ...base(), styleCle: "voix-de-l-auteur" }, "style")).toEqual({});
  });
});
