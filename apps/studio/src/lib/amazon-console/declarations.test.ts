import { describe, expect, it } from "vitest";
import { DECLARATIONS, cleStockage, ecrireCoches, lireCoches, type Stockage } from "./declarations";

function faux(initial: Record<string, string> = {}): Stockage & { m: Map<string, string> } {
  const m = new Map(Object.entries(initial));
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

describe("déclarations à cocher", () => {
  it("en propose trois, chacune expliquée", () => {
    expect(DECLARATIONS.map((d) => d.cle)).toEqual(["ia", "exclusivite", "epreuve"]);
    for (const d of DECLARATIONS) {
      expect(d.titre.length).toBeGreaterThan(5);
      expect(d.explication.length).toBeGreaterThan(40);
      expect(d.coche.length).toBeGreaterThan(5);
    }
  });

  it("rien n'est coché d'avance (stockage vide, absent, corrompu)", () => {
    const vide = { ia: false, exclusivite: false, epreuve: false };
    expect(lireCoches(faux(), "l1", "fr")).toEqual(vide);
    expect(lireCoches(null, "l1", "fr")).toEqual(vide);
    expect(lireCoches(faux({ [cleStockage("l1", "fr")]: "{pas du json" }), "l1", "fr")).toEqual(
      vide,
    );
    expect(lireCoches(faux({ [cleStockage("l1", "fr")]: '{"ia":"oui"}' }), "l1", "fr")).toEqual(
      vide,
    );
    const casse: Stockage = {
      getItem: () => {
        throw new Error("bloqué");
      },
      setItem: () => {
        throw new Error("bloqué");
      },
    };
    expect(lireCoches(casse, "l1", "fr")).toEqual(vide);
    expect(() => ecrireCoches(casse, "l1", "fr", vide)).not.toThrow();
  });

  it("garde chaque coche par livre et par langue", () => {
    const s = faux();
    ecrireCoches(s, "l1", "fr", { ia: true, exclusivite: false, epreuve: false });
    ecrireCoches(s, "l1", "en", { ia: false, exclusivite: true, epreuve: false });
    expect(lireCoches(s, "l1", "fr").ia).toBe(true);
    expect(lireCoches(s, "l1", "en")).toEqual({ ia: false, exclusivite: true, epreuve: false });
    expect(lireCoches(s, "l2", "fr").ia).toBe(false);
  });

  it("ne stocke jamais autre chose que trois booléens", () => {
    const s = faux({
      [cleStockage("l1", "fr")]: '{"ia":true,"secret":"x","exclusivite":1}',
    });
    expect(lireCoches(s, "l1", "fr")).toEqual({ ia: true, exclusivite: false, epreuve: false });
  });
});
