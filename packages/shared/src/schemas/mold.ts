/**
 * Miroir zod de `Mold.config` (docs/04) — le contrat d'un moule éditorial.
 *
 * docs/10 §4 : « Chaque moule déclare : structure (surcharge du gabarit doc 09),
 * fourchette mots/chapitre, ratio visuels, gabarits additionnels propres au moule,
 * juges actifs + seuils surchargés, règles de fabrication, règles buzz spécifiques. »
 *
 * Critère d'acceptation du lot 3 (docs/10 §4) : « Ajouter un moule = ajouter un fichier
 * de config + ses gabarits + seeds, AUCUN code nouveau. » Ce schéma est donc la seule
 * surface par laquelle un moule agit sur le pipeline.
 */

import { z } from "zod";
import { chapterKindSchema, scoreSchema } from "./common";

/** Une pièce de la structure imposée (docs/09 §1). */
export const structureItemSchema = z
  .object({
    kind: chapterKindSchema,
    /** Présence : imposée, optionnelle, ou retirée par ce moule. */
    presence: z.enum(["required", "optional", "removed"]).default("required"),
    /** Nombre de mots visé pour cette pièce (les chapitres utilisent `wordsPerChapter`). */
    targetWords: z.number().int().positive().optional(),
    notes: z.string().optional(),
  })
  .strict();

/**
 * Surcharge du gabarit de docs/09. Un moule ne réinvente pas la structure : il
 * l'ajuste. Le moule fiction retire « À retenir » et le lexique (docs/09 §4).
 */
export const moldStructureSchema = z
  .object({
    items: z.array(structureItemSchema).min(1),
    /** Chaque chapitre se termine par un encadré « À retenir » (docs/09 §1). */
    requiresARetenir: z.boolean().default(true),
    /** Les moules pratiques exigent au moins un `{{action}}` par chapitre (docs/09 §3). */
    requiresAction: z.boolean().default(false),
    /** Le lexique n'apparaît qu'à partir de N termes (docs/09 §1 : 6). */
    glossaryMinTerms: z.number().int().min(0).default(6),
    /**
     * Une tension peut-elle être ouverte dans un chapitre et résolue dans un AUTRE ?
     *
     * Vrai pour un essai, un roman, un livre technique : le livre construit UN mouvement, et
     * la boucle ouverte est ce qui fait tourner la page. Faux pour un répertoire — guide de
     * méthodes, workbook, livre de prompts ou de skills — dont chaque unité doit se suffire :
     * un lecteur qui ouvre la méthode 7 sans avoir lu la 3 ne doit rien manquer.
     *
     * Ce drapeau existe parce que le juge des prompts a refusé le livre sur cette exacte
     * contradiction : E8 et S6 exigeaient une boucle « résolue dans un autre chapitre » sans
     * condition, pendant que la spécialisation du livre interdisait tout suspense reporté.
     * Aucun des deux n'avait tort ; il manquait une autorité pour trancher. Le moule est
     * cette autorité (docs/10 §4) — un gabarit ne devine pas la forme du livre.
     */
    allowsCrossChapterTension: z.boolean().default(true),
  })
  .strict();

/** Fourchette de mots par chapitre : sert à déduire le nombre de chapitres (docs/06 §3). */
export const wordsPerChapterSchema = z
  .object({
    min: z.number().int().min(200),
    max: z.number().int().min(200),
  })
  .strict()
  .refine((range) => range.min <= range.max, {
    message: "la borne basse doit être inférieure ou égale à la borne haute",
  });

/** Surcharge d'un juge par le moule (docs/08 §1 ; défaut : `DEFAULT_JUDGE_THRESHOLD`). */
export const judgeOverrideSchema = z
  .object({
    judgeKey: z.string().min(1),
    active: z.boolean().default(true),
    threshold: scoreSchema.optional(),
    blocking: z.boolean().optional(),
  })
  .strict();

