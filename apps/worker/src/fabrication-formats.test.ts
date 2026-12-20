import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import { TRIM_FORMATS } from "@bookforge/fabrication";
import { reglagesImpression } from "./fabrication.js";

describe("réglages d'impression selon Book.trimFormat (tâche 6.3)", () => {
  it("absent (ancien livre) : ni format, ni début allégé", () => {
    expect(reglagesImpression(null)).toEqual({ debutAllege: false });
    expect(reglagesImpression(undefined)).toEqual({ debutAllege: false });
  });

  it.each(["5x8", "5.5x8.5", "6x9", "4.33x7.09"] as const)(
    "%s : format de la table et début allégé",
    (id) => {
      expect(reglagesImpression(id)).toEqual({ format: TRIM_FORMATS[id], debutAllege: true });
    },
  );

  it("inconnu : refus clair typé, jamais un repli sur le 6×9", () => {
    expect(() => reglagesImpression("7x10")).toThrow(BookForgeError);
    try {
      reglagesImpression("7x10");
    } catch (e) {
      expect((e as BookForgeError).code).toBe("FABRICATION_INVALID");
      expect((e as Error).message).toMatch(/Formats acceptés/);
    }
    expect(() => reglagesImpression("")).toThrow(BookForgeError);
  });
});
