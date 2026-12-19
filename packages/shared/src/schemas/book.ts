/**
 * Miroirs zod des champs `Json` du livre et du manuscrit (docs/04) :
 * `Book.sliders`, `Book.identityCard`, `Book.bible`, `Series.sharedBible`,
 * `Chapter.brief`, `Fact.usedIn`.
 */

import { z } from "zod";
import { audienceSchema, localeSchema, sliderSchema, sourceRefSchema } from "./common";

/** `Book.sliders` — technicité, ton, densité, humour (0-100) — docs/04, docs/10 §1. */
export const slidersSchema = z
  .object({
    technicite: sliderSchema,
    ton: sliderSchema,
    densite: sliderSchema,
    humour: sliderSchema,
  })
  .strict();
export type Sliders = z.output<typeof slidersSchema>;

/**
 * `Book.identityCard` — la Carte d'Identité du Livre, produite par S1.
 * Contenu imposé par l'annexe 99 B.1 : « sujet exact, sous-genre, lecteur cible et son
 * niveau, promesse implicite du titre, ton attendu, angle qui fera la différence,
 * dangers spécifiques à ce sujet ».
 */
export const identityCardSchema = z
  .object({
    subject: z.string().min(1),
    subGenre: z.string().min(1),
    reader: z
      .object({
        audience: audienceSchema,
        level: z.string().min(1),
        description: z.string().min(1),
      })
      .strict(),
    implicitPromise: z.string().min(1),
    expectedTone: z.string().min(1),
    differentiatingAngle: z.string().min(1),
    /** Dangers du sujet : clichés, erreurs factuelles fréquentes, sujets sensibles. */
    dangers: z
      .object({
        cliches: z.array(z.string()).default([]),
        frequentFactualErrors: z.array(z.string()).default([]),
        sensitiveTopics: z.array(z.string()).default([]),
      })
      .strict()
      .default({}),
  })
  .strict();
export type IdentityCard = z.output<typeof identityCardSchema>;

/** Une entrée du glossaire imposé de la bible (A3) : un concept = UN seul mot. */
export const bibleTermSchema = z
  .object({
    term: z.string().min(1),
    definition: z.string().min(1),
    /** Synonymes explicitement INTERDITS : la terminologie ne doit pas dériver (J4). */
    forbiddenSynonyms: z.array(z.string()).default([]),
  })
  .strict();

/** Personnage ou exemple fil rouge réutilisé dans tout le livre (A3). */
export const recurringExampleSchema = z
  .object({
    name: z.string().min(1),
    role: z.string().min(1),
    description: z.string().min(1),
  })
  .strict();

/**
 * `Book.bible` — bible du livre (A3) : « Glossaire imposé, personnages/exemples fil
 * rouge, arcs, règles de style » (annexe 99 C.3). Pour le moule fiction, c'est la bible
 * narrative (annexe 99 M.1), d'où les champs optionnels `characters`/`world`.
 */
export const bookBibleSchema = z
  .object({
    glossary: z.array(bibleTermSchema).default([]),
    recurringExamples: z.array(recurringExampleSchema).default([]),
    arcs: z.array(z.string()).default([]),
    styleRules: z.array(z.string()).default([]),
    /** Le mantra central DOIT revenir ; ses formulations jamais (annexe 99 E.0, J5). */
    mantra: z.string().optional(),
    /** Concept-signature nommé (S6, annexe 99 E.0). */
    signatureConcept: z.string().optional(),
    /** Bible narrative — moule fiction uniquement (annexe 99 M.1). */
    characters: z
      .array(
        z
          .object({
            name: z.string().min(1),
            want: z.string().min(1),
            need: z.string().min(1),
            arc: z.string().min(1),
          })
          .strict(),
      )
      .optional(),
    world: z.string().optional(),
  })
  .strict();
export type BookBible = z.output<typeof bookBibleSchema>;

