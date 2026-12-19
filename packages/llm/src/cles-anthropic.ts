/**
 * Bascule des clés Anthropic : compte A, puis B, puis C.
 *
 * Trois clés, trois comptes facturés. Quand l'un est à court, le suivant prend le relais sans
 * qu'un humain intervienne — et sans qu'une clé ne fuite jamais dans un message, une pile,
 * une cause ou un journal : les journaux ne citent que « A », « B » ou « C ».
 *
 * RÈGLES (consigne 2.3, A) :
 * - ordre A, B, C, pas de réglage pour interdire un compte ;
 * - ÉTAT EN MÉMOIRE seulement, horloge injectable : un redémarrage du worker repart à zéro ;
 * - au plus UN essai par clé pour une même demande ;
 * - classement sur le statut HTTP, puis sur le type et le message :
 *   1. crédit épuisé / limite mensuelle d'utilisation → clé écartée 6 h, clé suivante ;
 *   2. 401 ou 403 → clé écartée 1 h, clé suivante ;
 *   3. 429, 5xx, 529, réseau, délai → MÊME clé : l'attente et le nombre d'essais sont ceux de
 *      `retry.ts`, pas d'ici ;
 *   4. tout autre 4xx (400, 404, 413…) → définitif : ni nouvel essai ni bascule ;
 * - une erreur survenue APRÈS le début du flux (`enFlux`) ne bascule pas : la réponse était
 *   en cours, donc en partie facturée ; la renvoyer ailleurs la paierait deux fois ;
 * - toutes les clés écartées → erreur finale reconnue comme QUOTA par `isQuotaExhausted`
 *   (`toutesEpuisees`), donc par la voie déjà utilisée : le livre passe en pause, sans perdre
 *   de tentative, et reprend à la plus proche fin d'écart.
 */

import { BookForgeError } from "@bookforge/shared";
import { ErreurGarde } from "./garde";
import { isTransient, statutHttp } from "./retry";

export type Compte = "A" | "B" | "C";

export interface CleAnthropic {
  compte: Compte;
  valeur: string;
}

/** Variables d'environnement, dans l'ordre de priorité. */
export const VARIABLES_CLES: readonly { compte: Compte; variable: string }[] = [
  { compte: "A", variable: "ANTHROPIC_API_KEY" },
  { compte: "B", variable: "ANTHROPIC_API_KEY_2" },
  { compte: "C", variable: "ANTHROPIC_API_KEY_3" },
];

/** Crédit épuisé ou limite mensuelle : le compte ne reviendra pas avant des heures. */
export const DUREE_ECART_CREDIT_MS = 6 * 3_600_000;
/** Clé refusée (401/403) : peut-être une panne d'authentification passagère, on revérifie. */
export const DUREE_ECART_AUTH_MS = 3_600_000;

/**
 * Lit les clés dans l'ordre A, B, C. Valeurs vides ou blanches ignorées, doublons ignorés (une
 * même clé n'est jamais essayée deux fois). La lettre est celle de la VARIABLE d'origine, même
 * si une clé voisine a été écartée : « C » désigne toujours `ANTHROPIC_API_KEY_3`.
 *
 * `secretA` : valeur du secret « anthropic » (lecture historique), utilisée comme clé A
 * seulement si `ANTHROPIC_API_KEY` est absente ou vide.
 */
export function lireClesAnthropic(
  env: Readonly<Record<string, string | undefined>>,
  secretA?: string,
): CleAnthropic[] {
  const cles: CleAnthropic[] = [];
  const vues = new Set<string>();
  for (const { compte, variable } of VARIABLES_CLES) {
    let valeur = (env[variable] ?? "").trim();
    if (compte === "A" && valeur === "") valeur = (secretA ?? "").trim();
    if (valeur === "" || vues.has(valeur)) continue;
    vues.add(valeur);
    cles.push({ compte, valeur });
  }
  return cles;
}

// ───────────────────────────── classement ─────────────────────────────

export type CategorieErreur = "credit" | "cle_refusee" | "transitoire" | "definitive";

export interface Classement {
  categorie: CategorieErreur;
  /** Motif court, sans secret, pour les journaux. */
  motif: string;
}

