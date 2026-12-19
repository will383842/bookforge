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
  /** Jetons écrits dans le cache de consigne. */
  cacheWriteTokens?: number;
  /** Jetons relus depuis le cache de consigne. */
  cacheReadTokens?: number;
  /**
   * Coût MESURÉ en dollars, en CHAÎNE décimale (« 0.000123 » ou « 1e-7 ») : jamais un
   * flottant. Arrondi VERS LE HAUT à 9 décimales, en décimal exact.
   */
  costUsd?: string;
  /** Réserve posée avant l'appel : distincte de la mesure (calcul à la tâche 2.4). */
  reservedUsd?: string;
  outcome: LlmOutcome;
}

const MODES_CONNUS = new Set(["api", "forfait"]);
const COMPTES_CONNUS = new Set(["A", "B", "C"]);

/**
 * Code de langue BCP 47 STRICT : langue (2-3 lettres), écriture facultative (4 lettres),
 * région facultative (2 lettres ou 3 chiffres), variantes facultatives. Un mot comme
 * `sk-ant-api03-ABC` (une clé collée là par erreur) n'y entre pas.
 */
const LANGUE =
  /^[a-z]{2,3}(-[A-Za-z]{4})?(-([A-Za-z]{2}|\d{3}))?(-([A-Za-z0-9]{5,8}|\d[A-Za-z0-9]{3}))*$/;

/** Plus grand entier accepté par une colonne `INTEGER` de PostgreSQL. */
const ENTIER_MAX = 2_147_483_647;

/** `Decimal(18,9)` : 9 chiffres avant la virgule, 9 après. */
const DECIMALES = 9;
const MONTANT_MAX_UNITES = 10n ** 18n - 1n;
const DECIMAL_TEXTE = /^(\d{1,40})(?:\.(\d{1,60}))?(?:[eE]([+-]?\d{1,4}))?$/;

/**
 * Convertit une chaîne décimale ou exponentielle en chaîne à 9 décimales, arrondie VERS LE
 * HAUT, sans aucun flottant (BigInt). `null` si la valeur est invalide, négative ou trop
 * grande pour `Decimal(18,9)`.
 */
export function arrondirMontantUsd(brut: string): string | null {
  const m = DECIMAL_TEXTE.exec(brut.trim());
  if (m === null) return null;
  const entiere = m[1] ?? "";
  const fraction = m[2] ?? "";
  const exposant = Number(m[3] ?? "0");
  // mantisse × 10^(exposant - |fraction|), puis passage à l'unité 10^-9.
  const mantisse = BigInt(entiere + fraction);
  const decalage = exposant - fraction.length + DECIMALES;
  let unites: bigint;
  if (decalage >= 0) {
    unites = mantisse * 10n ** BigInt(decalage);
  } else {
    const diviseur = 10n ** BigInt(-decalage);
    unites = mantisse / diviseur + (mantisse % diviseur === 0n ? 0n : 1n);
  }
  if (unites > MONTANT_MAX_UNITES) return null;
  const texte = unites.toString().padStart(DECIMALES + 1, "0");
  const partieEntiere = texte.slice(0, -DECIMALES);
  const partieFraction = texte.slice(-DECIMALES).replace(/0+$/, "");
  return partieFraction === "" ? partieEntiere : `${partieEntiere}.${partieFraction}`;
}

/** Avertissement sans contenu privé : jamais la valeur reçue, seulement le nom du champ. */
export type AvertissementJournal = (message: string) => void;

/**
 * Nul veut dire « non mesuré », jamais 0 : une valeur absente ou invalide devient `null`.
 * Le compte et le mode sont une liste FERMÉE — une clé collée là par erreur ne part pas en
 * base, elle devient `null`.
 */
const dans = (v: string | undefined, permis: Set<string>): string | null =>
  v !== undefined && permis.has(v) ? v : null;
const entier = (v: number | undefined): number | null =>
  v !== undefined && Number.isInteger(v) && v >= 0 && v <= ENTIER_MAX ? v : null;

/**
 * Montant : absent = `null` (non mesuré). Présent mais invalide, négatif ou trop grand =
 * `null` (non mesuré, jamais 0 : un zéro passerait pour un appel gratuit) ET avertissement
 * explicite : une dépense n'est jamais effacée en silence.
 */
function montant(
  champ: string,
  v: string | undefined,
  avertir: AvertissementJournal | undefined,
): string | null {
  if (v === undefined) return null;
  const arrondi = arrondirMontantUsd(v);
  if (arrondi !== null) return arrondi;
  avertir?.(
    `Journal : montant « ${champ} » invalide, négatif ou trop grand — enregistré comme non mesuré, à vérifier.`,
  );
  return null;
}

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

export function createPrismaJournal(
  client: LlmCallWriter,
  avertir?: AvertissementJournal,
): LlmJournal {
  return async (record) => {
    const langueValide = record.language !== undefined && LANGUE.test(record.language);
    if (record.language !== undefined && !langueValide) {
      avertir?.("Journal : code de langue invalide — enregistré comme non mesuré.");
    }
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
        language: langueValide ? (record.language ?? null) : null,
        inputTokens: entier(record.inputTokens),
        outputTokens: entier(record.outputTokens),
        cacheWriteTokens: entier(record.cacheWriteTokens),
        cacheReadTokens: entier(record.cacheReadTokens),
        costUsd: montant("costUsd", record.costUsd, avertir),
        reservedUsd: montant("reservedUsd", record.reservedUsd, avertir),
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