/** `Series.sharedBible` — bible partagée d'une collection (docs/04). */
export const sharedBibleSchema = z
  .object({
    glossary: z.array(bibleTermSchema).default([]),
    styleRules: z.array(z.string()).default([]),
    /** Ce qui NE doit pas être répété d'un tome à l'autre (J5 inter-livres). */
    coveredTopics: z.array(z.string()).default([]),
    positioning: z.string().optional(),
  })
  .strict();
export type SharedBible = z.output<typeof sharedBibleSchema>;

/**
 * Fiche de chapitre de la chaîne « clarte-1 » (4a.4-A) : tout ce que le rédacteur doit
 * savoir pour répondre à UNE question du lecteur. `exempleLocal` marque les exemples à
 * adapter lors d'une traduction (LANGUES.md).
 */
export const ficheClarteSchema = z
  .object({
    /** Une phrase chacun : principe, question du lecteur, réponse, reprise, préparation. */
    principe: z.string().min(1),
    questionLecteur: z.string().min(1),
    reponse: z.string().min(1),
    reprend: z.string().min(1),
    prepare: z.string().min(1),
    /** Identifiants des histoires réservées à CE chapitre (jamais partagées). */
    histoiresReservees: z.array(z.string().min(1)),
    motsExpliques: z.array(
      z
        .object({
          mot: z.string().min(1),
          explication: z.string().min(1),
          exempleLocal: z.boolean(),
        })
        .strict(),
    ),
    personnagesDebut: z.array(z.string().min(1)).optional(),
    personnagesFin: z.array(z.string().min(1)).optional(),
    ideeRecue: z.string().min(1).optional(),
    limite: z.string().min(1).optional(),
    geste: z.string().min(1).optional(),
  })
  .strict();
export type FicheClarte = z.output<typeof ficheClarteSchema>;

/**
 * `Chapter.brief` — brief A4 : « objectif, promesse, faits mobilisés, histoire
 * d'ouverture, visuels prévus, transition, mots cibles » (annexe 99 C.3).
 */