/** Texte à examiner : message, type d'erreur API et message du corps, sur la cause aussi. */
function texteDe(error: unknown, profondeur = 0): string {
  if (profondeur > 3 || error === null || error === undefined) return "";
  if (typeof error === "string") return error;
  if (typeof error !== "object") return String(error);
  const e = error as {
    message?: unknown;
    type?: unknown;
    error?: { type?: unknown; message?: unknown; error?: { type?: unknown; message?: unknown } };
    cause?: unknown;
  };
  const morceaux = [
    e.message,
    e.type,
    e.error?.type,
    e.error?.message,
    e.error?.error?.type,
    e.error?.error?.message,
  ].filter((m): m is string => typeof m === "string");
  return [...morceaux, texteDe(e.cause, profondeur + 1)].join(" | ");
}

const SIGNATURES_CREDIT = [
  /credit balance is too low/i,
  /insufficient[_ ]quota/i,
  // Limite mensuelle d'utilisation : 400 « reached your specified workspace API usage limits »
  // ou 429 rate_limit_error « You have reached your API usage limits: … » (sans retry-after).
  /reached your (specified )?(workspace )?api usage limits?/i,
];

/** Codes d'erreur de l'API qui disent « le compte est à court » (corps `details.error_code`). */
const CODES_CREDIT = new Set(["enforced_spend_limit_reached"]);

/**
 * Code d'erreur structuré du corps de l'API (`error.details.error_code`), cherché là où le SDK
 * le met (`error.error.error.details`, `error.error.details`, `error.details`) et sur la cause.
 */
export function lireErrorCode(error: unknown, profondeur = 0): string | undefined {
  if (typeof error !== "object" || error === null || profondeur > 3) return undefined;
  const e = error as {
    errorCode?: unknown;
    error_code?: unknown;
    details?: { error_code?: unknown };
    error?: { details?: { error_code?: unknown }; error?: { details?: { error_code?: unknown } } };
    cause?: unknown;
  };
  for (const valeur of [
    e.errorCode,
    e.error_code,
    e.details?.error_code,
    e.error?.details?.error_code,
    e.error?.error?.details?.error_code,
  ]) {
    if (typeof valeur === "string") return valeur;
  }
  return lireErrorCode(e.cause, profondeur + 1);
}

export function classerErreur(error: unknown): Classement {
  const texte = texteDe(error);
  const statut = statutHttp(error);

  const code = lireErrorCode(error);
  if (
    statut === 402 ||
    (code !== undefined && CODES_CREDIT.has(code)) ||
    SIGNATURES_CREDIT.some((s) => s.test(texte))
  ) {
    return { categorie: "credit", motif: "crédit épuisé ou limite mensuelle atteinte" };
  }
  if (statut === 401 || statut === 403) {
    return { categorie: "cle_refusee", motif: `clé refusée (HTTP ${statut})` };
  }
  if (statut !== undefined) {
    if (statut === 408 || statut === 429 || statut >= 500) {
      return { categorie: "transitoire", motif: `erreur passagère (HTTP ${statut})` };
    }
    return { categorie: "definitive", motif: `requête refusée (HTTP ${statut})` };
  }
  // Pas de statut : réseau, délai dépassé (notre propre abandon) ou erreur interne.
  if (isTransient(error) || /abandonné après|timed? ?out|aborted/i.test(texte)) {
    return { categorie: "transitoire", motif: "réseau ou délai dépassé" };
  }
  return { categorie: "definitive", motif: "erreur non rattrapable" };
}

// ───────────────────────────── assainissement ─────────────────────────────

const MASQUE = "[clé masquée]";
const MOTIF_CLE = /sk-ant-[A-Za-z0-9_-]+/g;

function masquer(texte: string, valeurs: readonly string[]): string {
  let sortie = texte;
  // Les valeurs les plus longues d'abord : une clé qui en contient une autre ne doit pas
  // laisser un reste lisible.
  for (const valeur of [...valeurs].sort((a, b) => b.length - a.length)) {
    if (valeur) sortie = sortie.split(valeur).join(MASQUE);
  }
  return sortie.replace(MOTIF_CLE, MASQUE);
}

/** Propriétés sûres conservées : elles servent aux classements, jamais à porter un secret. */
const PROPRIETES_CONSERVEES = [
  "status",
  "statut",
  "code",
  "enFlux",
  "toutesEpuisees",
  "motifIndisponibilite",
  "usage",
  "compte",
  "tronquee",
  "errorCode",
  "refus",
  "motifGarde",
] as const;

