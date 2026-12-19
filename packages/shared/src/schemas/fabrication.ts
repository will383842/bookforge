/**
 * Miroirs zod des champs `Json` de la fabrication et des visuels (docs/04) :
 * `Edition.kdpKit`, `Export.checksLog`, `CoverDesign.layers`,
 * `BookArtifact.testedModels`.
 *
 * ZONE ARGENT : les calculs de redevance KDP sont traités comme critiques
 * (docs/17 §2 — « tout ce qui touche l'argent […] jamais de contournement silencieux »).
 * Les chiffres encodés ici viennent de l'annexe 99 K.3, vérifiés en juillet 2026.
 */

import { z } from "zod";
import { localeSchema } from "./common";

/* ------------------------------------------------------------------- kit KDP */

/** Marchés KDP pour lesquels un prix est calculé (annexe 99 K.5). */
export const KDP_MARKETPLACES = ["fr", "com", "co.uk", "de"] as const;
export const kdpMarketplaceSchema = z.enum(KDP_MARKETPLACES);

/**
 * LA DEVISE DE CHAQUE MARCHÉ — une seule définition, et c'est ici qu'elle vit.
 *
 * Elle était écrite dans `KDP_PRICING.marketplaces` (`@bookforge/fabrication`), que ce
 * paquet ne peut pas importer — la dépendance va dans l'autre sens. Résultat : le schéma
 * acceptait `currency: z.string().min(1)`, c'est-à-dire n'importe quoi, y compris
 * « bitcoin » ; et le kit KDP recopiait la devise STOCKÉE à côté d'une redevance
 * RECALCULÉE sur la devise du marché. Un `{ marketplace: "fr", currency: "USD" }` faisait
 * imprimer dans le document prêt à coller : « 9,99 USD sur amazon.fr, vous toucherez 6,83
 * USD » — un prix à saisir dans un champ en euros, et une marge annoncée dans une devise
 * qui n'est pas celle du versement.
 *
 * La table est donc REMONTÉE ici, et `KDP_PRICING` la lit. Deux définitions d'une même
 * vérité finissent toujours par diverger ; celle-ci portait de l'argent.
 */
export const KDP_MARKETPLACE_CURRENCY = {
  fr: "EUR",
  com: "USD",
  "co.uk": "GBP",
  de: "EUR",
} as const satisfies Record<(typeof KDP_MARKETPLACES)[number], string>;

/**
 * Prix plancher d'Amazon, tous marchés : au-dessous, KDP refuse la publication. La table
 * n'en portait aucun, et `ebookRoyalty(0.01)` rendait sereinement une redevance de 0,00 —
 * constatée au lot 6, « documentée », et livrée telle quelle jusqu'au lot 10.
 */
export const KDP_MIN_LIST_PRICE = 0.99;

/**
 * Prix d'un marché avec sa redevance nette. La règle des 70 % n'est valable QUE dans la
 * fourchette d'Amazon (2,99–12,99 $), et le coût de livraison de 0,15 $/Mo s'en déduit (K.3) : un
 * ebook illustré de 20 Mo perd 3 $ par vente. Ces trois nombres doivent rester visibles.
 *
 * `.finite()` est OBLIGATOIRE ici, et c'est une zone argent (docs/17 §2). `z.number()`,
 * `.positive()` et `.min(0)` acceptent tous `Infinity` — seuls `.int()`, `.max()` ou
 * `.finite()` le refusent. Or `JSON.stringify(Infinity)` vaut `null` : un prix infini
 * franchissait la frontière puis devenait `null` dans la colonne `Json`, dans le rapport et
 * dans le kit KDP. Le prix disparaissait sans une seule erreur. C'est exactement la leçon
 * déjà écrite pour `scoreSchema` (common.ts), qui n'avait pas été appliquée au seul schéma
 * touchant à l'argent.
 */
