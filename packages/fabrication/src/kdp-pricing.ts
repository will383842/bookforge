/**
 * Prix, redevances et coûts d'impression KDP (annexe 99 K.3, docs/13 §3) — la table
 * versionnée et datée, même règle d'honnêteté que `kdp-specs.ts` : AUCUN chiffre
 * d'argent en dur ailleurs que dans cette table, et la date de vérification inscrite.
 *
 * Zone ARGENT (CLAUDE.md) : les tests de `kdp-pricing.test.ts` ont été écrits AVANT ce
 * fichier. Un calcul de redevance faux ment à l'utilisateur sur ce que son livre
 * rapporte — c'est la donnée qui décide d'un prix.
 */

import { z } from "zod";
import { BookForgeError, KDP_MARKETPLACE_CURRENCY, KDP_MIN_LIST_PRICE } from "@bookforge/shared";

/**
 * Vérifiée le 2026-08-05 contre les pages KDP « Pricing » (frais de livraison par
 * marché, formule 70 %) et « Print cost » (paliers d'impression N&B). Le repère
 * « ~2,75 $ pour 200 pages » de K.3 datait d'un barème antérieur : la table réelle
 * fait foi (1,00 $ + 0,012 $/page sur com). `verifiedAt` date cette lecture ; les taux papier
 * et la fourchette 70 %, lus le 2026-12-19, portent leur date et leur source sur place.
 */
export const KDP_PRICING = {
  verifiedAt: "2026-08-05",
  source: "https://kdp.amazon.com/en_US/help/topic/G200634500 (+ G201834340)",
  /** Redevance ebook : 70 % = 0,70 × (prix − livraison) ; 35 % = 0,35 × prix. */
  rates: { plan70: 0.7, plan35: 0.35 },
  /**
   * Taux papier PAR DEVISE : 50 % sous le seuil, 60 % à partir du seuil (prix de vente
   * hors taxe). Source : https://kdp.amazon.com/en_US/help/topic/G201834330, lue le
   * 2026-12-19. Seules les devises des places de marché gérées par le module figurent ici.
   */
  printRates: {
    USD: { seuil: 9.99, tauxSous: 0.5, tauxDes: 0.6 },
    EUR: { seuil: 9.99, tauxSous: 0.5, tauxDes: 0.6 },
    GBP: { seuil: 7.99, tauxSous: 0.5, tauxDes: 0.6 },
  },
  /**
   * Les devises viennent de `@bookforge/shared` et ne sont plus recopiées ici : c'est le
   * schéma qui valide `KdpPrice.currency`, et deux tables de devises ont déjà laissé passer
   * un prix « 9,99 USD sur amazon.fr » à travers tout le kit sans un mot.
   *
   * `band70` : fourchette élargie par Amazon le 2026-07-07, lue le 2026-12-19 sur
   * https://kdp.amazon.com/en_US/help/topic/G200634560.
   */
  marketplaces: {
    com: { currency: KDP_MARKETPLACE_CURRENCY.com, band70: [2.99, 12.99], deliveryPerMb: 0.15 },
    fr: { currency: KDP_MARKETPLACE_CURRENCY.fr, band70: [2.69, 12.99], deliveryPerMb: 0.12 },
    de: { currency: KDP_MARKETPLACE_CURRENCY.de, band70: [2.69, 12.99], deliveryPerMb: 0.12 },
    "co.uk": {
      currency: KDP_MARKETPLACE_CURRENCY["co.uk"],
      band70: [1.77, 12.99],
      deliveryPerMb: 0.1,
    },
  },
  /**
   * Impression N&B (broché 6×9, docs/13 §2) : forfait sous 110 pages, forfait réduit +
   * part à la page au-delà. `com` en dollars, les marchés européens en euros.
   */
  printBlackInk: {
    minPages: 24,
    maxPages: 828,
    tierBoundary: 110,
    com: { small: 2.3, largeFixed: 1.0, largePerPage: 0.012 },
    eu: { small: 2.05, largeFixed: 0.75, largePerPage: 0.012 },
  },
} as const;

