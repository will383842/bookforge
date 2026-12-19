/**
 * Quotas Claude Max — « le cœur du module » (docs/05 §3).
 *
 * Réalité assumée (docs/19 R1) : l'abonnement a des fenêtres d'usage et des limites
 * hebdomadaires, et un livre complet en consomme beaucoup. Le pipeline doit vivre AVEC :
 * détecter la limite, publier `quota_exhausted`, passer le run en `paused_quota` et
 * planifier seul la reprise (15 → 30 → 60 min). Aucune intervention humaine.
 */

import { statutHttp } from "./retry";

/** Progression de reprise, en minutes (docs/05 §3). */
export const QUOTA_BACKOFF_MINUTES = [15, 30, 60] as const;

/**
 * Signatures d'une limite d'abonnement atteinte. La liste est volontairement étroite :
 * confondre une panne réseau avec un quota mettrait un run en pause un quart d'heure pour
 * rien, et l'inverse déclencherait trois relances immédiates — du martèlement, que
 * l'ADR-10 interdit explicitement.
 *
 * **Des MOTIFS ANCRÉS, plus des sous-chaînes.** Le 2026-08-12, un run de 126 étapes est
 * mort parce que Claude Code annonce « You've hit your weekly limit », et qu'aucune des
 * huit sous-chaînes d'alors ne connaissait cette phrase : « usage limit » ne couvre pas
 * « weekly limit », et « limit reached » ne couvre pas « limit · resets ». Symétriquement,
 * « rate limit » en sous-chaîne libre matchait « rate limiter disabled ». Les deux défauts
 * ont la même cause — comparer des morceaux de mots — et la même correction.
 *
 * Ce qui qualifie une limite d'ABONNEMENT, et pas n'importe quelle borne : le mot `limit`
 * y est qualifié par une fenêtre (`usage`, `weekly`, `5-hour`…) ou par un possessif
 * (`hit your limit`). Sans cette exigence, `max_tokens limit is 8192` et `Character limit
 * exceeded` — des erreurs DÉFINITIVES — mettraient le run en pause à attendre une fenêtre
 * qui ne rouvrira jamais.
 */
const QUOTA_SIGNATURES = [
  /** Fenêtres nommées : « usage limit », « weekly limit », « 5-hour limit ». */
  /\b(?:usage|weekly|daily|monthly|hourly|session|\d+-hour)\s+limit\b/,
  /** Possessif : « you've hit your limit », avec ou sans qualificatif intercalé. */
  /\bhit your(?:\s+\S+)?\s+limit\b/,
  /** « limit reached » / « limit has been reached » — la formulation historique. */
  /\blimit (?:has been |was )?reached\b/,
  /**
   * `rate limit` / `rate_limit_error`, mais JAMAIS `rate limiter`. Le suffixe `_error` est
   * admis explicitement parce que `_` est un caractère de mot : sans lui, la frontière
   * `\b` refuserait `rate_limit_error`, la formulation la plus courante de l'API.
   */
  /\brate[ _-]?limit(?:_error)?\b/,
  /\bquota[ _]exceeded\b/,
  /\btoo many requests\b/,
];

/** Les signatures qui nomment une FENÊTRE d'abonnement (ni débit, ni code HTTP). */
const QUOTA_SIGNATURES_FENETRE = [
  QUOTA_SIGNATURES[0]!,
  QUOTA_SIGNATURES[1]!,
  QUOTA_SIGNATURES[2]!,
  QUOTA_SIGNATURES[4]!,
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
  if (typeof error === "object" && error !== null) {
    // Toutes les clés d'API sont écartées (`cles-anthropic.ts`) : c'est un quota, par la
    // voie déjà utilisée pour Claude Max — le livre passe en pause, sans perdre de tentative.
    if ((error as { toutesEpuisees?: unknown }).toutesEpuisees === true) return true;
    // Un 429 STRUCTURÉ (SDK de l'API) est une limitation de débit : on attend et on réessaie
    // la même clé. Le prendre pour un quota mettait le livre en pause d'un quart d'heure.
    // Mais en mode forfait, la fin de quota PEUT arriver sous un 429 avec le texte qui la dit
    // (« hit your weekly limit ») : seules les signatures de FENÊTRE comptent alors, jamais le
    // « 429 » lui-même ni « rate limit » / « too many requests », qui sont la limitation de débit.
    if (statutHttp(error) === 429) {
      const texte = messageOf(error).toLowerCase();
      return texte !== "" && QUOTA_SIGNATURES_FENETRE.some((signature) => signature.test(texte));
    }
  }
  const text = messageOf(error).toLowerCase();
  if (!text) return false;
  if (QUOTA_STATUS.test(text)) return true;
  return QUOTA_SIGNATURES.some((signature) => signature.test(text));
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
  const parsed = lireHeureLocaleAnnoncee(message, now) ?? lireHeureIso(message);
  if (parsed === undefined || Number.isNaN(parsed.getTime())) return undefined;
  if (parsed.getTime() <= now.getTime()) return undefined;

  // PLAFOND. `new Date("2027")` est une date valide : sans borne, un message tronqué
  // mettait le run en pause pour CINQ MOIS, et `resets at 9999` pour huit mille ans. Le
  // plafond de `quotaDelayMs` (60 min) était soigneusement justifié puis contourné ici même.
  // Sept jours couvre la plus longue fenêtre réelle (limite hebdomadaire, docs/19 R1) ;
  // au-delà, c'est un artefact d'analyse, et on retombe sur la progression aveugle.
  if (parsed.getTime() - now.getTime() > MAX_RESET_HINT_MS) return undefined;
  return parsed;
}

