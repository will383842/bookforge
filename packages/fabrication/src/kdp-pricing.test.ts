/**
 * Prix et redevances KDP — la zone la plus ARGENT du projet (annexe 99 K.3, docs/13 §3).
 * TDD obligatoire (CLAUDE.md) : ces tests précèdent l'implémentation.
 *
 * Les valeurs attendues viennent de la documentation KDP officielle, vérifiée le
 * 2026-08-05 (pages « Pricing » et « Print cost ») : 70 % = 0,70 × (prix − livraison),
 * livraison au Mo par MARCHÉ (0,15 $ / 0,12 € / 0,10 £) ; 35 % sans livraison ;
 * broché = 50 % ou 60 % du prix (seuil par devise) − coût d'impression (2 paliers de pages).
 */

import { describe, expect, it } from "vitest";
import {
  prixMinimumBroche,
  tauxPapier,
  KDP_PRICING,
  ebookRoyalty,
  printRoyalty,
  printingCost,
  royaltyGrid,
} from "./kdp-pricing.js";

const MB = 1_048_576;

describe("la table de prix elle-même", () => {
  it("porte sa date de vérification et sa source", () => {
    expect(KDP_PRICING.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(KDP_PRICING.source).toContain("kdp.amazon.com");
  });

  it("les frais de livraison par marché sont les valeurs KDP exactes", () => {
    expect(KDP_PRICING.marketplaces.com.deliveryPerMb).toBe(0.15);
    expect(KDP_PRICING.marketplaces.fr.deliveryPerMb).toBe(0.12);
    expect(KDP_PRICING.marketplaces.de.deliveryPerMb).toBe(0.12);
    expect(KDP_PRICING.marketplaces["co.uk"].deliveryPerMb).toBe(0.1);
  });

  it("la fourchette 70 % par marché (KDP G200634560, élargie le 2026-07-07)", () => {
    expect(KDP_PRICING.marketplaces.com.band70).toEqual([2.99, 12.99]);
    expect(KDP_PRICING.marketplaces.fr.band70).toEqual([2.69, 12.99]);
    expect(KDP_PRICING.marketplaces.de.band70).toEqual([2.69, 12.99]);
    expect(KDP_PRICING.marketplaces["co.uk"].band70).toEqual([1.77, 12.99]);
  });
});

describe("ebookRoyalty — 70 % = 0,70 × (prix − livraison)", () => {
  it("le cas du dossier : 5,99 € sur fr, 4 Mo → livraison 0,48 €, redevance 3,86 €", () => {
    const r = ebookRoyalty({ listPrice: 5.99, marketplace: "fr", fileSizeBytes: 4 * MB, plan: 70 });
    expect(r.deliveryCost).toBeCloseTo(0.48, 2);
    expect(r.royalty).toBeCloseTo(0.7 * (5.99 - 0.48), 2);
  });

  it("l'avertissement de K.3 : un fichier de 20 Mo sur com perd 3 $ par vente", () => {
    const r = ebookRoyalty({
      listPrice: 9.99,
      marketplace: "com",
      fileSizeBytes: 20 * MB,
      plan: 70,
    });
    expect(r.deliveryCost).toBeCloseTo(3.0, 2);
    expect(r.royalty).toBeCloseTo(0.7 * (9.99 - 3.0), 2);
  });

  it("35 % : aucun frais de livraison, quel que soit le poids", () => {
    const r = ebookRoyalty({
      listPrice: 12.99,
      marketplace: "fr",
      fileSizeBytes: 40 * MB,
      plan: 35,
    });
    expect(r.deliveryCost).toBe(0);
    expect(r.royalty).toBeCloseTo(0.35 * 12.99, 2);
  });

  it("70 % HORS fourchette de prix : REFUSÉ, jamais un calcul silencieusement faux", () => {
    expect(() =>
      ebookRoyalty({ listPrice: 13, marketplace: "fr", fileSizeBytes: MB, plan: 70 }),
    ).toThrow(/2\.69–12\.99/);
    expect(() =>
      ebookRoyalty({ listPrice: 1.99, marketplace: "fr", fileSizeBytes: MB, plan: 70 }),
    ).toThrow();
  });

  it("bornes INCLUSES : 2,69 € et 12,99 € sont éligibles au 70 %", () => {
    for (const prix of [2.69, 12.99]) {
      expect(
        ebookRoyalty({ listPrice: prix, marketplace: "fr", fileSizeBytes: MB, plan: 70 }).royalty,
      ).toBeGreaterThan(0);
    }
  });

  it("refuse un prix ou un poids absurde — zod à la frontière", () => {
    expect(() =>
      ebookRoyalty({ listPrice: -1, marketplace: "fr", fileSizeBytes: MB, plan: 35 }),
    ).toThrow();
    expect(() =>
      ebookRoyalty({ listPrice: 5.99, marketplace: "fr", fileSizeBytes: -5, plan: 70 }),
    ).toThrow();
    expect(() =>
      ebookRoyalty({
        listPrice: 5.99,
        marketplace: "xx" as never,
        fileSizeBytes: MB,
        plan: 70,
      }),
    ).toThrow();
  });
});

describe("printingCost — les deux paliers KDP, N&B", () => {
  it("le repère de K.3 : ~2,75 $ pour 200 pages sur com (à 10 % près : la table réelle)", () => {
    // 1,00 + 200 × 0,012 = 3,40 $ — K.3 disait « ~2,75 $ » sur des chiffres plus
    // anciens : c'est la TABLE VÉRIFIÉE qui fait foi, pas le repère du dossier.
    expect(printingCost(200, "com")).toBeCloseTo(1.0 + 200 * 0.012, 2);
  });

  it("petit palier : 90 pages sur fr = 2,05 € tout rond, sans part à la page", () => {
    expect(printingCost(90, "fr")).toBeCloseTo(2.05, 2);
  });

  it("le palier bascule à 110 pages : 109 paie le forfait, 110 paie à la page", () => {
    expect(printingCost(109, "fr")).toBeCloseTo(2.05, 2);
    expect(printingCost(110, "fr")).toBeCloseTo(0.75 + 110 * 0.012, 2);
  });

  it("refuse moins de 24 pages ou plus de 828 — les bornes physiques KDP", () => {
    expect(() => printingCost(23, "fr")).toThrow();
    expect(() => printingCost(829, "fr")).toThrow();
  });
});

describe("printRoyalty — broché : taux du prix × prix − impression", () => {
  it("14,99 € pour 200 pages sur fr : 0,6 × 14,99 − 3,15 = 5,84 €", () => {
    const r = printRoyalty({ listPrice: 14.99, marketplace: "fr", pageCount: 200 });
    expect(r.printingCost).toBeCloseTo(0.75 + 200 * 0.012, 2);
    expect(r.royalty).toBeCloseTo(0.6 * 14.99 - (0.75 + 200 * 0.012), 2);
  });

  it("REFUSE un prix dont la redevance serait négative — KDP le refuse aussi", () => {
    expect(() => printRoyalty({ listPrice: 3.99, marketplace: "fr", pageCount: 300 })).toThrow(
      /négative|minimum/i,
    );
  });
});

describe("royaltyGrid — la grille du kit KDP (docs/13 §3)", () => {
  it("rend, pour chaque marché demandé, la redevance nette aux deux plans", () => {
    const grille = royaltyGrid({
      fileSizeBytes: 2 * MB,
      listPrices: { fr: 6.99, com: 7.99 },
    });
    expect(grille).toHaveLength(2);
    const fr = grille.find((ligne) => ligne.marketplace === "fr");
    expect(fr?.currency).toBe("EUR");
    expect(fr?.plan70?.royalty).toBe(4.73); // 0,7 × (6,99 − 0,24) = 4,725, le demi-centime monte
    expect(fr?.plan35.royalty).toBeCloseTo(0.35 * 6.99, 2);
    expect(fr?.recommendedPlan).toBe(70);
  });

  it("un prix hors fourchette 70 % : la ligne le DIT (plan70 absent) au lieu de mentir", () => {
    const grille = royaltyGrid({ fileSizeBytes: MB, listPrices: { fr: 14.99 } });
    expect(grille[0]?.plan70).toBeUndefined();
    expect(grille[0]?.recommendedPlan).toBe(35);
  });

  it("recommande le 35 % quand le poids mange l'avantage du 70 %", () => {
    // 2,99 € avec 15 Mo : 70 % → 0,7 × (2,99 − 1,80) = 0,83 € ; 35 % → 1,05 €.
    const grille = royaltyGrid({ fileSizeBytes: 15 * MB, listPrices: { fr: 2.99 } });
    expect(grille[0]?.recommendedPlan).toBe(35);
  });
});

describe("taux papier : 50 % sous le seuil, 60 % dès le seuil (KDP G201834330, 2026-12-19)", () => {
  it.each([
    ["USD", 9.98, 0.5],
    ["USD", 9.99, 0.6],
    ["EUR", 9.98, 0.5],
    ["EUR", 9.99, 0.6],
    ["GBP", 7.98, 0.5],
    ["GBP", 7.99, 0.6],
  ])("%s à %s : taux %s", (devise, prix, taux) => {
    expect(tauxPapier(prix, devise)).toBe(taux);
  });

  it("devise sans taux vérifié : refus", () => {
    expect(() => tauxPapier(10, "JPY")).toThrow();
  });

  it("printRoyalty applique le taux du prix : 9,98 € (200 p.) = 0,5 × 9,98 − 3,15 ; 9,99 € = 0,6 × 9,99 − 3,15", () => {
    expect(printRoyalty({ listPrice: 9.98, marketplace: "fr", pageCount: 200 }).royalty).toBe(1.84);
    expect(printRoyalty({ listPrice: 9.99, marketplace: "fr", pageCount: 200 }).royalty).toBe(2.84);
  });
});

describe("arrondi au centime : le demi-centime monte, sans bruit flottant", () => {
  it.each([
    [6.59, 0.15],
    [8.31, 1.01],
  ])("broché fr 200 p. à %s € : %s €", (prix, attendu) => {
    expect(printRoyalty({ listPrice: prix, marketplace: "fr", pageCount: 200 }).royalty).toBe(
      attendu,
    );
  });
  it.each([
    [1.47, 0.51],
    [2.87, 1],
    [2.9, 1.02],
    [4.3, 1.51],
    [6.3, 2.21],
  ])("ebook com 35 %% à %s $ : %s $", (prix, attendu) => {
    expect(
      ebookRoyalty({ listPrice: prix, marketplace: "com", fileSizeBytes: 0, plan: 35 }).royalty,
    ).toBe(attendu);
  });
});

describe("arrondi de la livraison", () => {
  it("39 Ko sur fr (0,00457 €) : 0, pas 0,01", () => {
    const r = ebookRoyalty({
      listPrice: 6.99,
      marketplace: "fr",
      fileSizeBytes: 39 * 1024,
      plan: 70,
    });
    expect(r.deliveryCost).toBe(0);
  });
});

describe("prixMinimumBroche — minimum par morceaux", () => {
  it("devise sans taux vérifié : refus", () => {
    expect(() => prixMinimumBroche(3, "JPY")).toThrow();
  });
  it("impression 5,79 € : minimum 9,99 € (le seuil), redevance 0,20 à 9,99", () => {
    expect(prixMinimumBroche(5.79, "EUR")).toBe(9.99);
    expect(printRoyalty({ listPrice: 9.99, marketplace: "fr", pageCount: 420 }).royalty).toBe(0.2);
  });
  it("côté dollar : 399 pages (5,79 $) à 9,99 $ rendent 0,20", () => {
    expect(printRoyalty({ listPrice: 9.99, marketplace: "com", pageCount: 399 }).royalty).toBe(0.2);
  });
  it("impression 3,40 $ : minimum 6,80 $, et non 5,67", () => {
    expect(prixMinimumBroche(3.4, "USD")).toBe(6.8);
  });
  it("impression élevée 7,00 : minimum 11,67", () => {
    expect(prixMinimumBroche(7, "USD")).toBe(11.67);
  });
  it("propriété : redevance ≥ 0 au minimum, < 0 un centime dessous (sauf si le minimum est le seuil : ≤ 0)", () => {
    for (let imp = 1.0; imp <= 12; imp = Math.round((imp + 0.07) * 100) / 100) {
      for (const devise of ["USD", "EUR"]) {
        const min = prixMinimumBroche(imp, devise);
        const seuil = 9.99;
        const brute = (p: number) => tauxPapier(p, devise) * p - imp;
        expect(brute(min)).toBeGreaterThanOrEqual(-1e-9);
        const dessous = Math.round((min - 0.01) * 100) / 100;
        if (min === seuil) expect(brute(dessous)).toBeLessThanOrEqual(1e-9);
        else expect(brute(dessous)).toBeLessThan(0);
      }
    }
  });
});
