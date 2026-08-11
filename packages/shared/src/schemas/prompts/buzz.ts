/**
 * Schémas de sortie des prompts de la phase BUZZ (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Ce fichier porte l'exigence la plus délicate du catalogue, docs/07 §4 bis : **séparer ce
 * qui est mesuré de ce qui est jugé**. Amazon n'expose AUCUN volume de recherche ; aucun
 * prompt ne peut donc « trouver les mots-clés les plus recherchés », il peut seulement le
 * prétendre. La seule protection efficace contre cette prétention n'est pas une consigne de
 * prompt — un modèle peut toujours affirmer — mais la STRUCTURE de sa sortie : ici, un
 * mot-clé attesté et un mot-clé proposé n'ont pas la même forme, et il est donc impossible
 * de produire l'un en croyant produire l'autre. Un commentaire n'aurait rien empêché.
 *
 * Les deux règles transversales de `ecriture.ts` s'appliquent : `.strict()` partout, et
 * `.finite()` sur tout nombre non borné (`JSON.stringify(Infinity)` vaut `null` — une valeur
 * infinie disparaîtrait au lieu d'échouer).
 */

import { z } from "zod";
import { scoreSchema } from "../common";

/* ------------------------------------------------------------------ pièces communes */

/**
 * Les places de marché dont l'autocomplétion est moissonnée (docs/07 §4 bis).
 * Énumérées : une chaîne libre laisserait écrire « Amazon » sans dire laquelle, et une
 * suggestion n'a de sens que rattachée à SA place de marché.
 */
export const AMAZON_MARKETPLACES = [
  "amazon.fr",
  "amazon.com",
  "amazon.co.uk",
  "amazon.de",
] as const;
export const amazonMarketplaceSchema = z.enum(AMAZON_MARKETPLACES);
export type AmazonMarketplace = (typeof AMAZON_MARKETPLACES)[number];

/**
 * Une expression ATTESTÉE : observée dans l'autocomplétion, donc une donnée.
 *
 * `prefix` et `marketplace` sont OBLIGATOIRES, et c'est le cœur du dispositif : sans le
 * préfixe saisi et la place de marché, l'observation n'est pas rejouable — personne ne peut
 * la revérifier six mois plus tard, et « attesté » redevient une affirmation. `rank` est le
 * rang dans la liste de suggestions : un CLASSEMENT réel, jamais un volume (Amazon n'en
 * publie pas) ; il reste facultatif car certains points d'entrée ne le rendent pas.
 */
export const attestedPhraseSchema = z
  .object({
    phrase: z.string().min(1),
    prefix: z.string().min(1),
    marketplace: amazonMarketplaceSchema,
    rank: z.number().int().finite().positive().optional(),
    /** Date d'observation (ISO) : la moisson vieillit, et une donnée datée le dit. */
    observedAt: z.string().min(1).optional(),
  })
  .strict();
export type AttestedPhrase = z.output<typeof attestedPhraseSchema>;

/**
 * Une expression PROPOSÉE : le jugement du modèle. Elle porte une `rationale` et JAMAIS de
 * préfixe, de place de marché ni de rang — lui donner ces champs suffirait à la faire passer
 * pour une observation. La forme dit ce que la valeur vaut.
 */
export const proposedPhraseSchema = z
  .object({
    phrase: z.string().min(1),
    rationale: z.string().min(1),
  })
  .strict();
export type ProposedPhrase = z.output<typeof proposedPhraseSchema>;

/* ----------------------------------------------------------------------------- Z1 */

/**
 * Le critère « recherchabilité » d'une variante de titre (docs/07 §4 bis) :
 * « il s'appuie sur des expressions attestées, sinon il est déclaré NON ÉVALUÉ plutôt que
 * noté au jugé ».
 *
 * Union discriminée, et non un `score` optionnel : avec un score optionnel, un `undefined`
 * se serait lu comme « pas encore rempli » et se serait tôt ou tard affiché comme un zéro
 * ou une moyenne. Ici l'état « non évalué » est une valeur à part entière, qui porte sa
 * raison, et la branche notée ne peut pas exister sans au moins une preuve.
 */
