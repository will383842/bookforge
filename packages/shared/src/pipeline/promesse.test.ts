import { describe, expect, it } from "vitest";
import { lirePromesseChiffree } from "./promesse";
import { chapterCount, longueurPourChapitres } from "./plan";
import { moldConfigSchema } from "../schemas/mold";

/* ================================================= lecture de la promesse */

describe("lirePromesseChiffree — ce que la couverture ENGAGE", () => {
  it("lit le cas qui a coûté un livre : « 12 méthodes concrètes »", () => {
    const promesse = lirePromesseChiffree(
      "L'IA pour vendre et prospecter",
      "Le guide pratique : 12 méthodes concrètes pour trouver des clients, sans compétence technique",
    );
    expect(promesse).toEqual({
      nombre: 12,
      nom: "méthodes",
      expression: "12 méthodes",
    });
  });

  it("lit les nombres écrits en toutes lettres", () => {
    expect(lirePromesseChiffree("Sept étapes vers la sérénité")?.nombre).toBe(7);
    expect(lirePromesseChiffree(null, "en douze leçons")?.nombre).toBe(12);
  });

  it("traverse un adjectif intercalé", () => {
    expect(lirePromesseChiffree("5 grandes erreurs à éviter")?.nombre).toBe(5);
  });

  it("le TITRE l'emporte sur le sous-titre : c'est lui que le lecteur retient", () => {
    const promesse = lirePromesseChiffree("10 règles du sommeil", "et 3 astuces en prime");
    expect(promesse?.nombre).toBe(10);
  });

  /* ------------------------------------------------------------ les non-promesses */

  it("ne prend pas une durée ni un rythme pour un découpage", () => {
    expect(lirePromesseChiffree("Maigrir en 30 jours")).toBeNull();
    expect(lirePromesseChiffree("3 minutes par jour")).toBeNull();
    expect(lirePromesseChiffree("Le guide 2026")).toBeNull();
  });

  it("ignore un nom au SINGULIER — « la règle 3-2-1 » ne promet aucun chapitre", () => {
    expect(lirePromesseChiffree("La règle 3-2-1, une fois pour toutes")).toBeNull();
  });

  it("ignore « 1 méthode » et les formats de liste hors sujet", () => {
    expect(lirePromesseChiffree("1 méthode suffit")).toBeNull();
    expect(lirePromesseChiffree("1000 astuces de grand-mère")).toBeNull();
  });

  it("rend null sur un titre sans nombre, le cas le plus fréquent", () => {
    expect(
      lirePromesseChiffree("Ranger sa vie numérique", "Trente minutes par semaine"),
    ).toBeNull();
  });
});

/* ============================================ longueur pour N chapitres */

const GUIDE = moldConfigSchema.parse({
  key: "guide",
  fiction: false,
  wordsPerChapter: { min: 1600, max: 2400 },
  structure: {
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1200 },
    ],
  },
});

describe("longueurPourChapitres — l'inverse, celui qui répond à la vraie question", () => {
  it("rend une longueur qui donne VRAIMENT le compte demandé", () => {
    for (const vise of [3, 5, 7, 10, 12, 15, 20]) {
      const mots = longueurPourChapitres(GUIDE, vise);
      expect(chapterCount(GUIDE, mots), `${vise} chapitres → ${mots} mots`).toBe(vise);
    }
  });

  it("douze méthodes demandent environ 28 000 mots, pas 8 000", () => {
    expect(longueurPourChapitres(GUIDE, 12)).toBe(28_000);
  });

  it("le cas réel : 8 000 mots donnent bien 3 chapitres", () => {
    expect(chapterCount(GUIDE, 8_000)).toBe(3);
  });

  it("croît avec le nombre de chapitres, sans palier absurde", () => {
    const trois = longueurPourChapitres(GUIDE, 3);
    const douze = longueurPourChapitres(GUIDE, 12);
    expect(douze).toBeGreaterThan(trois * 3);
  });

  it("refuse un nombre de chapitres qui n'en est pas un", () => {
    expect(() => longueurPourChapitres(GUIDE, 0)).toThrowError();
    expect(() => longueurPourChapitres(GUIDE, 2.5)).toThrowError();
  });
});