/** « resets at <ISO> » — la forme que rend l'API, lisible par `Date` telle quelle. */
function lireHeureIso(message: string): Date | undefined {
  const match = /resets?\s+at\s+(\S+)/i.exec(message);
  if (!match?.[1]) return undefined;
  return new Date(match[1]);
}

const MOIS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * « resets Aug 15, 9pm (Europe/Paris) » — la forme que rend CLAUDE CODE.
 *
 * Rien de commun avec l'ISO : pas de « at », un mois en toutes lettres, une heure en 12 h,
 * un fuseau nommé entre parenthèses, et surtout **aucune année**. `new Date` ne sait pas
 * la lire, et c'est ce silence qui a coûté trois jours de reprise à l'aveugle au run du
 * 2026-08-12 — soixante appels refusés, un par heure, jusqu'à la vraie réouverture.
 *
 * L'année manquante est déduite : celle d'aujourd'hui, ou la suivante si la date est déjà
 * passée. Le plafond de sept jours de `parseResetHint` écarte ensuite tout ce que cette
 * déduction pourrait rendre d'absurde — c'est lui qui rend la déduction sans danger.
 */
function lireHeureLocaleAnnoncee(message: string, now: Date): Date | undefined {
  const match =
    /resets?\s+(?:at\s+)?([A-Za-z]{3,})\w*\s+(\d{1,2})\s*,?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([A-Za-z_]+\/[A-Za-z_+-]+)\)/i.exec(
      message,
    );
  if (!match) return undefined;

  const mois = MOIS.indexOf(match[1]!.slice(0, 3).toLowerCase());
  if (mois < 0) return undefined;

  const jour = Number(match[2]);
  const minutes = match[4] === undefined ? 0 : Number(match[4]);
  const heure12 = Number(match[3]);
  if (heure12 < 1 || heure12 > 12 || minutes > 59) return undefined;
  // 12am = minuit, 12pm = midi : le seul cas où « +12 » est faux dans les deux sens.
  const midi = match[5]!.toLowerCase() === "pm";
  const heure = heure12 === 12 ? (midi ? 12 : 0) : midi ? heure12 + 12 : heure12;

  const fuseau = match[6]!;
  for (const annee of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    const instant = instantDansFuseau(annee, mois, jour, heure, minutes, fuseau);
    if (instant === undefined) return undefined;
    if (instant.getTime() > now.getTime()) return instant;
  }
  return undefined;
}

/**
 * L'instant UTC d'une heure de MUR dans un fuseau nommé, sans dépendance de fuseau.
 *
 * `Intl` sait traduire un instant vers un fuseau, jamais l'inverse : on part donc de
 * l'heure de mur lue comme si elle était en UTC, on mesure le décalage que le fuseau
 * applique à cet instant, puis on le mesure une seconde fois sur l'instant corrigé — la
 * deuxième passe rattrape les changements d'heure, où le décalage dépend de la réponse.
 *
 * Un fuseau inconnu fait lever `Intl` : on rend `undefined`, et l'appelant retombe sur la
 * progression aveugle. Une heure de reprise inventée serait pire que pas d'heure du tout.
 */
function instantDansFuseau(
  annee: number,
  mois: number,
  jour: number,
  heure: number,
  minutes: number,
  fuseau: string,
): Date | undefined {
  const mur = Date.UTC(annee, mois, jour, heure, minutes);
  const premier = decalageDuFuseau(mur, fuseau);
  if (premier === undefined) return undefined;
  const second = decalageDuFuseau(mur - premier, fuseau);
  if (second === undefined) return undefined;
  return new Date(mur - second);
}

/** Décalage du fuseau à un instant donné, en millisecondes (positif à l'est de Greenwich). */
function decalageDuFuseau(instantMs: number, fuseau: string): number | undefined {
  try {
    const format = new Intl.DateTimeFormat("en-US", {
      timeZone: fuseau,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts: Record<string, string> = {};
    for (const part of format.formatToParts(new Date(instantMs))) parts[part.type] = part.value;
    const local = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    return Number.isNaN(local) ? undefined : local - instantMs;
  } catch {
    // Fuseau inconnu (« Mars/Olympus ») : `Intl` lève `RangeError`.
    return undefined;
  }
}

/** Sept jours : la plus longue fenêtre d'abonnement plausible (limite hebdomadaire). */
export const MAX_RESET_HINT_MS = 7 * 24 * 60 * 60_000;
