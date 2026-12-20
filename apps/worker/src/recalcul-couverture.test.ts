/**
 * Tâche 6.10 (D-188) : quand le PDF intérieur sort de la tolérance du dos, la couverture est
 * recomposée UNE fois sur le nombre de pages réel, sans appel payant. La tolérance (±8) ne
 * bouge pas : si la couverture recomposée est encore hors tolérance, le contrôle reste rouge.
 */
import { describe, expect, it, vi } from "vitest";
import { controlerLaCouverture } from "./recalcul-couverture.js";

describe("controlerLaCouverture — le recalcul sur le compte réel, une seule fois", () => {
  it("dans la tolérance : rien n'est recomposé", async () => {
    const recomposer = vi.fn();
    const r = await controlerLaCouverture({ reference: 100, pageCount: 108, recomposer });
    expect(r.ok).toBe(true);
    expect(r.recompose).toBe(false);
    expect(recomposer).not.toHaveBeenCalled();
  });

  it("pas de couverture composée : aucun contrôle, aucun recalcul", async () => {
    const recomposer = vi.fn();
    const r = await controlerLaCouverture({ reference: undefined, pageCount: 90, recomposer });
    expect(r.controle).toBeUndefined();
    expect(recomposer).not.toHaveBeenCalled();
  });

  it("hors tolérance : recomposée une fois sur le compte réel, puis le contrôle est vert", async () => {
    const recomposer = vi.fn(async (pageCount: number) => pageCount);
    const r = await controlerLaCouverture({ reference: 92, pageCount: 121, recomposer });
    expect(recomposer).toHaveBeenCalledTimes(1);
    expect(recomposer).toHaveBeenCalledWith(121);
    expect(r.recompose).toBe(true);
    expect(r.ok).toBe(true);
    expect(r.controle?.detail).toMatch(/recomposée/);
    expect(r.controle?.detail).toMatch(/92/);
    expect(r.controle?.detail).toMatch(/121/);
  });

  it("la tolérance n'est PAS relâchée : 9 pages d'écart déclenchent le recalcul, 8 non", async () => {
    const huit = vi.fn();
    expect(
      (await controlerLaCouverture({ reference: 100, pageCount: 108, recomposer: huit })).ok,
    ).toBe(true);
    expect(huit).not.toHaveBeenCalled();
    const neuf = vi.fn(async (n: number) => n);
    await controlerLaCouverture({ reference: 100, pageCount: 109, recomposer: neuf });
    expect(neuf).toHaveBeenCalledTimes(1);
  });

  it("recomposée mais encore hors tolérance : rouge, et PAS de seconde tentative", async () => {
    const recomposer = vi.fn(async () => 60);
    const r = await controlerLaCouverture({ reference: 92, pageCount: 121, recomposer });
    expect(recomposer).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(false);
    expect(r.controle?.detail).toMatch(/dos serait faux/);
  });

  it("la recomposition échoue : rouge avec la cause en français, l'erreur n'est pas avalée", async () => {
    const recomposer = vi.fn(async () => {
      throw new Error("invariant de couverture violé");
    });
    const r = await controlerLaCouverture({ reference: 92, pageCount: 121, recomposer });
    expect(recomposer).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(false);
    expect(r.controle?.detail).toMatch(/dos serait faux/);
    expect(r.controle?.detail).toMatch(/invariant de couverture violé/);
  });

  it("une recomposition qui ne rend aucun compte lisible reste rouge", async () => {
    const recomposer = vi.fn(async () => undefined);
    const r = await controlerLaCouverture({ reference: 92, pageCount: 121, recomposer });
    expect(r.ok).toBe(false);
  });
});
