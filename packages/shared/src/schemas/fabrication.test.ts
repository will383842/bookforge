/**
 * Tests des miroirs zod de la fabrication et des visuels (docs/04) :
 * `Edition.kdpKit`, `Export.checksLog`, `CoverDesign.layers`, `BookArtifact.testedModels`.
 *
 * docs/16 §1 : « schémas zod […] fixtures valides ET invalides ». Chaque `describe`
 * porte donc au moins une fixture RÉALISTE (celle que la fabrication produira vraiment)
 * et les formes invalides qui doivent être refusées.
 *
 * ZONE ARGENT (CLAUDE.md, docs/17 §2) : `kdpKitSchema` porte les prix et la redevance.
 * Les tests marqués « ARGENT » y sont volontairement impitoyables, et ceux marqués
 * « MANQUE » **documentent le comportement réel** d'une borne absente sans la corriger —
 * la correction appartient au lot 6 (fabrication du kit), pas au lot 1. Chacun cite la
 * ligne fautive de `fabrication.ts` pour que le rattrapage soit mécanique.
 */

import { describe, expect, it } from "vitest";
import {
  aiDisclosureSchema,
  checklistItemSchema,
  checksLogSchema,
  coverLayerSchema,
  coverLayersSchema,
  KDP_MARKETPLACES,
  kdpKitSchema,
  kdpMarketplaceSchema,
  kdpPriceSchema,
  testedModelsSchema,
  validationResultSchema,
} from "./fabrication";

/* ------------------------------------------------------------------- fabriques */

/** Déclaration IA d'un livre BookForge type : texte assisté, images générées (K.1). */
function declarationIa(): Record<string, unknown> {
  return {
    text: "ai-assisted",
    images: "ai-generated",
    translation: "none",
    statement:
      "Ce livre contient du texte assisté par IA et des illustrations générées par IA, " +
      "revus et édités par l'auteur.",
  };
}

/**
 * Prix France réaliste, calculé selon l'annexe 99 K.3 : 9,99 € à 70 %, moins
 * 0,15 $/Mo de livraison pour un EPUB de 2 Mo → 9,99 × 0,7 − 0,30 = 6,693 ≈ 6,69.
 */
function prixFrance(surcharge: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    marketplace: "fr",
    listPrice: 9.99,
    currency: "EUR",
    royaltyRate: 0.7,
    deliveryCost: 0.3,
    netRoyalty: 6.69,
    ...surcharge,
  };
}

/** Kit KDP complet, tel que `exports/<bookId>/<edition>/kit-kdp/` le produira (docs/13 §3). */
function kitComplet(surcharge: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    descriptionHtml:
      "<h2>Déployez l'IA sans y laisser votre équipe</h2><p>Un plan en 12 semaines.</p>",
    // Amazon : exactement 7 champs de mots-clés (docs/13 §3, annexe 99 K.6).
    keywords: [
      "intelligence artificielle entreprise",
      "transformation numérique",
      "management IA",
      "productivité équipe",
      "automatisation métier",
      "guide dirigeant",
      "ChatGPT professionnel",
    ],
    categories: [
      "Livres > Entreprise et Bourse > Management",
      "Livres > Informatique et Internet > Intelligence artificielle",
      "Books > Business & Money > Management & Leadership",
    ],
    prices: [
      prixFrance(),
      {
        marketplace: "com",
        listPrice: 9.99,
        currency: "USD",
        royaltyRate: 0.7,
        deliveryCost: 0.3,
        netRoyalty: 6.69,
      },
    ],
    aiDisclosure: declarationIa(),
    checklist: [
      {
        key: "epubcheck",
        label: "EPUB validé sans erreur",
        automatic: true,
        checked: true,
        detail: "epubcheck 5.1.0 — 0 erreur, 2 avertissements",
      },
      { key: "declaration-ia", label: "Déclaration IA remplie", automatic: false, checked: false },
    ],
    seriesName: "Déployer l'IA",
    isbn: "9782123456803",
    kdpSelect: true,
    gpsrResponsible: "Axion-IA SAS, 1 rue de l'Exemple, 75000 Paris, contact@axion-ia.com",
    ...surcharge,
  };
}

/** Kit réduit aux quatre champs requis — la forme minimale acceptable. */
function kitMinimal(surcharge: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    descriptionHtml: "<p>Un livre.</p>",
    keywords: ["intelligence artificielle"],
    categories: ["Livres > Entreprise et Bourse > Management"],
    aiDisclosure: declarationIa(),
    ...surcharge,
  };
}

/** Couche de texte de la face avant (docs/11 §3 : titre / sous-titre / auteur / bandeau). */
function coucheTitre(surcharge: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: "text",
    role: "title",
    content: "Déployer l'IA",
    fontFamily: "Playfair Display",
    fontSizePt: 96,
    color: "#F5F0E8",
    x: 200,
    y: 420,
    maxWidth: 1200,
    ...surcharge,
  };
}

/* ====================================================== kdpMarketplaceSchema */

describe("kdpMarketplaceSchema — marchés KDP calculés (annexe 99 K.5)", () => {
  it("accepte les quatre marchés du référentiel, et eux seuls", () => {
    expect(KDP_MARKETPLACES).toEqual(["fr", "com", "co.uk", "de"]);
    for (const marche of KDP_MARKETPLACES) {
      expect(kdpMarketplaceSchema.safeParse(marche).success).toBe(true);
    }
  });

  it("INVALIDE — refuse un marché hors référentiel (es, jp, amazon.fr, vide)", () => {
    for (const marche of ["es", "jp", "amazon.fr", "FR", "", "co.jp"]) {
      expect(kdpMarketplaceSchema.safeParse(marche).success).toBe(false);
    }
  });
});

/* ============================================================ kdpPriceSchema */