export const searchabilitySchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("attested"),
      score: scoreSchema,
      /** Les expressions observées qui JUSTIFIENT la note. `.min(1)` : pas de note sans preuve. */
      evidence: z.array(attestedPhraseSchema).min(1),
    })
    .strict(),
  z
    .object({
      status: z.literal("not_evaluated"),
      /** Pourquoi : moisson indisponible, aucun préfixe pertinent, aucune reprise d'expression. */
      reason: z.string().min(1),
    })
    .strict(),
]);
export type Searchability = z.output<typeof searchabilitySchema>;

/** Une variante de titre notée sur les six critères de l'annexe 99 E.1. */
export const titleVariantSchema = z
  .object({
    title: z.string().min(1),
    subtitle: z.string().min(1),
    promiseClarity: scoreSchema,
    curiosity: scoreSchema,
    /** Le seul critère adossé à une donnée — les cinq autres sont des jugements assumés. */
    searchability: searchabilitySchema,
    memorability: scoreSchema,
    /** Lisibilité en vignette de 80 px de large (annexe 99 E.1) : le format réel d'achat. */
    thumbnailLegibility: scoreSchema,
    wordOfMouth: scoreSchema,
    /**
     * Moyenne des critères RÉELLEMENT notés. Une recherchabilité non évaluée ne compte pas
     * comme un zéro et n'est pas remplacée par une estimation : la moyenne porte alors sur
     * cinq critères, et le dire vaut mieux que fabriquer un sixième chiffre.
     */
    ratedAverage: scoreSchema,
    rationale: z.string().min(1),
  })
  .strict();
export type TitleVariant = z.output<typeof titleVariantSchema>;

/** `Z1-optimiseur-titre` — les 10 variantes notées (annexe 99 E.1, docs/07 §4 bis). */
export const titleOptimizationSchema = z
  .object({
    /** Exactement 10 : le contrat de l'annexe 99 E.1, pas une fourchette. */
    variants: z.array(titleVariantSchema).length(10),
    recommendedIndex: z.number().int().min(0).max(9),
    recommendationRationale: z.string().min(1),
    /**
     * Faux quand la moisson d'autocomplétion est indisponible. docs/07 §4 bis : le
     * comportement en cas d'indisponibilité est « explicite et non silencieux » — l'UI et
     * le kit KDP lisent ce booléen pour l'afficher.
     */
    attestationAvailable: z.boolean(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Moisson indisponible ET recherchabilité notée : c'est exactement le mensonge que
    // §4 bis interdit — une note de marché sans marché observé. On refuse plutôt que de
    // corriger en silence, sinon personne n'apprend que la moisson est tombée.
    if (!value.attestationAvailable) {
      value.variants.forEach((variant, index) => {
        if (variant.searchability.status === "attested") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["variants", index, "searchability"],
            message:
              "Moisson d'autocomplétion indisponible : la recherchabilité doit être `not_evaluated`.",
          });
        }
      });
    }
  });
export type TitleOptimization = z.output<typeof titleOptimizationSchema>;

/* ----------------------------------------------------------------------------- Z2 */

/** Une objection d'acheteur, issue des critiques négatives des comparables (annexe 99 E.1). */
export const buyerObjectionSchema = z
  .object({
    objection: z.string().min(1),
    /** Une objection non traitée reste dans la liste : la masquer la rendrait invisible au
     *  juge buzz, qui la retrouverait sous forme d'avis 1★ prévisible (annexe 99 E.3). */
    answered: z.boolean(),
    /** Où, dans la page, elle est traitée. Vide de sens si `answered` est faux. */
    where: z.string().min(1).optional(),
  })
  .strict();

