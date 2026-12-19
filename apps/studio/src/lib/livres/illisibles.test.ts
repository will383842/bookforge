import { describe, expect, it } from "vitest";
import { listerIllisibles } from "./illisibles";

describe("livres illisibles remontés à l'écran", () => {
  it("la vraie source : les problèmes de la liste, jamais retirés en silence", () => {
    const r = listerIllisibles(
      {
        ok: true,
        valeur: [],
        lueLe: "2026-12-19T10:00:00Z",
        depuisCache: false,
        problemes: [{ livre: "le-second", code: "reponse_invalide", message: "illisible" }],
      },
      {},
    );
    expect(r).toEqual([{ id: "le-second" }]);
  });
  it("aucun problème : liste vide", () => {
    expect(listerIllisibles({ ok: true, valeur: [], lueLe: "x", depuisCache: false }, {})).toEqual(
      [],
    );
  });
  it("la source d'exemples garde son propre rapport, typé", () => {
    const s = { listerIllisibles: () => [{ id: "ex-abime", titre: "Abîmé" }] };
    expect(listerIllisibles({ ok: true, valeur: [], lueLe: "x", depuisCache: false }, s)).toEqual([
      { id: "ex-abime", titre: "Abîmé" },
    ]);
  });
  it("pas de doublon entre les deux", () => {
    const s = { listerIllisibles: () => [{ id: "a" }] };
    const r = listerIllisibles(
      {
        ok: true,
        valeur: [],
        lueLe: "x",
        depuisCache: false,
        problemes: [{ livre: "a", code: "reponse_invalide", message: "m" }],
      },
      s,
    );
    expect(r).toEqual([{ id: "a" }]);
  });
});
