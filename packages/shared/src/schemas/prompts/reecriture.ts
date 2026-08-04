/**
 * Schémas de sortie des prompts de la phase RÉÉCRITURE — W1 à W6 (annexe 99 § C.5, docs/07 §2 :
 * « les schémas de sortie vivent dans `packages/shared/schemas/prompts/` — un par prompt,
 * testés »).
 *
 * Deux règles héritées de `ecriture.ts` s'appliquent partout ici : `.strict()` (une clé
 * inconnue signale un contrat qui a dérivé ; la supprimer en silence masquerait la dérive) et
 * `.finite()` sur tout nombre non borné (`JSON.stringify(Infinity)` vaut `null` : une valeur
 * infinie disparaîtrait au lieu d'échouer).
 *
 * Une troisième leur est propre, et c'est la raison d'être de ce fichier : **un prompt de
 * réécriture ne doit jamais perdre de contenu en silence.** Un modèle à qui l'on demande de
 * corriger un chapitre a une pente naturelle vers le résumé — il rend un texte plus court, plus
 * lisse, amputé de deux paragraphes que personne ne remarquera avant l'impression. Chaque
 * schéma porte donc de quoi le détecter mécaniquement :
 *
 * - `wordCountBefore` / `wordCountAfter` : le premier est INJECTÉ dans le prompt (compté par
 *   `countWords` côté code) et seulement recopié par le modèle. Faire recompter l'avant au
 *   modèle lui permettrait de sous-déclarer ce qu'il a perdu.
 * - `removed[]` : tout passage supprimé, recopié verbatim. Une coupe déclarée est une décision ;
 *   une coupe muette est une perte.
 * - `tagsBefore` / `tagsAfter` : les balises du pivot (liste fermée, docs/09 §2) comptées de
 *   part et d'autre. Une balise cassée casse la fabrication (docs/09 §2 : « balise inconnue =
 *   erreur de validation, jamais de passage silencieux »).
 *
 * W4 et W6 travaillent sur le manuscrit COMPLET assemblé (docs/06 §2) : leur sortie est une
 * LISTE DE CORRECTIONS ANCRÉES et non un manuscrit réécrit. Demander à un modèle de restituer
 * 40 000 mots pour en corriger deux cents serait précisément le scénario d'amputation
 * silencieuse que ce fichier existe pour empêcher — et l'invariant des balises s'y vérifie
 * mieux encore, puisqu'aucune correction n'a le droit de contenir une accolade de balise.
 *
 * W5 ne rend AUCUN texte de livre : il audite et signale (« un chiffre orphelin est signalé,
 * jamais corrigé au jugé »). `wordCountAfter` y est donc toujours égal à `wordCountBefore` —
 * l'invariant de non-perte y devient une égalité, la forme la plus forte qu'il puisse prendre.
 */

import { z } from "zod";

/* ------------------------------------------------------------------ briques communes */

/**
 * Inventaire des balises du pivot, liste FERMÉE (docs/09 §2). Compté avant et après une
 * réécriture, il rend l'invariant « les balises sont préservées à l'identique » vérifiable par
 * une simple égalité, sans relire le texte.
 */
export const pivotTagCountsSchema = z
  .object({
    fig: z.number().int().finite().nonnegative(),
    encadre: z.number().int().finite().nonnegative(),
    aretenir: z.number().int().finite().nonnegative(),
    lexique: z.number().int().finite().nonnegative(),
    action: z.number().int().finite().nonnegative(),
  })
  .strict();
export type PivotTagCounts = z.output<typeof pivotTagCountsSchema>;

/**
 * Un passage RETIRÉ du texte. `excerpt` est verbatim : c'est ce qui permet de retrouver, de
 * relire et le cas échéant de restaurer ce qu'une passe a jugé bon de couper. Sans lui, le
 * contenu supprimé n'existe plus nulle part.
 */
export const removedPassageSchema = z
  .object({
    excerpt: z.string().min(1),
    reason: z.string().min(1),
    wordsRemoved: z.number().int().finite().nonnegative(),
  })
  .strict();
export type RemovedPassage = z.output<typeof removedPassageSchema>;

/**
 * Un reproche que la passe n'a PAS traité, avec son argument. W1, W2 et W3 sont ciblés : ils
 * ne corrigent que ce qu'un juge a reproché. Le droit de refuser un reproche est nécessaire
 * (deux juges se contredisent parfois), mais il s'exerce à voix haute — sans ce champ, un
 * reproche ignoré et un reproche traité se ressemblent trait pour trait.
 */
