/**
 * Registre des langues (tâche L1) : huit entrées complètes, codes uniques, libellés non
 * vides, langue inconnue sans règles par défaut, et typographie lue dans le registre.
 */

import { describe, expect, it } from "vitest";
import { LANGUES, chercherLangue, codeLangueValide, codesLanguesConnues } from "./langues";
import { normaliserTypographie } from "./pivot/typographie";

describe("registre — contenu", () => {
  it("contient les huit langues attendues", () => {
    expect([...codesLanguesConnues()].sort()).toEqual(
      ["de", "en", "es", "fr", "it", "nb", "nl", "pt-BR"].sort(),
    );
  });

  it("n'a aucun code en double (casse ignorée)", () => {
    const codes = LANGUES.map((l) => l.code.toLowerCase());
    expect(new Set(codes).size).toBe(codes.length);
  });

  it.each(LANGUES.map((l) => [l.code, l] as const))("%s : entrée complète", (_c, l) => {
    expect(codeLangueValide(l.code)).toBe(true);
    expect(l.nomFrancais.trim()).not.toBe("");
    expect(l.nomDansLaLangue.trim()).not.toBe("");
    expect(l.sensEcriture).toBe("ltr");
    for (const [cle, valeur] of Object.entries(l.libelles)) {
      expect(valeur.trim(), `libellé ${cle}`).not.toBe("");
    }
    const g = l.typographie.guillemets;
    for (const v of [g.ouvrant, g.fermant, g.ouvrantImbrique, g.fermantImbrique]) {
      expect(v).not.toBe("");
    }
    expect(l.typographie.separateursNombres.decimal).not.toBe("");
    expect(l.typographie.separateursNombres.milliers).not.toBe("");
    expect(l.typographie.separateursNombres.decimal).not.toBe(
      l.typographie.separateursNombres.milliers,
    );
    expect(l.allongement.facteur).toBeGreaterThan(0.5);
    expect(l.allongement.facteur).toBeLessThan(2);
  });

  it("le norvégien est en ebook seulement ; les autres ont l'ebook et le broché", () => {
    const no = chercherLangue("nb");
    expect(no.statut === "trouvee" && no.langue.amazon).toMatchObject({
      ebook: true,
      broche: false,
    });
    for (const l of LANGUES.filter((x) => x.code !== "nb")) {
      expect(l.amazon.broche, l.code).toBe(true);
    }
  });

  it("une preuve « vérifié » porte une source et une date ; sinon « à confirmer »", () => {
    for (const l of LANGUES) {
      const p = l.amazon.preuve;
      if (p.etat === "verifie") {
        expect(p.source).toMatch(/^https:\/\//);
        expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      } else {
        expect(p.etat).toBe("a-confirmer");
      }
    }
  });
});

describe("chercherLangue", () => {
  it("trouve une langue, casse ignorée, et l'alias « no »", () => {
    expect(chercherLangue("pt-br")).toMatchObject({ statut: "trouvee" });
    expect(chercherLangue("DE")).toMatchObject({ statut: "trouvee" });
    const no = chercherLangue("no");
    expect(no.statut === "trouvee" && no.langue.code).toBe("nb");
  });

  it("langue valide mais absente : « règles à préparer », sans exception", () => {
    for (const code of ["ja", "pt", "nn", "pt-PT", "zh-Hans"]) {
      const r = chercherLangue(code);
      expect(r.statut, code).toBe("a-preparer");
      expect(r).toHaveProperty("message");
    }
  });

  it("code mal formé ou pas une chaîne : résultat typé « invalide »", () => {
    for (const code of [
      "",
      "x",
      "fr_FR",
      "sk-ant-api03-ABC-DEF-GHI-JKL-MNO",
      42,
      null,
      undefined,
    ]) {
      expect(chercherLangue(code).statut).toBe("invalide");
    }
  });
});

describe("typographie lue dans le registre", () => {
  it("langue absente : le texte passe intact, jamais les règles anglaises ni françaises", () => {
    const texte = "It's « vraiment » ? Oui...";
    expect(normaliserTypographie(texte, "ja")).toBe(texte);
    expect(normaliserTypographie(texte, "")).toBe(texte);
  });

  it("allemand : retire les espaces avant la ponctuation, courbe l'apostrophe", () => {
    expect(normaliserTypographie("Wirklich ? Ja ! Hier : es geht's...", "de")).toBe(
      "Wirklich? Ja! Hier: es geht’s…",
    );
  });

  it("norvégien : pas d'espace dans les guillemets « », rien n'est ajouté", () => {
    expect(normaliserTypographie("Han sa «ja» ...", "nb")).toBe("Han sa «ja» …");
  });

  it("le français garde ses insécables (voir aussi la caractérisation)", () => {
    expect(normaliserTypographie("Un mot : « oui » !", "fr")).toBe(
      "Un mot\u00A0: «\u00A0oui\u00A0»\u202F!",
    );
  });
});
