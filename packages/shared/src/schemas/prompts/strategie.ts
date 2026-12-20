/**
 * Schémas de sortie des prompts de la phase STRATÉGIE (docs/07 §2 : « les schémas de
 * sortie vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * La stratégie est la seule phase dont les sorties CONTRAIGNENT tout le reste du livre :
 * la Carte d'Identité alimente les 57 prompts, le contrat de lecture sert de référence aux
 * juges, les mécaniques imposent au sommaire ce qu'il doit porter. Une clé qui dérive ici
 * dérive partout — d'où `.strict()` sans exception. Et `.finite()` sur tout nombre non
 * borné, parce que `JSON.stringify(Infinity)` vaut `null` : la valeur disparaîtrait au
 * lieu de faire échouer la validation.
 *
 * S3 et S4 passent par la recherche web. La passerelle (packages/llm) exige un tableau
 * `sources` NON VIDE dès qu'un schéma en déclare un : c'est pourquoi il est déclaré ici
 * avec `.min(1)` plutôt que laissé optionnel « au cas où ».
 */

import { z } from "zod";

/**
 * Une URL de source réellement consultée. Le protocole est restreint à http(s) : ces URL
 * finissent en liens cliquables dans la bibliographie et le kit de publication, et
 * `new URL()` seul laisserait passer `javascript:…`.
 */
const httpUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    try {
      return /^https?:$/.test(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "La source doit être une URL http(s) — les autres protocoles sont refusés.");

/**
 * Trace d'une page consultée. `quote` est requis : une URL sans passage cité ne prouve
 * rien, et c'est exactement la façon dont un modèle « source » une affirmation qu'il a
 * inventée (docs/07 §4 bis).
 */
const consultedSourceSchema = z
  .object({
    url: httpUrlSchema,
    title: z.string().min(1),
    /** Date de consultation : une observation de marché se périme, il faut savoir quand. */
    consultedOn: z.string().min(1),
    quote: z.string().min(1),
  })
  .strict();

/** Date ISO courte telle que relevée par les prompts de marché (`AAAA-MM-JJ`). */
const isoDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ.");

/**
 * Public cible, repris tel quel de `Book.audience`. Les valeurs sont dupliquées ici plutôt
 * qu'importées : ce fichier n'importe que `zod`, et le test de contrat compare les deux
 * listes — une divergence est donc visible au gate, pas au moment du run.
 */
const audienceValueSchema = z.enum(["dirigeants", "grand-public", "debutants", "experts", "tous"]);

/**
 * `S1-carte-identite-livre` — la Carte d'Identité (annexe 99 B.1).
 *
 * La forme est volontairement IDENTIQUE à `identityCardSchema` (schemas/book.ts) : cette
 * sortie est stockée telle quelle dans `Book.identityCard`, qui est `.strict()`. Un champ
 * de confort ajouté ici ferait échouer l'écriture en base, loin de sa cause.
 */
export const bookIdentityCardSchema = z
  .object({
    subject: z.string().min(1),
    subGenre: z.string().min(1),
    /** Le lecteur décrit par ce qu'il sait déjà : c'est ce qui calibre le Juge Enfant. */
    reader: z
      .object({
        audience: audienceValueSchema,
        level: z.string().min(1),
        description: z.string().min(1),
      })
      .strict(),
    /** Ce que l'acheteur croira acheter en lisant le titre — le livre devra le tenir. */
    implicitPromise: z.string().min(1),
    expectedTone: z.string().min(1),
    differentiatingAngle: z.string().min(1),
    /** La partie utile de la carte : ce qui est interdit d'avance vaut mieux que corrigé après. */
    dangers: z
      .object({
        cliches: z.array(z.string().min(1)).default([]),
        frequentFactualErrors: z.array(z.string().min(1)).default([]),
        sensitiveTopics: z.array(z.string().min(1)).default([]),
      })
      .strict()
      .default({}),
  })
  .strict();

/** Ce qu'il faut injecter dans UN gabarit pour qu'il cesse d'être générique. */
const promptSpecializationSchema = z
  .object({
    /** La clé DOIT exister au catalogue : une clé inventée ne serait jamais compilée. */
    promptKey: z.string().min(1),
    contextNotes: z.string().min(1),
    /** Les analogies viennent du monde du lecteur : un moule les impose, il ne les suggère pas. */
    imposedAnalogies: z.array(z.string().min(1)).default([]),
    /** Interdits vérifiables à la lecture — un interdit vague ne bloque rien (docs/10). */
    forbidden: z.array(z.string().min(1)).default([]),
    extraSelfChecks: z.array(z.string().min(1)).default([]),
    /** Rattachement à la Carte d'Identité : sans justification, l'ajout est une dérive. */
    rationale: z.string().min(1),
  })
  .strict();

/**
 * `S2-compilateur-de-prompts` — la spécialisation du catalogue pour un livre (annexe 99 B).
 *
 * `coverage` existe pour que l'oubli d'un gabarit soit détectable par le code : un
 * catalogue partiellement spécialisé laisserait des prompts génériques dans un livre qui
 * se croit sur mesure.
 */
export const promptCompilationSchema = z
  .object({
    globalDirectives: z
      .object({
        register: z.string().min(1),
        narration: z.string().min(1),
        forbidden: z.array(z.string().min(1)).default([]),
        /** Terminologie imposée : c'est elle que J4 fera respecter d'un bout à l'autre. */
        imposedTerms: z.array(z.string().min(1)).default([]),
      })
      .strict(),
    specializations: z.array(promptSpecializationSchema).min(1),
    coverage: z
      .object({
        promptsRequested: z.number().int().finite().nonnegative(),
        promptsSpecialized: z.number().int().finite().nonnegative(),
      })
      .strict(),
    /** Contradictions arbitrées entre gabarits : les taire ferait varier la voix du livre. */
    conflictsResolved: z.array(z.string().min(1)).default([]),
  })
  .strict();

/**
 * Un comparable RELEVÉ sur une fiche produit. Tous les nombres sont `nullable` : Amazon
 * n'affiche pas toujours le classement ni la note, et un modèle privé de la valeur en
 * invente une plutôt que d'avouer. `null` rend l'absence dicible (docs/07 §4 bis).
 */
const attestedComparableSchema = z
  .object({
    title: z.string().min(1),
    author: z.string().min(1),
    asin: z.string().min(1),
    marketplace: z.string().min(1),
    averageRating: z.number().finite().min(0).max(5).nullable(),
    reviewCount: z.number().int().finite().nonnegative().nullable(),
    bestSellerRank: z.number().int().finite().positive().nullable(),
    /** Les catégories des comparables disent ce qui est réellement atteignable (docs/07 §4 bis). */
    categories: z.array(z.string().min(1)).default([]),
    observedOn: isoDaySchema,
    sourceUrl: httpUrlSchema,
  })
  .strict();

/** Un grief de lecteur, CITÉ : « les critiques négatives des concurrents = opportunités ». */
const attestedComplaintSchema = z
  .object({
    theme: z.string().min(1),
    quote: z.string().min(1),
    sourceUrl: httpUrlSchema,
    targetedBook: z.string().min(1),
  })
  .strict();

/** Une opportunité DÉDUITE. Séparée des observations pour ne pas passer pour une mesure. */
const proposedOpportunitySchema = z
  .object({
    opportunity: z.string().min(1),
    /** Sur quoi repose le jugement : sans base explicite, c'est une intuition anonyme. */
    basis: z.string().min(1),
    confidence: z.enum(["faible", "moyenne", "forte"]),
  })
  .strict();

/**
 * `S3-etude-de-marche` — les comparables, via recherche web (annexe 99 C.1, E.1).
 *
 * La séparation attesté / proposé est la raison d'être de ce schéma : sans elle, l'étude
 * de marché n'est qu'une opinion de modèle présentée comme une donnée (docs/07 §4 bis).
 */
export const marketStudySchema = z
  .object({
    attestedComparables: z.array(attestedComparableSchema).default([]),
    attestedComplaints: z.array(attestedComplaintSchema).default([]),
    proposedOpportunities: z.array(proposedOpportunitySchema).default([]),
    /** Ce qui n'a pas pu être vérifié, dit franchement plutôt que comblé (docs/07 §4 bis). */
    notEvaluated: z.array(z.string().min(1)).default([]),
    /**
     * Livres déjà publiés sous le même titre (« clarte-1 », 4a.1-B). Facultatif : une sortie
     * d'avant n'en porte pas. ALERTE seulement, le titre du livre n'en est jamais modifié.
     */
    homonymes: z
      .array(
        z.object({
          titre: z.string().min(1),
          auteur: z.string().nullish(),
          // Adresse non vérifiée ici : `alerteHomonymes` (worker) ignore une URL non http.
          url: z.string().nullish(),
        }),
      )
      .optional()
      // Une alerte facultative mal formée ne doit JAMAIS invalider S3 (étape chère).
      .catch(undefined),
    /** Exigé non vide par la passerelle dès qu'un schéma déclare `sources` (docs/05). */
    sources: z.array(consultedSourceSchema).min(1),
  })
  .strict();

/** Une preuve lue sur une page : l'affirmation, le passage exact, l'URL. */
const attestedEvidenceSchema = z
  .object({
    claim: z.string().min(1),
    quote: z.string().min(1),
    sourceUrl: httpUrlSchema,
  })
  .strict();

/**
 * `S4-positionnement-buzz` — promesse, ennemi commun, idée contre-intuitive (annexe 99 E.0/E.1).
 *
 * `counterIntuitiveIdea.attestedEvidence` est requis non vide : une idée n'est
 * contre-intuitive que si l'on peut montrer que l'inverse est communément affirmé. Sans
 * cette preuve, elle est un slogan, et le schéma refuse de la laisser passer pour autre chose.
 */
export const buzzPositioningSchema = z
  .object({
    /** Une phrase : la borne est dure, une promesse en trois lignes n'est pas une promesse. */
    promise: z.string().min(1).max(200),
    commonEnemy: z
      .object({
        name: z.string().min(1),
        description: z.string().min(1),
        attestedEvidence: z.array(attestedEvidenceSchema).default([]),
      })
      .strict(),
    counterIntuitiveIdea: z
      .object({
        statement: z.string().min(1),
        /** L'opinion courante, citée : c'est elle qui rend l'idée contre-intuitive. */
        receivedWisdom: z.string().min(1),
        attestedEvidence: z.array(attestedEvidenceSchema).min(1),
      })
      .strict(),
    /** Exactement trois : « 3 idées qu'un lecteur va répéter dès demain » (annexe 99 E.3). */
    repeatableIdeas: z.array(z.string().min(1)).length(3),
    differentiation: z
      .array(
        z
          .object({
            comparable: z.string().min(1),
            whatTheyDo: z.string().min(1),
            whatThisBookDoesInstead: z.string().min(1),
            sourceUrl: httpUrlSchema,
          })
          .strict(),
      )
      .default([]),
    /** Le jugement du modèle, rangé à part de ce qui a été lu (docs/07 §4 bis). */
    proposedClaims: z
      .array(z.object({ claim: z.string().min(1), basis: z.string().min(1) }).strict())
      .default([]),
    notEvaluated: z.array(z.string().min(1)).default([]),
    sources: z.array(consultedSourceSchema).min(1),
  })
  .strict();

/** Le contrat d'UNE unité du sommaire : une croyance qui bascule, des gestes acquis. */
const readingContractUnitSchema = z
  .object({
    chapterIndex: z.number().int().finite().positive(),
    workingTitle: z.string().min(1),
    /** Avant / après : deux phrases distinctes, sinon l'unité ne transforme rien (annexe 99 E.0). */
    beliefBefore: z.string().min(1),
    beliefAfter: z.string().min(1),
    canDoAfter: z.array(z.string().min(1)).min(1),
    /** Acquis supposés : ils doivent avoir été donnés AVANT, sinon la progression casse. */
    requiresAcquired: z.array(z.string().min(1)).default([]),
    /** Ce qu'un juge doit trouver dans le texte pour valider l'unité (docs/08). */
    verifiableBy: z.string().min(1),
  })
  .strict();

/**
 * `S5-contrat-de-lecture` — la référence de tous les juges (annexe 99 C.1, E.0).
 *
 * `outOfScope` est requis non vide : les avis négatifs viennent presque toujours d'une
 * attente jamais démentie. Un contrat qui ne délimite rien ne peut pas être tenu.
 */
export const readingContractSchema = z
  .object({
    bookPromise: z.string().min(1),
    globalTransformation: z.object({ from: z.string().min(1), to: z.string().min(1) }).strict(),
    finalCapabilities: z.array(z.string().min(1)).min(1),
    chapters: z.array(readingContractUnitSchema).min(1),
    outOfScope: z.array(z.string().min(1)).min(1),
  })
  .strict();

/** Un concept-signature nommé : « c'est CE que les lecteurs répètent » (annexe 99 E.0). */
const signatureConceptSchema = z
  .object({
    name: z.string().min(1).max(60),
    definition: z.string().min(1),
    /** Ce que le concept sépare : un concept qui ne distingue rien ne se retient pas. */
    distinguishes: z.string().min(1),
    whyMemorable: z.string().min(1),
    firstAppearsAt: z.number().int().finite().positive(),
    /** Réemplois prévus : un concept cité une fois n'est pas une signature. */
    reusedAt: z.array(z.number().int().finite().positive()).default([]),
  })
  .strict();

/**
 * `S6-mecaniques-bestseller` — l'ADN des classiques appliqué à ce livre (annexe 99 E.0).
 *
 * `forbiddenRepetitions` porte à lui seul la frontière que J5 fait respecter : le mantra
 * DOIT revenir, ses formulations jamais. Sans cette liste, la répétition de l'idée et le
 * tic de langage deviennent indiscernables.
 */
export const bestsellerMechanicsSchema = z
  .object({
    signatureConcepts: z.array(signatureConceptSchema).min(1).max(3),
    centralMantra: z
      .object({
        statement: z.string().min(1),
        anglesByUnit: z
          .array(
            z
              .object({
                chapterIndex: z.number().int().finite().positive(),
                angle: z.string().min(1),
                /** L'idée arrive toujours enveloppée dans une histoire (annexe 99 E.0). */
                carriedByStory: z.string().min(1),
              })
              .strict(),
          )
          .min(1),
        forbiddenRepetitions: z.array(z.string().min(1)).min(1),
      })
      .strict(),
    readerTransformation: z
      .object({
        from: z.string().min(1),
        to: z.string().min(1),
        milestones: z.array(z.string().min(1)).default([]),
      })
      .strict(),
    immediateActions: z
      .array(
        z
          .object({
            chapterIndex: z.number().int().finite().positive(),
            action: z.string().min(1),
            /**
             * Le pas doit être faisable « dès ce soir » : la borne haute est dans le schéma
             * parce qu'une action de deux heures n'est pas une action immédiate.
             */
            minutesToFirstResult: z.number().int().finite().positive().max(10),
          })
          .strict(),
      )
      .default([]),
    tensionDevices: z
      .array(
        z
          .object({
            kind: z.enum(["boucle-ouverte", "promesse-d-avance", "fin-tremplin"]),
            description: z.string().min(1),
            openedAt: z.number().int().finite().positive(),
            /** Une boucle ouverte non refermée est une promesse rompue (E8, J15). */
            resolvedAt: z.number().int().finite().positive(),
          })
          .strict()
          // `>=` et non `>` : l'égalité dit « refermée dans l'unité même où elle s'ouvre »,
          // et c'est la seule réponse valide pour un moule répertoire — guide de méthodes,
          // workbook, livre de prompts — dont chaque unité doit se suffire
          // (`MoldStructure.allowsCrossChapterTension`).
          //
          // La contrainte stricte encodait ici une hypothèse éditoriale — « ce livre se lit
          // dans l'ordre » — qui n'appartient pas au schéma. Elle aurait rejeté la réponse
          // JUSTE d'un guide, après l'appel, sans jamais dire que le désaccord portait sur la
          // forme du livre et non sur la validité de la donnée.
          //
          // Ce qui reste garanti, et qui est le vrai invariant : une boucle ne se referme
          // jamais AVANT de s'être ouverte.
          .refine((device) => device.resolvedAt >= device.openedAt, {
            message: "Une boucle ne peut pas se refermer AVANT de s'être ouverte.",
            path: ["resolvedAt"],
          }),
      )
      .default([]),
    storyRule: z
      .object({
        /** J6 refuse tout passage de plus de 600 mots sans histoire (annexe 99 E.0). */
        maxWordsWithoutStory: z.number().int().finite().positive().max(600),
        rationale: z.string().min(1),
      })
      .strict(),
  })
  .strict();

export type BookIdentityCard = z.output<typeof bookIdentityCardSchema>;
export type PromptCompilation = z.output<typeof promptCompilationSchema>;
export type MarketStudy = z.output<typeof marketStudySchema>;
export type BuzzPositioning = z.output<typeof buzzPositioningSchema>;
export type ReadingContract = z.output<typeof readingContractSchema>;
export type BestsellerMechanics = z.output<typeof bestsellerMechanicsSchema>;
