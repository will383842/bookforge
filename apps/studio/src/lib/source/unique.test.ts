import { describe, expect, it } from "vitest";
import { instanceUnique } from "./unique";

describe("source unique pour tout le processus (point 7)", () => {
  it("deux appels, même clé, une seule fabrication ; même objet rendu", () => {
    let n = 0;
    const cle = `test-${Math.random()}`;
    const a = instanceUnique(cle, () => ({ n: ++n }));
    const b = instanceUnique(cle, () => ({ n: ++n }));
    expect(a).toBe(b);
    expect(n).toBe(1);
  });

  it("survit au rechargement d'un module : l'instance vit sur globalThis", () => {
    const cle = `test-${Math.random()}`;
    const a = instanceUnique(cle, () => ({ v: 1 }));
    const g = globalThis as unknown as Record<symbol, unknown>;
    expect(g[Symbol.for(cle)]).toBe(a);
  });
});
