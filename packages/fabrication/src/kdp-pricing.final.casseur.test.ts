/**
 * RELECTURE ADVERSARIALE FINALE — L'ARGENT (docs/17 §5, audit du PRODUIT, lot 10).
 *
 * Les sentinelles du lot 6 (`kdp-pricing.casseur.test.ts`) ont couvert `com`, `fr`, `de`.
 * Ce fichier attaque ce qu'elles n'ont jamais touché : le marché `co.uk`, le seul dont la
 * devise n'est ni le dollar ni l'euro, et les bornes que la table n'exprimait pas.
 *
 * Les deux défauts trouvés sont CORRIGÉS ; ce qui suit fixe le contrat de la correction.
 * Les assertions ont été écrites en constatant le défaut (elles étaient rouges au sens
 * inverse), puis retournées — c'est ce qui les distingue d'un test écrit après coup pour
 * décrire ce que le code fait déjà.
 *
 * Règle du fichier : aucun chiffre attendu n'est repris de l'implémentation. Chaque valeur
 * est recalculée depuis la table KDP_PRICING à la main, dans le commentaire.
 */

import { describe, expect, it } from "vitest";
import { KDP_PRICING, ebookRoyalty, printRoyalty, printingCost } from "./kdp-pricing.js";

describe("co.uk — le marché en LIVRES qu'on payait au barème en EUROS", () => {
  it("REFUSE de chiffrer le broché britannique plutôt que d'inventer un barème", () => {
    /**
     * `printingCost` testait `=== "com"` puis retombait sur le barème `eu`, dont le
     * commentaire de la table dit pourtant « les marchés européens en EUROS ». `co.uk` est
     * déclaré en GBP : la fonction rendait donc `{ currency: "GBP", printingCost: 3.15 }`
     * où 3,15 est un montant en euros, et `printRoyalty` en tirait `0,6 × prix£ − coût€`.
     *
     * Additionner deux devises ne donne pas un nombre légèrement faux, il donne un nombre
     * qui ne veut rien dire — et c'est celui sur lequel l'utilisateur aurait fixé son prix
     * de vente. La table ne portant AUCUN barème GBP, il n'existe aucune valeur juste à
     * rendre : la seule sortie honnête est le refus.
     */
    expect(KDP_PRICING.marketplaces["co.uk"].currency).toBe("GBP");
    expect(KDP_PRICING.marketplaces.fr.currency).toBe("EUR");
    expect(() => printingCost(200, "co.uk")).toThrow(/barème/i);
    expect(() => printRoyalty({ listPrice: 14.99, marketplace: "co.uk", pageCount: 200 })).toThrow(
      /barème/i,
    );
  });

  it("les marchés dont le barème EXISTE continuent de répondre", () => {
    // Un refus qui refuserait tout serait aussi faux qu'un chiffre inventé. À la main :
    // barème `eu` = 0,75 + 200 × 0,012 = 3,15 € ; barème `com` = 1,00 + 200 × 0,012 = 3,40 $.
    expect(printingCost(200, "fr")).toBeCloseTo(3.15, 2);
    expect(printingCost(200, "com")).toBeCloseTo(3.4, 2);
    // Et les deux barèmes diffèrent réellement : s'ils étaient égaux, l'un serait libellé
    // dans la mauvaise devise — c'est exactement le défaut qu'on vient de fermer.
    expect(printingCost(200, "com")).not.toBe(printingCost(200, "fr"));
  });

  it("la table déclare TROIS devises et ne porte que DEUX barèmes — la lacune est assumée", () => {
    /**
     * Ce test ne réclame plus l'égalité : il fixe l'écart et le rend visible. Tant que le
     * barème britannique n'est pas relevé chez Amazon, il MANQUE, et c'est le refus
     * ci-dessus qui tient lieu de garde-fou. Le jour où il sera ajouté, ce test tombera —
     * et ce sera le signal qu'il faut retirer le refus.
     */
    const devises = new Set(
      Object.values(KDP_PRICING.marketplaces).map((marche) => marche.currency),
    );
    const baremes = Object.keys(KDP_PRICING.printBlackInk).filter(
      (cle) => typeof (KDP_PRICING.printBlackInk as Record<string, unknown>)[cle] === "object",
    );
    expect(devises.size).toBe(3);
    expect(baremes.length).toBe(2);
  });
});

describe("le plancher de prix KDP, que la table ne portait pas", () => {
  it("REFUSE un prix sous 0,99 — Amazon ne publierait pas ce livre", () => {
    /**
     * KDP impose 0,99 minimum, toutes places de marché. La table ne portait aucune borne
     * basse hors fourchette 70 % : `ebookRoyalty` rendait sans un mot
     * `centimes(0,35 × 0,01) = 0`, et la grille du kit aurait écrit « 0,01 € → 0,00 € par
     * vente » comme une option valide.
     *
     * Le lot 6 l'avait CONSTATÉ puis figé tel quel dans un test « documenté » : la lacune a
     * traversé quatre lots jusqu'au produit. C'est le mécanisme du cliquet à l'envers — un
     * test qui verrouille la forme du défaut empêche ensuite sa correction.
     */
    expect(() =>
      ebookRoyalty({ listPrice: 0.01, marketplace: "fr", fileSizeBytes: 0, plan: 35 }),
    ).toThrowError();
    expect(() =>
      printRoyalty({ listPrice: 0.5, marketplace: "fr", pageCount: 200 }),
    ).toThrowError();
    // Le plancher lui-même reste calculable : la borne refuse ce qui est sous elle, pas elle.
    expect(
      ebookRoyalty({ listPrice: 0.99, marketplace: "fr", fileSizeBytes: 0, plan: 35 }).royalty,
    ).toBeCloseTo(0.35, 2);
  });
});
