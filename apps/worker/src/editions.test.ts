/**
 * LA MÉCANIQUE D'ÉDITION, en pur (docs/15 §2).
 *
 * Trois choses se décident sans base : le numéro de l'édition suivante, le code de campagne
 * qui naît avec elle, et le texte du changelog. Ce sont exactement les trois que le document
 * décrit ; les tester ici les rend vérifiables ligne à ligne, et laisse à
 * `commands.integration.test.ts` le soin de prouver qu'ils atterrissent en base.
 */

import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CODE_ALPHABET,
  CAMPAIGN_CODE_LENGTH,
  campaignCodeSchema,
} from "@bookforge/shared";
import {
  changelogDIntention,
  changelogMesure,
  genererCodeCampagne,
  indexDuChapitre,
  porteeDeLaMiseAJour,
  prochaineVersion,
  type DiffPiece,
} from "./editions";
import { positionDuChapitre } from "./persist";

/* ------------------------------------------------------------- numéro d'édition */

describe("numéro de l'édition suivante (docs/15 §2)", () => {
  it("`1.0` devient `1.1`, la ligne exacte du document", () => {
    expect(prochaineVersion("1.0", "mineure")).toBe("1.1");
  });

  it("une mise à jour MAJEURE ouvre une nouvelle dizaine, pas un mineur de plus", () => {
    expect(prochaineVersion("1.3", "majeure")).toBe("2.0");
    expect(prochaineVersion("2.0", "majeure")).toBe("3.0");
  });

  it("NE TRAITE PAS le numéro comme un décimal : `1.9` donne `1.10`, pas `2.0`", () => {
    // Un livre très corrigé passerait sinon en « seconde édition » sans que personne ne
    // l'ait décidé — et la page copyright, qui affiche ce numéro, mentirait au lecteur.
    expect(prochaineVersion("1.9", "mineure")).toBe("1.10");
    expect(prochaineVersion("1.10", "mineure")).toBe("1.11");
  });

  it("refuse un numéro illisible plutôt que d'en inventer un", () => {
    expect(() => prochaineVersion("v1", "mineure")).toThrow(/illisible/i);
    expect(() => prochaineVersion("1", "mineure")).toThrow();
    expect(() => prochaineVersion("1.0.0", "mineure")).toThrow();
    expect(() => prochaineVersion("", "mineure")).toThrow();
  });

  it("seule la seconde édition complète est MAJEURE — les runs partiels sont mineurs", () => {
    expect(porteeDeLaMiseAJour("new-edition-full")).toBe("majeure");
    expect(porteeDeLaMiseAJour("update-chapter")).toBe("mineure");
    expect(porteeDeLaMiseAJour("update-visuals")).toBe("mineure");
    expect(porteeDeLaMiseAJour("refabricate")).toBe("mineure");
    expect(porteeDeLaMiseAJour("translate-sync")).toBe("mineure");
    expect(porteeDeLaMiseAJour("refresh-facts")).toBe("mineure");
    expect(porteeDeLaMiseAJour("retest-artifacts")).toBe("mineure");
  });
});

/* ----------------------------------------------------------- code de campagne */

describe("code de campagne (docs/09 §6, docs/15 §2 bis)", () => {
  it("produit un code que le schéma partagé accepte", () => {
    const code = genererCodeCampagne();
    expect(code).toHaveLength(CAMPAIGN_CODE_LENGTH);
    expect(campaignCodeSchema.safeParse(code).success).toBe(true);
  });

  it("n'utilise QUE l'alphabet sans ambiguïté — un code se recopie à la main", () => {
    // Ni `i`, ni `l`, ni `o`, ni `u` : un lecteur qui n'arrive pas à scanner recopie le code
    // depuis la page 5, et `1`/`l` ou `0`/`o` s'y confondent.
    for (let essai = 0; essai < 200; essai += 1) {
      for (const caractere of genererCodeCampagne()) {
        expect(CAMPAIGN_CODE_ALPHABET).toContain(caractere);
      }
    }
    expect(CAMPAIGN_CODE_ALPHABET).not.toMatch(/[ilou]/);
  });

  it("ne rend pas deux fois le même code sur mille tirages", () => {
    const codes = new Set(Array.from({ length: 1_000 }, () => genererCodeCampagne()));
    expect(codes.size).toBe(1_000);
  });

  it("couvre TOUT l'alphabet — un tirage biaisé rétrécirait l'espace des codes", () => {
    const vus = new Set<string>();
    for (let essai = 0; essai < 2_000; essai += 1) {
      for (const caractere of genererCodeCampagne()) vus.add(caractere);
    }
    expect(vus.size).toBe(CAMPAIGN_CODE_ALPHABET.length);
  });
});

