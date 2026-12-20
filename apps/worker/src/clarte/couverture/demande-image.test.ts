import { describe, expect, it } from "vitest";
import { preparerDemandeImage, type EntreeDemande } from "./demande-image.js";

const base: EntreeDemande = {
  mode: "texte-incorpore",
  titre: "Le Jardin des Marées",
  sousTitre: "Comprendre l'océan sans se noyer",
  auteur: "Camille Durand",
  idee: "Une main qui tient une petite vague bleue au-dessus d'une table.",
  cotes: { largeurPx: 1838, hauteurPx: 2775 },
  nomsInterdits: ["Hemingway", "Jean Dupont"],
};

function ok(e: EntreeDemande): { texte: string; empreinte: string } {
  const r = preparerDemandeImage(e);
  if (!r.ok) throw new Error(`refus inattendu : ${r.erreurs.join(" | ")}`);
  return r;
}

describe("preparerDemandeImage", () => {
  it("texte incorporé : cite titre, sous-titre et auteur au caractère près", () => {
    const { texte } = ok(base);
    expect(texte).toContain("« Le Jardin des Marées »");
    expect(texte).toContain("« Comprendre l'océan sans se noyer »");
    expect(texte).toContain("« Camille Durand »");
  });

  it("donne les consignes fixes : fond blanc, une image, portrait, marge, ni logo ni code-barres", () => {
    const { texte } = ok(base);
    expect(texte).toMatch(/fond blanc/i);
    expect(texte).toMatch(/une seule image/i);
    expect(texte).toMatch(/portrait/i);
    expect(texte).toMatch(/marge/i);
    expect(texte).toMatch(/aucun logo/i);
    expect(texte).toMatch(/code-barres/i);
    expect(texte).toContain("1838");
    expect(texte).toContain("2775");
    expect(texte).toContain(base.idee);
  });

  it("fond sans texte : interdit toute lettre, réserve une zone et ne cite aucun texte", () => {
    const { texte } = ok({ ...base, mode: "fond-sans-texte" });
    expect(texte).toMatch(/aucune lettre/i);
    expect(texte).toMatch(/zone libre/i);
    expect(texte).not.toContain("Camille Durand");
    expect(texte).not.toContain("Le Jardin des Marées");
  });

  it("sans sous-titre : aucune ligne de sous-titre", () => {
    const { texte } = ok({ ...base, sousTitre: undefined });
    expect(texte).not.toMatch(/sous-titre/i);
  });

  it("refuse un nom d'inspiration, mot entier, sans tenir compte de la casse ni des accents", () => {
    const r = preparerDemandeImage({ ...base, idee: "Dans le style de HEMINGWAY, sobre." });
    expect(r.ok).toBe(false);
    const r2 = preparerDemandeImage({ ...base, sousTitre: "Par jean dupont" });
    expect(r2.ok).toBe(false);
    const r3 = preparerDemandeImage({
      ...base,
      idee: "Ambiance Beauséjour",
      nomsInterdits: ["beausejour"],
    });
    expect(r3.ok).toBe(false);
  });

  it("n'est pas déclenché par un mot qui contient seulement le nom", () => {
    const r = preparerDemandeImage({
      ...base,
      idee: "Un hemingwayesque cliché",
      nomsInterdits: ["Hemingway"],
    });
    expect(r.ok).toBe(true);
  });

  it("refuse les entrées vides et les cotes invalides, avec toutes les erreurs", () => {
    const r = preparerDemandeImage({
      ...base,
      titre: "  ",
      auteur: "",
      cotes: { largeurPx: 0, hauteurPx: 100.5 },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.length).toBeGreaterThanOrEqual(3);
  });

  it("refuse une image paysage", () => {
    const r = preparerDemandeImage({ ...base, cotes: { largeurPx: 3000, hauteurPx: 2000 } });
    expect(r.ok).toBe(false);
  });

  it("empreinte : stable, et change si titre, sous-titre, auteur, mode ou cotes changent", () => {
    const a = ok(base).empreinte;
    expect(ok({ ...base }).empreinte).toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    const variantes: EntreeDemande[] = [
      { ...base, titre: "Le Jardin des Marées." },
      { ...base, sousTitre: "Autre" },
      { ...base, sousTitre: undefined },
      { ...base, auteur: "Camille Durant" },
      { ...base, mode: "fond-sans-texte" },
      { ...base, cotes: { largeurPx: 1688, hauteurPx: 2625 } },
    ];
    for (const v of variantes) expect(ok(v).empreinte).not.toBe(a);
  });

  it("normalise titre, sous-titre et auteur avant l'empreinte (espaces, vide = absent)", () => {
    const a = ok(base).empreinte;
    expect(
      ok({ ...base, titre: "  Le   Jardin des Marées ", auteur: " Camille  Durand " }).empreinte,
    ).toBe(a);
    expect(ok({ ...base, sousTitre: "   " }).empreinte).toBe(
      ok({ ...base, sousTitre: undefined }).empreinte,
    );
  });

  it("refuse un retour à la ligne dans titre, sous-titre ou auteur", () => {
    for (const champ of ["titre", "sousTitre", "auteur"] as const) {
      const r = preparerDemandeImage({ ...base, [champ]: "Ligne un\nLigne deux" });
      expect(r.ok).toBe(false);
    }
  });

  it("« Jean Paul » et « Jean-Paul » sont le même nom interdit", () => {
    expect(
      preparerDemandeImage({ ...base, idee: "Style de Jean-Paul", nomsInterdits: ["Jean Paul"] })
        .ok,
    ).toBe(false);
    expect(
      preparerDemandeImage({ ...base, idee: "Style de Jean Paul", nomsInterdits: ["Jean-Paul"] })
        .ok,
    ).toBe(false);
  });
});