describe("kdpPriceSchema — ARGENT : prix et redevance nette par marché (annexe 99 K.3)", () => {
  it("valide le prix France de référence : 9,99 € à 70 %, livraison 0,30 $, net 6,69", () => {
    const resultat = kdpPriceSchema.parse(prixFrance());
    expect(resultat).toEqual({
      marketplace: "fr",
      listPrice: 9.99,
      currency: "EUR",
      royaltyRate: 0.7,
      deliveryCost: 0.3,
      netRoyalty: 6.69,
    });
  });

  it("valide le palier 35 % (hors fourchette 2,99-12,99) sans aucun champ optionnel", () => {
    // 19,99 € à 35 % : au-dessus de 12,99 $ la règle des 70 % ne s'applique plus (K.3).
    const resultat = kdpPriceSchema.parse({
      marketplace: "de",
      listPrice: 19.99,
      currency: "EUR",
      royaltyRate: 0.35,
      deliveryCost: 0,
      netRoyalty: 6.9965,
    });
    expect(resultat.royaltyRate).toBe(0.35);
  });

  it("ARGENT — accepte une redevance nette NÉGATIVE : un illustré de 20 Mo perd 3 $/vente", () => {
    // C'est le cas que l'annexe 99 K.3 met en avant. `netRoyalty: z.number()` doit
    // rester signé, sinon l'outil ne pourrait pas afficher la perte — et c'est
    // précisément l'information qui doit rester visible.
    const perte = kdpPriceSchema.safeParse(
      prixFrance({ listPrice: 2.99, deliveryCost: 3, netRoyalty: -0.907 }),
    );
    expect(perte.success).toBe(true);
  });

  it("ARGENT — INVALIDE : refuse un prix NÉGATIF et un prix nul", () => {
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: -9.99 })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: -0.01 })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: 0 })).success).toBe(false);
  });

  it("ARGENT — INVALIDE : refuse un prix NaN et un coût de livraison négatif", () => {
    // Un coût de livraison négatif transformerait une charge en revenu.
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: Number.NaN })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ deliveryCost: -0.3 })).success).toBe(false);
  });

  it("ARGENT — INVALIDE : refuse tout taux de redevance hors des deux paliers KDP", () => {
    // Il n'existe que 35 % et 70 % (K.3) : un 0,5 saisi à la main serait un faux revenu.
    for (const taux of [0.5, 0.7000001, 70, 0.35001, 0, 1]) {
      expect(kdpPriceSchema.safeParse(prixFrance({ royaltyRate: taux })).success).toBe(false);
    }
  });

  it("INVALIDE — refuse un marché inconnu, une devise vide et un champ requis manquant", () => {
    expect(kdpPriceSchema.safeParse(prixFrance({ marketplace: "es" })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ currency: "" })).success).toBe(false);
    for (const champ of [
      "marketplace",
      "listPrice",
      "currency",
      "royaltyRate",
      "deliveryCost",
      "netRoyalty",
    ]) {
      const partiel = prixFrance();
      delete partiel[champ];
      expect(kdpPriceSchema.safeParse(partiel).success).toBe(false);
    }
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`) : pas de champ monétaire clandestin", () => {
    expect(kdpPriceSchema.safeParse(prixFrance({ tva: 0.055 })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ list_price: 9.99 })).success).toBe(false);
  });

  it("ARGENT : la devise doit être CELLE DU MARCHÉ (lot 10)", () => {
    // Le kit recopiait la devise STOCKÉE à côté d'une redevance RECALCULÉE sur la devise du
    // marché : « 9,99 USD sur amazon.fr, vous toucherez 6,83 USD » — un prix à saisir dans
    // un champ en euros, et une marge libellée dans une monnaie qui ne sera jamais versée.
    expect(kdpPriceSchema.safeParse(prixFrance({ currency: "bitcoin" })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ currency: "XYZ" })).success).toBe(false);
    expect(
      kdpPriceSchema.safeParse(prixFrance({ marketplace: "com", currency: "EUR" })).success,
    ).toBe(false);
    // Et la bonne devise passe : la règle refuse ce qui est faux, pas ce qui est juste.
    expect(kdpPriceSchema.safeParse(prixFrance({})).success).toBe(true);
  });

  it("ARGENT : un prix a DEUX décimales, et vaut au moins le plancher Amazon (lot 10)", () => {
    // Amazon arrondit la saisie ; le `netRoyalty` calculé ici divergerait alors du versement
    // réel, et l'écart ne se verrait qu'au premier relevé.
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: 9.999 })).success).toBe(false);
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: 2.98765 })).success).toBe(false);
    // Sous 0,99, KDP refuse la publication — et `ebookRoyalty(0.01)` rendait 0,00 sans un mot.
    expect(kdpPriceSchema.safeParse(prixFrance({ listPrice: 0.5 })).success).toBe(false);
    // Un prix à quatre chiffres reste ACCEPTÉ : le plan 35 % n'a pas de borne haute chez
    // Amazon, et inventer un plafond refuserait un livre technique légitimement cher.
    expect(
      kdpPriceSchema.safeParse(prixFrance({ listPrice: 1000, royaltyRate: 0.35, netRoyalty: 350 }))
        .success,
    ).toBe(true);
  });

  it("ARGENT : aucun nombre NON FINI n'entre dans un prix KDP", () => {
    // Régression. `z.number()`, `.positive()` et `.min(0)` acceptent tous `Infinity` —
    // seuls `.int()`, `.max()` ou `.finite()` le refusent. Or `JSON.stringify(Infinity)`
    // vaut `null` : un prix infini franchissait la frontière puis devenait `null` dans la
    // colonne `Json`, dans le rapport qualité et dans le kit KDP. Le prix DISPARAISSAIT
    // sans une seule erreur — sur la seule zone du projet qui touche à l'argent.
    for (const valeur of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
      expect(
        kdpPriceSchema.safeParse(prixFrance({ listPrice: valeur })).success,
        `listPrice=${valeur} accepté`,
      ).toBe(false);
      expect(
        kdpPriceSchema.safeParse(prixFrance({ deliveryCost: valeur })).success,
        `deliveryCost=${valeur} accepté`,
      ).toBe(false);
      expect(
        kdpPriceSchema.safeParse(prixFrance({ netRoyalty: valeur })).success,
        `netRoyalty=${valeur} accepté`,
      ).toBe(false);
    }
  });

  it("ARGENT : 70 % HORS de la fourchette est REFUSÉ (lot 10)", () => {
    // 49,99 € annoncé à 70 % promet 34,99 € par vente là où Amazon en versera 17,50 : c'est
    // le double, imprimé dans un document que l'utilisateur lit pour décider de son prix.
    expect(
      kdpPriceSchema.safeParse(prixFrance({ listPrice: 49.99, netRoyalty: 34.99 })).success,
    ).toBe(false);
    // Bornes exactes (KDP G200634560, fourchette élargie le 2026-07-07).
    const a70 = (listPrice: number, netRoyalty: number): boolean =>
      kdpPriceSchema.safeParse(prixFrance({ listPrice, netRoyalty, deliveryCost: 0 })).success;
    expect(a70(12.99, 9.09)).toBe(true);
    expect(a70(13, 9.1)).toBe(false);
    expect(a70(1.77, 1.24)).toBe(true);
    expect(a70(1.76, 1.23)).toBe(false);
    // 0,99 € est au-dessus du plancher d'Amazon mais sous la fourchette des 70 %.
    expect(
      kdpPriceSchema.safeParse(prixFrance({ listPrice: 0.99, netRoyalty: 0.69 })).success,
    ).toBe(false);
    // Le même prix au plan 35 % est parfaitement valide : la règle vise le PLAN, pas le prix.
    expect(
      kdpPriceSchema.safeParse(
        prixFrance({ listPrice: 49.99, royaltyRate: 0.35, netRoyalty: 17.5 }),
      ).success,
    ).toBe(true);
  });

  it("ARGENT : une redevance SUPÉRIEURE AU PRIX est refusée (lot 10)", () => {
    // 1 000 € nets sur un livre à 9,99 € : imprimé dans le kit, un tel chiffre ne se discute
    // même pas — il faut qu'il ne puisse pas y entrer.
    expect(kdpPriceSchema.safeParse(prixFrance({ netRoyalty: 1000 })).success).toBe(false);
    // `netRoyalty: 0` reste ACCEPTÉ, et c'est délibéré : le schéma ne refait pas le calcul
    // de `ebookRoyalty` (il n'a ni la taille du fichier ni le barème de livraison), il
    // refuse l'impossible. Recouper au centime ici créerait une seconde formule de
    // redevance à côté de la vraie — deux formules d'argent finissent par diverger.
    expect(kdpPriceSchema.safeParse(prixFrance({ netRoyalty: 0 })).success).toBe(true);
  });
});

/* ======================================================= aiDisclosureSchema */

describe("aiDisclosureSchema — déclaration IA, « le point le plus critique » (K.1)", () => {
  it("valide les trois cases distinctes de la soumission KDP + la formulation exacte", () => {
    const resultat = aiDisclosureSchema.parse(declarationIa());
    expect(resultat.text).toBe("ai-assisted");
    expect(resultat.images).toBe("ai-generated");
    expect(resultat.translation).toBe("none");
    expect(resultat.statement.length).toBeGreaterThan(0);
  });

  it("valide un livre 100 % humain traduit par IA (le cas mixte doit rester exprimable)", () => {
    const resultat = aiDisclosureSchema.safeParse({
      text: "human",
      images: "human",
      translation: "ai-generated",
      statement: "Traduction assistée par IA, relue par un traducteur humain.",
    });
    expect(resultat.success).toBe(true);
  });

  it("INVALIDE — `text` n'admet PAS `none` : un livre a toujours du texte", () => {
    // Asymétrie voulue du schéma : images et traduction peuvent être absentes, le texte non.
    expect(aiDisclosureSchema.safeParse({ ...declarationIa(), text: "none" }).success).toBe(false);
  });

  it("INVALIDE — refuse une valeur hors nomenclature et une déclaration incomplète", () => {
    expect(aiDisclosureSchema.safeParse({ ...declarationIa(), images: "mixte" }).success).toBe(
      false,
    );
    for (const champ of ["text", "images", "translation", "statement"]) {
      const partiel = declarationIa();
      delete partiel[champ];
      expect(aiDisclosureSchema.safeParse(partiel).success).toBe(false);
    }
  });

  it("INVALIDE — refuse une formulation vide et une clé inconnue (`.strict()`)", () => {
    expect(aiDisclosureSchema.safeParse({ ...declarationIa(), statement: "" }).success).toBe(false);
    expect(aiDisclosureSchema.safeParse({ ...declarationIa(), audio: "human" }).success).toBe(
      false,
    );
  });
});

/* ====================================================== checklistItemSchema */

describe("checklistItemSchema — une ligne de la checklist de publication (K.6)", () => {
  it("valide une ligne pré-cochée par une validation automatique, avec son détail", () => {
    const resultat = checklistItemSchema.parse({
      key: "epubcheck",
      label: "EPUB validé sans erreur",
      automatic: true,
      checked: true,
      detail: "epubcheck 5.1.0 — 0 erreur",
    });
    expect(resultat.automatic).toBe(true);
    expect(resultat.detail).toBe("epubcheck 5.1.0 — 0 erreur");
  });

  it("valide une ligne manuelle non cochée, sans détail", () => {
    const resultat = checklistItemSchema.parse({
      key: "compte-bancaire",
      label: "Coordonnées bancaires KDP renseignées",
      automatic: false,
      checked: false,
    });
    expect(resultat.detail).toBeUndefined();
  });

  it("INVALIDE — refuse `automatic`/`checked` manquants ou non booléens", () => {
    const base = { key: "isbn", label: "ISBN", automatic: false, checked: false };
    expect(checklistItemSchema.safeParse({ ...base, checked: "oui" }).success).toBe(false);
    expect(checklistItemSchema.safeParse({ key: "isbn", label: "ISBN" }).success).toBe(false);
    expect(checklistItemSchema.safeParse({ ...base, automatic: 1 }).success).toBe(false);
  });

  it("INVALIDE — refuse une clé ou un libellé vide, et une clé inconnue (`.strict()`)", () => {
    const base = { key: "isbn", label: "ISBN", automatic: false, checked: false };
    expect(checklistItemSchema.safeParse({ ...base, key: "" }).success).toBe(false);
    expect(checklistItemSchema.safeParse({ ...base, label: "" }).success).toBe(false);
    expect(checklistItemSchema.safeParse({ ...base, coche: true }).success).toBe(false);
  });
});

/* ============================================================== kdpKitSchema */

describe("checklistItemSchema — « un contrôle absent n'est pas un contrôle vert »", () => {
  const ligne = (patch: Record<string, unknown> = {}) =>
    checklistItemSchema.parse({
      key: "epubcheck",
      label: "EPUB validé",
      automatic: true,
      ...patch,
    });

  it("distingue les quatre états, là où un booléen n'en distinguait que deux", () => {
    // « A échoué » et « n'a jamais été lancé » rendaient tous deux `false`. Ce sont deux
    // situations opposées : la première demande une correction, la seconde une
    // vérification — et les confondre fait publier un livre dont personne n'a regardé la
    // moitié des contrôles.
    expect(ligne({ status: "passed" }).checked).toBe(true);
    for (const status of ["failed", "not-executed", "manual"] as const) {
      expect(ligne({ status }).status).toBe(status);
      expect(ligne({ status }).checked, `${status} ne doit jamais cocher`).toBe(false);
    }
  });

  it("une ligne sans état n'a rien prouvé : elle est NON EXÉCUTÉE", () => {
    expect(ligne().status).toBe("not-executed");
  });

  it("relit la forme historique sans jamais en tirer un vert imaginaire", () => {
    // Les kits écrits avant le lot 9 ne portent qu'un booléen. `false` devient
    // `not-executed` et non `failed` : rien ne prouve que le contrôle ait échoué.
    expect(ligne({ checked: true }).status).toBe("passed");
    expect(ligne({ checked: false }).status).toBe("not-executed");
    // Et un état explicite l'emporte sur le booléen historique.
    expect(ligne({ checked: true, status: "failed" }).status).toBe("failed");
  });

  it("refuse un état inventé plutôt que de le traiter comme neutre", () => {
    expect(
      checklistItemSchema.safeParse({
        key: "k",
        label: "l",
        automatic: true,
        status: "peut-etre",
      }).success,
    ).toBe(false);
  });
});

describe("kdpKitSchema — ARGENT : le kit KDP d'une édition (docs/13 §3, K.6)", () => {
  it("valide le kit complet d'une édition réelle, prix et déclaration IA compris", () => {
    const resultat = kdpKitSchema.parse(kitComplet());
    expect(resultat.keywords).toHaveLength(7);
    expect(resultat.categories).toHaveLength(3);
    expect(resultat.prices).toHaveLength(2);
    expect(resultat.prices[0]?.netRoyalty).toBe(6.69);
    expect(resultat.aiDisclosure.images).toBe("ai-generated");
    expect(resultat.kdpSelect).toBe(true);
    expect(resultat.gpsrResponsible).toContain("Axion-IA");
  });

  it("DÉFAUTS — un kit minimal produit prix vides, checklist vide et `kdpSelect` false", () => {
    // KDP Select est une décision stratégique par livre (K.3) : par défaut, PAS
    // d'exclusivité — l'engagement ne doit jamais être pris en silence.
    const resultat = kdpKitSchema.parse(kitMinimal());
    expect(resultat.prices).toEqual([]);
    expect(resultat.checklist).toEqual([]);
    expect(resultat.kdpSelect).toBe(false);
    expect(resultat.seriesName).toBeUndefined();
    expect(resultat.isbn).toBeUndefined();
  });

  it("respecte les cardinalités Amazon : 7 mots-clés et 3 catégories, de part et d'autre", () => {
    const septMots = ["a", "b", "c", "d", "e", "f", "g"];
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: septMots })).success).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: [...septMots, "h"] })).success).toBe(
      false,
    );
    expect(kdpKitSchema.safeParse(kitMinimal({ categories: ["1", "2", "3"] })).success).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ categories: ["1", "2", "3", "4"] })).success).toBe(
      false,
    );
  });

  it("ARGENT — INVALIDE : un prix négatif dans le tableau fait tomber TOUT le kit", () => {
    const resultat = kdpKitSchema.safeParse(
      kitComplet({ prices: [prixFrance(), prixFrance({ marketplace: "de", listPrice: -19.99 })] }),
    );
    expect(resultat.success).toBe(false);
    if (resultat.success) return;
    expect(resultat.error.issues[0]?.path).toEqual(["prices", 1, "listPrice"]);
  });

  it("ARGENT — INVALIDE : un taux de redevance inventé fait tomber le kit, avec son chemin", () => {
    const resultat = kdpKitSchema.safeParse(
      kitComplet({ prices: [prixFrance({ royaltyRate: 0.6 })] }),
    );
    expect(resultat.success).toBe(false);
    if (resultat.success) return;
    expect(resultat.error.issues[0]?.path.slice(0, 2)).toEqual(["prices", 0]);
  });

  it("INVALIDE — la déclaration IA est OBLIGATOIRE : absente ou incomplète, le kit tombe", () => {
    // K.1 : « un livre ne peut pas être marqué prêt à publier sans cette fiche. »
    const sansDeclaration = kitMinimal();
    delete sansDeclaration.aiDisclosure;
    expect(kdpKitSchema.safeParse(sansDeclaration).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ aiDisclosure: null })).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ aiDisclosure: {} })).success).toBe(false);
    // Les trois cases sans la formulation exacte : refusé aussi.
    const sansFormulation = declarationIa();
    delete sansFormulation.statement;
    expect(kdpKitSchema.safeParse(kitMinimal({ aiDisclosure: sansFormulation })).success).toBe(
      false,
    );
  });

  it("INVALIDE — refuse une description vide, un mot-clé vide et une catégorie vide", () => {
    expect(kdpKitSchema.safeParse(kitMinimal({ descriptionHtml: "" })).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: ["ia", ""] })).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ categories: [""] })).success).toBe(false);
  });

  it("INVALIDE — refuse chaque champ requis manquant et une racine qui n'est pas un objet", () => {
    for (const champ of ["descriptionHtml", "keywords", "categories", "aiDisclosure"]) {
      const partiel = kitMinimal();
      delete partiel[champ];
      expect(kdpKitSchema.safeParse(partiel).success).toBe(false);
    }
    expect(kdpKitSchema.safeParse(null).success).toBe(false);
    expect(kdpKitSchema.safeParse([]).success).toBe(false);
    expect(kdpKitSchema.safeParse("kit").success).toBe(false);
  });

  it("INVALIDE — refuse une clé inconnue (`.strict()`) : une typo ne se perd pas en silence", () => {
    expect(kdpKitSchema.safeParse(kitMinimal({ motsCles: ["ia"] })).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ price: [prixFrance()] })).success).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ asin: "B0XXXXXXX" })).success).toBe(false);
  });

  it("ARGENT : DEUX prix pour le MÊME marché sont refusés (lot 10)", () => {
    // `metadonnees.md` est « prêt à coller » : deux lignes pour amazon.fr y affichaient deux
    // prix contradictoires sans dire lequel vaut, et le document qui sert justement à ne pas
    // réfléchir devenait celui où il faut deviner.
    const resultat = kdpKitSchema.safeParse(
      kitMinimal({ prices: [prixFrance(), prixFrance({ listPrice: 4.99, netRoyalty: 3.19 })] }),
    );
    expect(resultat.success).toBe(false);
    // Deux MARCHÉS distincts restent parfaitement valides — c'est même le cas nominal.
    expect(
      kdpKitSchema.safeParse(
        kitMinimal({
          prices: [
            prixFrance(),
            prixFrance({ marketplace: "com", currency: "USD", listPrice: 9.99, netRoyalty: 6.83 }),
          ],
        }),
      ).success,
    ).toBe(true);
  });

  it("MANQUE (lot 6) — un kit VIDE de mots-clés et de catégories passe (fabrication.ts:72-73)", () => {
    // Seul le PLAFOND est posé (`.max(7)` / `.max(3)`), pas le plancher. Un kit sans
    // aucun mot-clé ni catégorie est donc « valide » alors que KDP les exige à la
    // soumission — l'objectif « publier en 10 minutes sans réfléchir » tombe.
    // Acceptable tant que le kit se remplit par étapes (Z4 puis Z6) ; à trancher au
    // lot 6 par une validation de PUBLICATION distincte du schéma de stockage.
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: [], categories: [] })).success).toBe(true);
  });

  it("MANQUE (lot 6) — description et mots-clés sans longueur MAXIMALE (fabrication.ts:70-72)", () => {
    // Amazon tronque la description à 4 000 caractères et chaque champ de mot-clé à
    // 50 : au-delà, la saisie est silencieusement coupée côté KDP.
    // À combler au lot 6 : `.max(4000)` et `.max(50)`.
    expect(
      kdpKitSchema.safeParse(kitMinimal({ descriptionHtml: "x".repeat(20_000) })).success,
    ).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: ["x".repeat(500)] })).success).toBe(true);
    // Ni unicité : le même mot-clé peut occuper deux des sept champs.
    expect(kdpKitSchema.safeParse(kitMinimal({ keywords: ["ia", "ia"] })).success).toBe(true);
  });

  it("MANQUE (lot 6) — `isbn` accepte n'importe quoi, y compris la chaîne vide (fabrication.ts:79)", () => {
    // `z.string().optional()` sans `.min(1)` : `""` passe et se distingue mal de
    // « pas d'ISBN ». Aucun contrôle de format ni de clé de contrôle ISBN-13.
    // Même remarque pour `seriesName` et `gpsrResponsible` (l. 78 et 83).
    expect(kdpKitSchema.safeParse(kitMinimal({ isbn: "" })).success).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ isbn: "pas-un-isbn" })).success).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ seriesName: "" })).success).toBe(true);
    expect(kdpKitSchema.safeParse(kitMinimal({ gpsrResponsible: "" })).success).toBe(true);
  });

  it("MANQUE (lot 6) — le statut attesté/proposé des mots-clés n'a PAS de surface", () => {
    // docs/13 §3 exige « 7 mots-clés AVEC leur statut attesté/proposé (docs/07 §4 bis) ».
    // `keywords: z.array(z.string())` ne peut pas porter ce statut, et `.strict()`
    // interdit de le glisser à côté : l'exigence est donc aujourd'hui inexprimable.
    // À combler au lot 6 : `z.array(z.object({ term, status: "attested"|"proposed" }))`.
    expect(
      kdpKitSchema.safeParse(kitMinimal({ keywords: [{ term: "ia", status: "attested" }] }))
        .success,
    ).toBe(false);
    expect(kdpKitSchema.safeParse(kitMinimal({ keywordStatuses: ["attested"] })).success).toBe(
      false,
    );
  });
});

/* ==================================================== validationResultSchema */

describe("validationResultSchema — une validation de fabrication (docs/13 §1.4 et §2)", () => {
  it("valide une validation bloquante réussie, avec sa sortie d'outil brute", () => {
    const resultat = validationResultSchema.parse({
      key: "epubcheck",
      label: "EPUB 3 valide (zéro erreur)",
      blocking: true,
      passed: true,
      output: "epubcheck 5.1.0\nMessages: 0 fatals / 0 errors / 2 warnings",
    });
    expect(resultat.blocking).toBe(true);
    expect(resultat.detail).toBeUndefined();
  });

  it("valide un échec non bloquant (avertissement) et un échec bloquant motivé", () => {
    expect(
      validationResultSchema.safeParse({
        key: "poids-epub",
        label: "Budget de poids < 5 Mo",
        blocking: false,
        passed: false,
        detail: "5,4 Mo après recompression",
      }).success,
    ).toBe(true);
    expect(
      validationResultSchema.safeParse({
        key: "back-barcode-safe",
        label: "Zone code-barres vide (docs/11 §4.4 invariant 1)",
        blocking: true,
        passed: false,
        detail: "La couche back.footer intersecte le gabarit code-barres.",
      }).success,
    ).toBe(true);
  });

  it("INVALIDE — refuse `blocking`/`passed` manquants : un verdict implicite est interdit", () => {
    expect(
      validationResultSchema.safeParse({ key: "pdffonts", label: "Fontes", passed: true }).success,
    ).toBe(false);
    expect(
      validationResultSchema.safeParse({ key: "pdffonts", label: "Fontes", blocking: true })
        .success,
    ).toBe(false);
  });

  it("INVALIDE — refuse une clé/un libellé vide, un `passed` non booléen, une clé inconnue", () => {
    const base = { key: "pdffonts", label: "Fontes embarquées", blocking: true, passed: true };
    expect(validationResultSchema.safeParse({ ...base, key: "" }).success).toBe(false);
    expect(validationResultSchema.safeParse({ ...base, label: "" }).success).toBe(false);
    expect(validationResultSchema.safeParse({ ...base, passed: "ok" }).success).toBe(false);
    expect(validationResultSchema.safeParse({ ...base, severity: "error" }).success).toBe(false);
  });
});

/* =========================================================== checksLogSchema */

describe("checksLogSchema — `Export.checksLog`, journal des validations (docs/13)", () => {
  it("SUCCÈS — valide un journal complet de fabrication réussie (EPUB + PDF print)", () => {
    const resultat = checksLogSchema.parse({
      checks: [
        { key: "epubcheck", label: "EPUB 3 valide", blocking: true, passed: true },
        { key: "poids", label: "Budget < 5 Mo", blocking: false, passed: true, detail: "2,1 Mo" },
        { key: "fontes", label: "Fontes embarquées", blocking: true, passed: true },
      ],
      // docs/13 §1.4 : ZÉRO erreur exigé, les avertissements sont seulement listés.
      epubcheck: {
        errors: 0,
        warnings: 2,
        messages: [
          "WARNING(OPF-003): item non référencé dans la spine",
          "WARNING(HTM-051): élément non sémantique",
        ],
      },
      sizeBudget: { bytes: 2_147_000, limitBytes: 5_242_880, withinBudget: true },
      // docs/13 §2 : ≥ 24 pages (minimum KDP), fontes embarquées, intérieur N&B.
      printChecks: { pageCount: 214, fontsEmbedded: true, grayscale: true },
      checksum: "sha256:9f2b1c0a7e5d4f3b8a6c5e4d3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a",
    });
    expect(resultat.checks).toHaveLength(3);
    expect(resultat.epubcheck?.errors).toBe(0);
    // `fatal` et `messages` ont leurs défauts : un journal sans fatal est un 0 explicite.
    expect(resultat.epubcheck?.fatal).toBe(0);
    expect(resultat.sizeBudget?.recompressed).toBe(false);
    expect(resultat.printChecks?.pageCount).toBe(214);
  });

  it("ÉCHEC — valide un journal d'échec bloquant, message d'erreur epubcheck à l'appui", () => {
    const resultat = checksLogSchema.parse({
      checks: [
        {
          key: "epubcheck",
          label: "EPUB 3 valide (zéro erreur)",
          blocking: true,
          passed: false,
          detail: "1 erreur bloquante : image manquante dans le manifeste",
          output: "ERROR(RSC-001): file not found 'images/fig-03.png'",
        },
        {
          key: "print-pages",
          label: "PDF print ≥ 24 pages (minimum KDP)",
          blocking: true,
          passed: false,
          detail: "18 pages",
        },
      ],
      epubcheck: {
        errors: 1,
        warnings: 0,
        fatal: 0,
        messages: ["ERROR(RSC-001): file not found 'images/fig-03.png'"],
      },
      sizeBudget: {
        bytes: 6_800_000,
        limitBytes: 5_242_880,
        withinBudget: false,
        recompressed: true,
      },
      printChecks: { pageCount: 18, fontsEmbedded: false, grayscale: true },
    });
    expect(resultat.checks.every((verif) => verif.passed)).toBe(false);
    expect(resultat.checks[0]?.detail).toContain("image manquante");
    expect(resultat.sizeBudget?.withinBudget).toBe(false);
    expect(resultat.sizeBudget?.recompressed).toBe(true);
    // Un pageCount sous le minimum KDP est bien STOCKABLE : c'est le journal du réel,
    // pas la règle. C'est le `check` associé qui porte le verdict (`passed: false`).
    expect(resultat.printChecks?.pageCount).toBe(18);
  });

  it("DÉFAUTS — un journal vide est valide et n'invente aucun bloc optionnel", () => {
    expect(checksLogSchema.parse({})).toEqual({ checks: [] });
  });

  it("INVALIDE (1/3) — refuse des compteurs epubcheck négatifs ou fractionnaires", () => {
    expect(checksLogSchema.safeParse({ epubcheck: { errors: -1, warnings: 0 } }).success).toBe(
      false,
    );
    expect(checksLogSchema.safeParse({ epubcheck: { errors: 1.5, warnings: 0 } }).success).toBe(
      false,
    );
    expect(checksLogSchema.safeParse({ epubcheck: { errors: 0, warnings: -2 } }).success).toBe(
      false,
    );
    // `errors` et `warnings` sont requis : un bloc epubcheck partiel est refusé.
    expect(checksLogSchema.safeParse({ epubcheck: { errors: 0 } }).success).toBe(false);
  });

  it("INVALIDE (2/3) — refuse une validation mal formée dans `checks`, avec son chemin", () => {
    const resultat = checksLogSchema.safeParse({
      checks: [
        { key: "epubcheck", label: "EPUB valide", blocking: true, passed: true },
        { key: "fontes", label: "Fontes embarquées", blocking: true },
      ],
    });
    expect(resultat.success).toBe(false);
    if (resultat.success) return;
    expect(resultat.error.issues[0]?.path).toEqual(["checks", 1, "passed"]);
  });

  it("INVALIDE (3/3) — refuse une clé inconnue à la racine et dans chaque sous-bloc", () => {
    expect(checksLogSchema.safeParse({ checksums: "sha256:…" }).success).toBe(false);
    expect(
      checksLogSchema.safeParse({ epubcheck: { errors: 0, warnings: 0, infos: 3 } }).success,
    ).toBe(false);
    expect(
      checksLogSchema.safeParse({
        sizeBudget: { bytes: 1, limitBytes: 2, withinBudget: true, mo: 0.001 },
      }).success,
    ).toBe(false);
    expect(
      checksLogSchema.safeParse({
        printChecks: { pageCount: 214, fontsEmbedded: true, grayscale: true, bleed: true },
      }).success,
    ).toBe(false);
  });

  it("INVALIDE — refuse un poids ou un nombre de pages négatif, et une racine non-objet", () => {
    expect(
      checksLogSchema.safeParse({ sizeBudget: { bytes: -1, limitBytes: 5, withinBudget: false } })
        .success,
    ).toBe(false);
    expect(
      checksLogSchema.safeParse({
        printChecks: { pageCount: -3, fontsEmbedded: true, grayscale: true },
      }).success,
    ).toBe(false);
    expect(checksLogSchema.safeParse(null).success).toBe(false);
    expect(checksLogSchema.safeParse([]).success).toBe(false);
  });

  it("MANQUE (lot 6) — `withinBudget` peut MENTIR sur ses propres octets (fabrication.ts:119-127)", () => {
    // 99 Mo « dans un budget » de 5 Mo : les trois champs ne sont pas recoupés entre eux.
    // À combler au lot 6 : `.refine(s => s.withinBudget === (s.bytes <= s.limitBytes))`.
    expect(
      checksLogSchema.safeParse({
        sizeBudget: { bytes: 99_000_000, limitBytes: 5_242_880, withinBudget: true },
      }).success,
    ).toBe(true);
  });

  it("MANQUE (lot 6) — aucune trace des sept invariants du panneau arrière (docs/11 §4.4)", () => {
    // docs/13 §2 impose « les sept invariants du panneau arrière » parmi les validations
    // du PDF print, et docs/16 §1 « un test chacun ». `checksLogSchema` n'a pas de bloc
    // dédié : ils ne peuvent être journalisés que comme des `checks` génériques, sans
    // garantie qu'ils soient tous présents.
    // À combler au lot 6 : bloc `backCoverChecks` aux sept clés obligatoires.
    expect(checksLogSchema.safeParse({ backCoverChecks: { barcodeSafe: true } }).success).toBe(
      false,
    );
    // La seule forme aujourd'hui possible — non contrainte, donc non vérifiable :
    expect(
      checksLogSchema.safeParse({
        checks: [
          {
            key: "back-barcode-safe",
            label: "Zone code-barres vide",
            blocking: true,
            passed: true,
          },
        ],
      }).success,
    ).toBe(true);
  });
});

/* ========================================================== coverLayerSchema */

describe("coverLayerSchema — une couche du studio couverture (docs/11 §3)", () => {
  it("valide les trois types de couches : fond, texte, forme", () => {
    expect(
      coverLayerSchema.parse({
        type: "background",
        source: "gradient",
        colors: ["#101820", "#1F3A4D"],
      }),
    ).toEqual({ type: "background", source: "gradient", colors: ["#101820", "#1F3A4D"] });
    const titre = coverLayerSchema.parse(coucheTitre());
    expect(titre).toMatchObject({ type: "text", role: "title", align: "center", uppercase: false });
    expect(
      coverLayerSchema.parse({
        type: "shape",
        shape: "rect",
        color: "#C8A96A",
        x: 0,
        y: 1_900,
        width: 1_600,
        height: 8,
      }),
    ).toMatchObject({ opacity: 1 });
  });

  it("valide les quatre sources de fond, dont l'aplat purement local (ADR-3)", () => {
    for (const source of ["asset", "solid", "gradient", "pattern"]) {
      expect(coverLayerSchema.safeParse({ type: "background", source }).success).toBe(true);
    }
    expect(coverLayerSchema.safeParse({ type: "background", source: "midjourney" }).success).toBe(
      false,
    );
  });

  it("INVALIDE — refuse un type de couche hors de l'union discriminée, ou sans discriminant", () => {
    expect(coverLayerSchema.safeParse({ type: "image", assetId: "a1" }).success).toBe(false);
    expect(coverLayerSchema.safeParse({ role: "title", content: "T" }).success).toBe(false);
    expect(coverLayerSchema.safeParse({}).success).toBe(false);
  });

  it("INVALIDE — refuse un corps de texte nul/négatif et une opacité hors [0,1]", () => {
    expect(coverLayerSchema.safeParse(coucheTitre({ fontSizePt: 0 })).success).toBe(false);
    expect(coverLayerSchema.safeParse(coucheTitre({ fontSizePt: -12 })).success).toBe(false);
    const forme = { type: "shape", shape: "rect", color: "#000", x: 0, y: 0, width: 4, height: 4 };
    expect(coverLayerSchema.safeParse({ ...forme, opacity: 1.5 }).success).toBe(false);
    expect(coverLayerSchema.safeParse({ ...forme, opacity: -0.1 }).success).toBe(false);
  });

  it("INVALIDE — refuse un rôle de texte inconnu et une clé inconnue (`.strict()`)", () => {
    expect(coverLayerSchema.safeParse(coucheTitre({ role: "titre" })).success).toBe(false);
    expect(coverLayerSchema.safeParse(coucheTitre({ letterSpacing: 2 })).success).toBe(false);
  });
});

/* ========================================================= coverLayersSchema */

describe("coverLayersSchema — `CoverDesign.layers` (docs/11 §3-§4, D-012, D-015 §7)", () => {
  it("valide une couverture ebook réaliste aux dimensions KDP 1600 × 2560 (K.6)", () => {
    const resultat = coverLayersSchema.parse({
      canvas: { width: 1_600, height: 2_560, bleedMm: 0 },
      layers: [
        { type: "background", source: "gradient", colors: ["#101820", "#1F3A4D"] },
        coucheTitre(),
        coucheTitre({
          role: "subtitle",
          content: "Le plan en 12 semaines",
          fontSizePt: 44,
          y: 640,
        }),
        coucheTitre({ role: "author", content: "J. Dupont", fontSizePt: 40, y: 2_300 }),
      ],
      palette: ["#101820", "#1F3A4D", "#C8A96A", "#F5F0E8"],
    });
    expect(resultat.canvas.width).toBe(1_600);
    expect(resultat.layers).toHaveLength(4);
    expect(resultat.palette).toHaveLength(4);
  });

  it("DÉFAUTS — un document vide adopte les dimensions KDP et un fond perdu de 3 mm", () => {
    expect(coverLayersSchema.parse({})).toEqual({
      canvas: { width: 1_600, height: 2_560, bleedMm: 3 },
      layers: [],
      palette: [],
    });
  });

  it("valide un full-wrap print : le dos est porté par `canvas.spineMm` (docs/11 §4.1)", () => {
    const resultat = coverLayersSchema.parse({
      canvas: { width: 3_300, height: 2_775, spineMm: 13.6, bleedMm: 3.175 },
      layers: [{ type: "background", source: "asset", assetId: "fond-fullwrap" }],
    });
    expect(resultat.canvas.spineMm).toBe(13.6);
  });

  it("INVALIDE — refuse des dimensions nulles, négatives ou fractionnaires, et un dos négatif", () => {
    expect(coverLayersSchema.safeParse({ canvas: { width: 0 } }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { height: -2_560 } }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { width: 1_600.5 } }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { spineMm: -1 } }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { bleedMm: -3 } }).success).toBe(false);
  });

  it("INVALIDE — refuse une couche mal formée dans le tableau, avec son chemin", () => {
    const resultat = coverLayersSchema.safeParse({
      layers: [coucheTitre(), { type: "text", role: "author", content: "J. Dupont" }],
    });
    expect(resultat.success).toBe(false);
    if (resultat.success) return;
    expect(resultat.error.issues[0]?.path.slice(0, 2)).toEqual(["layers", 1]);
  });

  it("INVALIDE — refuse une clé inconnue à la racine et dans `canvas` (`.strict()`)", () => {
    expect(coverLayersSchema.safeParse({ pageCount: 214 }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ couches: [] }).success).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { pageCount: 214 } }).success).toBe(false);
    expect(coverLayersSchema.safeParse(null).success).toBe(false);
  });

  it("DÉFAUT D-012/D-015 §7 — AUCUN attribut de panneau : `front`, `spine` et `back` sont TOUS rejetés (fabrication.ts:145-182)", () => {
    // docs/11 §3 : « chaque couche portant son panneau (`front` | `spine` | `back`) ».
    // D-015 §7 constate le même trou dans docs/04 et le corrige côté docs — le schéma,
    // lui, n'a pas suivi. Les trois variantes de `coverLayerSchema` sont `.strict()`
    // sans champ `panel` : les TROIS panneaux légitimes sont refusés à l'identique,
    // et un quatrième panneau inventé l'est pour exactement la même raison — le schéma
    // ne fait donc AUCUNE différence entre une couche valide et une couche aberrante.
    for (const panel of ["front", "spine", "back", "flap"]) {
      const resultat = coverLayersSchema.safeParse({ layers: [coucheTitre({ panel })] });
      expect(resultat.success).toBe(false);
      if (resultat.success) return;
      expect(resultat.error.issues[0]?.code).toBe("unrecognized_keys");
      expect(resultat.error.issues[0]?.path).toEqual(["layers", 0]);
    }
    // Conséquence directe : un full-wrap ne peut être décrit que par des couches
    // indiscernables, toutes implicitement en face avant.
    expect(coverLayersSchema.safeParse({ layers: [coucheTitre()] }).success).toBe(true);
  });

  it("DÉFAUT D-012 — les sept couches du PANNEAU ARRIÈRE sont inexprimables (fabrication.ts:158)", () => {
    // docs/11 §4.2 : `back.category`, `back.hook`, `back.bullets`, `back.pitch`,
    // `back.proof`, `back.bio`, `back.footer` + `back.barcode-safe`. Le `role` d'une
    // couche de texte est borné à title|subtitle|author|series|banner : aucun de ces
    // sept rôles n'existe. L'invariant 4 (« accroche présente ») et l'invariant 1
    // (« zone code-barres vide ») n'ont donc rien à contrôler.
    for (const role of ["hook", "bullets", "pitch", "proof", "bio", "footer", "category"]) {
      expect(coverLayersSchema.safeParse({ layers: [coucheTitre({ role })] }).success).toBe(false);
    }
    // La zone code-barres réservée (obligatoire, toujours vide) n'a pas non plus de
    // forme : une `shape` sans rôle ne dit pas qu'elle est une zone d'exclusion.
    expect(
      coverLayersSchema.safeParse({
        layers: [
          {
            type: "shape",
            shape: "rect",
            color: "transparent",
            x: 2_400,
            y: 2_300,
            width: 600,
            height: 360,
            reserved: "barcode",
          },
        ],
      }).success,
    ).toBe(false);
    // Le repli praticable aujourd'hui — une couche de texte anonyme, que rien ne
    // rattache au panneau arrière ni au budget de 150 mots (docs/11 §4.2) :
    expect(
      coverLayersSchema.safeParse({
        layers: [coucheTitre({ role: "banner", content: "Le plan que vos équipes suivront." })],
      }).success,
    ).toBe(true);
  });

  it("DÉFAUT docs/13 §2 — le `pageCount` de référence du full-wrap n'a pas de surface (fabrication.ts:188-203)", () => {
    // docs/13 §2 : « la fabrication rejette un `CoverDesign` dont le `pageCount` de
    // référence diffère de celui du PDF intérieur qui vient d'être produit ». Or
    // `coverLayersSchema` ne porte que `spineMm` — le nombre de pages qui l'a produit
    // n'est stocké nulle part, et `.strict()` interdit de l'ajouter. La comparaison
    // exigée par l'ordre « PDF intérieur AVANT full-wrap » est donc impossible depuis
    // ce document. À combler au lot 6 : `canvas.sourcePageCount`.
    expect(
      coverLayersSchema.safeParse({ canvas: { spineMm: 13.6, sourcePageCount: 214 } }).success,
    ).toBe(false);
    expect(coverLayersSchema.safeParse({ canvas: { spineMm: 13.6 } }).success).toBe(true);
  });
});

/* ======================================================== testedModelsSchema */

describe("testedModelsSchema — `BookArtifact.testedModels`, banc d'essai (docs/10 §5)", () => {
  it("VALIDE (1/2) — le cas honnête du V1 : Claude seul, périmètre affiché dans le livre", () => {
    // docs/10 §5 : sans clés tierces, le livre dit « testés sur Claude <version>, <date> ».
    const resultat = testedModelsSchema.parse({
      models: [
        {
          runner: "claude",
          model: "claude-opus-4-6-20260601",
          testedAt: "2026-07-14",
          casesRun: 12,
          passed: true,
        },
      ],
      disclosure: "Prompts testés sur Claude Opus 4.6 le 14 juillet 2026 (12 cas de test).",
    });
    expect(resultat.models).toHaveLength(1);
    // La langue est une DIMENSION (docs/04 §2) — `fr` par défaut.
    expect(resultat.locale).toBe("fr");
  });

  it("VALIDE (2/2) — trois exécutants dont un en échec, en anglais (édition EN)", () => {
    const resultat = testedModelsSchema.parse({
      models: [
        {
          runner: "claude",
          model: "claude-opus-4-6-20260601",
          testedAt: "2026-07-14",
          casesRun: 12,
          passed: true,
        },
        { runner: "chatgpt", model: "gpt-5.2", testedAt: "2026-07-15", casesRun: 12, passed: true },
        {
          runner: "gemini",
          model: "gemini-3-pro",
          testedAt: "2026-07-15",
          casesRun: 12,
          passed: false,
        },
      ],
      disclosure:
        "Prompts tested on Claude, ChatGPT and Gemini in July 2026; Gemini failed 2 cases.",
      locale: "en",
    });
    expect(resultat.models.filter((modele) => !modele.passed)).toHaveLength(1);
    expect(resultat.locale).toBe("en");
  });

  it("DÉFAUTS — un banc d'essai sans aucun modèle reste déclarable (le livre doit le dire)", () => {
    const resultat = testedModelsSchema.parse({
      disclosure: "Prompts non testés automatiquement.",
    });
    expect(resultat).toEqual({
      models: [],
      disclosure: "Prompts non testés automatiquement.",
      locale: "fr",
    });
  });

  it("INVALIDE (1/2) — refuse une phrase de divulgation absente ou vide : le livre mentirait", () => {
    // La phrase est IMPRIMÉE dans le livre : un banc d'essai muet ne s'affiche pas.
    expect(testedModelsSchema.safeParse({ models: [] }).success).toBe(false);
    expect(testedModelsSchema.safeParse({ disclosure: "" }).success).toBe(false);
    expect(testedModelsSchema.safeParse({ disclosure: null }).success).toBe(false);
  });

  it("INVALIDE (2/2) — refuse un exécutant hors des trois connus et une langue hors dimension", () => {
    const modele = {
      runner: "mistral",
      model: "mistral-large",
      testedAt: "2026-07-14",
      casesRun: 3,
      passed: true,
    };
    const resultat = testedModelsSchema.safeParse({ disclosure: "x", models: [modele] });
    expect(resultat.success).toBe(false);
    if (resultat.success) return;
    expect(resultat.error.issues[0]?.path).toEqual(["models", 0, "runner"]);
    expect(testedModelsSchema.safeParse({ disclosure: "x", locale: "de" }).success).toBe(false);
  });

  it("INVALIDE — refuse un banc d'essai à ZÉRO cas et un nombre de cas fractionnaire", () => {
    // `casesRun: z.number().int().min(1)` : annoncer un test sans cas exécuté serait
    // exactement le contraire de l'honnêteté exigée par docs/10 §5.
    const base = { runner: "claude", model: "opus", testedAt: "2026-07-14", passed: true };
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...base, casesRun: 0 }] }).success,
    ).toBe(false);
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...base, casesRun: -3 }] })
        .success,
    ).toBe(false);
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...base, casesRun: 2.5 }] })
        .success,
    ).toBe(false);
  });

  it("INVALIDE — refuse un modèle incomplet, un `passed` non booléen et une clé inconnue", () => {
    const complet = {
      runner: "claude",
      model: "claude-opus-4-6-20260601",
      testedAt: "2026-07-14",
      casesRun: 12,
      passed: true,
    };
    for (const champ of ["runner", "model", "testedAt", "casesRun", "passed"]) {
      const partiel: Record<string, unknown> = { ...complet };
      delete partiel[champ];
      expect(testedModelsSchema.safeParse({ disclosure: "x", models: [partiel] }).success).toBe(
        false,
      );
    }
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...complet, passed: "oui" }] })
        .success,
    ).toBe(false);
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...complet, version: "4.6" }] })
        .success,
    ).toBe(false);
    expect(testedModelsSchema.safeParse({ disclosure: "x", modeles: [] }).success).toBe(false);
  });

  it("MANQUE (lot 6) — `testedAt` accepte « hier » : la DATE imprimée n'a aucun format (fabrication.ts:222)", () => {
    // docs/04 : « versions/dates de modèles testés (AFFICHÉS DANS LE LIVRE) ». Une date
    // libre part telle quelle à l'impression, sans tri ni comparaison possible, et rien
    // n'interdit une date future. À combler au lot 6 : `.datetime()` ou ISO 8601 borné.
    const base = { runner: "claude", model: "opus", casesRun: 1, passed: true };
    expect(
      testedModelsSchema.safeParse({ disclosure: "x", models: [{ ...base, testedAt: "hier" }] })
        .success,
    ).toBe(true);
    expect(
      testedModelsSchema.safeParse({
        disclosure: "x",
        models: [{ ...base, testedAt: "2099-01-01" }],
      }).success,
    ).toBe(true);
  });
});
