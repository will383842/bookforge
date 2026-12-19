/**
 * RELECTURE ADVERSARIALE — L'ARGENT (docs/17 §5, rôle « casseur », lot 6).
 *
 * Chaque chiffre attendu est recalculé À LA MAIN depuis la table KDP_PRICING (jamais
 * depuis le code testé). Un test ROUGE marqué « DÉFAUT TROUVÉ » est une cassure réelle :
 * il reste rouge tant que le défaut n'est pas corrigé.
 */

import { describe, expect, it } from "vitest";
import { ebookRoyalty, printRoyalty, printingCost, royaltyGrid } from "./kdp-pricing.js";

const MB = 1_048_576;

/* ===================================================== redevance ebook 70 % */

describe("ebookRoyalty 70 % — le fichier énorme qui rend la redevance NÉGATIVE", () => {
  it("CORRIGÉ (B1) : 2,99 $ avec un fichier de 60 Mo est REFUSÉ — jamais une redevance négative rendue", () => {
    // À la main : livraison = 60 × 0,15 = 9,00 $ ; 0,7 × (2,99 − 9,00) = −4,21. La
    // sentinelle d'origine a attrapé la fonction en train de RENDRE ce chiffre ; elle
    // fige désormais le refus, avec le conseil (plan 35 %) dans le message.
    expect(() =>
      ebookRoyalty({ listPrice: 2.99, marketplace: "com", fileSizeBytes: 60 * MB, plan: 70 }),
    ).toThrow(/absorbe le prix|35 %/);
  });

  it("la grille propage la redevance 70 % négative telle quelle (même défaut, vu du kit)", () => {
    // La ligne `com` du kit KDP afficherait « −4,21 $ » en colonne 70 %. La
    // recommandation retombe sur 35 (seule chose juste), mais le chiffre négatif est
    // écrit dans metadonnees.md comme si KDP payait cela.
    const [ligne] = royaltyGrid({
      fileSizeBytes: 60 * MB,
      listPrices: { com: 2.99 },
    });
    expect(ligne?.recommendedPlan).toBe(35); // tient
    // CORRIGÉ (B1) : la grille DIT « plan70 impossible » (absent) au lieu d'imprimer
    // un chiffre négatif dans metadonnees.md.
    expect(ligne?.plan70).toBeUndefined();
  });

  it("poids exactement 0 octet : livraison 0, redevance = 0,7 × prix — tient", () => {
    const resultat = ebookRoyalty({
      listPrice: 9.99,
      marketplace: "com",
      fileSizeBytes: 0,
      plan: 70,
    });
    expect(resultat.deliveryCost).toBe(0);
    expect(resultat.royalty).toBe(6.99); // 0,7 × 9,99 = 6,993 → 6,99
  });

  it("9,99 avec 60 Mo : 0,7 × (9,99 − 9,00) = 0,69 — positif, exact au centime", () => {
    const resultat = ebookRoyalty({
      listPrice: 9.99,
      marketplace: "com",
      fileSizeBytes: 60 * MB,
      plan: 70,
    });
    expect(resultat.deliveryCost).toBe(9);
    expect(resultat.royalty).toBe(0.69);
  });
});

