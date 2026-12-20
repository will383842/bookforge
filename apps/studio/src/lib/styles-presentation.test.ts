import { describe, expect, it } from "vitest";
import { STYLE_CLES, STYLE_D_APRES_UN_LIVRE, STYLES as STYLES_COMMUNS } from "@bookforge/shared";
import {
  CLE_STYLE_MODELE,
  STYLES_PRESENTES,
  migrerCleStyle,
  presentationStyle,
} from "./styles-presentation";

describe("présentation des styles : une seule liste, indexée par le registre commun", () => {
  it("chaque clé du registre commun a une présentation, et rien de plus (sinon rouge)", () => {
    const miennes = STYLES_PRESENTES.map((s) => s.cle).sort();
    expect(miennes).toEqual([...STYLE_CLES].sort());
    expect(new Set(miennes).size).toBe(miennes.length);
  });
  it("la clé du livre modèle est celle du registre commun", () => {
    expect(CLE_STYLE_MODELE).toBe(STYLE_D_APRES_UN_LIVRE);
  });
  it("noms affichés demandés, Williams Jullin en premier", () => {
    expect(STYLES_PRESENTES.map((s) => [s.cle, s.nom])).toEqual([
      ["voix-de-l-auteur", "Williams Jullin"],
      ["frontal-provocateur", "Alex Hormozi"],
      ["fable-a-deux-mentors", "Père riche, père pauvre"],
      ["anecdotes-bienveillantes", "Comment se faire des amis"],
      ["d-apres-un-livre", "D'après un livre que tu donnes"],
    ]);
  });
  it("registre commun : les clés viennent bien de lui", () => {
    expect(STYLES_COMMUNS.map((s) => s.cle)).toHaveLength(STYLES_PRESENTES.length);
  });
  it("descriptions et exemples écrits pour l'outil : courts, sans auteur ni titre", () => {
    for (const s of STYLES_PRESENTES) {
      expect(s.description.length).toBeGreaterThan(20);
      expect(s.exemple.length).toBeGreaterThan(40);
      expect(s.exemple.length).toBeLessThanOrEqual(400);
      const texte = `${s.description} ${s.exemple}`.toLowerCase();
      for (const interdit of [
        "hormozi",
        "père riche",
        "pere riche",
        "se faire des amis",
        "autoroute du millionnaire",
        "kiyosaki",
        "carnegie",
        "fastlane",
        "demarco",
        "williams",
        "jullin",
      ]) {
        expect(texte).not.toContain(interdit);
      }
    }
  });
  it("presentationStyle retrouve une clé, et rien pour une clé inconnue", () => {
    expect(presentationStyle("voix-de-l-auteur")?.nom).toBe("Williams Jullin");
    expect(presentationStyle("n-importe-quoi")).toBeUndefined();
  });
});

describe("anciennes clés de brouillon", () => {
  it.each([
    ["williams-jullin", "voix-de-l-auteur"],
    ["direct-et-chiffre", "frontal-provocateur"],
    ["dialogue-qui-enseigne", "fable-a-deux-mentors"],
    ["chaleureux", "anecdotes-bienveillantes"],
  ])("%s devient %s", (ancienne, nouvelle) => {
    expect(migrerCleStyle(ancienne)).toEqual({ cle: nouvelle, aRechoisir: false });
  });
  it("franc-qui-bouscule redemande le choix", () => {
    expect(migrerCleStyle("franc-qui-bouscule")).toEqual({ cle: null, aRechoisir: true });
  });
  it("une clé actuelle, nulle ou inconnue ne plante pas et ne change pas", () => {
    expect(migrerCleStyle("voix-de-l-auteur")).toEqual({
      cle: "voix-de-l-auteur",
      aRechoisir: false,
    });
    expect(migrerCleStyle(null)).toEqual({ cle: null, aRechoisir: false });
    expect(migrerCleStyle("zzz")).toEqual({ cle: "zzz", aRechoisir: false });
  });
  it("une clé héritée n'est pas un nom d'objet : constructor, __proto__ ne plantent pas", () => {
    expect(migrerCleStyle("constructor")).toEqual({ cle: "constructor", aRechoisir: false });
    expect(migrerCleStyle("__proto__")).toEqual({ cle: "__proto__", aRechoisir: false });
  });
});

describe("livre modèle", () => {
  it("« Ajouter un livre modèle » reste masqué", async () => {
    const { AJOUT_LIVRE_MODELE_DISPONIBLE } = await import("./styles-presentation");
    expect(AJOUT_LIVRE_MODELE_DISPONIBLE).toBe(false);
  });
});
