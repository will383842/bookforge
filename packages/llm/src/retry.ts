import type { LlmTokens } from "./types";

/**
 * Robustesse des appels (docs/05 §4) : retries exponentiels sur erreurs transitoires,
 * délai par appel avec abandon propre. « Interdiction absolue de boucler stupidement. »
 */

/** Trois tentatives, pas plus (docs/05 §4). Au-delà, c'est du martèlement. */
export const MAX_NETWORK_ATTEMPTS = 3;

/**
 * PORTEUR de la règle « un même `stepKey` qui échoue 3 fois passe en `failed` et le
 * pipeline continue ce qui n'en dépend pas » (docs/05 §4).
 *
 * Elle n'est PAS ici, et c'est délibéré : compter les échecs par étape suppose de connaître
 * le DAG et de savoir ce qui dépend de quoi — ce qui appartient à la machine à états
 * (docs/06 §5), livrée au lot 3. La passerelle rend un échec TYPÉ par appel ; c'est la
 * machine à états qui décide de passer l'étape en `failed`. Écrit ici pour qu'une exigence
 * de docs/05 sans porteur ne se perde pas entre deux lots.
 */
export const STEP_FAILURE_THRESHOLD = 3;

/** Délai par défaut d'un appel : 15 minutes (docs/05 §4). */
export const DEFAULT_TIMEOUT_MS = 15 * 60_000;

/** Base de l'attente exponentielle : 1 s, puis 2 s. */
const BASE_DELAY_MS = 1_000;

/** Signatures d'erreurs réseau réellement transitoires — un nouvel essai a un sens. */
const TRANSIENT_SIGNATURES = [
  "econnreset",
  "econnrefused",
  "etimedout",
  "enotfound",
  "eai_again",
  "epipe",
  "socket hang up",
  "network",
  "fetch failed",
  "502",
  "503",
  "504",
  "overloaded",
  "internal server error",
];

/**
 * Statut HTTP d'une erreur structurée (SDK Anthropic : `status`), lu aussi sur `statut` et
 * sur la cause. `undefined` si l'erreur n'en porte pas.
 */
export function statutHttp(error: unknown, profondeur = 0): number | undefined {
  if (typeof error !== "object" || error === null || profondeur > 3) return undefined;
  const brut = error as { status?: unknown; statut?: unknown; cause?: unknown };
  for (const valeur of [brut.status, brut.statut]) {
    if (typeof valeur === "number" && Number.isInteger(valeur)) return valeur;
  }
  return statutHttp(brut.cause, profondeur + 1);
}

export function isTransient(error: unknown): boolean {
  // Une erreur survenue APRÈS le début du flux n'est jamais renvoyée automatiquement : le
  // modèle a déjà produit (et facturé) une partie de la réponse.
  if (typeof error === "object" && error !== null && (error as { enFlux?: unknown }).enFlux) {
    return false;
  }
  return estPassagere(error);
}

/**
 * Nature de la panne (réseau, surcharge, délai), SANS regarder si le flux avait commencé.
 * Sert à NOMMER l'échec ; pour décider d'un nouvel envoi, c'est `isTransient` qu'il faut.
 */
export function estPassagere(error: unknown): boolean {
  // Le statut structuré prime sur le texte : 429, 5xx et 529 (surcharge) se réessaient ;
  // tout autre statut connu (400, 401, 402, 403, 404, 413…) est tranché ailleurs.
  const statut = statutHttp(error);
  if (statut !== undefined) return statut === 408 || statut === 429 || statut >= 500;
  // SDK Anthropic 0.116 : les classes ne posent PAS `error.name` (il vaut « Error ») ;
  // `APIConnectionError` dit « Connection error. » (la vraie cause, « fetch failed », est dans
  // `cause`) et `APIConnectionTimeoutError` « Request timed out. ». `instanceof` et
  // `constructor.name` ne servent à rien ici : l'assainissement recrée un `Error` simple
  // avant que cette fonction ne voie l'erreur. On reconnaît donc le MESSAGE, ancré au début.
  const messages = messagesChaine(error);
  if (messages.some((m) => MESSAGES_CONNEXION_SDK.some((motif) => motif.test(m)))) return true;
  const lower = messages.join(" | ").toLowerCase();
  return TRANSIENT_SIGNATURES.some((signature) => lower.includes(signature));
}

const MESSAGES_CONNEXION_SDK = [
  /^Connection error\./,
  /^Request timed out\./,
  // En-têtes 200 reçus, puis coupure AVANT le premier évènement : le SDK rend l'un de ces textes.
  // Après le premier évènement, `enFlux` interdit déjà tout nouvel envoi.
  /^terminated$/,
  /^Premature close$/,
  /^request ended without sending any chunks/,
  // Flux fermé proprement en plein texte, sans `message_stop` : c'est bien le réseau, pas un refus.
  /^stream ended without producing a Message/,
];

/** Message de l'erreur puis de chaque cause (profondeur bornée). */
function messagesChaine(error: unknown): string[] {
  const sortie: string[] = [];
  let courant: unknown = error;
  for (
    let profondeur = 0;
    profondeur <= 3 && courant !== undefined && courant !== null;
    profondeur += 1
  ) {
    if (courant instanceof Error) {
      sortie.push(courant.message);
      courant = courant.cause;
    } else {
      sortie.push(typeof courant === "string" ? courant : safeText(courant));
      break;
    }
  }
  return sortie;
}

