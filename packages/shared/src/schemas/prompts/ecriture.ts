/**
 * Schémas de sortie des prompts de la phase ÉCRITURE (docs/07 §2 : « les schémas de sortie
 * vivent dans `packages/shared/schemas/prompts/` — un par prompt, testés »).
 *
 * Ces schémas sont la frontière entre un modèle et le livre : ce qu'ils laissent passer
 * finit imprimé. Deux règles s'appliquent partout ici et ne se discutent pas —
 * `.strict()` (une clé inconnue signale un contrat qui a dérivé, la supprimer en silence
 * masquerait la dérive) et `.finite()` sur tout nombre non borné (`JSON.stringify(Infinity)`
 * vaut `null`, une valeur infinie disparaîtrait au lieu d'échouer).
 */

import { z } from "zod";

/** `E0-preambule` — le préambule du livre (docs/09 §1). */
export const preambuleSchema = z
  .object({
    content: z.string().min(1),
    wordCount: z.number().int().finite().nonnegative(),
  })
  .strict();

/** `E3-redacteur-chapitre` — un chapitre complet en Markdown pivot. */
export const chapterDraftSchema = z
  .object({
    /** Le chapitre entier, en pivot (ADR-6). */
    content: z.string().min(1),
    /** Compte de mots ANNONCÉ par le modèle — recoupé par `countWords` côté code. */
    wordCount: z.number().int().finite().nonnegative(),
    /** Clés `{{fig:…}}` réellement posées. */
    figKeys: z.array(z.string().min(1)).default([]),
    /** Termes marqués `{{lexique:…}}`. */
    glossaryTerms: z.array(z.string().min(1)).default([]),
    /** Identifiants des faits utilisés — c'est ce qui rend N.1 vérifiable. */
    factsUsed: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `E4-resumeur-continuite` — le résumé qui alimente les chapitres suivants. */
export const chapterSummarySchema = z
  .object({
    summary: z.string().min(1),
    /** Promesses faites au lecteur dans ce chapitre, à tenir plus loin. */
    promises: z.array(z.string().min(1)).default([]),
    /** Termes introduits ici : ils ne doivent pas être réexpliqués ensuite. */
    introducedTerms: z.array(z.string().min(1)).default([]),
  })
  .strict();

/**
 * `E1-voix-auteur` — le guide de style OPÉRATIONNEL.
 *
 * C'est la sortie la plus structurante de la famille : `styleGuide` est réinjecté tel quel
 * dans tous les prompts d'écriture et de réécriture (docs/06 §2). Les champs annexes ne sont
 * pas décoratifs — ils existent pour que le code puisse vérifier mécaniquement ce qu'un
 * texte libre laisserait passer (l'adresse au lecteur a-t-elle été tranchée ? les tics
 * bannis reviennent-ils dans un chapitre ?).
 */
export const voiceGuideSchema = z
  .object({
    /** Le bloc injecté verbatim ailleurs : il doit se suffire à lui-même. */
    styleGuide: z.string().min(1),
    /**
     * Tutoiement ou vouvoiement, tranché UNE fois. Un livre qui alterne se repère à la
     * troisième page et aucune passe de réécriture ne le rattrape proprement — d'où une
     * énumération fermée plutôt qu'une phrase du guide qu'on ne saurait pas contrôler.
     */
    address: z.enum(["tutoiement", "vouvoiement"]),
    /** Personne narrative, également tranchée une fois pour tout le livre. */
    person: z.enum([
      "premiere-singulier",
      "premiere-pluriel",
      "deuxieme",
      "troisieme",
      "impersonnel",
    ]),
    /** Règles vérifiables sur un paragraphe pris au hasard (docs/99 D.3). */
    sentenceRules: z.array(z.string().min(1)).default([]),
    preferredWords: z.array(z.string().min(1)).default([]),
    /** Tics de rédaction automatique + interdits de langue du moule (docs/10). */
    bannedWords: z.array(z.string().min(1)).default([]),
    /** Gestes d'écriture propres à l'auteur : ce qui le rend reconnaissable. */
    signatureMoves: z.array(z.string().min(1)).default([]),
    /**
     * Étalonnage par l'exemple. La paire avant/après vaut mieux que dix adjectifs : c'est
     * la seule forme de consigne de style qu'un modèle applique de façon reproductible.
     */
    calibrationExamples: z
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

/** `E2-ouverture-chapitre` — les 300 premiers mots, écrits séparément (docs/99 C.4). */
export const chapterOpeningSchema = z
  .object({
    content: z.string().min(1),
    /**
     * Énumération fermée : elle interdit mécaniquement le seul type d'ouverture que
     * l'annexe bannit — l'annonce de plan — en ne lui laissant aucune case où se déclarer.
     */
    hookType: z.enum(["histoire", "question", "scene", "paradoxe", "chiffre-source"]),
    /** La tension posée et NON résolue : c'est elle qui fait tourner la page. */
    openQuestion: z.string().min(1),
    wordCount: z.number().int().finite().nonnegative(),
    factsUsed: z.array(z.string().min(1)).default([]),
    glossaryTerms: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `E5-intro-magistrale` — l'introduction, écrite en dernier (docs/09 §1, ligne 10). */
export const introductionSchema = z
  .object({
    content: z.string().min(1),
    /**
     * La promesse du livre en une phrase, dupliquée hors du texte à dessein : Z3 (résumé,
     * 4e de couverture) et J13 (critère « promesse ») la lisent ici sans avoir à la
     * deviner dans le corps de l'introduction.
     */
    promise: z.string().min(1),
    wordCount: z.number().int().finite().nonnegative(),
    factsUsed: z.array(z.string().min(1)).default([]),
    glossaryTerms: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `E6-conclusion-envol` — récapitulation émotionnelle + premier pas + ouverture. */
export const conclusionSchema = z
  .object({
    content: z.string().min(1),
    /** Le premier pas concret, isolé pour être repris par le kit de lancement (Z6). */
    /**
     * Le premier pas — VIDE quand le moule ne prévoit aucun pas d'action.
     *
     * Le champ était requis et non vide, alors que `MoldStructure.requiresAction` peut
     * valoir `false` : la conclusion devait à la fois donner un geste et n'en donner
     * aucun. Le juge des prompts a refusé le livre pour cette contradiction, et il avait
     * raison — un schéma qui exige ce qu'un drapeau interdit est une contradiction, pas
     * une exigence.
     */
    firstStep: z.string().default(""),
    wordCount: z.number().int().finite().nonnegative(),
    /**
     * Promesses du contrat de lecture que le livre ne tient PAS. Champ volontairement
     * présent : sans lui, le modèle n'a d'autre choix que de faire comme si tout était
     * tenu. Une liste vide est une information ; une liste absente n'en est pas une.
     */
    unkeptPromises: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** Un chapitre retitré par `E7-titres-internes`. */
export const chapterTitleSchema = z
  .object({
    /** Index du chapitre au sommaire : c'est ce qui relie le titre à son texte. */
    index: z.number().int().finite().nonnegative(),
    title: z.string().min(1),
    /**
     * Forme courte pour l'en-tête courant (docs/09 §7 : « abrégé par une forme courte
     * produite par E7 […], jamais tronqué à l'aveugle »). La borne est ici plutôt que dans
     * la fabrication : un titre trop long doit échouer à l'écriture, pas à l'impression.
     */
    shortTitle: z.string().min(1).max(40),
    /** Promesse d'une ligne imprimée sur la page d'ouverture (docs/09 §5). */
    promise: z.string().min(1),
    sectionTitles: z.array(z.string().min(1)).default([]),
  })
  .strict();

/** `E7-titres-internes` — tous les titres du livre, réécrits d'un bloc. */
export const internalTitlesSchema = z
  .object({
    /**
     * `.min(1)` : une passe de titres qui ne rend aucun titre est un échec silencieux, pas
     * un résultat vide légitime.
     */
    chapterTitles: z.array(chapterTitleSchema).min(1),
  })
  .strict();

/** Une boucle ouverte : question posée tôt, refermée plus loin (docs/99 C.4, E8). */
export const openLoopSchema = z
  .object({
    question: z.string().min(1),
    openedIn: z.number().int().finite().nonnegative(),
    /** Le chapitre qui referme. Une boucle jamais refermée est une trahison du lecteur. */
    resolvedIn: z.number().int().finite().nonnegative(),
  })
  .strict();

/**
 * Une modification ciblée de E8. Le couple ancre/remplacement reprend le mécanisme
 * anti-complaisance des juges (docs/08 §2.1) : l'ancre doit se retrouver TELLE QUELLE dans
 * le manuscrit, donc l'application est vérifiable par recherche de sous-chaîne. Rendre du
 * texte réécrit en bloc, à l'inverse, laisserait le modèle modifier en silence des passages
 * déjà jugés.
 */
export const tensionEditSchema = z
  .object({
    chapterIndex: z.number().int().finite().nonnegative(),
    kind: z.enum(["boucle-ouverte", "tremplin", "promesse-d-avance"]),
    anchor: z.string().min(1),
    replacement: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

/** `E8-tension-narrative` — la passe « tenir en haleine », jugée par J15. */
export const narrativeTensionSchema = z
  .object({
    openLoops: z.array(openLoopSchema).default([]),
    edits: z.array(tensionEditSchema).default([]),
  })
  .strict();

/** `E9-essentiel-du-livre` — la synthèse relisible en 10 min (docs/09 §1, ligne n+2). */
export const bookEssentialsSchema = z
  .object({
    content: z.string().min(1),
    /** Idées-clés autonomes : elles alimentent Z3 et Z5 sans relire le livre entier. */
    keyIdeas: z.array(z.string().min(1)).default([]),
    /** Tous les `{{action}}` du livre ramenés à une ligne, dans l'ordre. */
    actionSteps: z.array(z.string().min(1)).default([]),
    wordCount: z.number().int().finite().nonnegative(),
  })
  .strict();

/**
 * Une phrase-choc de `E10` (docs/07 §1). `anchor` + `mode` disent où elle se pose : la
 * phrase ne s'ajoute pas au livre, elle prend la place d'une phrase tiède ou se glisse
 * juste après elle. Sans ce couple, « intégrée naturellement au texte » resterait une
 * intention invérifiable.
 */
export const punchLineSchema = z
  .object({
    chapterIndex: z.number().int().finite().nonnegative(),
    /**
     * `.max(200)` borne la phrase à une ligne : au-delà, ce n'est plus une formule qu'on
     * surligne, et le critère « surlignabilité » de J13 échouerait de toute façon.
     */
    text: z.string().min(1).max(200),
    /** Les trois points de plus forte attention (docs/07 §1). */
    placement: z.enum(["ouverture", "pivot", "fin-de-chapitre"]),
    anchor: z.string().min(1),
    mode: z.enum(["remplace", "insere-apres"]),
    reason: z.string().min(1),
  })
  .strict();

/** `E10-phrases-choc` — 2 à 3 phrases par chapitre, alimentant Z5 et jugées par J13. */
export const punchLinesSchema = z
  .object({
    lines: z.array(punchLineSchema).min(1),
  })
  .strict();

export type Preambule = z.output<typeof preambuleSchema>;
export type ChapterDraft = z.output<typeof chapterDraftSchema>;
export type ChapterSummary = z.output<typeof chapterSummarySchema>;
export type VoiceGuide = z.output<typeof voiceGuideSchema>;
export type ChapterOpening = z.output<typeof chapterOpeningSchema>;
export type Introduction = z.output<typeof introductionSchema>;
export type Conclusion = z.output<typeof conclusionSchema>;
export type ChapterTitle = z.output<typeof chapterTitleSchema>;
export type InternalTitles = z.output<typeof internalTitlesSchema>;
export type OpenLoop = z.output<typeof openLoopSchema>;
export type TensionEdit = z.output<typeof tensionEditSchema>;
export type NarrativeTension = z.output<typeof narrativeTensionSchema>;
export type BookEssentials = z.output<typeof bookEssentialsSchema>;
export type PunchLine = z.output<typeof punchLineSchema>;
export type PunchLines = z.output<typeof punchLinesSchema>;