/**
 * Copie de l'erreur où ni le motif `sk-ant-…` ni la valeur exacte d'une clé ne figurent, dans
 * le message, la pile et la cause, récursivement. L'original n'est PAS modifié mais il ne doit
 * plus circuler. Les en-têtes de la réponse sont conservés seulement pour `retry-after`.
 */
export function assainir(error: unknown, valeurs: readonly string[]): Error {
  return assainirRec(error, valeurs, new WeakSet<object>(), 0);
}

function assainirRec(
  error: unknown,
  valeurs: readonly string[],
  vus: WeakSet<object>,
  profondeur: number,
): Error {
  if (!(error instanceof Error)) {
    const texte =
      typeof error === "string"
        ? error
        : error === undefined
          ? "erreur inconnue"
          : safeString(error);
    return new Error(masquer(texte, valeurs));
  }
  if (vus.has(error) || profondeur > 5) return new Error("(cause circulaire ou trop profonde)");
  vus.add(error);

  // Une BookForgeError garde sa classe et son code : la passerelle classe dessus
  // (`LLM_OUTPUT_INVALID` → schema_error). Ses détails sont masqués comme le reste.
  const propre =
    error instanceof BookForgeError
      ? new BookForgeError(
          error.code,
          masquer(error.message, valeurs),
          masquerDetails(error.details, valeurs),
        )
      : new Error(masquer(error.message, valeurs));
  propre.name = masquer(error.name, valeurs);
  if (error.stack) propre.stack = masquer(error.stack, valeurs);

  const source = error as unknown as Record<string, unknown>;
  const cible = propre as unknown as Record<string, unknown>;
  for (const cle of PROPRIETES_CONSERVEES) {
    if (cle in source && source[cle] !== undefined) {
      const valeur = source[cle];
      cible[cle] = typeof valeur === "string" ? masquer(valeur, valeurs) : valeur;
    }
  }
  // Le code d'erreur de l'API (limite mensuelle…) survit à l'assainissement : le classement
  // se fait APRÈS lui, sur la copie.
  const errorCode = lireErrorCode(error);
  if (errorCode !== undefined) cible["errorCode"] = masquer(errorCode, valeurs);
  const retryAfter = lireRetryAfter(source["headers"]);
  if (retryAfter !== undefined) cible["headers"] = { "retry-after": retryAfter };

  if (error.cause !== undefined) {
    (propre as { cause?: unknown }).cause = assainirRec(error.cause, valeurs, vus, profondeur + 1);
  }
  return propre;
}

