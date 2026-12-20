import { describe, expect, it } from "vitest";
import { estAncienLivre } from "./origine";

describe("estAncienLivre", () => {
  it("un cuid est un ancien livre", () => {
    expect(estAncienLivre("cm1abcdefghijklmnopqrstuv")).toBe(true);
  });
  it("un identifiant de la console ne l'est pas", () => {
    expect(estAncienLivre("ex-termine")).toBe(false);
    expect(estAncienLivre("potager-2026")).toBe(false);
  });
  it("un identifiant douteux n'est jamais pris pour un ancien livre", () => {
    expect(estAncienLivre("../etc")).toBe(false);
    expect(estAncienLivre("")).toBe(false);
  });
});
