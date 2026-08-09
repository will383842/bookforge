/**
 * La navigation transverse : ce qui est actif, et surtout ce qui ne doit pas l'être.
 *
 * Trois pièges, tous rencontrés en écrivant le module : `/` préfixe de tout, un livre
 * ouvert qui doit rester dans sa section, et un chemin voisin (`/livres-anciens`) qu'un
 * `startsWith` grossier rattacherait à `/livre`.
 */

import { describe, expect, it } from "vitest";
import { SECTIONS, sectionActive } from "./navigation";

describe("les sections transverses", () => {
  it("couvre les écrans « Autres » de docs/14 §2, sans doublon de clé ni de route", () => {
    const cles = SECTIONS.map((section) => section.cle);
    const routes = SECTIONS.map((section) => section.href);
    expect(new Set(cles).size).toBe(cles.length);
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes).toContain("/");
    expect(routes).toContain("/personas");
    expect(routes).toContain("/journal");
    expect(routes).toContain("/reglages");
  });

  it("donne à chaque section un libellé et une aide en français, jamais vides", () => {
    for (const section of SECTIONS) {
      expect(section.libelle.trim().length).toBeGreaterThan(0);
      // L'aide sert d'infobulle ET de complément au lecteur d'écran : une entrée qui ne
      // s'explique pas oblige à cliquer pour savoir ce qu'elle fait.
      expect(section.aide.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("sectionActive — le repère de position", () => {
  it("n'allume la bibliothèque que sur la racine EXACTE", () => {
    expect(sectionActive("/")).toBe("bibliotheque");
    // Le piège du module : `/` est préfixe de toute URL. Un `startsWith` naïf allumerait
    // « Bibliothèque » ici, en même temps que « Réglages ».
    expect(sectionActive("/reglages")).toBe("reglages");
    expect(sectionActive("/journal")).toBe("journal");
    expect(sectionActive("/nouveau")).toBe("nouveau");
  });

  it("garde la bibliothèque active dans l'atelier d'un livre et sur un run", () => {
    expect(sectionActive("/livre/abc")).toBe("bibliotheque");
    expect(sectionActive("/livre/abc/qualite")).toBe("bibliotheque");
    expect(sectionActive("/run/xyz")).toBe("bibliotheque");
  });

  it("ne rattache pas un chemin voisin à une section par simple préfixe", () => {
    expect(sectionActive("/livres-anciens")).toBeUndefined();
    expect(sectionActive("/personas-archives")).toBeUndefined();
  });

  it("traite la barre finale comme la même page", () => {
    expect(sectionActive("/personas/")).toBe("personas");
    expect(sectionActive("/reglages/")).toBe("reglages");
  });

  it("rend undefined sur un chemin inconnu — aucune section allumée au hasard", () => {
    expect(sectionActive("/inconnu")).toBeUndefined();
    expect(sectionActive("/fichier")).toBeUndefined();
  });
});
