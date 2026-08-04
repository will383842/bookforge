/**
 * Schémas de sortie des prompts de la phase AUDIO — la famille U (annexe 99 C.7, PARTIE G).
 *
 * docs/07 §2 : « les schémas de sortie vivent dans `packages/shared/schemas/prompts/` — un
 * par prompt, testés ».
 *
 * **Ce que ces schémas valident est du TEXTE, jamais du son.** docs/01 §2 : « l'adaptation
 * orale U1 est INCLUSE, la synthèse/mastering est un module branché ensuite » (V1.1). En V1,
 * la chaîne U produit un texte audio-ready et ses métadonnées, archivés en fin de chaîne FR
 * (docs/06 §2). Aucun de ces schémas ne décrit un fichier audio, une piste rendue ou une
 * durée mesurée : tout ce qui touche à la durée est une ESTIMATION calculée à partir d'un
 * débit de lecture, et le nommage le dit (`estimatedMinutes`).
 *
 * Deux règles s'appliquent partout ici, comme dans `ecriture.ts`, et ne se discutent pas :
 *
 * - `.strict()` — une clé inconnue signale un contrat qui a dérivé ; la supprimer en silence
 *   masquerait la dérive jusqu'au jour où le texte part en fabrication sans elle.
 * - `.finite()` sur tout nombre sans `.max()` — `JSON.stringify(Infinity)` vaut `null`. Une
 *   durée estimée infinie ne franchirait pas seulement toutes les bornes : elle
 *   DISPARAÎTRAIT du plan de pistes au lieu de le faire échouer.
 */

import { z } from "zod";
import { scoreSchema } from "../common";
import { chargeSchema } from "../judge";

/* ------------------------------------------------------------------ U1 adaptation orale */

/**
 * Un visuel du texte source devenu description parlée. On garde le couple (clé, texte dit)
 * plutôt qu'un simple compteur : c'est la seule façon de vérifier mécaniquement, plus tard,
 * que chaque `{{fig:…}}` du pivot a bien été transposé — un schéma oublié laisse un trou
 * dans le raisonnement que personne n'entend.
 */
export const spokenVisualSchema = z
  .object({
    figKey: z.string().min(1),
    spokenText: z.string().min(1),
  })
  .strict();

/**
 * `U1-adaptateur-oral` — le texte réécrit POUR L'OREILLE.
 *
 * `removedVisualReferences` n'est pas décoratif : les renvois visuels (« comme le montre le
 * schéma ci-dessus ») sont la faute la plus fréquente et la plus invisible de l'adaptation
 * orale. En exigeant leur liste, on rend le travail vérifiable au lieu de le croire fait.
 */
