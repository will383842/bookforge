/**
 * Miroirs zod des champs `Json` du pipeline (docs/04, docs/06) :
 * `PipelineRun.scope`, `PipelineRun.costTokens`, `StepState.artifactRef`,
 * `PromptSnapshot.content`, `CommandQueue.payload`, `AppEvent.data`.
 */

import { z } from "zod";
import { jsonValueSchema, localeSchema, modelIntentSchema } from "./common";

/**
 * `kind` d'un run. docs/04 et docs/15 §1 divergent : docs/04 énumère
 * `full|update-chapter|update-visuals|retest-artifacts|translate|refabricate`, tandis que
 * docs/15 §1 — normatif pour les mises à jour, c'est son sujet — décrit sept types dont
 * deux absents de docs/04 (`refresh-facts`, `new-edition-full`) et nomme `translate-sync`
 * ce que docs/04 appelle `translate`.
 *
 * Arbitrage (DECISIONS D-010) : union des deux, en retenant les noms de docs/15 §1 pour
 * les mises à jour. `full` (docs/04, docs/06 §2) reste la génération initiale.
 */
export const RUN_KINDS = [
  /** Génération initiale complète (docs/06 §2). */
  "full",
  /** Réécriture ciblée de chapitres + juges sur diff + re-fabrication (docs/15 §1). */
  "update-chapter",
  /** Régénération de visuels choisis → J11 → re-fabrication (docs/15 §1). */
  "update-visuals",
  /** Banc d'essai complet + rapport « ce qui a vieilli » (docs/15 §1, annexe 99 L.4). */
  "retest-artifacts",
  /** Re-vérification web des faits datés → réécritures ciblées (docs/15 §1). */
  "refresh-facts",
  /** Retraduction des seuls chapitres FR modifiés (docs/15 §1, docs/12 §2). */
  "translate-sync",
  /** Fabrication seule, zéro appel LLM (docs/15 §1). */
  "refabricate",
  /** Re-run complet avec les gabarits actuels — seconde édition majeure (docs/15 §1). */
  "new-edition-full",
] as const;
export const runKindSchema = z.enum(RUN_KINDS);
export type RunKind = z.output<typeof runKindSchema>;

/** Les runs de mise à jour : tout sauf la génération initiale (docs/15 §1). */
export const UPDATE_RUN_KINDS = RUN_KINDS.filter(
  (kind): kind is Exclude<RunKind, "full"> => kind !== "full",
);

/** Statuts d'un run (docs/04 `PipelineRun.status`, docs/06 §1). */
export const RUN_STATUSES = [
  "running",
  "paused_quota",
  "paused_user",
  "failed",
  "completed",
  "cancelled",
] as const;
export const runStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.output<typeof runStatusSchema>;

/** Statuts d'une étape (docs/04 `StepState.status`, docs/06 §1). */
export const STEP_STATUSES = ["pending", "running", "done", "failed", "skipped"] as const;
export const stepStatusSchema = z.enum(STEP_STATUSES);
export type StepStatus = z.output<typeof stepStatusSchema>;

/**
 * Statuts d'un run considérés comme ACTIFS : ils occupent le verrou « un seul run actif
 * par livre » (docs/04 §3, docs/06 §4). Source de vérité partagée entre le code et la
 * migration SQL qui crée l'index unique partiel — un test vérifie qu'ils coïncident.
 */
export const ACTIVE_RUN_STATUSES = ["running", "paused_quota", "paused_user"] as const;

/**
 * Une REMARQUE de l'auteur sur la version précédente (3.5-a). Elle vit dans `scope` (JSON) :
 * pas de migration. `chapitre` (numéro de chapitre, pas `Chapter.position`) est obligatoire
 * si et seulement si la cible est « chapitre ». 5 000 caractères : c'est le contrat de la
 * console, et on ne tronque jamais.
 */