/** `Z2-hook-premiere-page` — la première page, écrite ET testée comme une capture d'écran. */
export const firstPageHookSchema = z
  .object({
    /** La page elle-même, en pivot : c'est du contenu du livre (docs/06 §2). */
    content: z.string().min(1),
    wordCount: z.number().int().finite().nonnegative(),
    /** Mots tenant dans le premier écran d'une liseuse — ce qu'un acheteur lit vraiment
     *  avant de faire défiler. Séparé de `wordCount` parce que c'est LUI qui décide. */
    firstScreenWords: z.number().int().finite().nonnegative(),
    /** La phrase qui tient seule sur une capture — sous-chaîne exacte de `content`. */
    shareableLine: z.string().min(1),
    graspedInFiveSeconds: z.string().min(1),
    objections: z.array(buyerObjectionSchema).default([]),
    rationale: z.string().min(1),
  })
  .strict();
export type FirstPageHook = z.output<typeof firstPageHookSchema>;

/* ----------------------------------------------------------------------------- Z3 */

/**
 * Les seules balises HTML acceptées par la fiche produit Amazon. Énumérées ici parce que le
 * texte, lui, entre dans le livre (docs/06 §2) : une balise refusée par Amazon ne casse
 * qu'une fiche, mais une description écrite sans contrainte finit recopiée en page
 * intérieure avec son balisage.
 */
export const KDP_ALLOWED_HTML_TAGS = [
  "br",
  "p",
  "b",
  "em",
  "i",
  "u",
  "h4",
  "h5",
  "h6",
  "ol",
  "ul",
  "li",
] as const;
export const kdpHtmlTagSchema = z.enum(KDP_ALLOWED_HTML_TAGS);

/** `Z3-description-amazon` — les trois textes de présentation, tous jugés comme du contenu. */
export const amazonDescriptionSchema = z
  .object({
    descriptionHtml: z.string().min(1),
    /** La structure de copywriting exigée par l'annexe 99 C.9 (« AIDA, pas un résumé »). */
    aida: z
      .object({
        attention: z.string().min(1),
        interest: z.string().min(1),
        desire: z.string().min(1),
        action: z.string().min(1),
      })
      .strict(),
    /**
     * Pitch de 4e de couverture. docs/11 §4 : 150 mots MAXIMUM, contrainte physique du
     * panneau arrière une fois la zone code-barres retirée — d'où le compte séparé, que la
     * fabrication recoupe avant de composer la couverture.
     */
    backCoverPitch: z.string().min(1),
    backCoverWordCount: z.number().int().finite().nonnegative(),
    /**
     * Résumé intérieur, page du livre (docs/09 §1, élément 8) : 150-250 mots. C'est un
     * texte DIFFÉRENT du pitch de 4e — docs/11 §4 précise qu'il « ne peut pas être recopié
     * tel quel ». Les deux champs coexistent pour rendre la confusion impossible.
     */
    insideSummary: z.string().min(1),
    insideSummaryWordCount: z.number().int().finite().nonnegative(),
    /** Balises réellement employées : la validation est mécanique, pas déclarative. */
    htmlTagsUsed: z.array(kdpHtmlTagSchema).default([]),
  })
  .strict();
export type AmazonDescription = z.output<typeof amazonDescriptionSchema>;

/* ----------------------------------------------------------------------------- Z4 */

/**
 * Un mot-clé RETENU, sous la forme qui rend son statut indissociable de sa valeur.
 *
 * docs/07 §4 bis : « la sortie de Z4 distingue explicitement les mots-clés attestés des
 * mots-clés proposés ». Un champ `status` posé à côté d'un objet uniforme n'aurait pas suffi
 * — rien n'aurait empêché `status: "attested"` sans la moindre observation derrière. Ici la
 * branche `attested` PORTE son observation (préfixe, place de marché) et la branche
 * `proposed` porte son raisonnement ; aucune ne peut emprunter la forme de l'autre.
 */
export const retainedKeywordSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("attested"),
      phrase: z.string().min(1),
      /** L'observation exacte. Une phrase reformulée ou tronquée n'est plus attestée : elle
       *  bascule dans la branche `proposed`. */
      source: attestedPhraseSchema,
    })
    .strict(),
  z
    .object({
      status: z.literal("proposed"),
      phrase: z.string().min(1),
      rationale: z.string().min(1),
    })
    .strict(),
]);
export type RetainedKeyword = z.output<typeof retainedKeywordSchema>;