export const oralAdaptationSchema = z
  .object({
    /** Texte audio-ready, en texte brut : ni Markdown, ni balise du pivot. */
    content: z.string().min(1),
    /** Compte de mots ANNONCÉ par le modèle — recoupé par `countWords` côté code. */
    wordCount: z.number().int().finite().nonnegative(),
    spokenVisuals: z.array(spokenVisualSchema).default([]),
    /** Les renvois visuels supprimés, cités : la preuve que la règle a été appliquée. */
    removedVisualReferences: z.array(z.string().min(1)).default([]),
    /** Sigles, noms propres et anglicismes repérés en passant, à confier à U5. */
    termsForPronunciation: z.array(z.string().min(1)).default([]),
    /** Passages dont l'adaptation mérite un œil humain. */
    notes: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type OralAdaptation = z.output<typeof oralAdaptationSchema>;

/* ------------------------------------------------------------------ U2 didascalies voix */

/**
 * Une intention de jeu que la notation du moteur ne sait pas exprimer. Le champ existe pour
 * que le modèle ait le droit de DIRE « je ne peux pas », au lieu de bricoler une marque
 * inventée que le moteur lirait à voix haute, accolades comprises.
 */
export const unsupportedDirectionSchema = z
  .object({
    excerpt: z.string().min(1),
    intent: z.string().min(1),
  })
  .strict();

/**
 * `U2-didascalies-voix` — le texte annoté de pauses, emphases et indications de ton.
 *
 * Les compteurs sont là pour être recoupés avec les marques réellement présentes dans
 * `content` : un modèle qui annonce douze pauses et en pose deux est détectable sans lire le
 * texte. Ils sont bornés par la nature (`.int().nonnegative()`) et `.finite()` puisqu'aucun
 * maximum n'a de sens éditorial — le nombre de pauses dépend de la longueur de la pièce.
 */
export const voiceMarkerCountsSchema = z
  .object({
    pause: z.number().int().finite().nonnegative(),
    emphase: z.number().int().finite().nonnegative(),
    ton: z.number().int().finite().nonnegative(),
    epellation: z.number().int().finite().nonnegative(),
  })
  .strict();

export const voiceDirectionSchema = z
  .object({
    /** Le texte reçu, marques comprises. Retirer les marques doit rendre le texte source. */
    content: z.string().min(1),
    markerCounts: voiceMarkerCountsSchema,
    unsupported: z.array(unsupportedDirectionSchema).default([]),
    notes: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type VoiceDirection = z.output<typeof voiceDirectionSchema>;

/* -------------------------------------------------------------------- U3 découpage audio */

/**
 * Une piste proposée. `pieces` référence les titres du sommaire reçu, ce qui permet de
 * vérifier mécaniquement la couverture : chaque pièce du livre dans exactement une piste.
 */
export const audioTrackSchema = z
  .object({
    /** Position dans le livre audio, à partir de 1 — l'ordre est une donnée, pas un tri. */
    position: z.number().int().finite().min(1),
    title: z.string().min(1),
    pieces: z.array(z.string().min(1)).min(1),
    words: z.number().int().finite().nonnegative(),
    /**
     * Durée ESTIMÉE (mots ÷ débit de lecture), jamais mesurée : aucun son n'existe encore.
     * Pas de `.max()` — un livre de 50 000 mots produit des pistes de longueurs très
     * diverses et plafonner arbitrairement ferait échouer un plan légitime ; d'où
     * `.finite()`, sans quoi une durée infinie deviendrait `null` à la sérialisation.
     */
    estimatedMinutes: z.number().finite().positive(),
  })
  .strict();

/**
 * `U3-decoupeur-audio` — le plan de pistes et les textes d'accompagnement.
 *
 * `disclosureVerbatim` est le champ d'honnêteté du prompt : il distingue une formulation
 * légale REPRISE du canal de distribution d'une phrase rédigée par le modèle. Sans lui, une
 * mention inventée passerait pour une mention imposée, et le livre serait publié avec une
 * déclaration de narration numérique que personne n'a validée.
 */
export const audioTrackPlanSchema = z
  .object({
    tracks: z.array(audioTrackSchema).min(1),
    openingScript: z.string().min(1),
    closingScript: z.string().min(1),
    creditsScript: z.string().min(1),
    narrationDisclosure: z.string().min(1),
    disclosureVerbatim: z.boolean(),
    /** Somme des durées estimées — recoupée côté code avec celles des pistes. */
    totalEstimatedMinutes: z.number().finite().positive(),
    notes: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type AudioTrackPlan = z.output<typeof audioTrackPlanSchema>;

/* ------------------------------------------------------------------------ U4 juge écoute */

/** Les défauts que seule l'écoute révèle. Liste FERMÉE : un `kind` libre ne se trie pas. */
export const HEARING_ISSUE_KINDS = [
  "phrase-trop-longue",
  "homophonie",
  "repetition-sonore",
  "rythme",
  "nombre-ambigu",
  "sigle",
  /** Écart relevé entre le texte source et la transcription — n'existe qu'une fois la
   * synthèse branchée (V1.1) ; le `kind` est déjà là pour ne pas rouvrir le schéma. */
  "mot-ecorche",
] as const;
export const hearingIssueKindSchema = z.enum(HEARING_ISSUE_KINDS);

/**
 * Un défaut d'écoute. `heardAs` est ce que la forme canonique d'un reproche (`chargeSchema`)
 * ne sait pas porter : ce que l'auditeur ENTEND à la place de ce qui est écrit. C'est toute
 * la valeur de ce juge — « ces » et « ses » sont deux mots à l'œil, un seul à l'oreille.
 */
export const hearingIssueSchema = z
  .object({
    kind: hearingIssueKindSchema,
    /** Citation EXACTE du texte jugé — vérifiée mécaniquement par le tribunal (docs/08 §2). */
    quote: z.string().min(1),
    location: z.string().min(1),
    /** Optionnel : seuls les défauts sonores ont une forme entendue différente de l'écrite. */
    heardAs: z.string().min(1).optional(),
    fix: z.string().min(1),
  })
  .strict();

/** Note d'un critère de la grille reçue (docs/08 §1 : grilles ancrées, notes au dixième). */
export const listeningCriterionScoreSchema = z
  .object({
    key: z.string().min(1),
    score: scoreSchema,
    comment: z.string().min(1),
  })
  .strict();

/**
 * `U4-juge-ecoute` — le verdict du Juge Écoute (J12, bloquant sur le pipeline audio).
 *
 * `charges` réutilise `chargeSchema` : les reproches de ce juge doivent être consommables
 * par la même mécanique que ceux des quinze autres (réécritures ciblées, rapport qualité,
 * vérification de citation). Le `.min(1)` traduit l'obligation de charge de docs/08 §2 — un
 * verdict sans reproche cité est rejeté et le juge relancé. Le minimum RÉEL (`minCharges`,
 * 3 par défaut) dépend de la grille du livre et se vérifie côté tribunal : le figer ici
 * inventerait une constante que docs/04 rend configurable.
 */
export const listeningVerdictSchema = z
  .object({
    score: scoreSchema,
    threshold: scoreSchema,
    passed: z.boolean(),
    criteria: z.array(listeningCriterionScoreSchema).min(1),
    hearingIssues: z.array(hearingIssueSchema).default([]),
    charges: z.array(chargeSchema).min(1),
    summary: z.string().min(1),
  })
  .strict();
export type ListeningVerdict = z.output<typeof listeningVerdictSchema>;

/* -------------------------------------------------------------- U5 lexique prononciation */

/** Nature du terme : elle décide de la façon de le dire, et de qui doit le relire. */
export const PRONUNCIATION_KINDS = [
  "sigle",
  "nom-propre",
  "anglicisme",
  "terme-technique",
  "nombre-ou-unite",
  "autre",
] as const;
export const pronunciationKindSchema = z.enum(PRONUNCIATION_KINDS);

/**
 * Comment le terme se lit. Liste FERMÉE de trois cas, parce qu'ils ne se déduisent pas de la
 * prononciation écrite : « PDF » s'épelle, « ONU » se prononce, « SNCF » se développe — et
 * un moteur de synthèse a besoin du cas, pas seulement des syllabes.
 */
export const PRONUNCIATION_READINGS = ["epeler", "prononcer", "developper"] as const;
export const pronunciationReadingSchema = z.enum(PRONUNCIATION_READINGS);

/**
 * Une entrée du dictionnaire. `spoken` est une PHONÉTIQUE FRANÇAISE APPROCHÉE
 * (« API » → « a-pé-i »), délibérément pas de l'alphabet phonétique international : ce
 * lexique doit être relu et corrigé par un humain, et une notation que personne ne relit
 * n'est jamais corrigée.
 */
export const pronunciationEntrySchema = z
  .object({
    term: z.string().min(1),
    kind: pronunciationKindSchema,
    reading: pronunciationReadingSchema,
    spoken: z.string().min(1),
    note: z.string().min(1).optional(),
  })
  .strict();

/**
 * Un terme laissé en suspens. Ce champ est le contraire d'un aveu de faiblesse : une
 * prononciation devinée avec aplomb sur un nom propre décrédibilise le livre entier dès la
 * première écoute, alors qu'un doute déclaré se tranche en dix secondes par un humain.
 */
export const uncertainPronunciationSchema = z
  .object({
    term: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

/**
 * `U5-lexique-prononciation` — le dictionnaire de prononciation du livre.
 *
 * `coverage` existe pour rendre la perte silencieuse impossible : un modèle qui reçoit
 * quatre-vingts termes candidats et en rend douze, sans que les soixante-huit autres soient
 * déclarés incertains, se voit immédiatement — sans quoi le livre serait lu avec des
 * prononciations par défaut sur des termes qu'on croyait couverts.
 */
export const pronunciationCoverageSchema = z
  .object({
    candidatesReceived: z.number().int().finite().nonnegative(),
    entriesProduced: z.number().int().finite().nonnegative(),
    /** Termes repérés dans le texte mais absents de la liste mécanique reçue. */
    termsFoundInText: z.number().int().finite().nonnegative(),
  })
  .strict();

export const pronunciationLexiconSchema = z
  .object({
    entries: z.array(pronunciationEntrySchema).default([]),
    uncertain: z.array(uncertainPronunciationSchema).default([]),
    coverage: pronunciationCoverageSchema,
  })
  .strict();
export type PronunciationLexicon = z.output<typeof pronunciationLexiconSchema>;
