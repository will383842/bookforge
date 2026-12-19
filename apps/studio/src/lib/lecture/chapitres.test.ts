import { describe, expect, it } from "vitest";
import type { EtatLivre } from "@bookforge/shared";
import { enCours, termine } from "../../../../../packages/shared/src/console/exemples";
import { navigationLecture } from "./chapitres";

describe("navigationLecture", () => {
  it("ouvre le premier chapitre écrit par défaut et donne suivant sans précédent", () => {
    const n = navigationLecture(termine, null);
    expect(n.courant?.numero).toBe(0);
    expect(n.precedent).toBeNull();
    expect(n.suivant?.numero).toBe(1);
    expect(n.sommaire.map((s) => s.numero)).toEqual([0, 1, 2]);
  });
  it("donne précédent et suivant au milieu, et plus de suivant à la fin", () => {
    expect(navigationLecture(termine, 1).precedent?.numero).toBe(0);
    expect(navigationLecture(termine, 2).suivant).toBeNull();
  });
  it("un numéro inconnu retombe sur le premier chapitre lisible", () => {
    expect(navigationLecture(termine, 99).courant?.numero).toBe(0);
  });
  it("un chapitre non écrit est dans le sommaire mais pas lisible", () => {
    const n = navigationLecture(enCours, null);
    const pasEcrits = n.sommaire.filter((s) => !s.lisible);
    expect(pasEcrits.length).toBeGreaterThan(0);
    const cible = pasEcrits[0];
    expect(navigationLecture(enCours, cible?.numero ?? 0).courant?.lisible).toBe(false);
  });
  it("un livre sans chapitre n'a pas de chapitre courant", () => {
    const vide: EtatLivre = { ...termine, chapitres: [] };
    expect(navigationLecture(vide, null).courant).toBeNull();
  });
});
