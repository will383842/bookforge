import { describe, expect, it } from "vitest";
import { MOLD_KEYS, TARGET_WORDS_MAX, TARGET_WORDS_MIN } from "@bookforge/shared";
import {
  BORNES_LONGUEUR,
  FORMATS_PAPIER,
  PLACES_AXION,
  STYLES_PRETS,
  TYPES_LIVRE,
} from "./registres";

describe("registres de l'assistant", () => {
  it("propose les six types de livre, chacun relié à un moule existant", () => {
    expect(TYPES_LIVRE).toHaveLength(6);
    for (const t of TYPES_LIVRE) expect(MOLD_KEYS).toContain(t.moule);
    expect(new Set(TYPES_LIVRE.map((t) => t.cle)).size).toBe(6);
  });

  it("propose les cinq styles prêts, Williams Jullin en premier", () => {
    expect(STYLES_PRETS).toHaveLength(5);
    expect(STYLES_PRETS[0]?.libelle).toBe("Williams Jullin");
    expect(new Set(STYLES_PRETS.map((s) => s.cle)).size).toBe(5);
  });

  it("garde les bornes de longueur du moteur", () => {
    expect(BORNES_LONGUEUR).toEqual({ min: TARGET_WORDS_MIN, max: TARGET_WORDS_MAX });
  });

  it("les clés de papier sont celles de la PR 18 (formats du moteur) : 5x8, 5.5x8.5, 6x9", () => {
    expect(FORMATS_PAPIER.map((f) => f.cle)).toEqual(["5x8", "5.5x8.5", "6x9"]);
  });

  it("n'a aucun doublon de format papier ni de place", () => {
    expect(new Set(FORMATS_PAPIER.map((f) => f.cle)).size).toBe(FORMATS_PAPIER.length);
    expect(new Set(PLACES_AXION.map((p) => p.cle)).size).toBe(PLACES_AXION.length);
  });
});