export type Marketplace = keyof typeof KDP_PRICING.marketplaces;

type DevisePapier = keyof typeof KDP_PRICING.printRates;

/** Barème papier d'une devise ; une devise sans taux vérifié est refusée, jamais devinée. */
function baremePapier(devise: string): (typeof KDP_PRICING.printRates)[DevisePapier] {
  if (!Object.hasOwn(KDP_PRICING.printRates, devise)) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Aucun taux papier vérifié pour la devise ${devise} : calcul refusé.`,
      { devise },
    );
  }
  return KDP_PRICING.printRates[devise as DevisePapier];
}

/** La SEULE source du taux papier : 50 % sous le seuil de la devise, 60 % à partir de lui. */
export function tauxPapier(prix: number, devise: string): number {
  const bareme = baremePapier(devise);
  return prix >= bareme.seuil ? bareme.tauxDes : bareme.tauxSous;
}

/**
 * Prix minimum viable d'un broché, au centime, par morceaux (le taux saute au seuil) :
 * m50 = plafond(impression / 0,5) ; si m50 < seuil c'est le minimum, sinon le plus grand de
 * (seuil, plafond(impression / 0,6)). Le − 1e-9 protège des erreurs d'arrondi flottant.
 */
export function prixMinimumBroche(impression: number, devise: string): number {
  const bareme = baremePapier(devise);
  const plafond = (v: number): number => Math.ceil((v - 1e-9) * 100) / 100;
  const m50 = plafond(impression / bareme.tauxSous);
  if (m50 < bareme.seuil) return m50;
  return Math.max(bareme.seuil, plafond(impression / bareme.tauxDes));
}

const marketplaceSchema = z.enum(
  Object.keys(KDP_PRICING.marketplaces) as [Marketplace, ...Marketplace[]],
);

/**
 * Arrondi COMMERCIAL au centime : le demi-centime monte, toujours. `Math.round(v*100)`
 * seul héritait du bruit flottant (0,35 × 6,30 = 2,204999… descendait à 2,20 quand
 * 0,35 × 4,30 = 1,505 montait à 1,51 — ±1 centime au hasard du flottant, casseur lot 6
 * B2). Un millionième de centime absorbe ce bruit. Pas de passage par le millième : deux
 * arrondis de suite font monter 0,5145 à 0,52 (0,35 × 1,47), alors que le montant est 0,51.
 */
const centimes = (valeur: number): number => Math.round(valeur * 100 + 1e-6) / 100;

const ebookInputSchema = z
  .object({
    /**
     * LE PLANCHER D'AMAZON, qui manquait à la table.
     *
     * `positive()` acceptait 0,01, et `ebookRoyalty` rendait alors sereinement une redevance
     * de 0,00 — un chiffre juste au centime près et inutilisable, puisque KDP refuse
     * purement et simplement de publier sous 0,99. Le lot 6 l'avait CONSTATÉ puis figé tel
     * quel dans un test « documenté » : la lacune a traversé quatre lots jusqu'au produit.
     * Un prix qu'Amazon refusera n'est pas un prix, et une redevance calculée dessus est
     * une réponse à une question qui ne se pose pas.
     */
    listPrice: z.number().finite().min(KDP_MIN_LIST_PRICE, "sous 0,99, KDP refuse la publication"),
    marketplace: marketplaceSchema,
    fileSizeBytes: z.number().finite().nonnegative(),
    plan: z.union([z.literal(70), z.literal(35)]),
  })
  .strict();

export interface EbookRoyalty {
  marketplace: Marketplace;
  currency: string;
  plan: 70 | 35;
  listPrice: number;
  /** Frais de livraison — 0 au plan 35 (K.3). */
  deliveryCost: number;
  royalty: number;
}

/**
 * Redevance ebook par vente. Le 70 % HORS fourchette LÈVE : rendre un chiffre calculé
 * sur un plan inéligible serait un mensonge chiffré — le pire genre.
 */
export function ebookRoyalty(input: z.input<typeof ebookInputSchema>): EbookRoyalty {
  const { listPrice, marketplace, fileSizeBytes, plan } = ebookInputSchema.parse(input);
  const marche = KDP_PRICING.marketplaces[marketplace];

  if (plan === 35) {
    return {
      marketplace,
      currency: marche.currency,
      plan,
      listPrice,
      deliveryCost: 0,
      royalty: centimes(KDP_PRICING.rates.plan35 * listPrice),
    };
  }

  const [min, max] = marche.band70;
  if (listPrice < min || listPrice > max) {
    throw new Error(
      `Prix ${listPrice} ${marche.currency} hors fourchette 70 % (${min}–${max}) : ` +
        `choisissez le plan 35 %.`,
    );
  }
  const sizeMb = fileSizeBytes / 1_048_576;
  const deliveryCost = centimes(sizeMb * marche.deliveryPerMb);
  const royalty = centimes(KDP_PRICING.rates.plan70 * (listPrice - deliveryCost));
  if (royalty <= 0) {
    // Un fichier dont la livraison mange le prix rend le 70 % ABSURDE — imprimer une
    // redevance négative dans le kit serait un mensonge chiffré (casseur lot 6, B1).
    throw new Error(
      `Au plan 70 %, la livraison (${deliveryCost} ${marche.currency} pour ` +
        `${sizeMb.toFixed(1)} Mo) absorbe le prix ${listPrice} : redevance ${royalty}. ` +
        `Choisissez le plan 35 % ou allégez le fichier (K.3).`,
    );
  }
  return {
    marketplace,
    currency: marche.currency,
    plan,
    listPrice,
    deliveryCost,
    royalty,
  };
}

/** Coût d'impression N&B d'un broché — les deux paliers KDP, bornes physiques comprises. */
export function printingCost(pageCount: number, marketplace: Marketplace): number {
  const pages = z
    .number()
    .int()
    .min(KDP_PRICING.printBlackInk.minPages, "moins de 24 pages : KDP ne relie pas")
    .max(KDP_PRICING.printBlackInk.maxPages, "plus de 828 pages : hors gabarit N&B KDP")
    .parse(pageCount);
  /**
   * LA TABLE N'A QUE DEUX BARÈMES, ET IL Y A TROIS DEVISES.
   *
   * `co.uk` est libellé en GBP et tombait dans la branche `eu` : `printRoyalty` rendait
   * `{ currency: "GBP", printingCost: 3.15 }` où 3,15 est un montant en EUROS, et une
   * redevance qui vaut `0,6 × prix£ − coût€`. Additionner deux devises ne produit pas un
   * nombre légèrement faux, il produit un nombre qui ne veut rien dire — et c'est celui sur
   * lequel l'utilisateur fixerait son prix de vente.
   *
   * Aucun barème GBP ne figure dans la table vérifiée (annexe 99 K.3), donc il n'existe
   * AUCUNE valeur juste à rendre ici. La seule sortie honnête est le refus : mieux vaut dire
   * « je ne sais pas » que donner un chiffre inventé sur une zone argent. Le jour où le
   * barème britannique sera relevé, il s'ajoutera à la table et cette borne tombera.
   */
  const marche = marketplaceSchema.parse(marketplace);
  if (marche === "co.uk") {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `Aucun barème d'impression n'est vérifié pour amazon.co.uk : la table ne porte que ` +
        `le dollar (com) et l'euro (fr, de). Calculer le broché britannique sur le barème ` +
        `euro donnerait une redevance mêlant livres et euros — un chiffre sans signification ` +
        `pour fixer un prix (annexe 99 K.3).`,
      { marketplace: marche },
    );
  }
  const bareme = marche === "com" ? KDP_PRICING.printBlackInk.com : KDP_PRICING.printBlackInk.eu;
  if (pages < KDP_PRICING.printBlackInk.tierBoundary) {
    return centimes(bareme.small);
  }
  return centimes(bareme.largeFixed + pages * bareme.largePerPage);
}

