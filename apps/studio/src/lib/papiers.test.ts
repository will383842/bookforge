import { describe, expect, it } from "vitest";
import { TRIM_FORMAT_IDS } from "../../../../packages/fabrication/src/formats";
import { FORMATS_PAPIER, FORMAT_PAPIER_DEFAUT } from "./papiers";

describe("formats de papier du studio : une seule liste, gardée contre le moteur", () => {
  it("chaque format affiché est connu du moteur (jamais un format qu'il refuserait)", () => {
    for (const f of FORMATS_PAPIER) expect(TRIM_FORMAT_IDS as readonly string[]).toContain(f.cle);
  });
  it("le studio affiche seulement ce qu'il connaît : pas de doublon, défaut présent", () => {
    expect(new Set(FORMATS_PAPIER.map((f) => f.cle)).size).toBe(FORMATS_PAPIER.length);
    expect(FORMATS_PAPIER.map((f) => f.cle)).toContain(FORMAT_PAPIER_DEFAUT);
  });
  it("tous les formats du moteur sont proposés, du plus petit au plus grand, poche compris", () => {
    expect(FORMATS_PAPIER.map((f) => f.cle)).toEqual(["4.33x7.09", "5x8", "5.5x8.5", "6x9"]);
    expect(FORMATS_PAPIER.map((f) => f.cle as string).sort()).toEqual([...TRIM_FORMAT_IDS].sort());
  });
});
