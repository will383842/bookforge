/**
 * Événements de progression (docs/06 §6, docs/02 §3).
 *
 * « Chaque transition publie `{runId, stepKey, status, progress, message}` → websocket →
 * timeline UI. » Le worker héberge lui-même le serveur WebSocket sur le port 4781 : Next.js
 * App Router ne peut pas héberger de serveur ws, et c'est une décision ferme de docs/02 §3.
 */

import { z } from "zod";
import { runStatusSchema, stepStatusSchema } from "@bookforge/shared";

/**
 * Événement de progression. Il est validé par zod avant publication : c'est une frontière
 * (il traverse Redis puis un WebSocket vers un autre processus), et un événement malformé
 * casserait la timeline sans qu'on sache d'où il vient.
 */
export const progressEventSchema = z
  .object({
    runId: z.string().min(1),
    stepKey: z.string().min(1).optional(),
    /** Statut de l'étape, quand l'événement en concerne une. */
    stepStatus: stepStatusSchema.optional(),
    /** Statut du run, quand l'événement concerne le run lui-même. */
    runStatus: runStatusSchema.optional(),
    /** Progression pondérée, entre 0 et 1 (docs/06 §6). */
    progress: z.number().finite().min(0).max(1),
    message: z.string().default(""),
    /** Heure de reprise estimée, en pause quota (docs/05 §3). */
    retryAt: z.string().datetime({ offset: true }).optional(),
    emittedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type ProgressEvent = z.output<typeof progressEventSchema>;

/** Canal Redis de publication. Un seul : l'UI filtre par `runId`. */
export const PROGRESS_CHANNEL = "bookforge:progress";

/**
 * Construit un événement valide ou LÈVE. Publier un événement invalide serait pire que ne
 * rien publier : la timeline afficherait une progression fausse, et docs/06 §6 exige
 * précisément une barre honnête.
 */
export function buildProgressEvent(input: {
  runId: string;
  stepKey?: string;
  stepStatus?: ProgressEvent["stepStatus"];
  runStatus?: ProgressEvent["runStatus"];
  progress: number;
  message?: string;
  retryAt?: Date;
  now?: Date;
}): ProgressEvent {
  return progressEventSchema.parse({
    runId: input.runId,
    stepKey: input.stepKey,
    stepStatus: input.stepStatus,
    runStatus: input.runStatus,
    // Borné explicitement : un arrondi flottant à 1.0000000002 ferait échouer la validation
    // au pire moment — juste à la fin d'un run réussi.
    progress: Math.min(1, Math.max(0, input.progress)),
    message: input.message ?? "",
    retryAt: input.retryAt?.toISOString(),
    emittedAt: (input.now ?? new Date()).toISOString(),
  });
}

/**
 * Traite un message BRUT reçu du canal Redis, et NE LÈVE JAMAIS.
 *
 * Cette fonction existe parce que son absence a tué le worker. Le handler faisait
 * `safeParse(JSON.parse(raw))` : le `safeParse` protégeait du mauvais schéma, mais le
 * `JSON.parse` était dehors — un seul octet non-JSON publié sur le canal levait une
 * SyntaxError non rattrapée dans un listener ioredis, et le processus entier mourait.
 * Prouvé par reproduction le 2026-08-09 : `redis-cli PUBLISH bookforge:progress "{"`,
 * worker mort, port 4781 fermé, zéro trace.
 *
 * Un canal Redis est une frontière au même titre qu'une requête HTTP : n'importe quel
 * processus de la machine peut y écrire. Ce qui en arrive se valide en entier — la SYNTAXE
 * comme le schéma — et l'invalide se journalise puis s'ignore.
 */
export function traiterMessageDeProgression(
  raw: string,
  diffuser: (event: ProgressEvent) => void,
  journal: { warn: (data: object, message: string) => void },
): void {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    journal.warn(
      { brut: raw.slice(0, 200) },
      "événement de progression illisible (non-JSON), ignoré",
    );
    return;
  }
  const parsed = progressEventSchema.safeParse(json);
  // Un événement malformé est ignoré et JOURNALISÉ : le laisser passer afficherait une
  // progression fausse dans la timeline (docs/06 §6).
  if (parsed.success) diffuser(parsed.data);
  else journal.warn({ issues: parsed.error.issues }, "événement de progression invalide, ignoré");
}
