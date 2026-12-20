import { describe, expect, it } from "vitest";
import { expectedCoverGeometryForFormat } from "./geometry.js";
import { TRIM_FORMAT_IDS } from "@bookforge/fabrication";
import { confirmationComplete, cotesFace, jugerFace } from "./face-seule.js";

const geo = (trimFormat: string, pageCount = 200) =>
  expectedCoverGeometryForFormat({ trimFormat, pageCount, paper: "white" }).geometry;

describe("cotesFace", () => {
  it.each([
    ["5x8", 1538, 2475],
    ["5.5x8.5", 1688, 2625],
    ["6x9", 1838, 2775],
  ])("%s : %i × %i px à 300 DPI", (id, l, h) => {
    expect(cotesFace(geo(id))).toEqual({ largeurPx: l, hauteurPx: h });
  });

  it("ne dépend pas du nombre de pages", () => {
    expect(cotesFace(geo("6x9", 100))).toEqual(cotesFace(geo("6x9", 500)));
  });

  it("le DPI est un paramètre", () => {
    const c = cotesFace(geo("6x9"), 150);
    expect(c.largeurPx).toBe(919);
    expect(c.hauteurPx).toBe(1388);
  });
});

describe("jugerFace", () => {
  const g = geo("6x9");
  const bonne = { largeurPx: 1838, hauteurPx: 2775, format: "image/png" };

  it("accepte l'image aux cotes exactes", () => {
    const j = jugerFace(bonne, g, 300);
    expect(j.accepte).toBe(true);
    expect(j.issues).toEqual([]);
    expect(j.dpiEffectif).toBeGreaterThanOrEqual(299);
  });

  it("image trop petite : refus, cotes reçue et attendue, deux issues", () => {
    const j = jugerFace({ largeurPx: 1024, hauteurPx: 1546, format: "image/png" }, g, 300);
    expect(j.accepte).toBe(false);
    expect(j.dpiEffectif).toBeLessThan(300);
    expect(j.issues).toEqual(["autre-image", "titre-par-outil"]);
    const message = j.raisons.join(" ");
    expect(message).toContain("1024");
    expect(message).toContain("1546");
    expect(message).toContain("1838");
    expect(message).toContain("2775");
  });

  it("le seuil est un paramètre : la même image passe à 150 DPI", () => {
    const petite = { largeurPx: 1024, hauteurPx: 1546, format: "image/jpeg" };
    expect(jugerFace(petite, g, 150).accepte).toBe(true);
    expect(jugerFace(petite, g, 300).accepte).toBe(false);
  });

  it("paysage : refus, une seule issue (autre image), jamais d'étirement", () => {
    const j = jugerFace({ largeurPx: 2775, hauteurPx: 1838, format: "image/png" }, g, 300);
    expect(j.accepte).toBe(false);
    expect(j.issues).toEqual(["autre-image"]);
    expect(j.raisons.join(" ")).toMatch(/proportions/i);
  });

  it("proportions à 2 % près : 1,5 % passe, 3 % non", () => {
    const l = 1838;
    const h = Math.round((2775 * 1.015) / 1);
    expect(jugerFace({ largeurPx: l, hauteurPx: h, format: "image/png" }, g, 300).accepte).toBe(
      true,
    );
    const h2 = Math.round(2775 * 1.03);
    expect(jugerFace({ largeurPx: l, hauteurPx: h2, format: "image/png" }, g, 300).accepte).toBe(
      false,
    );
  });

  it("format non pris en charge : refus avec une seule issue", () => {
    const j = jugerFace({ ...bonne, format: "image/gif" }, g, 300);
    expect(j.accepte).toBe(false);
    expect(j.issues).toEqual(["autre-image"]);
  });

  it("cotes nulles ou négatives : refus sans plantage", () => {
    const j = jugerFace({ largeurPx: 0, hauteurPx: 0, format: "image/png" }, g, 300);
    expect(j.accepte).toBe(false);
  });
});

describe("image exacte (arrondi, 7.1-A point 1)", () => {
  it.each([...TRIM_FORMAT_IDS])("%s : l'image aux cotes exactes est acceptée à 300 DPI", (id) => {
    const g = geo(id);
    const { largeurPx, hauteurPx } = cotesFace(g);
    const j = jugerFace({ largeurPx, hauteurPx, format: "image/png" }, g, 300);
    expect(j.raisons).toEqual([]);
    expect(j.accepte).toBe(true);
    expect(j.dpiEffectif).toBeGreaterThanOrEqual(300);
  });

  it("une image réellement trop petite d'un pixel reste refusée", () => {
    const g = geo("5x8");
    const { largeurPx, hauteurPx } = cotesFace(g);
    expect(
      jugerFace({ largeurPx: largeurPx - 2, hauteurPx, format: "image/png" }, g, 300).accepte,
    ).toBe(false);
  });
});

describe("confirmationComplete", () => {
  it("nulle = incomplète", () => expect(confirmationComplete(null)).toBe(false));
  it("complète seulement si les quatre sont vrais", () => {
    const tout = { titre: true, sousTitre: true, auteur: true, aucunAutreNom: true };
    expect(confirmationComplete(tout)).toBe(true);
    for (const k of Object.keys(tout) as (keyof typeof tout)[]) {
      expect(confirmationComplete({ ...tout, [k]: false })).toBe(false);
    }
  });
});
