/**
 * Schémas de sortie des prompts de la phase TRADUCTION (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Contexte : docs/12 exige un livre anglais qui ne « sent » jamais la traduction, et pose
 * deux invariants mécaniques que ces schémas ont pour rôle de rendre VÉRIFIABLES plutôt que
 * recommandés :
 *
 * 1. **Les balises du pivot traversent la traduction à l'identique.** Une balise perdue ou
 *    dont la clé a été traduite casse la fabrication anglaise (docs/12 §1.2 : « vérification
 *    mécanique post-T2 »). Les balises sont donc des DONNÉES de la sortie, pas une consigne
 *    de prompt : le code peut les recouper avec l'inventaire du texte source.
 * 2. **Un concept traduit une fois l'est partout pareil** (docs/12 §1.1). Le glossaire est
 *    donc structuré en paires, recoupables, jamais en prose.
 *
 * Les deux règles transversales de `ecriture.ts` s'appliquent ici aussi et ne se discutent
 * pas : `.strict()` (une clé inconnue signale un contrat qui a dérivé) et `.finite()` sur
 * tout nombre non borné (`JSON.stringify(Infinity)` vaut `null` — une valeur infinie
 * disparaîtrait au lieu d'échouer).
 */

import { z } from "zod";
import { scoreSchema } from "../common";

/* ------------------------------------------------------------------ pièces communes */

/**
 * Une entrée du glossaire FR→EN. `source` et `target` sont séparés parce que l'invariant
 * de docs/12 §1.1 — un concept = UN terme — se vérifie par comptage sur ces deux colonnes
 * (aucune valeur de `target` employée deux fois), ce qu'une chaîne libre interdirait.
 */
export const glossaryPairSchema = z
  .object({
    source: z.string().min(1),
    target: z.string().min(1),
    /** Pourquoi ce terme plutôt qu'un autre — ce qui rend l'arbitrage rejouable plus tard. */
    note: z.string().optional(),
  })
  .strict();
export type GlossaryPair = z.output<typeof glossaryPairSchema>;

/**
 * Un remplacement culturel (docs/12 §1.1 : « chaque analogie franco-centrée est remplacée
 * par un équivalent anglophone de même force — liste des remplacements VISIBLE dans l'UI,
 * vous pouvez en refuser »).
 *
 * `strength` existe pour une raison précise : un équivalent plus faible que l'original est
 * une perte réelle. La déclarer permet à l'humain de refuser le remplacement ; la taire
 * ferait passer un affaiblissement pour une équivalence.
 */
export const culturalSwapSchema = z
  .object({
    frenchReference: z.string().min(1),
    englishReplacement: z.string().min(1),
    rationale: z.string().min(1),
    strength: z.enum(["equivalente", "affaiblie", "renforcee"]),
  })
  .strict();
export type CulturalSwap = z.output<typeof culturalSwapSchema>;

/** Les cinq balises du pivot (docs/09 §2). Toute autre valeur est une erreur de contrat. */
export const PIVOT_TAG_KINDS = ["fig", "encadre", "aretenir", "lexique", "action"] as const;
export const pivotTagKindSchema = z.enum(PIVOT_TAG_KINDS);

/**
 * Une balise relevée dans la traduction. `raw` porte la balise TELLE QU'ÉCRITE : c'est elle
 * que le contrôle post-T2 compare, caractère pour caractère, à l'inventaire du texte source.
 * Reconstruire la balise depuis `kind` + `key` masquerait justement la faute qu'on cherche —
 * une clé traduite ou une casse modifiée.
 */
export const preservedTagSchema = z
  .object({
    raw: z.string().min(1),
    kind: pivotTagKindSchema,
    /** Absente pour `aretenir` et `action`, qui n'ont pas de clé. */
    key: z.string().min(1).optional(),
  })
  .strict();
export type PreservedTag = z.output<typeof preservedTagSchema>;

/* ----------------------------------------------------------------------------- T1 */

