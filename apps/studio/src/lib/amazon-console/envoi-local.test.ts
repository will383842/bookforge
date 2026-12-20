import { describe, expect, it } from "vitest";
import { cleEnvoi, ecrireEnvoi, lireEnvoi, oublierEnvoi } from "./envoi-local";
import type { Stockage } from "./declarations";

function faux(initial: Record<string, string> = {}): Stockage & {
  m: Map<string, string>;
  removeItem(k: string): void;
} {
  const m = new Map(Object.entries(initial));
  return {
    m,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}
const envoi = {
  id: "cmd-abc",
  lien: "https://www.amazon.fr/dp/B0ABCDEFGH",
  le: "2026-01-02T10:00:00Z",
};

describe("dernier envoi « C'est publié »", () => {
  it("se relit après rechargement, par livre et par langue", () => {
    const s = faux();
    ecrireEnvoi(s, "l1", "fr", envoi);
    expect(lireEnvoi(s, "l1", "fr")).toEqual(envoi);
    expect(lireEnvoi(s, "l1", "en")).toBeNull();
    expect(lireEnvoi(s, "l2", "fr")).toBeNull();
    expect(cleEnvoi("l1", "fr")).not.toBe(cleEnvoi("l1", "en"));
  });
  it("une valeur douteuse vaut « aucun envoi » et ne lève jamais", () => {
    expect(lireEnvoi(null, "l1", "fr")).toBeNull();
    expect(lireEnvoi(faux({ [cleEnvoi("l1", "fr")]: "{pas du json" }), "l1", "fr")).toBeNull();
    expect(lireEnvoi(faux({ [cleEnvoi("l1", "fr")]: '{"id":3}' }), "l1", "fr")).toBeNull();
    const casse: Stockage = {
      getItem: () => {
        throw new Error("bloqué");
      },
      setItem: () => {
        throw new Error("bloqué");
      },
    };
    expect(lireEnvoi(casse, "l1", "fr")).toBeNull();
    expect(() => ecrireEnvoi(casse, "l1", "fr", envoi)).not.toThrow();
  });
  it("oublier l'envoi (après un refus) laisse la place à un nouvel essai", () => {
    const s = faux();
    ecrireEnvoi(s, "l1", "fr", envoi);
    oublierEnvoi(s, "l1", "fr");
    expect(lireEnvoi(s, "l1", "fr")).toBeNull();
  });
});