/**
 * Une catégorie visée, adossée à la SECONDE source observable de docs/07 §4 bis : le
 * classement des comparables relevés par S3, « qui dit quelles catégories sont réellement
 * atteignables, ce qu'aucun jugement de modèle ne sait estimer ».
 */
export const categoryChoiceSchema = z
  .object({
    path: z.string().min(1),
    evidence: z
      .array(
        z
          .object({
            comparableTitle: z.string().min(1),
            /** Classement de vente relevé. Entier positif non borné → `.finite()`. */
            bsr: z.number().int().finite().positive().optional(),
            marketplace: amazonMarketplaceSchema,
          })
          .strict(),
      )
      .default([]),
    /** Une catégorie sans comparable relevé est un pari ; la justification doit le dire. */
    rationale: z.string().min(1),
  })
  .strict();
export type CategoryChoice = z.output<typeof categoryChoiceSchema>;

/** Le minimum d'attestés parmi les 7 retenus (docs/07 §4 bis), quand la moisson a fonctionné. */
export const MIN_ATTESTED_KEYWORDS = 4;

/** `Z4-mots-cles-categories` — 7 mots-clés et 3 catégories (docs/07 §4 bis, docs/13 §3). */
export const keywordsAndCategoriesSchema = z
  .object({
    /** Le vivier observé, moissonné par expansion progressive des préfixes. */
    attestedPool: z.array(attestedPhraseSchema).default([]),
    /** Le vivier jugé. Séparé du précédent jusque dans les viviers, pas seulement dans la
     *  sélection : c'est là que la confusion commencerait. */
    proposedPool: z.array(proposedPhraseSchema).default([]),
    /** Les 7 déposés sur KDP — cardinalité d'Amazon (docs/13 §3). */
    retained: z.array(retainedKeywordSchema).length(7),
    /** Les 3 catégories — cardinalité d'Amazon (docs/13 §3). */
    categories: z.array(categoryChoiceSchema).length(3),
    /**
     * Faux quand la moisson est indisponible. docs/07 §4 bis : « tous les mots-clés
     * basculent en proposés, l'UI l'affiche, le kit KDP porte la mention. Un livre publié
     * avec des mots-clés non attestés reste publiable ; un livre publié en CROYANT qu'ils
     * l'étaient est un mensonge de l'outil à son utilisateur. »
     */
    attestationAvailable: z.boolean(),
    notes: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const attested = value.retained.filter((keyword) => keyword.status === "attested").length;

    if (value.attestationAvailable) {
      // « Les 7 retenus en contiennent au moins 4 attestés » (docs/07 §4 bis). Règle chiffrée
      // du dossier : elle se vérifie ici, pas dans la bonne volonté d'un modèle.
      if (attested < MIN_ATTESTED_KEYWORDS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["retained"],
          message: `Seulement ${attested} mot(s)-clé(s) attesté(s) sur 7 : docs/07 §4 bis en exige au moins ${MIN_ATTESTED_KEYWORDS}.`,
        });
      }
    } else if (attested > 0) {
      // Moisson tombée mais mots-clés déclarés attestés : la sortie prétend avoir observé
      // ce qu'elle n'a pas pu observer. C'est précisément le mensonge visé par §4 bis.
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["retained"],
        message:
          "Moisson d'autocomplétion indisponible : aucun mot-clé ne peut être déclaré attesté.",
      });
    }
  });
export type KeywordsAndCategories = z.output<typeof keywordsAndCategoriesSchema>;

/* ----------------------------------------------------------------------------- Z5 */

/**
 * Une citation partageable. `text` est une citation EXACTE du manuscrit : Z5 EXTRAIT, il
 * n'invente pas — une belle phrase absente du livre serait un mensonge sur le livre, et la
 * vérification se fait par recherche de sous-chaîne, comme pour les reproches des juges
 * (docs/08 §2).
 *
 * `standalone` existe parce qu'une phrase excellente tient rarement seule telle quelle : la
 * version autonome est ce qui sera réinjecté dans le livre, et l'écart entre les deux champs
 * dit exactement ce que le texte devra devenir.
 */