/** `T1-bible-traduction` — le glossaire, la voix et les adaptations, figés AVANT la traduction. */
export const translationBibleSchema = z
  .object({
    glossary: z.array(glossaryPairSchema).min(1),
    /**
     * Le guide de voix anglais. Autonome par contrat : docs/12 §1.1 rappelle que « les tics
     * d'une voix ne se traduisent pas, ils se réinventent » — un guide qui renverrait au
     * guide français ne serait pas une réinvention.
     */
    styleGuideEn: z.string().min(1),
    culturalSwaps: z.array(culturalSwapSchema).default([]),
    /** Noms propres, marques et concepts-signatures : un concept-signature qui perd son nom
     *  perd le bouche-à-oreille qu'il porte (annexe 99 E.0). */
    doNotTranslate: z.array(z.string().min(1)).default([]),
    notes: z.string().optional(),
  })
  .strict();
export type TranslationBible = z.output<typeof translationBibleSchema>;

/* ----------------------------------------------------------------------------- T5 */

/**
 * `T5-buzz-en` — les métadonnées de VENTE de l'édition traduite : titre, sous-titre,
 * description Amazon et mots-clés, PENSÉS pour le marché anglophone (docs/12 §1.5).
 *
 * C'est la résolution de la dette D-031 : sans cette étape, le kit anglais portait
 * « À COMPLÉTER » à la place de sa description, et l'EPUB anglais s'annonçait sous son
 * titre FRANÇAIS — dans les métadonnées Kindle, au sommaire de la boutique, partout où un
 * lecteur anglophone décide d'acheter.
 *
 * Les mots-clés sont au nombre de SEPT (cardinalité Amazon, docs/13 §3) et entrent au kit
 * comme PROPOSÉS, jamais attestés : l'attestation vient d'une observation de la place de
 * marché (docs/07 §4 bis), que cette étape ne fait pas.
 */
export const englishBuzzSchema = z
  .object({
    /** Le titre de VENTE anglais — celui de la fiche, de l'EPUB et de la bibliothèque. */
    title: z.string().min(1),
    subtitle: z.string().min(1),
    /** La description Amazon, structure AIDA, balises KDP autorisées seulement. */
    descriptionHtml: z.string().min(1),
    keywords: z.array(z.string().min(1)).length(7),
    /** Le résumé intérieur (docs/09 §1, ligne 8) — la pièce que l'EPUB anglais n'avait pas. */
    insideSummary: z.string().min(1),
    notes: z.string().optional(),
  })
  .strict();
export type EnglishBuzz = z.output<typeof englishBuzzSchema>;

/* ----------------------------------------------------------------------------- T2 */

