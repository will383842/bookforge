/** Brief illisible en clarte-1 : le livre s'arrête, jamais de repli silencieux (PR 51, point 7). */
import { describe, expect, it } from "vitest";
import { isBookForgeError } from "@bookforge/shared";
import { briefValide } from "../execute";

const VALIDE = {
  version: 1,
  sujet: "Sauvegarder ses fichiers",
  lecteur: "Un débutant",
  promesse: "Savoir si ses fichiers sont protégés",
  style: { cle: "direct" },
  histoires: [],
  faits: [],
  mode: "api",
  nomAuteur: "Plume",
  biographie: { texte: "Une biographie.", versionFiche: "v1" },
  chaine: "clarte-1",
};

describe("briefValide", () => {
  it("clarte-1 + brief valide : le brief", () => {
    expect(briefValide(VALIDE, true)?.chaine).toBe("clarte-1");
  });

  it("clarte-1 + brief présent mais invalide : CONFIG_INVALID avec un message clair", () => {
    let erreur: unknown;
    try {
      briefValide({ ...VALIDE, sujet: 42 }, true);
    } catch (e) {
      erreur = e;
    }
    expect(isBookForgeError(erreur)).toBe(true);
    if (!isBookForgeError(erreur)) return;
    expect(erreur.code).toBe("CONFIG_INVALID");
    expect(erreur.message).toMatch(/bref de lancement/i);
    expect(erreur.message).toMatch(/illisible|invalide/i);
    expect(erreur.message).toContain("sujet");
  });

  it("clarte-1 + brief absent ou nul : null (aucune option ne peut venir d'un brief absent)", () => {
    expect(briefValide(null, true)).toBeNull();
    expect(briefValide(undefined, true)).toBeNull();
  });

  it("sans clarte-1 : un brief invalide reste un repli à null, comme avant", () => {
    expect(briefValide({ ...VALIDE, sujet: 42 }, false)).toBeNull();
    expect(briefValide("n'importe quoi", false)).toBeNull();
  });
});