function masquerDetails(
  details: Readonly<Record<string, unknown>>,
  valeurs: readonly string[],
): Record<string, unknown> {
  try {
    return JSON.parse(masquer(JSON.stringify(details), valeurs)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function lireRetryAfter(headers: unknown): string | undefined {
  if (!headers || typeof headers !== "object") return undefined;
  const brut =
    typeof (headers as { get?: unknown }).get === "function"
      ? (headers as { get(n: string): unknown }).get("retry-after")
      : (headers as Record<string, unknown>)["retry-after"];
  return typeof brut === "string" || typeof brut === "number" ? String(brut) : undefined;
}

function safeString(valeur: unknown): string {
  try {
    return typeof valeur === "object" ? JSON.stringify(valeur) : String(valeur);
  } catch {
    return "erreur illisible";
  }
}

// ───────────────────────────── bascule ─────────────────────────────

/** Erreur finale quand plus aucune clé n'est utilisable. Reconnue comme quota. */
export class ErreurClesEpuisees extends BookForgeError {
  readonly toutesEpuisees = true as const;
  readonly motifIndisponibilite: string;
  readonly reprise: Date;

  constructor(motifIndisponibilite: string, reprise: Date) {
    super(
      "LLM_QUOTA_REACHED",
      // « quota exceeded » : la signature que `isQuotaExhausted` connaît ; « resets at » :
      // l'heure que `parseResetHint` lit pour planifier la reprise.
      `Toutes les clés Anthropic sont indisponibles (quota exceeded) : ${motifIndisponibilite}. ` +
        `Reprise possible : resets at ${reprise.toISOString()}`,
      { motifIndisponibilite, reprise: reprise.toISOString() },
    );
    this.name = "ErreurClesEpuisees";
    this.motifIndisponibilite = motifIndisponibilite;
    this.reprise = reprise;
  }
}

export interface BasculeOptions {
  cles: readonly CleAnthropic[];
  now?: () => Date;
  /** Journal : ne reçoit jamais que des lettres de compte, jamais une valeur de clé. */
  log?: (message: string) => void;
}

interface Ecart {
  jusqua: number;
  motif: string;
}

export class BasculeCles {
  readonly #cles: readonly CleAnthropic[];
  readonly #now: () => Date;
  readonly #log: (message: string) => void;
  readonly #ecarts = new Map<Compte, Ecart>();

  constructor(options: BasculeOptions) {
    this.#cles = options.cles;
    this.#now = options.now ?? (() => new Date());
    this.#log = options.log ?? (() => undefined);
  }

  /** Les clés utilisables maintenant, dans l'ordre A, B, C. */
  disponibles(): CleAnthropic[] {
    const maintenant = this.#now().getTime();
    for (const [compte, ecart] of this.#ecarts) {
      if (ecart.jusqua <= maintenant) {
        this.#ecarts.delete(compte);
        this.#log(`Compte ${compte} : de nouveau utilisable.`);
      }
    }
    return this.#cles.filter((cle) => !this.#ecarts.has(cle.compte));
  }

  /** Toutes les valeurs de clés : pour l'assainissement des erreurs. */
  valeurs(): string[] {
    return this.#cles.map((cle) => cle.valeur);
  }

  #ecarter(compte: Compte, dureeMs: number, motif: string): void {
    this.#ecarts.set(compte, { jusqua: this.#now().getTime() + dureeMs, motif });
    this.#log(`Compte ${compte} écarté ${dureeMs / 3_600_000} h : ${motif}.`);
  }

  /**
   * Exécute `appel` sur la première clé disponible ; bascule sur la suivante quand le compte est
   * à court ou la clé refusée. Au plus un essai par clé. Toute autre erreur remonte, ASSAINIE :
   * l'attente et les nouvelles tentatives sont l'affaire de `retry.ts`, au-dessus.
   */
  async executer<T>(appel: (cle: CleAnthropic) => Promise<T>): Promise<T> {
    for (const cle of this.disponibles()) {
      try {
        return await appel(cle);
      } catch (brute) {
        // Refus de la garde d'argent : ni compte écarté, ni clé suivante, ni classement.
        if (brute instanceof ErreurGarde) throw brute;
        const erreur = assainir(brute, this.valeurs());
        const { categorie, motif } = classerErreur(erreur);
        const enFlux = (erreur as { enFlux?: unknown }).enFlux === true;

        if (categorie === "credit") this.#ecarter(cle.compte, DUREE_ECART_CREDIT_MS, motif);
        else if (categorie === "cle_refusee") this.#ecarter(cle.compte, DUREE_ECART_AUTH_MS, motif);
        else this.#log(`Compte ${cle.compte} : ${motif}.`);

        const bascule = categorie === "credit" || categorie === "cle_refusee";
        // En cours de flux : on garde l'écart (le compte est bien à court) mais on ne renvoie pas.
        if (!bascule || enFlux) throw erreur;
      }
    }
    throw this.#toutesEpuisees();
  }

  #toutesEpuisees(): ErreurClesEpuisees {
    const maintenant = this.#now().getTime();
    const motifs: string[] = [];
    let plusProche = Number.POSITIVE_INFINITY;
    for (const cle of this.#cles) {
      const ecart = this.#ecarts.get(cle.compte);
      if (!ecart) continue;
      motifs.push(`${cle.compte} (${ecart.motif})`);
      plusProche = Math.min(plusProche, ecart.jusqua);
    }
    if (motifs.length === 0) {
      // Aucune clé configurée : rien à attendre, mais on reste dans la voie « quota » pour que
      // le livre se mette en pause plutôt que de perdre une tentative.
      return new ErreurClesEpuisees("aucune clé configurée", new Date(maintenant + 3_600_000));
    }
    return new ErreurClesEpuisees(motifs.join(", "), new Date(plusProche));
  }
}