export const remarqueSchema = z
  .object({
    id: z.string().min(1).max(100),
    cible: z.enum(["promesse", "sommaire", "chapitre"]),
    chapitre: z.number().int().min(1).optional(),
    texte: z.string().min(1).max(5000),
    le: z.string().datetime(),
  })
  .strict()
  .superRefine((remarque, ctx) => {
    const estChapitre = remarque.cible === "chapitre";
    if (estChapitre !== (remarque.chapitre !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["chapitre"],
        message: estChapitre
          ? "Une remarque sur un chapitre doit nommer ce chapitre."
          : "Seule une remarque sur un chapitre porte un numéro de chapitre.",
      });
    }
  });
export type Remarque = z.output<typeof remarqueSchema>;

/**
 * `PipelineRun.scope` — « périmètre pour les updates » (docs/04). Un run partiel ne
 * régénère que ce qui est désigné ici (docs/15).
 */
export const runScopeSchema = z
  .object({
    /**
     * Chapitres concernés, désignés par leur NUMÉRO DE CHAPITRE — 1 pour le premier
     * chapitre — et non par `Chapter.position`, qui compte les pièces liminaires
     * (0 = préambule, 1 = introduction, 2 = premier chapitre…).
     *
     * TROIS `kind` le lisent, et pas seulement `update-chapter` : `translate-sync` en tire
     * les chapitres à retraduire (docs/12 §2 : « ne retraduit QUE ceux-là »), et
     * `refresh-facts` les chapitres à réécrire après vérification des faits (docs/15 §1 :
     * « réécritures ciblées »). Pour ces deux-là, une liste vide n'est pas une erreur mais
     * un périmètre entier : toute la langue, ou aucune réécriture.
     *
     * Le nom du champ dit « position » pour des raisons historiques et c'est un piège :
     * confondre les deux décale d'un rang, fait réécrire le chapitre voisin, dépense le
     * quota sur un texte que personne n'a signalé et laisse le vrai défaut en place. La
     * convention est celle des clés du plan (`E3:chapitre:N`) et de `chapterIndex` dans
     * `runPlanStepSchema` — une seule, partout.
     */
    chapterPositions: z.array(z.number().int().min(1)).default([]),
    /**
     * Clés `{{fig:...}}` concernées (`update-visuals`). Vide = toutes les figures du livre.
     *
     * Une clé ne suffit PAS à désigner une étape : le plan numérote les visuels
     * (`I2:visuel:N`) et la correspondance vit dans le plan A5, en base. Elle est donc
     * passée en entrée de `buildUpdateRunPlan`, qui refuse de deviner (plan-partiel.ts).
     */
    figKeys: z.array(z.string()).default([]),
    /** Identifiants d'artefacts à re-tester (retest-artifacts). */
    artifactIds: z.array(z.string()).default([]),
    /** Langues concernées (`translate-sync` — nom fixé par D-010). */
    locales: z.array(localeSchema).default([]),
    /** Motif humain de la mise à jour — figure dans le changelog de l'édition. */
    reason: z.string().optional(),
    /** Remarques de l'auteur de CE run (3.5-a) — 50 au plus. */
    remarques: z.array(remarqueSchema).max(50).optional(),
  })
  .strict();
export type RunScope = z.output<typeof runScopeSchema>;

/**
 * `PipelineRun.costTokens` — « compteurs par étape » (docs/04). Alimente le modèle de
 * coût-temps affiché par le wizard (docs/05 §3).
 */
export const costTokensSchema = z
  .object({
    byStep: z
      .record(
        z
          .object({
            calls: z.number().int().min(0).default(0),
            approxTokens: z.number().int().min(0).default(0),
            durationMs: z.number().int().min(0).default(0),
          })
          .strict(),
      )
      .default({}),
    totals: z
      .object({
        calls: z.number().int().min(0).default(0),
        approxTokens: z.number().int().min(0).default(0),
        durationMs: z.number().int().min(0).default(0),
        /** Nombre de pauses quota subies — donnée honnête pour l'UI (docs/05 §3). */
        quotaPauses: z.number().int().min(0).default(0),
      })
      .strict()
      .default({}),
  })
  .strict();
export type CostTokens = z.output<typeof costTokensSchema>;