export const kdpPriceSchema = z
  .object({
    marketplace: kdpMarketplaceSchema,
    /**
     * Un prix est une somme d'argent : il a deux décimales, et il vaut au moins le plancher
     * d'Amazon. `positive()` seul laissait passer `9.999` (arrondi à l'affichage, faux au
     * calcul), `2.98765`, et `0.01` — qui rendait une redevance de 0,00 sans un mot.
     */
    listPrice: z.number().finite().multipleOf(0.01).min(KDP_MIN_LIST_PRICE),
    currency: z.string().min(1),
    royaltyRate: z.union([z.literal(0.35), z.literal(0.7)]),
    deliveryCost: z.number().finite().min(0),
    netRoyalty: z.number().finite(),
  })
  .strict()
  .superRefine((prix, ctx) => {
    /**
     * LA DEVISE DOIT ÊTRE CELLE DU MARCHÉ. Sans cette règle, le kit imprimait un prix en
     * dollars à saisir dans le champ euros d'amazon.fr, et une marge libellée dans une
     * devise que l'utilisateur ne touchera jamais.
     */
    const attendue = KDP_MARKETPLACE_CURRENCY[prix.marketplace];
    if (prix.currency !== attendue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message:
          `Le marché « ${prix.marketplace} » est libellé en ${attendue}, pas en ` +
          `« ${prix.currency} » : un prix affiché dans la mauvaise devise se saisit tel ` +
          `quel chez Amazon, et la marge annoncée n'est pas celle qui sera versée.`,
      });
    }

    /**
     * LES 70 % N'EXISTENT QUE DANS LA FOURCHETTE. Hors bande, Amazon applique 35 % : un kit
     * qui annonçait 70 % sur un livre à 49,99 € promettait 34,99 € et en versait 17,50.
     * La borne haute est commune à tous les marchés (12,99) ; la borne basse varie, et on
     * retient la plus PERMISSIVE (1,77 £) pour que ce schéma refuse ce qui est faux partout
     * sans usurper le rôle de `ebookRoyalty`, qui connaît la fourchette exacte du marché.
     */
    if (prix.royaltyRate === 0.7 && (prix.listPrice < 1.77 || prix.listPrice > 12.99)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["royaltyRate"],
        message:
          `Le plan 70 % n'existe pas à ${prix.listPrice} ${prix.currency} : hors fourchette, ` +
          `Amazon verse 35 %. Annoncer 70 % ferait promettre le double de la somme réelle.`,
      });
    }

    /**
     * LA REDEVANCE NE PEUT PAS DÉPASSER LE PRIX. Le schéma acceptait `netRoyalty: 1000` sur
     * un livre à 9,99 € — un chiffre qui, imprimé dans le kit, ne se discute même pas.
     */
    if (prix.netRoyalty > prix.listPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["netRoyalty"],
        message:
          `Une redevance de ${prix.netRoyalty} sur un prix de ${prix.listPrice} est ` +
          `impossible : Amazon ne verse jamais plus que le prix de vente.`,
      });
    }
  });

/**
 * Déclaration de contenu IA — « le point le plus critique du projet » (annexe 99 K.1).
 * Trois cases distinctes à la soumission : texte, images, traduction. Un livre ne peut
 * pas être marqué « prêt à publier » sans cette fiche.
 */
export const aiDisclosureSchema = z
  .object({
    text: z.enum(["ai-generated", "ai-assisted", "human"]),
    images: z.enum(["ai-generated", "ai-assisted", "human", "none"]),
    translation: z.enum(["ai-generated", "ai-assisted", "human", "none"]),
    /** Formulation exacte proposée à la soumission. */
    statement: z.string().min(1),
  })
  .strict();

/**
 * L'état d'un contrôle de publication. QUATRE valeurs, et c'est la doctrine du projet
 * inscrite dans le type : « un contrôle absent n'est pas un contrôle vert ».
 *
 * Un booléen `checked` ne distinguait pas « le contrôle a échoué » de « le contrôle n'a
 * jamais été lancé » — les deux rendaient `false`, et il fallait lire le détail en prose
 * pour savoir lequel des deux. Or ce sont deux situations opposées : la première demande
 * une correction, la seconde demande une VÉRIFICATION, et confondre les deux fait publier
 * un livre dont personne n'a regardé la moitié des contrôles.
 */
export const CHECKLIST_STATUSES = ["passed", "failed", "not-executed", "manual"] as const;
export const checklistStatusSchema = z.enum(CHECKLIST_STATUSES);
export type ChecklistStatus = z.output<typeof checklistStatusSchema>;