/** `T2-traducteur-chapitre` — une section réécrite en anglais natif, balises intactes. */
export const chapterTranslationSchema = z
  .object({
    /**
     * LE TITRE DE LA PIÈCE, EN ANGLAIS — un champ, pas une convention.
     *
     * Le code le cherchait sous la forme d'un `# Titre` en tête du contenu, et retombait sur
     * le titre FRANÇAIS quand il ne l'y trouvait pas. Rien n'imposait cette forme au modèle,
     * qui ne l'a pas devinée : le livre anglais du run 7 est sorti avec ses sept titres en
     * français — sommaire, en-têtes courants et ouvertures de chapitre compris (2026-08-12).
     * Un repli silencieux sur la langue source est le pire des replis : il produit un livre
     * qui se fabrique, se valide et se publie, et qu'aucun lecteur anglophone ne peut ouvrir.
     */
    title: z.string().min(1),
    /** Le texte réécrit, en pivot anglais. */
    content: z.string().min(1),
    /** Compte ANNONCÉ par le modèle — recoupé par `countWords` côté code, comme en écriture. */
    wordCount: z.number().int().finite().nonnegative(),
    /**
     * Les balises réellement présentes, dans l'ordre d'apparition. C'est ce champ que la
     * vérification mécanique post-T2 (docs/12 §1.2) confronte à l'inventaire du texte
     * source : même nombre, mêmes clés, même ordre. Sans lui, la seule façon de constater
     * une balise perdue serait l'échec de la fabrication anglaise, bien plus tard.
     */
    preservedTags: z.array(preservedTagSchema).default([]),
    /** Termes du glossaire employés — rend l'invariant « un concept = un terme » recoupable. */
    glossaryUsed: z.array(z.string().min(1)).default([]),
    /** Adaptations décidées localement (unités, monnaies, exemples), visibles comme celles de T1. */
    adaptations: z.array(culturalSwapSchema).default([]),
    /** Ce que le modèle signale sans le corriger : un doute dit vaut mieux qu'un doute masqué. */
    notes: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type ChapterTranslation = z.output<typeof chapterTranslationSchema>;

/* ----------------------------------------------------------------------------- T3 */

/** Motif d'une correction d'harmonisation. Fermé : un motif libre empêcherait de compter
 *  les corrections par famille et donc de voir où la traduction dérive. */
export const enFixReasonSchema = z.enum([
  "terminologie",
  "repetition",
  "transition",
  "registre",
  "balise",
  /**
   * `calque` est arrivé avec la boucle de correction native (docs/12 §1.4, « cité ET
   * réécrit ») : quand T3 applique les reproches de T4, il ne fait plus de l'harmonisation
   * mais de la DÉ-FRANCISATION, et ranger cela sous « registre » aurait rendu la
   * comptabilité par famille aveugle à la seule dérive qui bloquait la branche anglaise.
   */
  "calque",
  /**
   * `autre` n'est jamais demandé au modèle : c'est le refuge d'un motif hors liste.
   *
   * Mesuré en production le 2026-08-12 : sur 31 corrections rendues, DEUX portaient le motif
   * « rythme », absent de l'énumération. Les trente et une ont été rejetées en bloc, et la
   * boucle est morte — pour une ÉTIQUETTE, sur des corrections dont le contenu était juste.
   * Le motif sert à compter les familles de dérive ; il ne décide de rien. Un compteur ne
   * vaut pas qu'on jette le travail qu'il compte.
   */
  "autre",
]);

/**
 * Le motif d'une correction, TOLÉRANT à l'invention.
 *
 * Un motif hors liste retombe sur `autre` au lieu de faire échouer la réponse entière. La
 * comptabilité par famille reste exacte pour tout ce que le modèle range correctement, et
 * elle rend visible — sous `autre` — ce qu'il a voulu nommer autrement.
 *
 * `.catch` rattrape TOUT échec, y compris le motif ABSENT : un `reason` manquant vaut donc
 * `autre` au lieu de refuser la correction. C'est voulu et c'est le même raisonnement — un
 * champ qui ne sert qu'à compter ne doit jamais décider du sort d'une correction juste. Le
 * `before`/`after`, lui, reste obligatoire : c'est le livrable, et il est vérifié contre le
 * manuscrit.
 */
export const enFixReasonTolerantSchema = enFixReasonSchema.catch("autre");

/**
 * Une correction localisée. `before` est une CITATION EXACTE : docs/08 §2 impose déjà cette
 * règle aux verdicts, et elle vaut ici pour la même raison — une correction dont on ne
 * retrouve pas la cible dans le manuscrit est inapplicable, et son échec doit être détecté
 * par recherche de sous-chaîne, pas par un humain qui relit.
 */
export const enFixSchema = z
  .object({
    /**
     * FACULTATIF depuis la boucle de correction native. Nourri des reproches du juge, T3
     * rend des `before`/`after` justes et omet la clé — la réponse entière était alors
     * refusée par le schéma pour une case administrative, et la correction perdue (run 7,
     * 2026-08-12). La citation est exacte par contrat : c'est elle qui désigne la cible, et
     * le code retrouve la pièce qui la porte. La clé reste utile quand elle est là — elle
     * lève l'ambiguïté d'une citation présente dans deux pièces.
     */
    chapterKey: z.string().min(1).optional(),
    before: z.string().min(1),
    after: z.string().min(1),
    reason: enFixReasonTolerantSchema,
  })
  .strict();
export type EnFix = z.output<typeof enFixSchema>;

/**
 * L'intégrité des balises entre la version française et l'anglaise.
 *
 * Ce bloc est obligatoire et non optionnel : rendre un rapport d'harmonisation SANS lui
 * permettrait de livrer une version anglaise à laquelle il manque une balise sans que rien
 * ne le dise. `missing` et `added` sont rendus même vides — l'absence d'écart est une
 * information, son omission n'en est pas une.
 */
export const tagIntegritySchema = z
  .object({
    checked: z.number().int().finite().nonnegative(),
    missing: z.array(z.string().min(1)).default([]),
    added: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `T3-harmonisateur-en` — la passe globale sur la version anglaise (docs/12 §1.4). */
export const harmonizationEnSchema = z
  .object({
    fixes: z.array(enFixSchema).default([]),
    /** Arbitrages de terminologie devenus définitifs pour tout le livre anglais. */
    terminologyLocked: z.array(glossaryPairSchema).default([]),
    tagIntegrity: tagIntegritySchema,
    summary: z.string().min(1),
  })
  .strict();
export type HarmonizationEn = z.output<typeof harmonizationEnSchema>;

/* ----------------------------------------------------------------------------- T4 */

/**
 * Les familles de défauts d'un anglais qui « sent la traduction » (docs/12 §1.4).
 *
 * Elles sont énumérées plutôt que libres parce que T4 ne juge PAS la fidélité : un motif
 * libre laisserait revenir « contresens » ou « omission », qui sont des reproches de
 * relecteur bilingue, pas d'un lecteur natif à qui l'original est inconnu.
 */
export const translationeseKindSchema = z.enum([
  "calque",
  "faux-ami",
  "syntaxe-francaise",
  "rythme",
  "registre",
  "idiome-force",
  "ponctuation",
]);

/**
 * Un reproche du juge natif. Deux champs sont obligatoires là où l'intuition les rendrait
 * optionnels :
 * - `quote`, parce que docs/08 §2 vérifie mécaniquement que chaque reproche cite le texte ;
 * - `rewrite`, parce qu'un juge natif qui signale sans réécrire renvoie le problème à un
 *   agent qui en saura moins que lui. Chez les autres juges la suggestion est facultative ;
 *   ici la réécriture EST le livrable (docs/12 §1.4 : « tout calque est cité ET réécrit »).
 */
export const translationeseFindingSchema = z
  .object({
    kind: translationeseKindSchema,
    quote: z.string().min(1),
    location: z.string().min(1),
    why: z.string().min(1),
    rewrite: z.string().min(1),
    severity: z.enum(["mineur", "important", "majeur"]),
  })
  .strict();
export type TranslationeseFinding = z.output<typeof translationeseFindingSchema>;

/** `T4-juge-natif` — le verdict du lecteur anglophone (docs/12 §1.4, docs/08). */
export const nativeJudgeVerdictSchema = z
  .object({
    score: scoreSchema,
    /** Recoupé côté code avec le seuil du juge : le schéma n'arbitre pas, il enregistre. */
    passed: z.boolean(),
    /**
     * Au moins trois reproches : c'est l'obligation de charge de docs/08 §2
     * (`minCharges` vaut 3 par défaut). Un verdict sans reproche signale un juge
     * complaisant, jamais un texte parfait.
     */
    findings: z.array(translationeseFindingSchema).min(3),
    /** Ce qu'un natif RESSENT, en clair — la partie du verdict qu'un humain lit en premier. */
    nativeReaderVerdict: z.string().min(1),
  })
  .strict();
export type NativeJudgeVerdict = z.output<typeof nativeJudgeVerdictSchema>;