/**
 * Gabarit de prompt appartenant à ce moule (docs/10 §4).
 *
 * La phase est `moule` et RIEN D'AUTRE : docs/10 §4 est catégorique (« les gabarits de
 * moule sont des `PromptTemplate` supplémentaires **de phase `moule`** »), et D-011 pose
 * que le décompte des 57 se fait précisément en excluant cette phase. Accepter ici une
 * autre phase laissait un gabarit de moule se faire passer pour un gabarit cœur et
 * faussait SILENCIEUSEMENT le test de comptage contractuel « 57 + somme des gabarits
 * déclarés par les moules seedés ».
 */
export const moldTemplateSchema = z
  .object({
    key: z.string().min(1),
    phase: z.literal("moule").default("moule"),
    description: z.string().min(1),
  })
  .strict();

export const moldConfigSchema = z
  .object({
    /**
     * Clé du moule. Une CHAÎNE, et non l'énumération des neuf seedés : docs/10 §4 pose
     * qu'« ajouter un moule = ajouter un fichier de config + ses gabarits + seeds, AUCUN
     * code nouveau ». Figer la liste ici aurait fait refuser la config d'un dixième moule
     * par le schéma censé la valider — le critère d'acceptation se serait retourné contre
     * lui-même. `MOLD_KEYS` reste le référentiel de ce que le dépôt seede.
     */
    key: z.string().min(1),
    structure: moldStructureSchema,
    wordsPerChapter: wordsPerChapterSchema,
    /** Ratio de visuels : 1 visuel pour N mots (docs/06 §3 : ~1/1 200, borné par moule). */
    visualsPerWords: z.number().int().min(200).default(1_200),
    maxVisuals: z.number().int().min(0).default(40),
    /** Gabarits additionnels propres au moule (docs/10 §4). */
    templates: z.array(moldTemplateSchema).default([]),
    judges: z.array(judgeOverrideSchema).default([]),
    /** Règles de fabrication propres au moule (ex. mise en page fiches). */
    fabrication: z
      .object({
        /** Encadrés copiables pour les livres d'artefacts (docs/10 §4). */
        artifactCards: z.boolean().default(false),
        exerciseBoxes: z.boolean().default(false),
      })
      .strict()
      .default({}),
    /** Règles buzz spécifiques (docs/10 §4 : on ne vend pas un catalogue comme un essai). */
    buzz: z
      .object({
        descriptionAngle: z.string().optional(),
        keywordFocus: z.array(z.string()).default([]),
      })
      .strict()
      .default({}),
    /** Ce moule produit-il des livres-artefacts testés au Banc d'essai (annexe 99 L.3) ? */
    artifactBench: z.boolean().default(false),
    /** Le moule fiction remplace la branche écriture/juges (docs/06 §2, annexe 99 M). */
    fiction: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, ctx) => {
    // Deux gabarits de même clé dans un moule produiraient deux étapes `MOULE:<clé>` dans le
    // plan — donc une clé d'étape en double, que `validatePlan` refuserait en parlant de DAG
    // à quelqu'un qui vient d'écrire un fichier de config. Le dire ICI nomme le vrai coupable.
    const doublons = value.templates
      .map((template) => template.key)
      .filter((key, index, liste) => liste.indexOf(key) !== index);
    if (doublons.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["templates"],
        message: `Gabarit de moule déclaré deux fois : ${[...new Set(doublons)].join(", ")}.`,
      });
    }

    // Une pièce déclarée deux fois laisse `piecePlanifiee` et le budget de mots lire la
    // première et ignorer la seconde : la structure dirait une chose et le plan en ferait
    // une autre.
    const kinds = value.structure.items.map((item) => item.kind);
    const kindsEnDouble = kinds.filter((kind, index) => kinds.indexOf(kind) !== index);
    if (kindsEnDouble.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["structure", "items"],
        message: `Pièce déclarée deux fois dans la structure : ${[...new Set(kindsEnDouble)].join(", ")}.`,
      });
    }
  });

export type MoldConfig = z.output<typeof moldConfigSchema>;
export type MoldStructure = z.output<typeof moldStructureSchema>;