/**
 * `StepState.artifactRef` — « référence de l'artefact produit (version, asset…) »
 * (docs/04). C'est ce qui permet à l'idempotence par `inputHash` de RÉUTILISER un
 * artefact au lieu de le régénérer (docs/04 §1).
 */
export const artifactRefSchema = z
  .object({
    type: z.enum([
      "chapter_version",
      "asset",
      "export",
      "verdict",
      "compiled_prompts",
      "fact_batch",
      "identity_card",
      "bible",
      "brief_batch",
      "glossary",
      "artifact_test",
      "cover_design",
      "none",
    ]),
    /** Identifiants produits par l'étape. */
    ids: z.array(z.string()).default([]),
    /** Chemins de fichiers écrits, relatifs à la racine de données (docs/02 §4). */
    paths: z.array(z.string()).default([]),
    /** Contrôle d'intégrité de ce qui a été écrit (docs/18 §4). */
    checksums: z.record(z.string()).default({}),
  })
  .strict();
export type ArtifactRef = z.output<typeof artifactRefSchema>;

/**
 * `StepState.output` — la sortie BRUTE d'une étape, déjà validée (ADR-7, docs/06 §4).
 *
 * Le miroir est volontairement large, et c'est un choix, pas un renoncement : la charge utile
 * de cette colonne est la sortie d'UN des 57 gabarits, chacun ayant déjà SON schéma zod
 * (`PROMPT_OUTPUT_SCHEMAS`), appliqué par la passerelle avant que rien ne soit écrit. La
 * validation forte a donc lieu à la frontière, là où elle sert à quelque chose — refuser une
 * réponse de modèle non conforme.
 *
 * Redéclarer ici une union des 57 schémas produirait une seconde définition à maintenir, qui
 * divergerait au premier schéma modifié ; et un schéma plus permissif que la vraie union
 * donnerait l'illusion d'un contrôle qui n'existe pas. Ce qui est réellement garanti — et
 * donc ce qui est écrit — c'est que la valeur est du JSON sérialisable. `z.unknown()` aurait
 * laissé passer `undefined` et les valeurs cycliques, que `JSON.stringify` transforme en
 * `null` ou fait échouer à l'écriture.
 */
export const stepOutputSchema = jsonValueSchema;
export type StepOutput = z.output<typeof stepOutputSchema>;

/**
 * `PipelineRun.plan` — le DAG figé au lancement (docs/06 §1 : « un plan de run GÉNÉRÉ au
 * lancement à partir du moule + des options du livre »).
 *
 * Pourquoi le PERSISTER plutôt que le recalculer à chaque démarrage du worker : docs/06 §5
 * exige qu'après extinction de la machine « le DAG reprenne EXACTEMENT où il était, zéro
 * artefact dupliqué ». Un plan recalculé n'offre pas cette garantie — il suffit qu'entre
 * deux démarrages la config d'un moule ait été modifiée, ou qu'un seed ait tourné, pour que
 * le run reprenne sur une topologie différente de celle qu'il exécutait. Les `StepState`
 * existants pointeraient alors vers des étapes disparues, et surtout, `readySteps` ne saurait
 * plus quelles dépendances attendre : la table `StepState` ne porte AUCUNE arête.
 *
 * Le plan est donc un artefact du run, au même titre que le `PromptSnapshot` des prompts.
 */
export const runPlanStepSchema = z
  .object({
    /** Format de `StepState.stepKey` : `E3:chapitre:4` (docs/04). */
    key: z.string().min(1),
    dependsOn: z.array(z.string().min(1)).default([]),
    /**
     * Coût estimé, pour une barre de progression honnête (docs/06 §6). `.finite()` :
     * `JSON.stringify(Infinity)` vaut `null`, un coût infini disparaîtrait au passage en
     * base et fausserait la progression au lieu d'échouer.
     */
    cost: z.number().finite().nonnegative().default(1),
    /** Gabarit exécuté, quand l'étape en exécute un. */
    promptKey: z.string().min(1).optional(),
    /** File BullMQ d'exécution (docs/06 §4). */
    queue: z.enum(["llm", "render", "fabrication", "commands"]),
    chapterIndex: z.number().int().positive().optional(),
    locale: localeSchema.optional(),
    /** Étape sans appel LLM : assemblage, contrôle mécanique, fabrication. */
    mechanical: z.boolean().default(false),
    /** Attente humaine bloquante (CHECKPOINT-1 et checkpoint final, ADR-9). */
    humanGate: z.boolean().default(false),
  })
  .strict();
