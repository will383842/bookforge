/**
 * Files BullMQ (docs/06 §4).
 *
 * « Files : `llm` (concurrence 1-2 — doc 05), `render` (schémas/graphiques/PDF,
 * concurrence 4), `fabrication` (1), `commands` (UI). »
 *
 * Le point important n'est pas le nombre de files mais ce qu'il PROTÈGE : la file `llm`
 * sérialise les appels au quota (ADR-10), tandis que `render` peut paralléliser librement
 * puisqu'elle ne consomme que du CPU local. Confondre les deux, c'est soit gaspiller du
 * temps, soit contourner le quota.
 */

import { SERVICE_PORTS } from "@bookforge/shared";

export const QUEUE_NAMES = ["llm", "render", "fabrication", "commands"] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

/**
 * Concurrence par file. Celle de `llm` est un PLAFOND DE CONFORMITÉ, pas un réglage de
 * performance : la passerelle sérialise déjà, et cette valeur ne doit jamais la contredire.
 */
export const QUEUE_CONCURRENCY: Readonly<Record<QueueName, number>> = Object.freeze({
  llm: 1,
  render: 4,
  fabrication: 1,
  commands: 1,
});

/** URL Redis, depuis l'environnement ou le port décalé de docker-compose (D-006). */
export function redisUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.REDIS_URL?.trim() || `redis://localhost:${SERVICE_PORTS.redis}`;
}

/**
 * Options de job communes. `removeOnComplete: false` est délibéré : docs/06 §6 veut une
 * timeline consultable, et un job effacé dès sa réussite ne raconte plus rien. Les échecs
 * sont conservés sans limite — ce sont eux qu'on vient lire.
 */
export const DEFAULT_JOB_OPTIONS = Object.freeze({
  // La passerelle gère elle-même ses 3 tentatives (docs/05 §4) : re-tenter ici aussi
  // multiplierait les appels réellement payés. Une seule tentative côté file.
  attempts: 1,
  removeOnComplete: false,
  removeOnFail: false,
});