/** Une ligne de la checklist de publication (annexe 99 K.6). */
export const checklistItemSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    /** Coché automatiquement par une validation de l'outil, ou à cocher à la main. */
    automatic: z.boolean(),
    /**
     * L'état réel du contrôle. `checked` en dérive et reste rendu pour l'affichage : seul
     * `passed` coche. Le défaut `not-executed` est volontaire — une ligne de checklist
     * écrite sans état n'a rien prouvé, et c'est ce qu'elle doit dire.
     */
    status: checklistStatusSchema.optional(),
    /**
     * Forme HISTORIQUE, acceptée en ENTRÉE seulement : les kits écrits avant le lot 9 ne
     * portent qu'un booléen. `true` devient `passed` ; `false` devient `not-executed` et
     * non `failed`, parce que c'est la lecture honnête d'un booléen qui ne distinguait
     * rien — rien ne prouve que le contrôle ait échoué, seulement qu'il n'a pas coché.
     */
    checked: z.boolean().optional(),
    detail: z.string().optional(),
  })
  .strict()
  .transform((item) => {
    const status = item.status ?? (item.checked === true ? "passed" : "not-executed");
    return {
      key: item.key,
      label: item.label,
      automatic: item.automatic,
      status,
      checked: status === "passed",
      ...(item.detail === undefined ? {} : { detail: item.detail }),
    };
  });

/**
 * `Edition.kdpKit` — « description, mots-clés, catégories, prix, déclaration IA »
 * (docs/04). Les cardinalités sont celles d'Amazon : 7 mots-clés, 3 catégories
 * (docs/13 §3, annexe 99 K.6).
 */
export const kdpKitSchema = z
  .object({
    /**
     * Titre et sous-titre DE VENTE de cette édition, dans SA langue (T5, D-106).
     * Optionnels : le français les tient de `Book.title` — seule une édition traduite a
     * besoin d'un nom à elle en base, et c'est ici que la bibliothèque le lit.
     */
    title: z.string().min(1).optional(),
    subtitle: z.string().min(1).optional(),
    /** Description Amazon en HTML autorisé, écrite en copywriting AIDA (Z3 ou T5). */
    descriptionHtml: z.string().min(1),
    keywords: z.array(z.string().min(1)).max(7),
    categories: z.array(z.string().min(1)).max(3),
    /**
     * UN PRIX PAR MARCHÉ, et un seul. Le tableau imprimé dans `metadonnees.md` est
     * « prêt à coller » : deux lignes pour amazon.fr y affichaient deux prix contradictoires
     * sans dire lequel vaut, et le document qui sert justement à ne pas réfléchir devenait
     * celui où il faut deviner.
     */
    prices: z
      .array(kdpPriceSchema)
      .default([])
      .superRefine((prices, ctx) => {
        const vus = new Set<string>();
        for (const prix of prices) {
          if (vus.has(prix.marketplace)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message:
                `Deux prix pour le marché « ${prix.marketplace} » : le kit ne peut pas dire ` +
                `lequel coller dans KDP.`,
            });
          }
          vus.add(prix.marketplace);
        }
      }),
    aiDisclosure: aiDisclosureSchema,
    checklist: z.array(checklistItemSchema).default([]),
    /** Série Amazon : les collections sont déclarées en série (K.4). */
    seriesName: z.string().optional(),
    isbn: z.string().optional(),
    /** Exclusivité KDP Select : décision stratégique par livre (K.3). */
    kdpSelect: z.boolean().default(false),
    /** Personne responsable UE, obligatoire pour l'imprimé vendu en UE (K.5, GPSR). */
    gpsrResponsible: z.string().optional(),
  })
  .strict();
export type KdpKit = z.output<typeof kdpKitSchema>;

/* --------------------------------------------------------- validations d'export */

/** Résultat d'une validation de fabrication (docs/13 §1.4 et §2). */
export const validationResultSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    /** Une validation bloquante en échec interdit la publication (docs/13 §1.4). */
    blocking: z.boolean(),
    passed: z.boolean(),
    detail: z.string().optional(),
    /** Détail brut de l'outil (sortie epubcheck, pdffonts…). */
    output: z.string().optional(),
  })
  .strict();

/** `Export.checksLog` — « détail des validations » (docs/04, docs/13). */
export const checksLogSchema = z
  .object({
    checks: z.array(validationResultSchema).default([]),
    /** epubcheck : ZÉRO erreur exigé, les avertissements sont listés (docs/13 §1.4). */
    epubcheck: z
      .object({
        errors: z.number().int().min(0),
        warnings: z.number().int().min(0),
        fatal: z.number().int().min(0).default(0),
        messages: z.array(z.string()).default([]),
      })
      .strict()
      .optional(),
    /** Budget de poids : < 5 Mo par livre (annexe 99 K.3). */
    sizeBudget: z
      .object({
        bytes: z.number().int().min(0),
        limitBytes: z.number().int().min(0),
        withinBudget: z.boolean(),
        recompressed: z.boolean().default(false),
      })
      .strict()
      .optional(),
    /** PDF print : ≥ 24 pages (minimum KDP), fontes toutes embarquées (docs/13 §2). */
    printChecks: z
      .object({
        pageCount: z.number().int().min(0),
        fontsEmbedded: z.boolean(),
        grayscale: z.boolean(),
      })
      .strict()
      .optional(),
    checksum: z.string().optional(),
  })
  .strict();
