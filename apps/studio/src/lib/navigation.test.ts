/**
 * La navigation transverse : ce qui est actif, et surtout ce qui ne doit pas l'être.
 *
 * Trois pièges, tous rencontrés en écrivant le module : `/` préfixe de tout, un livre
 * ouvert qui doit rester dans sa section, et un chemin voisin (`/livres-anciens`) qu'un
 * `startsWith` grossier rattacherait à `/livre`.
 */

import { describe, expect, it } from "vitest";
import {
  ANCIENS_ECRANS,
  ONGLETS_CONSOLE,
  SECTIONS,
  ongletsVisibles,
  sectionActive,
  sectionsVisibles,
} from "./navigation";

describe("les sections du menu", () => {
  it("suit l'ordre de la console : Mes livres, Nouveau livre, Styles, Auteurs, Dépenses, Réglages", () => {
    expect(SECTIONS.map((section) => section.libelle)).toEqual([
      "Mes livres",
      "Nouveau livre",
      "Styles",
      "Auteurs",
      "Dépenses",
      "Réglages",
    ]);
  });

  it("n'a ni doublon de clé ni doublon de route", () => {
    const cles = SECTIONS.map((section) => section.cle);
    const routes = SECTIONS.map((section) => section.href);
    expect(new Set(cles).size).toBe(cles.length);
    expect(new Set(routes).size).toBe(routes.length);
  });

  it("donne à chaque section un libellé et une aide en français, jamais vides", () => {
    for (const section of SECTIONS) {
      expect(section.libelle.trim().length).toBeGreaterThan(0);
      expect(section.aide.trim().length).toBeGreaterThan(0);
    }
  });

  it("masque les entrées dont la page n'existe pas encore", () => {
    const visibles = sectionsVisibles().map((section) => section.cle);
    expect(visibles).toEqual(["livres", "nouveau", "reglages"]);
    for (const absente of ["styles", "auteurs", "depenses"]) {
      expect(visibles).not.toContain(absente);
    }
  });

  it("n'allume jamais une section masquée", () => {
    expect(sectionActive("/auteurs")).toBeUndefined();
    expect(sectionActive("/styles")).toBeUndefined();
    expect(sectionActive("/depenses")).toBeUndefined();
  });

  it("garde Journal et les anciens écrans joignables, sous Réglages", () => {
    expect(ANCIENS_ECRANS.map((ecran) => ecran.href)).toEqual(["/journal", "/personas"]);
    expect(sectionActive("/journal")).toBe("reglages");
    expect(sectionActive("/personas")).toBe("reglages");
  });
});

describe("les onglets d'un livre", () => {
  it("suivent l'ordre de la console, avec un champ disponible", () => {
    expect(ONGLETS_CONSOLE.map((onglet) => onglet.libelle)).toEqual([
      "Suivi",
      "Lire",
      "Schémas",
      "Couverture",
      "Amazon",
      "Langues",
    ]);
    for (const onglet of ONGLETS_CONSOLE) expect(typeof onglet.disponible).toBe("boolean");
  });

  it("n'affiche aucun onglet neuf dont la page manque, et garde les anciens", () => {
    const anciens = [
      { cle: "", libelle: "Manuscrit" },
      { cle: "couverture", libelle: "Couverture" },
    ];
    const { nouveaux, anciens: gardes } = ongletsVisibles(anciens);
    // « couverture » est déjà un ancien onglet : pas de doublon ; les autres onglets disponibles restent.
    expect(nouveaux.map((onglet) => onglet.cle)).not.toContain("couverture");
    expect(nouveaux.every((onglet) => onglet.disponible)).toBe(true);
    expect(gardes).toEqual(anciens);
  });

  it("affiche un onglet neuf disponible qui n'existait pas avant", () => {
    const { nouveaux } = ongletsVisibles([{ cle: "", libelle: "Manuscrit" }]);
    expect(nouveaux.map((onglet) => onglet.cle)).toEqual(
      ONGLETS_CONSOLE.filter((onglet) => onglet.disponible).map((onglet) => onglet.cle),
    );
    expect(nouveaux.map((onglet) => onglet.cle)).toContain("couverture");
  });
});

describe("sectionActive — le repère de position", () => {
  it("n'allume la bibliothèque que sur la racine EXACTE", () => {
    expect(sectionActive("/")).toBe("livres");
    // Le piège du module : `/` est préfixe de toute URL. Un `startsWith` naïf allumerait
    // « Bibliothèque » ici, en même temps que « Réglages ».
    expect(sectionActive("/reglages")).toBe("reglages");
    expect(sectionActive("/journal")).toBe("reglages");
    expect(sectionActive("/nouveau")).toBe("nouveau");
  });

  it("garde la bibliothèque active dans l'atelier d'un livre et sur un run", () => {
    expect(sectionActive("/livre/abc")).toBe("livres");
    expect(sectionActive("/livre/abc/qualite")).toBe("livres");
    expect(sectionActive("/run/xyz")).toBe("livres");
  });

  it("ne rattache pas un chemin voisin à une section par simple préfixe", () => {
    expect(sectionActive("/livres-anciens")).toBeUndefined();
    expect(sectionActive("/personas-archives")).toBeUndefined();
    expect(sectionActive("/reglages-avances")).toBeUndefined();
  });

  it("traite la barre finale comme la même page", () => {
    expect(sectionActive("/personas/")).toBe("reglages");
    expect(sectionActive("/reglages/")).toBe("reglages");
  });

  it("rend undefined sur un chemin inconnu — aucune section allumée au hasard", () => {
    expect(sectionActive("/inconnu")).toBeUndefined();
    expect(sectionActive("/fichier")).toBeUndefined();
  });
});
