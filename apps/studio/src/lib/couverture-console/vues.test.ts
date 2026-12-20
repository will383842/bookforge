import { describe, expect, it } from "vitest";
import { choisirVues, styleFaceApprochee } from "./vues";

const GARDEE = { format: "png" as const, version: "ab12cd34", largeurPx: 3900, hauteurPx: 2850 };

describe("quelle image montrent les vues", () => {
  it("rien du tout : les deux vues sont vides", () => {
    const v = choisirVues({ urlLivre: null, gardee: null, urlGardee: "/g" });
    expect(v.face).toEqual({ genre: "aucune" });
    expect(v.depliee).toEqual({ genre: "aucune" });
    expect(v.legende).toBeNull();
  });

  it("image du livre seule : face = image du livre, dépliée vide, l'écran dit laquelle", () => {
    const v = choisirVues({ urlLivre: "/lecture?x", gardee: null, urlGardee: "/g" });
    expect(v.face).toEqual({ genre: "livre", url: "/lecture?x" });
    expect(v.depliee).toEqual({ genre: "aucune" });
    expect(v.legende).toMatch(/celle du livre/i);
  });

  it("image déposée seule : face approchée et dépliée montrent la même image déposée", () => {
    const v = choisirVues({ urlLivre: null, gardee: GARDEE, urlGardee: "/g" });
    expect(v.face).toMatchObject({ genre: "deposee_moitie", url: "/g?v=ab12cd34" });
    expect(v.depliee).toEqual({ genre: "deposee", url: "/g?v=ab12cd34" });
    expect(v.legende).toMatch(/celle que tu as déposée/i);
  });

  it("les deux : l'image déposée l'emporte dans TOUTES les vues, et l'écran le dit", () => {
    const v = choisirVues({ urlLivre: "/lecture?x", gardee: GARDEE, urlGardee: "/g" });
    expect(v.face.genre).toBe("deposee_moitie");
    expect(v.depliee.genre).toBe("deposee");
    expect(v.legende).toMatch(/déposée/i);
    expect(v.legende).toMatch(/remplace/i);
  });

  it("une nouvelle version change l'adresse (le navigateur ne garde pas l'ancienne image)", () => {
    const a = choisirVues({ urlLivre: null, gardee: GARDEE, urlGardee: "/g" });
    const b = choisirVues({
      urlLivre: null,
      gardee: { ...GARDEE, version: "ffff0000" },
      urlGardee: "/g",
    });
    expect(a.depliee).not.toEqual(b.depliee);
  });
});

describe("moitié droite de l'image déposée", () => {
  it("la boîte a le rapport de la moitié de l'image, et l'image est décalée d'une moitié", () => {
    const s = styleFaceApprochee({ largeurPx: 4000, hauteurPx: 2000 });
    expect(s.boite.aspectRatio).toBe("2000 / 2000");
    expect(s.image.width).toBe("200%");
    expect(s.image.transform).toBe("translateX(-50%)");
  });
  it("des cotes nulles ne produisent pas de rapport invalide", () => {
    const s = styleFaceApprochee({ largeurPx: 0, hauteurPx: 0 });
    expect(s.boite.aspectRatio).toBe("3 / 4");
  });
});
