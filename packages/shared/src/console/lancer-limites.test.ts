/**
 * Tâche 3.3-c (D-189) : la commande « lancer » suit les limites du bref, place de la marque
 * et promesse comprises. Les nombres sont ceux de `launch-brief.ts`, lus à la source.
 */
import { describe, expect, it } from "vitest";
import { BRIEF_PLACES_MARQUE } from "../schemas/launch-brief";
import { LIMITES_LANCER, commandeSchema, placeMarqueDeLancer } from "./commandes";

const lancer = (extra: Record<string, unknown> = {}) => ({
  version: 1,
  id: "cmd-lancer-001",
  livre: "livre-001",
  type: "lancer",
  titre: "Un titre",
  sousTitre: null,
  auteur: "Camille Exemple",
  sujet: "Un sujet",
  lecteur: "Un lecteur",
  typeLivre: "guide",
  style: "simple",
  histoires: [],
  longueurVisee: 40000,
  formatPapier: "6x9",
  paiement: "credits_api",
  plafondCentimes: 1000,
  ...extra,
});
const ok = (extra: Record<string, unknown>) => commandeSchema.safeParse(lancer(extra)).success;

describe("limites de « lancer » = limites du bref", () => {
  it("les nombres sont ceux du bref", () => {
    expect(LIMITES_LANCER).toEqual({
      sujet: 500,
      lecteur: 500,
      promesse: 500,
      auteur: 120,
      style: 80,
      histoire: 2000,
      histoires: 30,
    });
  });
  it.each([
    ["sujet", 500],
    ["lecteur", 500],
    ["promesse", 500],
    ["auteur", 120],
    ["style", 80],
  ])("%s : %i caractères acceptés, un de plus refusé", (champ, max) => {
    expect(ok({ [champ]: "a".repeat(max) })).toBe(true);
    expect(ok({ [champ]: "a".repeat(max + 1) })).toBe(false);
  });
  it("histoires : 30 de 2 000 acceptées, 31 ou 2 001 refusées", () => {
    expect(ok({ histoires: Array.from({ length: 30 }, () => "h".repeat(2000)) })).toBe(true);
    expect(ok({ histoires: Array.from({ length: 31 }, () => "h") })).toBe(false);
    expect(ok({ histoires: ["h".repeat(2001)] })).toBe(false);
  });
});

describe("place de la marque", () => {
  it.each(BRIEF_PLACES_MARQUE)("place %s acceptée", (place) => {
    expect(ok({ placeMarque: place })).toBe(true);
  });
  it("place inconnue refusée", () => {
    expect(ok({ placeMarque: "introduction" })).toBe(false);
  });
  const place = (extra: Record<string, unknown>) => {
    const c = commandeSchema.parse(lancer(extra));
    if (c.type !== "lancer") throw new Error("pas un lancer");
    return placeMarqueDeLancer(c);
  };
  it("absente : mention vraie donne « fin », fausse ou absente donne « aucune »", () => {
    expect(place({ mentionAxionIa: true })).toBe("fin");
    expect(place({ mentionAxionIa: false })).toBe("aucune");
    expect(place({})).toBe("aucune");
  });
  it("présente : elle est la place", () => {
    expect(place({ placeMarque: "livre" })).toBe("livre");
    expect(place({ placeMarque: "livre", mentionAxionIa: true })).toBe("livre");
    expect(place({ placeMarque: "aucune", mentionAxionIa: false })).toBe("aucune");
  });
  it("les deux présentes et contraires : refus clair", () => {
    const a = commandeSchema.safeParse(lancer({ placeMarque: "aucune", mentionAxionIa: true }));
    const b = commandeSchema.safeParse(lancer({ placeMarque: "fin", mentionAxionIa: false }));
    expect(a.success).toBe(false);
    expect(b.success).toBe(false);
    expect(JSON.stringify(a.success ? "" : a.error.issues)).toMatch(/Axion-IA/);
  });
});

describe("promesse", () => {
  it("facultative, bornée, jamais vide si présente", () => {
    expect(ok({})).toBe(true);
    expect(ok({ promesse: "Savoir négocier un tarif." })).toBe(true);
    expect(ok({ promesse: "   " })).toBe(false);
  });
});