export const shareableQuoteSchema = z
  .object({
    text: z.string().min(1),
    sourceLocation: z.string().min(1),
    standalone: z.string().min(1),
    charCount: z.number().int().finite().nonnegative(),
    selected: z.boolean(),
    /** Point de réinjection dans le livre — docs/06 §2 : les citations Z5 ENTRENT dans le
     *  livre. Renseigné pour les retenues seulement. */
    placement: z.string().min(1).optional(),
    /** « Surlignabilité » : le critère que le juge buzz J13 recoupe (annexe 99 E.3). */
    highlightability: scoreSchema,
  })
  .strict();
export type ShareableQuote = z.output<typeof shareableQuoteSchema>;

/** Nombre de citations retenues, réinjectées dans le livre (annexe 99 C.9 et E.2). */
export const SELECTED_QUOTES_COUNT = 10;

/** `Z5-citations-partageables` — 20 phrases extraites, 10 retenues (annexe 99 C.9). */
export const shareableQuotesSchema = z
  .object({
    /** Exactement 20 candidates (annexe 99 C.9) : le vivier dans lequel on choisit. */
    quotes: z.array(shareableQuoteSchema).length(20),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Exactement 10 retenues : le nombre est contractuel côté fabrication (docs/13 §3, le
    // fichier `citations.md` « signale les 10 retenues ») et côté juge buzz, qui vérifie que
    // ce sont bien les meilleures. Un compte flottant rendrait les deux impossibles.
    const selected = value.quotes.filter((quote) => quote.selected).length;
    if (selected !== SELECTED_QUOTES_COUNT) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quotes"],
        message: `${selected} citation(s) retenue(s) : le contrat en exige exactement ${SELECTED_QUOTES_COUNT}.`,
      });
    }
    // Une retenue sans point de réinjection ne peut pas être placée dans le livre : elle
    // consommerait du quota pour finir dans un fichier que personne n'ouvre.
    value.quotes.forEach((quote, index) => {
      if (quote.selected && quote.placement === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["quotes", index, "placement"],
          message: "Citation retenue sans point de réinjection dans le livre.",
        });
      }
    });
  });
export type ShareableQuotes = z.output<typeof shareableQuotesSchema>;

/* ----------------------------------------------------------------------------- Z6 */

/** Un jour du calendrier de lancement (annexe 99 E.4, docs/13 §3). */
export const launchDaySchema = z
  .object({
    day: z.number().int().min(1).max(7),
    goal: z.string().min(1),
    actions: z.array(z.string().min(1)).min(1),
  })
  .strict();

/**
 * Prix de lancement et prix courant par marché. Les montants sont RECOPIÉS de la grille
 * calculée par l'outil (docs/13 §3 : « prix par marché avec calcul de redevance nette ») —
 * un modèle ne recalcule pas une redevance, c'est de l'argent.
 */
export const launchPriceSchema = z
  .object({
    marketplace: amazonMarketplaceSchema,
    currency: z.string().min(1),
    launchPrice: z.number().finite().nonnegative(),
    regularPrice: z.number().finite().nonnegative(),
    /** Jour de la bascule vers le prix courant — dans la fenêtre des 7 jours. */
    switchOnDay: z.number().int().min(1).max(7),
  })
  .strict();

export const socialPostSchema = z
  .object({
    network: z.enum(["linkedin", "x", "instagram", "facebook", "newsletter"]),
    body: z.string().min(1),
    charCount: z.number().int().finite().nonnegative(),
    day: z.number().int().min(1).max(7),
  })
  .strict();

/**
 * Amorce de campagne publicitaire (docs/13 §3 : « checklist Amazon Ads amorcée avec les
 * mots-clés Z4 »). Le `status` VOYAGE avec le mot-clé jusque dans la campagne : celui qui
 * dépensera de l'argent sur un mot-clé proposé doit savoir qu'aucune observation ne l'appuie.
 */
export const adsKeywordSeedSchema = z
  .object({
    phrase: z.string().min(1),
    status: z.enum(["attested", "proposed"]),
    matchType: z.enum(["exact", "phrase", "large"]),
  })
  .strict();