export type ChecksLog = z.output<typeof checksLogSchema>;

/* ------------------------------------------------------------------ couverture */

/** Une couche du studio couverture (docs/11, docs/04 `CoverDesign.layers`). */
export const coverLayerSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("background"),
      /** Fond : image importée, générée, ou aplat/dégradé purement local (ADR-3). */
      source: z.enum(["asset", "solid", "gradient", "pattern"]),
      assetId: z.string().optional(),
      colors: z.array(z.string()).default([]),
    })
    .strict(),
  z
    .object({
      type: z.literal("text"),
      role: z.enum(["title", "subtitle", "author", "series", "banner"]),
      content: z.string(),
      fontFamily: z.string().min(1),
      fontSizePt: z.number().finite().positive(),
      color: z.string().min(1),
      x: z.number().finite(),
      y: z.number().finite(),
      maxWidth: z.number().finite().positive().optional(),
      align: z.enum(["left", "center", "right"]).default("center"),
      uppercase: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      type: z.literal("shape"),
      shape: z.enum(["rect", "line", "circle"]),
      color: z.string().min(1),
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite(),
      height: z.number().finite(),
      opacity: z.number().min(0).max(1).default(1),
    })
    .strict(),
]);

/**
 * `CoverDesign.layers`. Les dimensions par défaut sont celles exigées par KDP pour la
 * couverture ebook : 2560 × 1600 (annexe 99 K.6).
 *
 * ⚠ ÉCART CONNU, daté en D-032. Ce schéma décrit le modèle de l'ÉDITEUR de couverture
 * (docs/11 §3, D-012, D-015 §7) — celui que le studio couverture manipulera. La
 * fabrication, elle, écrit depuis le lot 5 une composition figée
 * (`{svg, geometry, blocks, direction, pageCountReference, exports}`) qu'elle range dans la
 * même colonne en contournant ce schéma. Les deux formes sont légitimes et n'ont pas la
 * même vocation ; ce qui ne l'est pas, c'est qu'une seule colonne les porte toutes deux
 * sans discriminant. Le Studio lit donc la forme RÉELLE par son propre lecteur testé
 * (`apps/studio/src/lib/couverture.ts`), et l'unification est du lot 9 — avec l'éditeur qui
 * en a besoin.
 */
export const coverLayersSchema = z
  .object({
    canvas: z
      .object({
        width: z.number().int().positive().default(1600),
        height: z.number().int().positive().default(2560),
        /** Dos calculé depuis le nombre de pages, pour le full-wrap print (docs/11). */
        spineMm: z.number().finite().min(0).optional(),
        bleedMm: z.number().finite().min(0).default(3),
      })
      .strict()
      .default({}),
    layers: z.array(coverLayerSchema).default([]),
    palette: z.array(z.string()).default([]),
  })
  .strict();
export type CoverLayers = z.output<typeof coverLayersSchema>;

/* ------------------------------------------------------------- banc d'essai */

/**
 * `BookArtifact.testedModels` — « versions/dates de modèles testés (affichés dans le
 * livre) » (docs/04). docs/10 §5 : sans clés tierces, le livre affiche honnêtement
 * « testés sur Claude <version>, <date> » et J16 adapte son verdict au périmètre
 * réellement testé.
 */
export const testedModelsSchema = z
  .object({
    models: z
      .array(
        z
          .object({
            runner: z.enum(["claude", "chatgpt", "gemini"]),
            model: z.string().min(1),
            testedAt: z.string().min(1),
            casesRun: z.number().int().min(1),
            passed: z.boolean(),
          })
          .strict(),
      )
      .default([]),
    /** Phrase exacte imprimée dans le livre. */
    disclosure: z.string().min(1),
    locale: localeSchema.default("fr"),
  })
  .strict();
export type TestedModels = z.output<typeof testedModelsSchema>;
