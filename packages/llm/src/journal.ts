/**
 * Journalisation des appels (ADR-7 : « traçabilité totale »).
 *
 * docs/05 §2 : « chaque appel écrit une ligne `LlmCall` complète AVANT de retourner ».
 * Le « avant » compte : un appel qui échoue est journalisé lui aussi. Les échecs sont
 * précisément ce qu'on veut diagnostiquer — une traçabilité qui ne garde que les succès
 * ment sur ce qui s'est passé.
 *
 * `LlmCall` est le seul modèle découplé des clés étrangères (docs/04) : c'est ce qui rend
 * possible la journalisation des appels HORS-RUN (`runId` absent, docs/05 §1).
 */

import type { LlmOutcome } from "./types";

export interface LlmCallRecord {
  runId?: string;
  stepKey?: string;
  promptKey: string;
  /** Modèle RÉELLEMENT utilisé, repli compris. */
  model: string;
  /** Prompt complet envoyé (docs/04 `LlmCall.request`). */
  request: string;
  response: string;
  durationMs: number;
  approxTokens?: number;
  /** Mode d'appel (`api` ou `forfait`). Absent = non mesuré. */
  mode?: string;
  /** Compte facturé : `A`, `B` ou `C`. Jamais la clé, ni un extrait de clé. */
  compte?: string;
  language?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  /** Coût en dollars, en CHAÎNE décimale exacte (« 0.000123 ») : jamais un flottant. */
  costUsd?: string;
  outcome: LlmOutcome;
}

const MODES_CONNUS = new Set(["api", "forfait"]);
const COMPTES_CONNUS = new Set(["A", "B", "C"]);
const LANGUE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const MONTANT = /^\d{1,6}(\.\d{1,6})?$/;

/**
 * Nul veut dire « non mesuré », jamais 0 : une valeur absente ou invalide devient `null`.
 * Le compte et le mode sont une liste FERMÉE — une clé collée là par erreur ne part pas en
 * base, elle devient `null`.
 */
const dans = (v: string | undefined, permis: Set<string>): string | null =>
  v !== undefined && permis.has(v) ? v : null;
const entier = (v: number | undefined): number | null =>
  v !== undefined && Number.isInteger(v) && v >= 0 ? v : null;

/**
 * Écriture d'une ligne de journal. Injectable : la passerelle ne dépend pas d'un client
 * Prisma concret, ce qui la garde testable sans base (docs/02 §2 — `packages/llm` ne fait
 * « pas d'accès base directe hors journalisation »).
 */
export type LlmJournal = (record: LlmCallRecord) => Promise<void>;

/** Journal qui n'écrit rien — mode mock et tests unitaires. */
export const noopJournal: LlmJournal = () => Promise.resolve();

/**
 * Journal Prisma. Le type est structurel plutôt qu'importé de `@prisma/client` : il évite
 * un couplage dur pour une seule table, et laisse `packages/llm` testable sans base.
 */
export interface LlmCallWriter {
  llmCall: {
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
  };
}

export function createPrismaJournal(client: LlmCallWriter): LlmJournal {
  return async (record) => {
    await client.llmCall.create({
      data: {
        runId: record.runId ?? null,
        stepKey: record.stepKey ?? null,
        promptKey: record.promptKey,
        model: record.model,
        request: record.request,
        response: record.response,
        durationMs: record.durationMs,
        approxTokens: record.approxTokens ?? null,
        mode: dans(record.mode, MODES_CONNUS),
        compte: dans(record.compte, COMPTES_CONNUS),
        language:
          record.language !== undefined && LANGUE.test(record.language) ? record.language : null,
        inputTokens: entier(record.inputTokens),
        outputTokens: entier(record.outputTokens),
        cacheTokens: entier(record.cacheTokens),
        costUsd:
          record.costUsd !== undefined && MONTANT.test(record.costUsd) ? record.costUsd : null,
        outcome: record.outcome,
      },
    });
  };
}

/**
 * Enveloppe un journal pour qu'une panne d'écriture ne fasse JAMAIS échouer un appel déjà
 * réussi : perdre une ligne de journal est regrettable, perdre un chapitre déjà payé en
 * quota le serait beaucoup plus (docs/19 R1 — « rien n'est payé deux fois »).
 */
export function tolerantJournal(
  journal: LlmJournal,
  onError?: (error: unknown) => void,
): LlmJournal {
  return async (record) => {
    try {
      await journal(record);
    } catch (error) {
      onError?.(error);
    }
  };
}