/* ------------------------------------------------------------------ changelog */

describe("changelog d'intention — écrit à la naissance de l'édition (docs/15 §2)", () => {
  it("dit le type de mise à jour, les chapitres visés et le motif", () => {
    const texte = changelogDIntention({
      versionLabel: "1.1",
      kind: "update-chapter",
      motif: "Les chiffres de 2025 ont vieilli.",
      chapitres: [3, 1],
    });
    expect(texte).toContain("Édition 1.1");
    expect(texte).toContain("update-chapter");
    expect(texte).toContain("Chapitres visés : 1, 3.");
    expect(texte).toContain("Les chiffres de 2025 ont vieilli.");
  });

  it("reste lisible sans motif ni chapitre — une re-fabrication n'en a pas", () => {
    const texte = changelogDIntention({ versionLabel: "1.2", kind: "refabricate" });
    expect(texte).toContain("refabricate");
    expect(texte).not.toContain("Motif :");
    expect(texte).not.toContain("Chapitres visés");
  });

  it("est DÉTERMINISTE : c'est ce qui permet de reconnaître une main humaine", () => {
    // `rafraichirChangelog` compare le texte stocké à celui-ci pour savoir s'il peut
    // l'écraser. Un texte qui varie d'un appel à l'autre (une date, un espace localisé)
    // ferait passer toute édition machine pour une édition humaine — et le diff mesuré ne
    // serait jamais écrit.
    const entree = { versionLabel: "1.1", kind: "update-chapter" as const, chapitres: [2] };
    expect(changelogDIntention(entree)).toBe(changelogDIntention(entree));
  });
});

describe("changelog mesuré — le diff par chapitre (docs/15 §2)", () => {
  const PIECES: DiffPiece[] = [
    { position: 2, title: "Le premier réflexe", etat: "reecrit", motsAvant: 1234, motsApres: 1310 },
    { position: 3, title: "Ce qui coince", etat: "inchange", motsAvant: 900, motsApres: 900 },
    { position: 4, title: "Annexe outils", etat: "nouveau", motsApres: 420 },
    { position: 5, title: "Vieux cas client", etat: "retire", motsAvant: 700 },
  ];

  it("nomme ce qui a changé, avec l'écart de mots", () => {
    const texte = changelogMesure({ versionLabel: "1.1", kind: "update-chapter", pieces: PIECES });
    expect(texte).toContain("Le premier réflexe");
    expect(texte).toContain("1 234");
    expect(texte).toContain("1 310");
    expect(texte).toContain("Annexe outils");
    expect(texte).toContain("nouvelle pièce");
    expect(texte).toContain("Vieux cas client");
    expect(texte).toContain("retirée");
  });

  it("COMPTE les pièces inchangées sans les lister — sinon elles noient l'information", () => {
    const texte = changelogMesure({ versionLabel: "1.1", kind: "update-chapter", pieces: PIECES });
    expect(texte).not.toContain("Ce qui coince");
    expect(texte).toContain("1 pièce(s) inchangée(s)");
  });

  it("DIT quand rien n'a changé plutôt que de rendre un texte vide", () => {
    // Un changelog vide se lit « pas encore écrit ». « Aucun chapitre modifié » est une
    // information, et c'est celle que la page produit doit porter.
    const texte = changelogMesure({
      versionLabel: "1.2",
      kind: "refabricate",
      pieces: [{ position: 2, title: "Intact", etat: "inchange", motsAvant: 10, motsApres: 10 }],
    });
    expect(texte).toContain("Aucun chapitre modifié");
  });

  it("porte le motif humain, qui est le texte « ce qui change » de la page produit", () => {
    const texte = changelogMesure({
      versionLabel: "1.1",
      kind: "refresh-facts",
      motif: "Mise à jour des chiffres 2026.",
      pieces: [],
    });
    expect(texte).toContain("Mise à jour des chiffres 2026.");
  });
});

/* -------------------------------------------------------- position ↔ index */

describe("index de chapitre et position en base (docs/04, `Chapter.position`)", () => {
  it("fait l'aller-retour exact : le plan parle en index, la base en position", () => {
    // Le plan nomme `E3:chapitre:1` ; la base range ce chapitre en position 2 (0=préambule,
    // 1=introduction). Confondre les deux réécrirait l'introduction à la place du chapitre 1.
    for (let index = 1; index <= 20; index += 1) {
      expect(indexDuChapitre(positionDuChapitre(index))).toBe(index);
    }
    expect(indexDuChapitre(2)).toBe(1);
    expect(positionDuChapitre(1)).toBe(2);
  });
});
