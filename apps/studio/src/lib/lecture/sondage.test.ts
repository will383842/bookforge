import { describe, expect, it } from "vitest";
import { quand } from "./dates";
import { suivreSondage } from "./sondage";

const LUE = "2026-01-12T16:30:00.000Z";

describe("suivreSondage (point 5)", () => {
  it("rend une date lisible, jamais une erreur", () => {
    expect(quand(LUE)).toMatch(/12 janvier 2026/);
    expect(quand("n'importe quoi")).toBe("date inconnue");
  });
  it("en attente : rien à dire, la date de lecture est gardée", () => {
    expect(suivreSondage({ statut: "en_attente", lueLe: LUE }, null)).toEqual({
      derniere: LUE,
      message: null,
    });
  });
  it("illisible : « Lecture impossible », sans le texte de la source", () => {
    const r = suivreSondage({ statut: "illisible", message: "ECONNRESET /home/x" }, null);
    expect(r.message).toBe("Lecture impossible pour le moment. On réessaie.");
    expect(r.message).not.toMatch(/ECONNRESET|home/);
    expect(r.derniere).toBeNull();
  });
  it("illisible après une lecture réussie : garde la date de cette lecture", () => {
    const r = suivreSondage({ statut: "illisible", message: "x" }, LUE);
    expect(r.derniere).toBe(LUE);
    expect(r.message).toMatch(/Lecture impossible/);
    expect(r.message).toMatch(/dernière vérification le 12 janvier 2026/);
  });
  it("hors ligne : message et date de dernière vérification", () => {
    const r = suivreSondage({ statut: "hors_ligne", message: "brut", lueLe: LUE }, null);
    expect(r.message).toMatch(/^Hors ligne, dernière vérification le .*12 janvier 2026/);
    expect(r.message).not.toMatch(/brut/);
    expect(r.derniere).toBe(LUE);
  });
  it("hors ligne sans aucune vérification réussie : le dit", () => {
    const r = suivreSondage({ statut: "hors_ligne", message: "brut" }, null);
    expect(r.message).toBe("Hors ligne, aucune vérification n'a encore réussi.");
  });
  it("une réponse acceptée ou refusée vide le message", () => {
    expect(suivreSondage({ statut: "acceptee", lueLe: LUE }, null).message).toBeNull();
    expect(suivreSondage({ statut: "refusee", raison: "x", lueLe: LUE }, null).message).toBeNull();
  });
});
