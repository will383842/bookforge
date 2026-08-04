/**
 * Quotas Claude Max — « le cœur du module » (docs/05 §3).
 *
 * Réalité assumée (docs/19 R1) : l'abonnement a des fenêtres d'usage et des limites
 * hebdomadaires, et un livre complet en consomme beaucoup. Le pipeline doit vivre AVEC :
 * détecter la limite, publier `quota_exhausted`, passer le run en `paused_quota` et
 * planifier seul la reprise (15 → 30 → 60 min). Aucune intervention humaine.
 */

/** Progression de reprise, en minutes (docs/05 §3). */
export const QUOTA_BACKOFF_MINUTES = [15, 30, 60] as const;

/**
 * Signatures d'une limite d'abonnement atteinte. La liste est volontairement étroite :
 * confondre une panne réseau avec un quota mettrait un run en pause un quart d'heure pour
 * rien, et l'inverse déclencherait trois relances immédiates — du martèlement, que
 * l'ADR-10 interdit explicitement.
 */
const QUOTA_SIGNATURES = [
  "usage limit",
  "rate_limit",
  "rate limit",
  "quota exceeded",
  "quota_exceeded",
  "too many requests",
  "limit has been reached",
  "limit reached",
];

/**
 * Le code 429 est reconnu par MOTIF ANCRÉ, jamais en sous-chaîne libre. `"429"` nu matchait
 * `req_0114293ab` ou `502 Bad Gateway 4290` : un identifiant de requête suffisait à faire
 * passer une panne réseau de deux secondes pour une limite d'abonnement, et le run
 * s'arrêtait un quart d'heure en affichant une raison fausse.
 */
const QUOTA_STATUS = /\b429\b/;

function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "";
}

/** Vrai si l'erreur dit « limite d'abonnement atteinte ». Ne lève jamais. */
export function isQuotaExhausted(error: unknown): boolean {
  const text = messageOf(error).toLowerCase();
  if (!text) return false;
  if (QUOTA_STATUS.test(text)) return true;
  return QUOTA_SIGNATURES.some((signature) => text.includes(signature));
}

/**
 * Délai avant la prochaine tentative, en millisecondes.
 *
 * PLAFONNÉ à 60 minutes : une exponentielle sans plafond finirait par attendre des jours et
 * le run passerait pour mort. Le doc s'arrête à 60, la reprise reste horaire.
 */
export function quotaDelayMs(attempt: number): number {
  // `Infinity` donne le délai le PLUS LONG, pas le plus court : traiter « rang infini »
  // comme un rang nul aurait été l'inverse de l'intention.
  const rank = Number.isNaN(attempt)
    ? 0
    : attempt === Number.POSITIVE_INFINITY
      ? QUOTA_BACKOFF_MINUTES.length - 1
      : Math.max(0, Math.trunc(attempt));
  const index = Math.min(rank, QUOTA_BACKOFF_MINUTES.length - 1);
  return QUOTA_BACKOFF_MINUTES[index]! * 60_000;
}

/** Heure absolue de reprise — c'est elle que l'UI affiche (« reprise ~HH:MM »). */
export function quotaRetryAt(now: Date, attempt: number): Date {
  return new Date(now.getTime() + quotaDelayMs(attempt));
}

/**
 * Heure de réinitialisation ANNONCÉE par le service, si elle figure dans le message.
 *
 * docs/05 §3 dit « avec l'heure de reprise estimée SI CONNUE » : quand le service annonce
 * lui-même la fin de la fenêtre, l'attendre vaut mieux que réessayer à l'aveugle dans
 * 15 minutes — la tentative échouerait et ferait repartir la progression pour rien.
 * Une heure déjà passée est ignorée : elle ferait boucler la reprise immédiatement.
 */
export function parseResetHint(message: string, now: Date): Date | undefined {
  const match = /resets?\s+at\s+(\S+)/i.exec(message);
  if (!match?.[1]) return undefined;
  const parsed = new Date(match[1]);
  if (Number.isNaN(parsed.getTime())) return undefined;
  if (parsed.getTime() <= now.getTime()) return undefined;

  // PLAFOND. `new Date("2027")` est une date valide : sans borne, un message tronqué
  // mettait le run en pause pour CINQ MOIS, et `resets at 9999` pour huit mille ans. Le
  // plafond de `quotaDelayMs` (60 min) était soigneusement justifié puis contourné ici même.
  // Sept jours couvre la plus longue fenêtre réelle (limite hebdomadaire, docs/19 R1) ;
  // au-delà, c'est un artefact d'analyse, et on retombe sur la progression aveugle.
  if (parsed.getTime() - now.getTime() > MAX_RESET_HINT_MS) return undefined;
  return parsed;
}

/** Sept jours : la plus longue fenêtre d'abonnement plausible (limite hebdomadaire). */
export const MAX_RESET_HINT_MS = 7 * 24 * 60 * 60_000;