export const unaddressedChargeSchema = z
  .object({
    /** Citation exacte du reproche, telle que `chargeSchema.quote` la porte. */
    chargeQuote: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

/**
 * Le socle de toute réécriture qui rend un TEXTE (W1, W2, W3). `wordCountBefore` est recopié
 * de la valeur injectée dans le prompt, jamais recalculé par le modèle.
 */
const rewriteCoreShape = {
  /** Le texte ENTIER après opération — jamais un extrait, jamais un diff. */
  content: z.string().min(1),
  wordCountBefore: z.number().int().finite().nonnegative(),
  wordCountAfter: z.number().int().finite().nonnegative(),
  tagsBefore: pivotTagCountsSchema,
  tagsAfter: pivotTagCountsSchema,
  removed: z.array(removedPassageSchema).default([]),
  unaddressed: z.array(unaddressedChargeSchema).default([]),
} as const;

/**
 * Le socle des passes GLOBALES (W4, W6) : elles rendent des corrections ancrées, pas un
 * manuscrit. Les compteurs de mots restent, car c'est sur eux que se lit une coupe imprévue.
 */
const globalPassCoreShape = {
  wordCountBefore: z.number().int().finite().nonnegative(),
  wordCountAfter: z.number().int().finite().nonnegative(),
} as const;

/* ---------------------------------------------------- W1 — chirurgien du fond */

/**
 * Un geste chirurgical, rattaché au reproche qui le justifie. `excerptBefore` est absent quand
 * l'opération est un ajout pur (`comble`) : il n'y avait rien avant. `excerptAfter` peut être
 * vide quand l'opération est une `coupe` — le texte disparu vit alors dans `removed`, verbatim,
 * et exiger ici un contenu non vide obligerait le modèle à inventer un remplacement pour
 * satisfaire le schéma.
 */
export const fondChangeSchema = z
  .object({
    chargeQuote: z.string().min(1),
    operation: z.enum(["comble", "coupe", "renforce", "reformule"]),
    excerptBefore: z.string().optional(),
    excerptAfter: z.string(),
    rationale: z.string().min(1),
  })
  .strict();

/** `W1-chirurgien-du-fond` — application des verdicts des juges de fond sur UN chapitre. */
export const fondRevisionSchema = z
  .object({
    ...rewriteCoreShape,
    changes: z.array(fondChangeSchema).default([]),
    /**
     * Identifiants des faits mobilisés par les ajouts. Combler un manque est l'unique geste de
     * cette famille qui produit du texte neuf, donc le seul qui puisse inventer un chiffre :
     * ce champ est ce qui rend le contrôle possible (docs/08, J3-Exactitude).
     */
    factsUsed: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type FondRevision = z.output<typeof fondRevisionSchema>;

/* --------------------------------------------------------------- W2 — styliste */

/** Une retouche de style, avec le tic qu'elle élimine (annexe 99 § C.5, W2). */
export const styleChangeSchema = z
  .object({
    before: z.string().min(1),
    after: z.string().min(1),
    tic: z.enum([
      "symetrie-mecanique",
      "liste-reflexe",
      "formule-creuse",
      "repetition",
      "rythme-plat",
      "cliche",
      "autre",
    ]),
    rationale: z.string().min(1),
  })
  .strict();

/** `W2-styliste` — passe de style sur UN chapitre : rythme, musicalité, variété. */
export const styleRevisionSchema = z
  .object({
    ...rewriteCoreShape,
    changes: z.array(styleChangeSchema).default([]),
    /**
     * Endroits où le sens a bougé malgré la consigne. Ce tableau DOIT être vide — mais un champ
     * qui doit rester vide vaut mieux qu'une dérive tue : transformer « souvent » en
     * « toujours » est une faute de fond commise sous couvert de style, et c'est justement ce
     * qu'une passe stylistique produit quand elle s'emballe.
     */
    meaningDrifts: z
      .array(
        z
          .object({
            before: z.string().min(1),
            after: z.string().min(1),
            reason: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type StyleRevision = z.output<typeof styleRevisionSchema>;

/* ------------------------------------------------ W3 — simplificateur radical */

/** Une phrase incomprise par le Juge Enfant (J1), et sa version compréhensible. */
export const simplifiedSentenceSchema = z
  .object({
    before: z.string().min(1),
    after: z.string().min(1),
    /** Ce qui bloquait : mot rare, phrase trop longue, deux idées, abstraction sans image. */
    obstacle: z.string().min(1),
  })
  .strict();

/** `W3-simplificateur-radical` — accessibilité d'UN chapitre, sans appauvrissement du fond. */
export const plainLanguageRevisionSchema = z
  .object({
    ...rewriteCoreShape,
    rewrittenSentences: z.array(simplifiedSentenceSchema).default([]),
    addedAnalogies: z
      .array(
        z
          .object({
            concept: z.string().min(1),
            analogy: z.string().min(1),
            /** Vrai si l'analogie vient de la banque R5 plutôt que de l'invention du modèle. */
            fromBank: z.boolean().default(false),
          })
          .strict(),
      )
      .default([]),
    /**
     * Termes qui mériteraient une entrée de glossaire. W3 les SUGGÈRE sans poser de balise
     * `lexique` : docs/09 §3 exige que tout terme marqué existe dans `GlossaryEntry`, et une
     * balise posée d'autorité par une passe de simplification casserait cet invariant sans que
     * personne l'ait décidé.
     */
    glossarySuggestions: z
      .array(
        z
          .object({
            term: z.string().min(1),
            plainDefinition: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /**
     * Idées abandonnées en cours de simplification. DOIT être vide : « simplifier n'est pas
     * appauvrir » est le contrat même de W3. Le champ existe pour que l'appauvrissement, s'il
     * a lieu, soit déclaré plutôt que découvert par un lecteur.
     */
    ideasDropped: z
      .array(
        z
          .object({
            idea: z.string().min(1),
            reason: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /** Longueur moyenne de phrase après passage, à recouper avec `readabilityMetricsSchema`. */
    averageSentenceWordsAfter: z.number().finite().nonnegative(),
  })
  .strict();
export type PlainLanguageRevision = z.output<typeof plainLanguageRevisionSchema>;

/* ---------------------------------------------------------- W4 — harmonisateur */

/**
 * Une correction ANCRÉE dans une pièce du manuscrit. `before` doit être verbatim et unique dans
 * sa pièce : c'est ce qui permet de l'appliquer par remplacement exact, sans que le modèle ait
 * à restituer le manuscrit entier. `after` peut être vide — c'est une suppression, et elle a
 * alors son entrée dans `removed`.
 */
export const anchoredEditSchema = z
  .object({
    chapterId: z.string().min(1),
    before: z.string().min(1),
    after: z.string(),
    category: z.enum(["terminologie", "repetition", "transition", "contradiction", "promesse"]),
    rationale: z.string().min(1),
  })
  .strict();
export type AnchoredEdit = z.output<typeof anchoredEditSchema>;

/** Ce qu'une passe globale a vu sans le corriger — exposé, jamais tu. */
export const unresolvedIssueSchema = z
  .object({
    issue: z.string().min(1),
    chapterIds: z.array(z.string().min(1)).default([]),
    reason: z.string().min(1),
  })
  .strict();

/** `W4-harmonisateur` — passe globale sur le manuscrit assemblé (docs/06 §2). */
export const harmonizationPlanSchema = z
  .object({
    ...globalPassCoreShape,
    edits: z.array(anchoredEditSchema).default([]),
    /** Terminologie unifiée : la forme retenue et les variantes qu'elle remplace (J4). */
    terminology: z
      .array(
        z
          .object({
            retained: z.string().min(1),
            variantsReplaced: z.array(z.string().min(1)).default([]),
            reason: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /**
     * Idées répétées entre pièces (J5). `keptIn` dit où l'occurrence survit : une répétition
     * supprimée partout serait une idée perdue, pas une répétition traitée.
     */
    repetitions: z
      .array(
        z
          .object({
            idea: z.string().min(1),
            chapterIds: z.array(z.string().min(1)).min(1),
            keptIn: z.string().min(1),
            rationale: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    removed: z.array(removedPassageSchema).default([]),
    unresolved: z.array(unresolvedIssueSchema).default([]),
  })
  .strict();
export type HarmonizationPlan = z.output<typeof harmonizationPlanSchema>;

/* ----------------------------------------------- W5 — vérificateur final des faits */

/**
 * Un constat de vérification. `status` et `recommendation` sont séparés à dessein : constater
 * qu'un chiffre est orphelin et décider de son sort sont deux actes différents, et W5 n'a le
 * droit que du premier. Aucun champ ne permet de proposer un chiffre de remplacement —
 * `suggestedText` sert à ATTÉNUER (« 73 % » → « une large majorité ») ou à supprimer, jamais à
 * corriger au jugé une valeur qu'aucune source ne porte.
 */
export const factFindingSchema = z
  .object({
    /** L'affirmation, recopiée verbatim : le code la retrouve par recherche exacte. */
    claim: z.string().min(1),
    location: z.string().min(1),
    kind: z.enum(["nombre", "date", "montant", "nom-propre", "citation", "causalite"]),
    status: z.enum(["sourcee", "orpheline", "contredite", "imprecise"]),
    /** Identifiant du fait qui porte — ou contredit — l'affirmation. Absent si orpheline. */
    factId: z.string().min(1).optional(),
    severity: z.enum(["mineur", "important", "majeur"]),
    recommendation: z.enum(["conserver", "sourcer", "attenuer", "supprimer"]),
    suggestedText: z.string().optional(),
    note: z.string().min(1),
  })
  .strict();
export type FactFinding = z.output<typeof factFindingSchema>;

/** `W5-verificateur-final-faits` — audit du manuscrit contre la base de faits. */
export const factCheckReportSchema = z
  .object({
    ...globalPassCoreShape,
    findings: z.array(factFindingSchema).default([]),
    /**
     * Affirmations que W5 n'a pas su trancher. Les classer « sourcee » par défaut serait
     * exactement la complaisance que ce poste existe pour empêcher (docs/08 §2).
     */
    unverifiable: z
      .array(
        z
          .object({
            claim: z.string().min(1),
            location: z.string().min(1),
            reason: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /** Décompte, à recouper avec `findings` : un total qui ne tombe pas juste est un audit partiel. */
    totals: z
      .object({
        claimsChecked: z.number().int().finite().nonnegative(),
        sourced: z.number().int().finite().nonnegative(),
        orphan: z.number().int().finite().nonnegative(),
        contradicted: z.number().int().finite().nonnegative(),
        imprecise: z.number().int().finite().nonnegative(),
      })
      .strict(),
  })
  .strict();
export type FactCheckReport = z.output<typeof factCheckReportSchema>;

/* -------------------------------------------- W6 — polisseur typographique */

/**
 * Une correction de composition. `before` et `after` portent les MÊMES mots : seuls diffèrent
 * espaces, guillemets, apostrophes, tirets, points de suspension et accents de capitale. La
 * règle appliquée est nommée pour que la correction reste vérifiable sans relire le passage.
 */
export const typographyEditSchema = z
  .object({
    chapterId: z.string().min(1),
    before: z.string().min(1),
    after: z.string().min(1),
    rule: z.enum([
      "espace-insecable",
      "guillemets",
      "apostrophe",
      "tiret",
      "ellipse",
      "nombre",
      "capitale-accentuee",
      "sigle",
      "espaces-multiples",
      "ponctuation-doublee",
    ]),
  })
  .strict();
export type TypographyEdit = z.output<typeof typographyEditSchema>;

/**
 * `W6-polisseur-typographique` — français typographique, puis son équivalent anglais pour la
 * version traduite (annexe 99 § C.5, W6). W6 ne touche pas au fond : `wordCountAfter` doit
 * donc être STRICTEMENT égal à `wordCountBefore`, invariant le plus serré de la famille.
 */
export const typographyPolishSchema = z
  .object({
    ...globalPassCoreShape,
    /** Jeu de règles appliqué : la langue décide de tout, à commencer par les espaces. */
    language: z.enum(["fr", "en"]),
    edits: z.array(typographyEditSchema).default([]),
    /**
     * Repéré mais laissé tel quel : passage contenant une balise, folio ou en-tête saisi à la
     * main (docs/09 §7 : ils sont GÉNÉRÉS à la fabrication), faute de langue relevant d'un
     * autre poste. Corriger la typographie d'un folio écrit en dur reviendrait à valider une
     * erreur de structure au lieu de la signaler.
     */
    untouched: z
      .array(
        z
          .object({
            chapterId: z.string().min(1),
            passage: z.string().min(1),
            reason: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
  })
  .strict();
export type TypographyPolish = z.output<typeof typographyPolishSchema>;
