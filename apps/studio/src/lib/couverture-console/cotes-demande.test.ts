import { describe, expect, it } from "vitest";
import { lireCotesDemande } from "./cotes-demande";

describe("lireCotesDemande", () => {
  it("lit « 3 900 × 2 850 px »", () => {
    expect(lireCotesDemande("Format : 3 900 × 2 850 px, 300 DPI")).toEqual({
      largeurPx: 3900,
      hauteurPx: 2850,
    });
  });
  it("lit « 3900x2850 px » et « 3900 x 2850 pixels »", () => {
    expect(lireCotesDemande("Taille 3900x2850 px")).toEqual({ largeurPx: 3900, hauteurPx: 2850 });
    expect(lireCotesDemande("Taille 3900 x 2850 pixels")).toEqual({
      largeurPx: 3900,
      hauteurPx: 2850,
    });
  });
  it("ne confond pas des millimètres avec des pixels", () => {
    expect(lireCotesDemande("Le gabarit mesure 330 × 241 mm")).toBeNull();
  });
  it("texte sans cotes, vide, ou cotes absurdes : null (jamais 0)", () => {
    expect(lireCotesDemande("Une couverture sobre")).toBeNull();
    expect(lireCotesDemande("")).toBeNull();
    expect(lireCotesDemande("12 × 9 px")).toBeNull();
    expect(lireCotesDemande("90000 × 80000 px")).toBeNull();
  });
});