describe("bornes 2,99 / 12,99 au centime près", () => {
  it("2,99 accepté, 2,98 refusé ; 12,99 accepté, 13,00 refusé (com)", () => {
    const args = { marketplace: "com" as const, fileSizeBytes: MB, plan: 70 as const };
    expect(ebookRoyalty({ ...args, listPrice: 2.99 }).plan).toBe(70);
    expect(ebookRoyalty({ ...args, listPrice: 12.99 }).plan).toBe(70);
    expect(() => ebookRoyalty({ ...args, listPrice: 2.98 })).toThrowError(/hors fourchette/);
    expect(() => ebookRoyalty({ ...args, listPrice: 13.0 })).toThrowError(/hors fourchette/);
  });

  it("co.uk descend à 1,77 £ : 1,77 accepté, 1,76 refusé", () => {
    const args = { marketplace: "co.uk" as const, fileSizeBytes: 0, plan: 70 as const };
    expect(ebookRoyalty({ ...args, listPrice: 1.77 }).royalty).toBe(1.24); // 0,7 × 1,77 = 1,239
    expect(() => ebookRoyalty({ ...args, listPrice: 1.76 })).toThrowError(/hors fourchette/);
  });

  it("le plan 35 REFUSE un prix sous le plancher KDP de 0,99 (corrigé au lot 10)", () => {
    /**
     * CE TEST DISAIT L'INVERSE, ET C'EST LA RAISON POUR LAQUELLE LE DÉFAUT A SURVÉCU.
     *
     * Sa version d'origine affirmait `royalty === 0` sur un prix de 0,01 €, sous le titre
     * « documenté » : la table ne portait aucune borne basse pour le plan 35 %, et
     * `ebookRoyalty` rendait donc sereinement une redevance de 0,00 pour un prix qu'Amazon
     * refuse purement et simplement de publier.
     *
     * Constater un défaut est utile ; le figer dans une assertion ne l'est pas. Ce test
     * était devenu un CLIQUET À L'ENVERS — la correction qu'il réclamait dans son propre
     * commentaire l'aurait fait passer au rouge, donc aurait bloqué le gate, donc ne
     * pouvait pas être faite sans le réécrire. Quatre lots plus tard, la lacune était encore
     * dans le produit. Quatre autres tests de la même famille vivaient dans
     * `schemas/fabrication.test.ts`, tous sur l'argent, tous « à combler au lot 6 ».
     *
     * La leçon vaut au-delà de ce fichier : un défaut se note dans `DECISIONS.md` ou dans
     * `docs/DETTE.md`, jamais dans un `expect` qui affirme que le produit va mal.
     */
    for (const plan of [35, 70] as const) {
      expect(() =>
        ebookRoyalty({ listPrice: 0.01, marketplace: "fr", fileSizeBytes: 0, plan }),
      ).toThrowError();
    }
    // Le plancher lui-même reste calculable : 0,35 × 0,99 = 0,3465 → 0,35.
    expect(
      ebookRoyalty({ listPrice: 0.99, marketplace: "fr", fileSizeBytes: 0, plan: 35 }).royalty,
    ).toBe(0.35);
  });
});

/* ==================================================== arrondis aux centimes */

describe("arrondis aux centimes — les demi-centimes du binaire", () => {
  it("DÉFAUT TROUVÉ : 6,30 au plan 35 rend 2,20 alors que 4,30 rend 1,51 — le demi-centime tombe d'un côté ou de l'autre selon le hasard du flottant", () => {
    // À la main, décimal : 0,35 × 6,30 = 2,205 → arrondi commercial 2,21.
    //                      0,35 × 4,30 = 1,505 → arrondi commercial 1,51.
    // En binaire : 0,35 × 6,30 = 2,2049999… → Math.round(220,4999…) = 220 → 2,20 ;
    //              0,35 × 4,30 = 1,505000…2 → 1,51. La MÊME règle donne deux sens
    // d'arrondi différents (kdp-pricing.ts:49 — `Math.round(valeur * 100) / 100` n'est
    // pas un arrondi décimal). Un centime par vente, sur la donnée qui décide d'un prix.
    const a430 = ebookRoyalty({ listPrice: 4.3, marketplace: "fr", fileSizeBytes: 0, plan: 35 });
    const a630 = ebookRoyalty({ listPrice: 6.3, marketplace: "fr", fileSizeBytes: 0, plan: 35 });
    expect(a430.royalty).toBe(1.51); // demi-centime monté — tient
    expect(a630.royalty).toBe(2.21); // demi-centime descendu — DÉFAUT
  });
});

/* ======================================================== coût d'impression */

describe("printingCost — frontières 24 / 109 / 110 / 828", () => {
  it("109 pages : forfait 2,30 $ ; 110 pages : 1,00 + 110 × 0,012 = 2,32 $", () => {
    expect(printingCost(109, "com")).toBe(2.3);
    expect(printingCost(110, "com")).toBe(2.32);
  });

  it("frontières eu : 109 → 2,05 € ; 110 → 0,75 + 1,32 = 2,07 €", () => {
    expect(printingCost(109, "fr")).toBe(2.05);
    expect(printingCost(110, "de")).toBe(2.07);
  });

  it("24 pages accepté, 23 refusé ; 828 accepté (10,94 $), 829 refusé", () => {
    expect(printingCost(24, "com")).toBe(2.3);
    expect(() => printingCost(23, "com")).toThrowError(/24 pages/);
    expect(printingCost(828, "com")).toBe(10.94); // 1,00 + 828 × 0,012 = 10,936
    expect(() => printingCost(829, "com")).toThrowError(/828/);
  });

  it("un compte de pages non entier est refusé", () => {
    expect(() => printingCost(250.5, "com")).toThrowError();
  });
});

/* ========================================================= redevance print */

