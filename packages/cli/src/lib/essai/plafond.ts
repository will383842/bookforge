/**
 * Plafond de dépense de l'essai, en dollars.
 *
 * Avant CHAQUE appel à la passerelle : refus si la dépense connue plus le PIRE CAS de cet appel
 * dépasse le plafond. Après l'appel : le pire cas est remplacé par la mesure réelle (`usage`) ;
 * sans mesure, le pire cas reste et la dépense est affichée « estimée ».
 *
 * Pire cas d'un appel : la passerelle fait au plus deux passages de schéma (l'appel, puis une
 * relance), chacun avec au plus trois tentatives réseau — six envois. Un envoi par clé API peut
 * lui-même enchaîner : un premier passage à 16 000 jetons de sortie, coupé (`max_tokens`), puis
 * une relance directement au plafond du modèle (128 000), chaque passage pouvant continuer
 * jusqu'à 5 fois (`pause_turn`). Chaque continuation renvoie la consigne ET tout ce qui a déjà
 * été écrit. Les tarifs sont approximatifs et prudents (plutôt hauts), décision portée par la PR 11.
 */

import {
  MAX_PAUSE_TURN,
  type LlmGateway,
  type LlmRequest,
  type LlmResult,
  type LlmUsage,
} from "@bookforge/llm";

export type Intention = "sonnet" | "opus";

/** Dollars par million de jetons : [entrée, sortie]. Valeurs prudentes (plutôt hautes). */
const TARIFS: Record<Intention, readonly [number, number]> = {
  sonnet: [3, 15],
  opus: [15, 75],
};

/** Jetons de sortie demandés au premier passage d'un envoi par clé API (défaut du transport). */
export const SORTIE_PREMIER_PASSAGE_JETONS = 16_000;
/** Jetons de sortie de la relance après coupure : le plafond des modèles actuels. */
export const SORTIE_RELANCE_JETONS = 128_000;
/** Continuations (`pause_turn`) permises par passage, en plus de l'appel initial. */
export const CONTINUATIONS_MAX = MAX_PAUSE_TURN;
/** Passages de schéma (appel + relance) × tentatives réseau par passage. */
export const ENVOIS_PIRE_CAS = 2 * 3;
/** Marge de caractères pour la relance de schéma, qui ajoute la correction à la consigne. */
const MARGE_RELANCE_CARACTERES = 2_000;

/** Effort demandé aux réécritures, comme le worker (`apps/worker/src/tribunal.ts`, passes). */
export const EFFORT_REECRITURE = "medium" as const;

const CARACTERES_PAR_JETON = 3.5;

export function coutJetons(intention: Intention, entree: number, sortie: number): number {
  const [tarifEntree, tarifSortie] = TARIFS[intention];
  return (entree * tarifEntree + sortie * tarifSortie) / 1_000_000;
}

/**
 * Coût d'UN envoi au pire : le premier passage (16 000 jetons) puis la relance (128 000), chacun
 * avec ses continuations. À chaque appel, l'entrée est la consigne plus tout ce que les appels
 * précédents du même passage ont écrit ; la sortie est au maximum du passage.
 */
export function coutEnvoiPireCas(
  intention: Intention,
  caracteresConsigne: number,
  passages: readonly number[] = [SORTIE_PREMIER_PASSAGE_JETONS, SORTIE_RELANCE_JETONS],
  avecOutilServeur = true,
): number {
  // `pause_turn` n'existe qu'avec un outil serveur (D-171) : sans outil, un seul appel par passage.
  const continuations = avecOutilServeur ? CONTINUATIONS_MAX : 0;
  const consigne = Math.ceil(
    (caracteresConsigne + MARGE_RELANCE_CARACTERES) / CARACTERES_PAR_JETON,
  );
  let total = 0;
  for (const sortieMax of passages) {
    for (let appel = 0; appel <= continuations; appel += 1) {
      total += coutJetons(intention, consigne + appel * sortieMax, sortieMax);
    }
  }
  return total;
}

/** Pire cas d'un appel de passerelle : six envois au pire. */
export function pireCasAppel(
  intention: Intention,
  caracteresConsigne: number,
  avecOutilServeur = true,
): number {
  return (
    ENVOIS_PIRE_CAS *
    coutEnvoiPireCas(
      intention,
      caracteresConsigne,
      [SORTIE_PREMIER_PASSAGE_JETONS, SORTIE_RELANCE_JETONS],
      avecOutilServeur,
    )
  );
}

/**
 * Coût mesuré d'un appel, ou `undefined` si l'usage ne donne pas de mesure exploitable
 * (jetons absents, ou sortie seulement estimée au nombre de caractères reçus).
 */
