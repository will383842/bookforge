import { describe, expect, it } from "vitest";
import { AJOUT_LIVRE_MODELE_DISPONIBLE, STYLES } from "./styles";

describe("cartes de styles", () => {
  it("cinq styles prêts, identifiants uniques", () => {
    expect(STYLES.length).toBe(5);
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(STYLES.length);
  });
  it("chaque carte a une description et un exemple court, écrit pour l'outil", () => {
    for (const s of STYLES) {
      expect(s.description.length).toBeGreaterThan(20);
      expect(s.exemple.length).toBeGreaterThan(40);
      expect(s.exemple.length).toBeLessThanOrEqual(400);
      expect(s.origineExemple).toBe("ecrit-pour-l-outil");
    }
  });
  it("aucun exemple ne cite le nom du style ni un titre de livre protégé", () => {
    for (const s of STYLES) {
      const texte = `${s.description} ${s.exemple}`.toLowerCase();
      for (const interdit of [
        "hormozi",
        "père riche",
        "se faire des amis",
        "autoroute du millionnaire",
        "kiyosaki",
        "carnegie",
        "fastlane",
        "demarco",
      ]) {
        expect(texte).not.toContain(interdit);
      }
    }
  });
  it("« Ajouter un livre modèle » reste masqué", () => {
    expect(AJOUT_LIVRE_MODELE_DISPONIBLE).toBe(false);
  });
});