/** `Z6-plan-de-lancement` — le kit de lancement livré avec chaque livre (annexe 99 E.4). */
export const launchPlanSchema = z
  .object({
    days: z.array(launchDaySchema).length(7),
    prices: z.array(launchPriceSchema).min(1),
    reviewRequestEmail: z.object({ subject: z.string().min(1), body: z.string().min(1) }).strict(),
    socialPosts: z.array(socialPostSchema).min(1),
    adsSeed: z.array(adsKeywordSeedSchema).default([]),
    /** Ce que le plan NE garantit pas. Champ obligatoire et non décoratif : sans lui, un
     *  calendrier de lancement se lit comme une prévision de résultat. */
    caveats: z.array(z.string().min(1)).min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Les 7 jours, sans trou ni doublon : un calendrier auquel il manque le jour 4 se
    // découvrirait le jour 4.
    const days = new Set(value.days.map((entry) => entry.day));
    if (days.size !== 7) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["days"],
        message: "Le calendrier doit couvrir les jours 1 à 7, une seule fois chacun.",
      });
    }
  });
export type LaunchPlan = z.output<typeof launchPlanSchema>;

/* ----------------------------------------------------------------------------- Z7 */

/**
 * Une affirmation factuelle de la bio, RATTACHÉE au champ du persona qui la porte.
 *
 * C'est la mise en œuvre de N.14 (annexe 99) : « les bios de personas n'inventent JAMAIS de
 * diplômes, titres ou expériences vérifiables ». Une bio en prose libre rendrait cette règle
 * invérifiable ; en exigeant l'origine de chaque affirmation, on peut recouper la sortie
 * avec la fiche fournie plutôt que croire le modèle sur parole.
 */
export const authorClaimSchema = z
  .object({
    claim: z.string().min(1),
    /** Nom du champ de `AuthorPersona` d'où vient l'affirmation. */
    sourceField: z.string().min(1),
  })
  .strict();