function safeText(valeur: unknown): string {
  try {
    return String(valeur);
  } catch {
    return "";
  }
}

/**
 * Signaux dont l'appel a DÉJÀ commencé à recevoir sa réponse (flux ouvert). Un délai dépassé
 * sur un tel appel est marqué `enFlux` : une partie est facturée, on ne renvoie pas.
 */
const FLUX_COMMENCE = new WeakSet<AbortSignal>();
export function marquerFluxCommence(signal: AbortSignal | undefined): void {
  if (signal) FLUX_COMMENCE.add(signal);
}

/**
 * Suivi des jetons PAYÉS d'un appel, lié à son signal (comme `FLUX_COMMENCE`). Le transport y
 * déclare une fonction qui rend le total payé à cet instant (appels finis + flux en cours) ;
 * quand le délai tombe, l'erreur d'abandon l'emporte avec ce total, au lieu de le perdre :
 * la conversation, elle, est abandonnée par `Promise.race` et son erreur n'est lue par personne.
 * `undefined` = rien de payé.
 */
const SUIVI_PAYE = new WeakMap<AbortSignal, () => LlmTokens | undefined>();
export function suivreJetonsPayes(
  signal: AbortSignal | undefined,
  lire: () => LlmTokens | undefined,
): void {
  if (signal) SUIVI_PAYE.set(signal, lire);
}

/** Plafond de l'attente demandée par un `retry-after` : au-delà, on ne bloque pas le worker. */
export const MAX_RETRY_AFTER_MS = 120_000;

/**
 * Attente demandée par le service (en-tête `retry-after`, en secondes), plafonnée.
 * `headers` peut être un objet simple ou un `Headers` (SDK). `undefined` si absent ou illisible.
 */
export function retryAfterMs(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const headers = (error as { headers?: unknown }).headers;
  let brut: unknown;
  if (headers && typeof (headers as { get?: unknown }).get === "function") {
    brut = (headers as { get(name: string): unknown }).get("retry-after");
  } else if (headers && typeof headers === "object") {
    const table = headers as Record<string, unknown>;
    brut = table["retry-after"] ?? table["Retry-After"];
  }
  if (typeof brut !== "string" && typeof brut !== "number") return undefined;
  const secondes = Number(brut);
  if (!Number.isFinite(secondes) || secondes < 0) return undefined;
  return Math.min(Math.round(secondes * 1_000), MAX_RETRY_AFTER_MS);
}

export interface RetryOptions {
  isRetryable?: (error: unknown) => boolean;
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Exécute `fn` avec relances exponentielles. Rend le nombre de tentatives consommées :
 * la passerelle le journalise, c'est ce qui rend une instabilité diagnosticable (ADR-7).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<{ value: T; attempts: number }> {
  const isRetryable = options.isRetryable ?? isTransient;
  const max = options.attempts ?? MAX_NETWORK_ATTEMPTS;
  const sleep = options.sleep ?? realSleep;

  let lastError: unknown;
  for (let attempt = 1; attempt <= max; attempt += 1) {
    try {
      return { value: await fn(), attempts: attempt };
    } catch (error) {
      lastError = error;
      if (!isRetryable(error)) throw error;
      // Pas de sommeil après la DERNIÈRE tentative : il retarderait l'échec sans rien
      // tenter, et le run resterait « en cours » pour rien.
      // `retry-after`, quand le service en donne un, est un MINIMUM : réessayer plus tôt
      // ferait échouer l'essai suivant pour rien.
      if (attempt < max) {
        await sleep(Math.max(BASE_DELAY_MS * 2 ** (attempt - 1), retryAfterMs(error) ?? 0));
      }
    }
  }
  throw lastError;
}

/**
 * Borne un appel dans le temps. Le minuteur est TOUJOURS nettoyé : un `setTimeout` pendu
 * retient la boucle d'événements, le worker ne rendrait jamais la main et `pnpm gate`
 * resterait suspendu à la fin des tests.
 *
 * `work` peut être une fonction recevant un `AbortSignal` : au dépassement du délai, le
 * signal est ANNULÉ, ce qui coupe réellement la requête en cours. Une promesse nue reste
 * acceptée (autres transports) : dans ce cas rien ne peut être annulé, seule l'attente l'est.
 */
export async function withTimeout<T>(
  work: Promise<T> | ((signal: AbortSignal) => Promise<T>),
  ms: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const controller = new AbortController();
  try {
    const promise = typeof work === "function" ? work(controller.signal) : work;
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const erreur = new Error(
            `Appel « ${label} » abandonné après ${Math.round(ms / 1000)} s.`,
          ) as Error & { enFlux?: boolean; usage?: LlmTokens };
          if (FLUX_COMMENCE.has(controller.signal)) erreur.enFlux = true;
          // Jetons déjà payés (appel fini, flux entamé) : joints à l'erreur, jamais perdus.
          // Payé = ne pas renvoyer : le même travail serait facturé deux fois.
          const paye = SUIVI_PAYE.get(controller.signal)?.();
          if (paye) {
            erreur.usage = paye;
            erreur.enFlux = true;
          }
          reject(erreur);
          controller.abort();
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