export const chapterBriefSchema = z
  .object({
    objective: z.string().min(1),
    promise: z.string().min(1),
    /** Identifiants des `Fact` mobilisés par ce chapitre. */
    factIds: z.array(z.string()).default([]),
    openingStory: z.string().optional(),
    /** Clés `{{fig:...}}` prévues par A5 (docs/09 §2). */
    plannedVisuals: z
      .array(
        z
          .object({
            figKey: z.string().min(1),
            type: z.enum(["schema", "chart", "illustration"]),
            message: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    transition: z.string().optional(),
    targetWords: z.number().int().positive(),
    /** Ce que le lecteur SAIT FAIRE à la fin du chapitre (J14 Transformation). */
    transformation: z.string().optional(),
    /** Fiche de la chaîne « clarte-1 » ; absente = ancienne chaîne, brief inchangé. */
    clarte: ficheClarteSchema.optional(),
  })
  .strict();
export type ChapterBrief = z.output<typeof chapterBriefSchema>;

// ===================== ÉDITION : CODE DE CAMPAGNE ET RETOUR DE PUBLICATION =====================

/**
 * Format du `campaignCode` d'une `Edition` (docs/09 §6, D-014, D-015 §2).
 *
 * Dix caractères en base 32 « sans ambiguïté » : ni `i`, ni `l`, ni `o`, ni `u` — un code
 * est recopié à la main par un lecteur qui n'arrive pas à scanner, et `1`/`l` ou `0`/`o`
 * s'y confondent. Minuscules seulement : les QR d'URL sont plus compacts en un seul casse,
 * et une URL recopiée en majuscules doit rester valide côté serveur.
 *
 * Le code ne porte NI le format NI la destination : ce sont des paramètres d'URL
 * (`?f=`, `?d=`), sans quoi l'`@unique` de `Edition` prétendrait exprimer un axe format
 * qu'il ne peut pas porter — c'est précisément le défaut corrigé par D-015 §2.
 */
export const CAMPAIGN_CODE_ALPHABET = "abcdefghjkmnpqrstvwxyz23456789";
export const CAMPAIGN_CODE_LENGTH = 10;
export const campaignCodeSchema = z
  .string()
  .regex(
    new RegExp(`^[${CAMPAIGN_CODE_ALPHABET}]{${CAMPAIGN_CODE_LENGTH}}$`),
    "Code de campagne invalide : 10 caractères parmi " + CAMPAIGN_CODE_ALPHABET,
  );

/** Format du support qui porte le QR — suffixe d'URL, jamais partie du code (docs/09 §6). */
export const CAMPAIGN_FORMATS = ["p", "e"] as const;
export const campaignFormatSchema = z.enum(CAMPAIGN_FORMATS);

/**
 * Destination visée par un QR — résolue CÔTÉ SERVEUR (docs/09 §6 et §6 bis, D-017).
 * `news` = lettre d'information (page 5), `appel` = réservation d'appel (page Axion-IA
 * n+6, le funnel), `contact` = écrire. Aucune URL finale n'est jamais imprimée : une page
 * du site peut déménager, un QR imprimé ne se corrige jamais.
 */
export const CAMPAIGN_DESTINATIONS = ["news", "appel", "contact"] as const;
export const campaignDestinationSchema = z.enum(CAMPAIGN_DESTINATIONS);

/**
 * L'URL courte imprimée : `<base>/r/<code>?f=…&d=…`. Seule cette indirection est imprimée.
 * L'ordre des paramètres est fixe — le QR est relu par un décodeur à la fabrication
 * (docs/13 §2 bis) et la comparaison se fait sur la chaîne exacte.
 */
export function campaignUrl(options: {
  baseUrl: string;
  code: string;
  format: (typeof CAMPAIGN_FORMATS)[number];
  destination: (typeof CAMPAIGN_DESTINATIONS)[number];
}): string {
  const code = campaignCodeSchema.parse(options.code);
  const format = campaignFormatSchema.parse(options.format);
  const destination = campaignDestinationSchema.parse(options.destination);
  const base = options.baseUrl.replace(/\/+$/, "");
  return `${base}/r/${code}?f=${format}&d=${destination}`;
}

/**
 * ASIN Amazon : dix caractères alphanumériques majuscules. Attribué à la PUBLICATION,
 * donc inconnu à la fabrication (D-014) — d'où l'optionalité dans le retour ci-dessous.
 */
export const asinSchema = z.string().regex(/^[A-Z0-9]{10}$/, "ASIN invalide (10 caractères).");

/** Clé de contrôle ISBN-13 (norme ISO 2108) : poids 1/3 alternés, somme multiple de 10. */
export function isValidIsbn13(raw: string): boolean {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

/**
 * ISBN broché. La clé de contrôle est VÉRIFIÉE : un ISBN mal recopié part à l'impression
 * et sur la fiche produit, où il désigne un autre livre ou aucun. Les tirets sont tolérés
 * à la saisie et retirés au stockage — une seule forme en base.
 */
export const printIsbnSchema = z
  .string()
  .transform((value) => value.replace(/[\s-]/g, ""))
  .refine(isValidIsbn13, "ISBN-13 invalide (clé de contrôle fausse).");

/**
 * Domaines Amazon acceptés. Liste CLOSE, et c'est le fond du sujet : le contrôle d'origine
 * était `/(^|\.)amazon\.[a-z.]{2,}$/`, dont la classe `[a-z.]` avale les points — si bien que
 * `amazon.evil.com` et `www.amazon.fr.attaquant.tk` passaient pour des domaines Amazon.
 * Cette URL devient le BOUTON D'ACHAT de la page produit (docs/15 §2 bis) : une adresse
 * contrefaite y enverrait les lecteurs du livre.
 */
export const AMAZON_HOSTS = [
  "amazon.fr",
  "amazon.com",
  "amazon.co.uk",
  "amazon.de",
  "amazon.es",
  "amazon.it",
  "amazon.ca",
  "amazon.com.au",
  "amazon.co.jp",
  "amazon.nl",
  "amazon.pl",
  "amazon.se",
  "amazon.com.br",
  "amazon.com.mx",
  "amazon.in",
] as const;

/** URL de fiche produit Amazon : HTTPS et domaine Amazon — pas n'importe quel lien. */
export const amazonUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    return (AMAZON_HOSTS as readonly string[]).includes(host);
  }, "L'URL de fiche doit être une URL HTTPS d'un domaine Amazon officiel.");

/**
 * Date de mise en ligne. `z.coerce.date()` était un piège double sur une frontière :
 *
 * 1. il LÈVE au lieu de refuser — `safeParse` recevant un `BigInt`, un `Symbol`, un objet
 *    sans prototype ou un tableau très imbriqué remontait une `TypeError`/`RangeError` non
 *    capturée à l'appelant, exactement comme l'ancien `isHttpUrl` ;
 * 2. il COERCE l'absurde — `null`, `false` et `0` devenaient « 1970-01-01 », `true`
 *    « 1970-01-01T00:00:00.001Z », `[2020]` le 1er janvier 2020. Un formulaire qui envoie
 *    `{"webPublishedAt": null}` pour dire « pas encore publié » enregistrait donc une
 *    publication en 1970, et c'est ce champ qui conditionne l'affichage du paquet web
 *    (docs/15 §2 bis).
 *
 * On n'accepte donc qu'une vraie `Date` ou une chaîne ISO 8601 explicite.
 */
export const publishedAtSchema = z.union([
  z.date(),
  // Horodatage complet (`2026-08-03T10:00:00Z`, décalage accepté) …
  z
    .string()
    .datetime({ offset: true })
    .transform((value) => new Date(value)),
  // … ou date seule (`2026-08-03`) : l'écran « Publication » ne demande qu'un jour, et
  // `Date` la lit en UTC. Les deux formes sont EXPLICITES ; c'est la coercition ouverte
  // sur `unknown` qui était le défaut, pas la souplesse de format.
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => !Number.isNaN(new Date(value).getTime()), "Date impossible.")
    .transform((value) => new Date(value)),
]);

/**
 * Retour de publication (docs/15 §2 bis) — la saisie MANUELLE de l'écran « Publication ».
 * Aucun accès automatisé à KDP : c'est interdit par les CGU et exclu du périmètre
 * (docs/01 §2). Tous les champs sont optionnels : ils arrivent à des moments différents
 * (l'ASIN à la mise en ligne ebook, l'ISBN broché seulement si le papier est publié).
 *
 * Le `campaignCode` ne figure PAS ici : il naît avec l'édition et n'est jamais ressaisi
 * ni régénéré — des exemplaires papier circulent avec lui (docs/15 §2 bis).
 */
export const publicationFeedbackSchema = z
  .object({
    asin: asinSchema.optional(),
    amazonUrl: amazonUrlSchema.optional(),
    printIsbn: printIsbnSchema.optional(),
    webPublishedAt: publishedAtSchema.optional(),
  })
  .strict();
export type PublicationFeedback = z.output<typeof publicationFeedbackSchema>;

/**
 * Le paquet web est INCOMPLET tant que l'ASIN manque : le bouton d'achat de la page
 * produit n'a alors aucune destination (docs/15 §2 bis). L'UI doit le signaler — aucun
 * test automatique ne peut attraper une vente perdue, seule une alerte visible le peut.
 */
export function isWebPackageComplete(feedback: Pick<PublicationFeedback, "asin">): boolean {
  return typeof feedback.asin === "string" && feedback.asin.length > 0;
}

/** `Fact.usedIn` — « positions de chapitres qui l'utilisent » (docs/04). */
export const factUsedInSchema = z
  .object({
    chapterPositions: z.array(z.number().int().min(0)).default([]),
    locale: localeSchema.optional(),
  })
  .strict();
export type FactUsedIn = z.output<typeof factUsedInSchema>;

/** Réexport pratique : une source telle que la FactBase la stocke. */
export const factSourceSchema = sourceRefSchema;