describe("printRoyalty — le prix minimum viable EXACT", () => {
  it("DÉFAUT TROUVÉ : le « minimum viable » annoncé (3,83 $, petit palier com) est SOUS le point mort réel — KDP refuserait ce prix, printRoyalty l'accepte", () => {
    // Point mort réel : 2,30 / 0,6 = 3,8333… $ — le premier prix au centime VIABLE est
    // donc 3,84 (arrondi au PLAFOND). Le message d'erreur annonce centimes(2,30/0,6) =
    // 3,83 (kdp-pricing.ts:151, arrondi au plus proche = ici au plancher). À 3,83 :
    // 0,6 × 3,83 = 2,298 < 2,30, la redevance vraie est −0,002 — mais centimes(−0,002)
    // = −0 et « −0 < 0 » est FAUX (kdp-pricing.ts:146-147, l'arrondi passe AVANT la
    // garde) : le prix est accepté, redevance affichée 0,00. L'outil conseille et
    // valide un prix que KDP rejette (le plancher était alors calculé à 60 % ; depuis le 2026-12-19, 50 % sous 9,99).
    expect(() => printRoyalty({ listPrice: 3.83, marketplace: "com", pageCount: 50 })).toThrowError(
      /négative/,
    );
  });

  it("DÉFAUT TROUVÉ (même racine) : 200 pages com, impression 3,40 — 5,66 $ est sous le point mort (3,396 < 3,40) mais accepté, redevance « 0,00 »", () => {
    expect(() =>
      printRoyalty({ listPrice: 5.66, marketplace: "com", pageCount: 200 }),
    ).toThrowError(/négative/);
  });

  it("deux centimes sous le point mort (3,82 $) : refusé — la garde ne rate que le demi-centime", () => {
    expect(() => printRoyalty({ listPrice: 3.82, marketplace: "com", pageCount: 50 })).toThrowError(
      /négative/,
    );
  });

  it("200 pages com : 5,67 $ n'est PLUS viable (50 % sous 9,99 : 2,835 < 3,40) ; le minimum est 6,80 $ et rend 0,00", () => {
    expect(() =>
      printRoyalty({ listPrice: 5.67, marketplace: "com", pageCount: 200 }),
    ).toThrowError(/négative.*6\.8/s);
    expect(printRoyalty({ listPrice: 6.8, marketplace: "com", pageCount: 200 }).royalty).toBe(0);
  });
});

/* ================================================================= la grille */

describe("royaltyGrid — recommandation et prix invalides", () => {
  it("équilibre EXACT 70 vs 35 : fr à 6,00 € avec 25 Mo (livraison 3,00) → 2,10 = 2,10, recommande 35", () => {
    // 0,7 × (6,00 − 3,00) = 2,10 et 0,35 × 6,00 = 2,10 : à égalité stricte, la grille
    // recommande 35 (comparaison `>` — kdp-pricing.ts:206). Choix documenté : à revenu
    // par vente égal, rien ne départage ici ; la stratégie Select appartient à Z6.
    const [ligne] = royaltyGrid({ fileSizeBytes: 25 * MB, listPrices: { fr: 6.0 } });
    expect(ligne?.plan70?.royalty).toBe(2.1);
    expect(ligne?.plan35.royalty).toBe(2.1);
    expect(ligne?.recommendedPlan).toBe(35);
  });

  it("un centime au-dessus de l'équilibre, le 70 reprend la main", () => {
    const [ligne] = royaltyGrid({ fileSizeBytes: 25 * MB, listPrices: { fr: 6.03 } });
    // 0,7 × (6,03 − 3,00) = 2,121 → 2,12 ; 0,35 × 6,03 = 2,1105 → 2,11.
    expect(ligne?.recommendedPlan).toBe(70);
  });

  it("prix hors fourchette 70 : la ligne le DIT (plan70 absent) au lieu de mentir", () => {
    const [ligne] = royaltyGrid({ fileSizeBytes: MB, listPrices: { fr: 13.99 } });
    expect(ligne?.plan70).toBeUndefined();
    expect(ligne?.recommendedPlan).toBe(35);
  });

  it("UN prix invalide (0) dans la grille : tout est refusé, aucune grille partielle", () => {
    expect(() =>
      royaltyGrid({ fileSizeBytes: MB, listPrices: { fr: 6.99, com: 0 } }),
    ).toThrowError();
  });

  it("un marché inconnu dans la grille est refusé, jamais ignoré en silence", () => {
    expect(() =>
      royaltyGrid({
        fileSizeBytes: MB,
        listPrices: { fr: 6.99, jp: 6.99 } as never,
      }),
    ).toThrowError();
  });
});