const printInputSchema = z
  .object({
    // Même plancher que l'ebook : KDP ne publie pas sous 0,99, broché compris.
    listPrice: z.number().finite().min(KDP_MIN_LIST_PRICE, "sous 0,99, KDP refuse la publication"),
    marketplace: marketplaceSchema,
    pageCount: z.number().int().finite(),
  })
  .strict();

export interface PrintRoyalty {
  marketplace: Marketplace;
  currency: string;
  listPrice: number;
  printingCost: number;
  royalty: number;
}

/** Redevance broché : taux papier (50 % ou 60 %, voir `tauxPapier`) × prix − impression. Négative = REFUSÉE. */
export function printRoyalty(input: z.input<typeof printInputSchema>): PrintRoyalty {
  const { listPrice, marketplace, pageCount } = printInputSchema.parse(input);
  const impression = printingCost(pageCount, marketplace);
  // La garde s'applique à la valeur BRUTE, avant tout arrondi : 3,83 $ donnait une
  // redevance vraie de −0,002 que l'arrondi ramenait à −0, et « −0 < 0 » est faux —
  // l'outil validait un prix que KDP refuse (casseur lot 6, B3).
  const devise = KDP_PRICING.marketplaces[marketplace].currency;
  const brute = tauxPapier(listPrice, devise) * listPrice - impression;
  if (brute < -1e-9) {
    // Le minimum viable est le PROCHAIN centime au-dessus du point mort, jamais un
    // arrondi au plus proche qui peut retomber dessous.
    const minimum = prixMinimumBroche(impression, devise);
    throw new Error(
      `Redevance négative (${brute.toFixed(4)}) : le prix ${listPrice} ne couvre pas ` +
        `l'impression (${impression}). KDP refuse un tel prix — le minimum viable est ${minimum}.`,
    );
  }
  const royalty = centimes(Math.max(0, brute));
  return {
    marketplace,
    currency: devise,
    listPrice,
    printingCost: impression,
    royalty,
  };
}