/** `Z7-page-auteur` — la bio d'auteur (annexe 99 C.9, docs/09 §1 page n+5, N.14). */
export const authorPageSchema = z
  .object({
    /**
     * Le nom, recopié caractère pour caractère depuis `AuthorPersona`. docs/13 §3 ter :
     * « une variante d'orthographe ou d'accentuation suffit à casser le rapprochement »
     * entre le livre, Author Central et le site. Le champ existe pour être COMPARÉ à la
     * source, pas pour être une occasion de le réécrire.
     */
    authorName: z.string().min(1),
    /** Bio longue pour Author Central — la plateforme coupe au-delà de 2 000 caractères. */
    bioLong: z.string().min(1).max(2000),
    bioLongCharCount: z.number().int().finite().nonnegative(),
    /** Bio courte : page n+5 du livre et paquet web (docs/13 §3 bis). */
    bioShort: z.string().min(1),
    bioShortCharCount: z.number().int().finite().nonnegative(),
    claims: z.array(authorClaimSchema).default([]),
    /** Ce que le modèle a REFUSÉ d'écrire faute de source. Visible plutôt que comblé par
     *  une formulation vague — le flou volontaire est aussi grave que l'invention (N.14). */
    omitted: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type AuthorPage = z.output<typeof authorPageSchema>;

/* ----------------------------------------------------------------------------- Z8 */

/** Les dix critères de la grille du Juge Buzz (annexe 99 E.3), dans l'ordre du dossier. */
export const BUZZ_CRITERIA = [
  "promesse",
  "repetabilite",
  "concepts-signatures",
  "satisfaction-finale",
  "emotion",
  "surlignabilite",
  "premiere-page",
  "couverture-titre",
  "avis-anticipes",
  "difference",
] as const;
export const buzzCriterionKeySchema = z.enum(BUZZ_CRITERIA);
export type BuzzCriterionKey = (typeof BUZZ_CRITERIA)[number];

/**
 * La note d'un critère. `evidence` est `.min(1)` pour la même raison que la citation
 * obligatoire des verdicts (docs/08 §2) : une note sans citation du texte est une opinion,
 * ni vérifiable ni corrigeable, et un juge qu'on ne peut pas contredire ne sert à rien.
 */
export const buzzCriterionScoreSchema = z
  .object({
    key: buzzCriterionKeySchema,
    score: scoreSchema,
    evidence: z.array(z.string().min(1)).min(1),
    comment: z.string().min(1),
  })
  .strict();

/**
 * Un avis anticipé (annexe 99 E.3) : « rédige les 3 avis 5★ et les 3 avis 1★ les plus
 * probables — les 1★ prévisibles déclenchent des corrections AVANT publication ».
 * D'où `preventiveFix`, qui est le vrai livrable du critère.
 */
export const anticipatedReviewSchema = z
  .object({
    stars: z.union([z.literal(1), z.literal(5)]),
    title: z.string().min(1),
    body: z.string().min(1),
    /**
     * `""` est normalisé en ABSENT avant validation : un avis cinq étoiles n'a rien à
     * corriger, et le modèle écrit naturellement une chaîne vide plutôt que d'omettre la
     * clé. Exiger `min(1)` sur ce vide a tué Z8 en 3/3 (2026-08-11) — trois appels payés
     * pour un champ qui ne portait légitimement rien. La même tolérance que les clôtures
     * ```json : on accepte la forme équivalente, jamais le fond manquant — un avis UNE
     * étoile sans parade échoue toujours (auto-vérification du gabarit + relecture).
     */
    preventiveFix: z.preprocess(
      (valeur) => (valeur === "" ? undefined : valeur),
      z.string().min(1).optional(),
    ),
  })
  .strict();
export type AnticipatedReview = z.output<typeof anticipatedReviewSchema>;

/** `Z8-juge-buzz` — le verdict bloquant du Bureau du Buzz (annexe 99 E.3). */
export const buzzVerdictSchema = z
  .object({
    criteria: z.array(buzzCriterionScoreSchema).length(10),
    overall: scoreSchema,
    /** Bloquant : `false` interdit la publication (annexe 99 C.9). */
    passed: z.boolean(),
    /** « 3 idées qu'un lecteur va répéter à un collègue dès demain », citées (E.3). */
    repeatableIdeas: z.array(z.string().min(1)).length(3),
    /** Les meilleures phrases repérées PAR LE JUGE, pour recouper la sélection Z5 : c'est
     *  ainsi que la « surlignabilité » se juge sans se contenter de ce qu'on lui propose. */
    bestQuotes: z.array(z.string().min(1)).min(1),
    anticipatedReviews: z.array(anticipatedReviewSchema).length(6),
    blockingReasons: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Les dix critères, une fois chacun : une grille amputée d'un critère laisse passer
    // exactement ce que ce critère surveillait.
    const keys = new Set(value.criteria.map((criterion) => criterion.key));
    if (keys.size !== BUZZ_CRITERIA.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["criteria"],
        message: "Les dix critères de la grille doivent être notés, une seule fois chacun.",
      });
    }
    // Trois avis de chaque signe : trois 5★ sans 1★ est un juge complaisant, et ce sont
    // les 1★ qui déclenchent les corrections avant publication.
    const ones = value.anticipatedReviews.filter((review) => review.stars === 1).length;
    if (ones !== 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["anticipatedReviews"],
        message: "Trois avis à une étoile et trois à cinq étoiles sont exigés (annexe 99 E.3).",
      });
    }
    // Chaque 1★ prévisible porte sa correction : un avis négatif anticipé et non corrigé
    // est une étoile perdue qu'on avait vue venir.
    value.anticipatedReviews.forEach((review, index) => {
      if (review.stars === 1 && review.preventiveFix === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["anticipatedReviews", index, "preventiveFix"],
          message: "Un avis à une étoile doit porter la correction à faire avant publication.",
        });
      }
    });
    // Un verdict bloquant sans motif n'est pas opposable : il ne dit pas quoi réparer.
    if (!value.passed && value.blockingReasons.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blockingReasons"],
        message: "Un verdict négatif doit énumérer ses motifs bloquants.",
      });
    }
  });
export type BuzzVerdict = z.output<typeof buzzVerdictSchema>;
