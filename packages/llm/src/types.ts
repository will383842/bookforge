/**
 * Contrat de la passerelle LLM (docs/05 §1) — l'INTERFACE est le contrat, pas
 * l'implémentation. Le reste du système ne connaît que `LlmGateway` : `ClaudeMaxGateway`
 * (production, ADR-2), `MockGateway` (tests et dev, ADR-8) et `ApiKeyGateway` (repli
 * ADR-10) sont interchangeables sans qu'une ligne appelante ne bouge.
 */

import type { ZodTypeAny } from "zod";
import type { ModelIntent } from "@bookforge/shared";
import type { MotifGarde } from "./garde";

/** Outillage autorisé pour un appel. Recherche UNIQUEMENT (docs/05 §1). */
export const LLM_TOOLS = ["web_search"] as const;
export type LlmTool = (typeof LLM_TOOLS)[number];

/** Pièce jointe image — juges multimodaux, J11 (docs/05 §1, lot 5). */
export interface LlmAttachment {
  type: "image";
  path: string;
}

/**
 * Métadonnées d'un appel. `runId` ABSENT n'est pas un oubli : c'est le cas nominal des
 * appels HORS-RUN — édition interactive, `calibrate`, analyse de narrateur, suggestions du
 * wizard (docs/05 §1). Ils doivent passer et être journalisés sans `PipelineRun`, ce que
 * permet le découplage de `LlmCall` en base (docs/04, ADR-7).
 */
export interface LlmMeta {
  runId?: string;
  stepKey?: string;
  /** Langue de l'étape (`fr`, `en`…), écrite dans la ligne de journal (2.4-b). */
  language?: string;
  /** Contexte humain, écrit dans le journal : à quoi servait cet appel. */
  context: string;
}

export interface LlmRequest {
  /** Clé du gabarit appelé, ex. `E3-redacteur-chapitre` (docs/07 §1). */
  promptKey: string;
  /** Prompt spécialisé du livre, déjà compilé (docs/07). */
  compiled: string;
  /** INTENTION de modèle — la passerelle résout vers le modèle réel (docs/05 §3). */
  model: ModelIntent;
  /** Sortie structurée exigée : la réponse est validée avant d'être rendue. */
  outputSchema: ZodTypeAny;
  tools?: LlmTool[];
  attachments?: LlmAttachment[];
  meta: LlmMeta;
  /**
   * Priorité dans la file (docs/05 §3). `interactive` double les gros travaux de fond
   * pour que l'outil reste agréable pendant qu'un livre se génère.
   */
  priority?: LlmPriority;
  /**
   * Profondeur de délibération demandée au modèle (SDK `effort`). Absent = défaut du
   * modèle. Posé à `medium` par les passes de réécriture : un travail d exécution qui a
   * pensé 30 minutes (W1, 2026-08-11) n exécutait plus rien.
   */
  effort?: "low" | "medium" | "high";
}

export const LLM_PRIORITIES = ["interactive", "background"] as const;
export type LlmPriority = (typeof LLM_PRIORITIES)[number];

/**
 * Jetons d'un appel, SÉPARÉS (transport API facturée). L'écriture en base et le plafond de
 * dépense sont l'affaire d'une autre tâche : ici on ne fait que les remonter, y compris quand
 * l'appel finit en refus, en réponse vide ou en réponse coupée — ces appels sont payés aussi.
 */
export interface LlmTokens {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  /** Modèle renvoyé par le service pour cet appel. */
  model?: string;
  /** Compte facturé : « A », « B » ou « C » (jamais la clé). */
  compte?: string;
  /**
   * Vrai si la sortie (ou une partie) est ESTIMÉE au nombre de caractères reçus : flux coupé
   * avant que le service ne donne son compte. Absent = chiffres du service.
   */
  sortieEstimee?: true;
}

/** Consommation mesurée d'un appel — alimente le modèle de coût du wizard (docs/05 §3). */
export interface LlmUsage extends Partial<LlmTokens> {
  durationMs: number;
  /** Total historique (entrée + sortie) — conservé tel quel pour ne rien casser. Approximation : le SDK ne rend pas toujours un compte exact. */
  approxTokens?: number;
  /** Modèle RÉELLEMENT utilisé, repli compris (docs/05 §3). */
  resolvedModel: string;
  /** Vrai si le modèle demandé n'était pas disponible : repli déclaré ET journalisé. */
  fellBack: boolean;
  /** Nombre de relances pour non-conformité au schéma (0 ou 1, docs/05 §2). */
  schemaRetries: number;
  /** Nombre de relances réseau (0 à 3, docs/05 §4). */
  networkRetries: number;
}

/**
 * Résultat d'un appel. `Result` explicite plutôt qu'exception : la machine à états doit
 * pouvoir DISTINGUER les échecs (docs/05 §2 « échec typé remonté ») pour décider
 * elle-même entre pause, reprise et abandon — une exception les aplatirait tous.
 */
export type LlmResult<T = unknown> =
  { ok: true; data: T; usage: LlmUsage } | { ok: false; failure: LlmFailure; usage: LlmUsage };

export const LLM_FAILURE_KINDS = [
  /** Sortie non conforme au schéma après la relance unique (docs/05 §2). */
  "schema_error",
  /** Quota Max atteint : le run passe en `paused_quota` (docs/05 §3). */
  "quota_exhausted",
  /** Délai dépassé pour cet appel (docs/05 §4). */
  "timeout",
  /** Erreur transitoire après 3 tentatives (docs/05 §4). */
  "network_error",
  /** Refus ou erreur non rattrapable de la passerelle. */
  "refused",
] as const;
export type LlmFailureKind = (typeof LLM_FAILURE_KINDS)[number];

export interface LlmFailure {
  kind: LlmFailureKind;
  message: string;
  /**
   * Heure estimée de reprise, quand elle est connue (`quota_exhausted` seulement).
   * L'UI affiche « en pause quota — reprise automatique ~HH:MM » (docs/05 §3).
   */
  retryAt?: Date;
  /**
   * Motif d'un refus de la garde d'argent (`quota_exhausted` seulement). Le `kind` reste
   * `quota_exhausted` : c'est le seul genre que les appelants savent mettre en pause sans
   * perdre de tentative.
   */
  motif?: MotifGarde;
}

/** L'interface unique de docs/05 §1. */
export interface LlmGateway {
  run<T = unknown>(request: LlmRequest): Promise<LlmResult<T>>;
}

/**
 * Valeurs de `LlmCall.outcome` en base (docs/04). Le journal distingue une relance de
 * schéma d'un échec sec : c'est ce qui rend les prompts améliorables (ADR-7).
 */
export const LLM_OUTCOMES = ["ok", "schema_retry", "error", "quota_paused"] as const;
export type LlmOutcome = (typeof LLM_OUTCOMES)[number];