const gridInputSchema = z
  .object({
    fileSizeBytes: z.number().finite().nonnegative(),
    listPrices: z.record(marketplaceSchema, z.number().finite().positive()),
  })
  .strict();

export interface RoyaltyGridLine {
  marketplace: Marketplace;
  currency: string;
  listPrice: number;
  /** Absent quand le prix est hors fourchette 70 % — la grille le DIT, elle ne ment pas. */
  plan70?: { deliveryCost: number; royalty: number };
  plan35: { royalty: number };
  /** Le plan qui rapporte le plus PAR VENTE — la stratégie (Select, lancement) reste à Z6. */
  recommendedPlan: 70 | 35;
}

/**
 * La grille de redevances du kit KDP (docs/13 §3 : « prix par marché avec calcul de
 * redevance nette ») — un poids de fichier, un prix par marché, les deux plans côte à
 * côte et la recommandation chiffrée.
 */
export function royaltyGrid(input: z.input<typeof gridInputSchema>): RoyaltyGridLine[] {
  const { fileSizeBytes, listPrices } = gridInputSchema.parse(input);
  const lignes: RoyaltyGridLine[] = [];
  for (const [marketplace, listPrice] of Object.entries(listPrices) as [Marketplace, number][]) {
    const marche = KDP_PRICING.marketplaces[marketplace];
    const plan35 = {
      royalty: ebookRoyalty({ listPrice, marketplace, fileSizeBytes, plan: 35 }).royalty,
    };
    const [min, max] = marche.band70;
    let plan70: RoyaltyGridLine["plan70"];
    if (listPrice >= min && listPrice <= max) {
      // Une livraison qui absorbe le prix rend `ebookRoyalty` levante (B1) : la grille
      // le DIT — plan70 absent — au lieu d'imprimer un chiffre négatif.
      try {
        const r = ebookRoyalty({ listPrice, marketplace, fileSizeBytes, plan: 70 });
        plan70 = { deliveryCost: r.deliveryCost, royalty: r.royalty };
      } catch {
        plan70 = undefined;
      }
    }
    lignes.push({
      marketplace,
      currency: marche.currency,
      listPrice,
      ...(plan70 === undefined ? {} : { plan70 }),
      plan35,
      recommendedPlan: plan70 !== undefined && plan70.royalty > plan35.royalty ? 70 : 35,
    });
  }
  return lignes;
}
