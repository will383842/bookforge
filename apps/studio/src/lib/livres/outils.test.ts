import { describe, expect, it } from "vitest";
import { DELAI_MINIMAL_MS, delaiActualisation } from "./actualisation";
import { cleRemarque, effacerRemarque, garderRemarque, lireRemarque } from "./remarque";

describe("actualisation douce", () => {
  it("s'arrête quand l'onglet est caché", () => {
    expect(delaiActualisation({ visible: false, livreEnCours: true, enLigne: true })).toBeNull();
  });
  it("n'actualise pas un livre qui ne tourne pas", () => {
    expect(delaiActualisation({ visible: true, livreEnCours: false, enLigne: true })).toBeNull();
  });
  it("jamais plus vite que toutes les 60 secondes, même hors ligne", () => {
    for (const enLigne of [true, false]) {
      const d = delaiActualisation({ visible: true, livreEnCours: true, enLigne });
      expect(d).not.toBeNull();
      expect(d as number).toBeGreaterThanOrEqual(60_000);
    }
    expect(DELAI_MINIMAL_MS).toBe(60_000);
  });
});

function stockage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe("remarque gardée localement", () => {
  const cle = cleRemarque("ex-accord-debut", "debut", "a".repeat(64));
  it("garde, relit et efface", () => {
    const s = stockage();
    garderRemarque(s, cle, "À resserrer « vite ».");
    expect(lireRemarque(s, cle)).toBe("À resserrer « vite ».");
    effacerRemarque(s, cle);
    expect(lireRemarque(s, cle)).toBeNull();
  });
  it("la clé dépend de l'empreinte : un texte changé n'hérite pas d'une vieille remarque", () => {
    expect(cle).not.toBe(cleRemarque("ex-accord-debut", "debut", "b".repeat(64)));
  });
  it("un stockage qui lève ne casse rien", () => {
    const casse = {
      getItem: () => {
        throw new Error("non");
      },
      setItem: () => {
        throw new Error("non");
      },
      removeItem: () => {
        throw new Error("non");
      },
    };
    expect(() => garderRemarque(casse, cle, "x")).not.toThrow();
    expect(lireRemarque(casse, cle)).toBeNull();
    expect(() => effacerRemarque(casse, cle)).not.toThrow();
  });
  it("un stockage absent (null) est toléré", () => {
    expect(lireRemarque(null, cle)).toBeNull();
    expect(() => garderRemarque(null, cle, "x")).not.toThrow();
  });
});