export type RunPlanStep = z.output<typeof runPlanStepSchema>;

export const runPlanSchema = z
  .object({
    steps: z.array(runPlanStepSchema).min(1),
    /** Nombre de chapitres retenu — c'est A1/A2 qui s'y plie (docs/06 §3). */
    chapterCount: z.number().int().positive(),
    /** Mots visés par chapitre, une fois les pièces fixes déduites. */
    wordsPerChapter: z.number().int().positive(),
    /** Nombre de visuels planifiés (ratio du moule, borné). */
    visualCount: z.number().int().nonnegative(),
    /** Clé de l'étape après laquelle le manuscrit FR est COMPLET et assemblé. */
    manuscriptCompleteKey: z.string().min(1),
  })
  .strict();
export type RunPlan = z.output<typeof runPlanSchema>;

/**
 * `PromptSnapshot.content` — « les 57 prompts compilés exacts + versions des gabarits »
 * (docs/04, docs/07 §4). Gel du PromptSet au lancement : un livre est toujours
 * re-générable et diagnosticable avec ses prompts d'époque.
 */
export const promptSnapshotContentSchema = z
  .object({
    frozenAt: z.string().datetime(),
    prompts: z
      .array(
        z
          .object({
            templateKey: z.string().min(1),
            templateVersion: z.number().int().min(1),
            model: modelIntentSchema,
            content: z.string().min(1),
            /** Votre édition manuelle prime et survit aux recompilations (docs/07 §1). */
            editedByUser: z.boolean().default(false),
          })
          .strict(),
      )
      .min(1),
    /** Rapport du juge des prompts, niveau 2 de VÉRIF-PROMPTS (docs/07 §4). */
    verification: z
      .object({
        linterPassed: z.boolean(),
        judgePassed: z.boolean(),
        corrections: z.array(z.string()).default([]),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PromptSnapshotContent = z.output<typeof promptSnapshotContentSchema>;

/** Commandes UI → worker (docs/02 §3, docs/04 `CommandQueue`). */
export const COMMAND_NAMES = [
  "start-run",
  "pause-run",
  "resume-run",
  "cancel-run",
  "retry-step",
  "regenerate-chapter",
  "approve-checkpoint",
  "arbitrate-verdict",
  "rebuild-exports",
  /**
   * Importer sa propre image de fond de couverture (docs/11 §3 : « import manuel drag &
   * drop »). Le Studio a déjà écrit le fichier, créé l'`Asset` et posé
   * `CoverDesign.chosenBgAssetId` : la commande demande au worker de RECOMPOSER la
   * couverture avec ce fond, puis de refabriquer les exports — « la re-fabrication ebook
   * après changement de couverture est un run partiel de 2 minutes » (docs/11 §3, docs/15 §1).
   */
  "import-cover-background",
  /**
   * Retirer une remarque de l'auteur (3.5-b). Elle disparaît du périmètre du run qui la
   * porte : les demandes SUIVANTES ne la contiennent plus. Rien n'est rejoué ni payé.
   */
  "remove-remark",
  /** Changer le plafond du dernier run d'un livre, total ou d'une langue (3.3-b b1, D-203 §4). */
  "set-cap",
] as const;
export const commandNameSchema = z.enum(COMMAND_NAMES);
export type CommandName = z.output<typeof commandNameSchema>;

/** `CommandQueue.payload` — le contenu d'une commande UI. */
export const commandPayloadSchema = z
  .object({
    command: commandNameSchema,
    bookId: z.string().optional(),
    runId: z.string().optional(),
    stepKey: z.string().optional(),
    chapterPosition: z.number().int().min(0).optional(),
    verdictId: z.string().optional(),
    /**
     * Édition visée. Un livre en porte plusieurs — une par langue (docs/12 §2) et une par
     * version — et une décision de point de contrôle qui ne dit pas laquelle est
     * inapplicable : le worker ne saurait quelle édition passer en « prêt ».
     */
    editionId: z.string().optional(),
    /**
     * `Asset` visé par la commande — aujourd'hui le fond de couverture importé
     * (`import-cover-background`).
     *
     * Il est OPTIONNEL et le gestionnaire l'exige lui-même, parce que la source de vérité
     * du fond retenu est `CoverDesign.chosenBgAssetId`, écrit par le Studio AVANT de poser
     * la commande. Le champ sert à recouper : une commande qui nomme un asset que le dessin
     * de couverture n'a pas retenu décrit un import à moitié fait, et il vaut mieux le dire
     * que recomposer sur un fond que personne n'a choisi.
     */
    assetId: z.string().optional(),
    /**
     * Pièces à reprendre, quand la décision est négative. docs/14 §2 : « vos notes
     * deviennent des consignes de réécriture CIBLÉE ». `.min(1)` sur le tableau : une
     * liste vide prétend cibler sans rien cibler, et relancerait le livre entier — du
     * quota dépensé là où personne ne l'a demandé.
     */
    targets: z.array(z.string().min(1)).min(1).optional(),
    /**
     * Ce que l'auteur refuse à CHECKPOINT-1 (3.5-b) : la promesse du livre ou son sommaire.
     * Absent = le sommaire (le cas le plus courant). Sans effet ailleurs.
     */
    partie: z.enum(["promesse", "sommaire"]).optional(),
    /** Plafond de dépense du run à créer (`start-run`), en dollars, décimal en texte (D-203 §3). */
    maxCostUsd: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,2})?$/)
      .optional(),
    /** `set-cap` : nouveau plafond TOTAL du livre, en dollars. */
    totalUsd: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,2})?$/)
      .optional(),
    /** `set-cap` : la langue dont on change le plafond (avec `capUsd`). */
    langue: z.string().min(2).max(12).optional(),
    capUsd: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,2})?$/)
      .optional(),
    /** Remarque visée par `remove-remark`. */
    remarqueId: z.string().min(1).max(100).optional(),
    /** Décision d'arbitrage humain (docs/08 §2 : aucun abaissement de seuil). */
    decision: z.enum(["accept", "reject", "rewrite"]).optional(),
    note: z.string().optional(),
    /**
     * Type de run demandé, pour `start-run` (docs/15 §1 : le menu « Mettre à jour »).
     *
     * Sans ce champ, l'UI ne pouvait demander qu'un run complet : les sept mises à jour
     * partielles n'avaient aucun moyen d'être déclenchées, alors que c'est tout l'objet du
     * lot 9. Absent = `full`, le comportement d'origine.
     */
    runKind: runKindSchema.optional(),
    /** Périmètre de la mise à jour (chapitres, figures, artefacts, langues, motif). */
    scope: runScopeSchema.partial().optional(),
  })
  .strict();
export type CommandPayload = z.output<typeof commandPayloadSchema>;

/** `AppEvent.data` — contexte structuré d'un événement de journal (docs/18 §3). */
export const appEventDataSchema = z
  .object({
    runId: z.string().optional(),
    bookId: z.string().optional(),
    stepKey: z.string().optional(),
    /**
     * Statut de l'étape au moment de la transition. docs/06 §6 : chaque transition publie
     * `{runId, stepKey, status, progress, message}`. `message` a sa propre colonne
     * (`AppEvent.message`) ; `status` n'en avait aucune et le schéma étant `.strict()`,
     * journaliser une transition ÉCHOUAIT à la validation — le journal de docs/18 §3
     * serait resté vide de l'essentiel.
     */
    status: stepStatusSchema.optional(),
    /** Progression globale pondérée par coût estimé (docs/06 §6). */
    progress: z.number().min(0).max(1).optional(),
    durationMs: z.number().int().min(0).optional(),
    error: z.string().optional(),
    /** Détails libres — jamais de secret : le logger rédige (docs/18 §1). */
    details: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  })
  .strict();
export type AppEventData = z.output<typeof appEventDataSchema>;