export function coutMesure(intention: Intention, usage: Partial<LlmUsage>): number | undefined {
  const { inputTokens, outputTokens } = usage;
  if (typeof inputTokens !== "number" || typeof outputTokens !== "number") return undefined;
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) return undefined;
  if (inputTokens < 0 || outputTokens < 0 || usage.sortieEstimee === true) return undefined;
  const [tarifEntree] = TARIFS[intention];
  const ecriture = Math.max(0, usage.cacheCreationTokens ?? 0);
  const lecture = Math.max(0, usage.cacheReadTokens ?? 0);
  // Écriture de cache facturée 1,25 × l'entrée, lecture 0,1 ×.
  const cache = (ecriture * 1.25 * tarifEntree + lecture * 0.1 * tarifEntree) / 1_000_000;
  return coutJetons(intention, inputTokens, outputTokens) + cache;
}

/** Valide un plafond : fini, strictement positif, de type nombre. Lève sinon. */
export function validerPlafond(valeur: unknown): number {
  if (typeof valeur !== "number" || !Number.isFinite(valeur) || !(valeur > 0)) {
    throw new Error("Le plafond doit être un nombre de dollars fini et supérieur à zéro.");
  }
  return valeur;
}

export interface Reservation {
  readonly pireCas: number;
}

export class Budget {
  readonly plafond: number | undefined;
  #mesure = 0;
  #estime = 0;

  /** `undefined` = pas de plafond (essai simulé). Toute autre valeur doit être valide. */
  constructor(plafond: unknown) {
    this.plafond = plafond === undefined ? undefined : validerPlafond(plafond);
  }

  /** Dépense connue : mesures réelles + pires cas des appels non mesurés. */
  get depense(): number {
    return this.#mesure + this.#estime;
  }
  get dontMesure(): number {
    return this.#mesure;
  }
  get dontEstime(): number {
    return this.#estime;
  }
  /** Vrai si une partie de la dépense n'est qu'une estimation. */
  get estimee(): boolean {
    return this.#estime > 0;
  }

  /** Réserve le pire cas d'un appel, ou rend `undefined` s'il dépasserait le plafond. */
  reserver(pireCas: number): Reservation | undefined {
    if (this.plafond !== undefined && this.depense + pireCas > this.plafond) return undefined;
    return { pireCas };
  }

  /** Règle un appel : la mesure remplace le pire cas ; sans mesure, le pire cas est gardé. */
  regler(reservation: Reservation, mesure: number | undefined): void {
    if (mesure === undefined) this.#estime += reservation.pireCas;
    else this.#mesure += mesure;
  }
}

export interface ArretPlafond {
  appel: string;
  depense: number;
  pireCas: number;
}

/**
 * Enveloppe de passerelle : applique le plafond avant et après chaque appel, quel que soit
 * l'appelant (réécriture, `runJudge` et ses deux essais). Une fois le plafond refusé, tout
 * appel suivant est refusé aussi.
 */
export class PasserelleBornee implements LlmGateway {
  #arret: ArretPlafond | undefined;
  #appels = 0;

  constructor(
    private readonly interieure: LlmGateway,
    readonly budget: Budget,
  ) {}

  get arret(): ArretPlafond | undefined {
    return this.#arret;
  }
  get appels(): number {
    return this.#appels;
  }

  async run<T = unknown>(request: LlmRequest): Promise<LlmResult<T>> {
    const intention: Intention = request.model === "opus" ? "opus" : "sonnet";
    const pireCas = pireCasAppel(
      intention,
      request.compiled.length,
      (request.tools?.length ?? 0) > 0,
    );
    const reservation = this.#arret === undefined ? this.budget.reserver(pireCas) : undefined;
    if (reservation === undefined) {
      this.#arret ??= {
        appel: request.meta.stepKey ?? request.promptKey,
        depense: this.budget.depense,
        pireCas,
      };
      return {
        ok: false,
        failure: {
          kind: "refused",
          message: `Plafond de dépense : appel non lancé (${request.promptKey}) ; il faut au moins ${pireCas.toFixed(2).replace(".", ",")} $ pour un appel de ce type.`,
        },
        usage: {
          durationMs: 0,
          resolvedModel: "non lancé",
          fellBack: false,
          schemaRetries: 0,
          networkRetries: 0,
        },
      };
    }
    this.#appels += 1;
    let resultat: LlmResult<T>;
    try {
      resultat = await this.interieure.run<T>(request);
    } catch (erreur) {
      // L'appel a pu partir : sans mesure, on garde le pire cas.
      this.budget.regler(reservation, undefined);
      throw erreur;
    }
    this.budget.regler(reservation, coutMesure(intention, resultat.usage));
    return resultat;
  }
}
