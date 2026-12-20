import { describe, expect, it } from "vitest";
import { empreinteTexte } from "./empreinte";
import { normaliserTypographie } from "../pivot/typographie";

/**
 * PR 64, 3e passage, point 5 : l'empreinte d'un texte est la même à chaque lecture, qu'il
 * vienne du Studio (enregistré tel quel, `trim` seul), du tribunal (relu en base) ou d'une
 * restauration (`upsertPiece` repasse par la typographie). Une seule normalisation, ici.
 */
describe("empreinteTexte : une seule empreinte pour un même texte, quelle que soit sa voie", () => {
  const retouche = "L'ordinateur tombe... Pourquoi: parce que.  \r\nSecond paragraphe.   \r\n";

  it("espaces finaux, fins de ligne Windows, apostrophes droites : même empreinte", () => {
    const enregistre = retouche.trim();
    const restaure = normaliserTypographie(enregistre, "fr");
    const unix = "L’ordinateur tombe… Pourquoi : parce que.\nSecond paragraphe.";
    const e = empreinteTexte(retouche);
    expect(empreinteTexte(enregistre)).toBe(e);
    expect(empreinteTexte(restaure)).toBe(e);
    expect(empreinteTexte(unix)).toBe(e);
  });

  it("un texte réellement différent garde une empreinte différente", () => {
    expect(empreinteTexte("Un texte.")).not.toBe(empreinteTexte("Un autre texte."));
    expect(empreinteTexte("a\nb")).not.toBe(empreinteTexte("a b"));
  });

  it("idempotente : l'empreinte d'une empreinte de texte déjà normalisé ne bouge pas", () => {
    const n = normaliserTypographie(retouche.trim(), "fr");
    expect(empreinteTexte(normaliserTypographie(n, "fr"))).toBe(empreinteTexte(n));
  });
});
