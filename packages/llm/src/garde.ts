/**
 * La GARDE D'ARGENT : l'interface que l'API facturée appelle autour de CHAQUE appel payant.
 *
 * `packages/llm` ne connaît pas la base : il reçoit une `GardeDepense` et lui demande une
 * réserve avant d'envoyer, puis de solder après. L'implémentation (Prisma, verrou sur le
 * livre, plafond du run) vit dans `apps/worker/src/garde-depense.ts`.
 *
 * Tous les montants sont en nano-dollars, `bigint` : jamais un flottant.
 */

import { BookForgeError } from "@bookforge/shared";
import type { LlmTokens } from "./types";

export type MotifGarde =
  | "plafond"
  | "plafond_absent"
  | "reserve_impossible"
  | "modele_sans_prix"
  | "echeance"
  | "commande_en_attente";

export interface DemandeReserve {
  runId?: string;
  stepKey?: string;
  promptKey: string;
  /** Compte facturé : « A », « B » ou « C ». Jamais la clé. */
  compte: string;
  model: string;
  /** Le plus que cet appel puisse coûter, en nano-dollars. */
  montantMax: bigint;
}

export interface SoldeAppel {
  /** Coût réel de l'appel, en nano-dollars. */
  cout: bigint;
  jetons: LlmTokens;
  recherchesWeb: number;
  dureeMs: number;
}

export interface GardeDepense {
  /** Pose la réserve ; lève `ErreurGarde` si l'appel ne doit pas partir. Rend l'identifiant. */
  reserver(demande: DemandeReserve): Promise<string>;
  /** Remplace la réserve par le coût réel. */
  solder(id: string, solde: SoldeAppel): Promise<void>;
  /** Motif du dernier refus (nul tant qu'aucun appel n'a été refusé). */
  readonly dernierRefus: MotifGarde | null;
}

/**
 * Refus de la garde. Elle passe par la voie « quota » déjà câblée partout (`LLM_QUOTA_REACHED`,
 * `toutesEpuisees`) : le livre se met en pause sans perdre de tentative, et aucune clé n'est
 * écartée. Le motif exact voyage dans `motifGarde`.
 */
export class ErreurGarde extends BookForgeError {
  readonly toutesEpuisees = true as const;
  readonly motifGarde: MotifGarde;

  constructor(motif: MotifGarde, message: string, details: Record<string, unknown> = {}) {
    super("LLM_QUOTA_REACHED", message, { ...details, motifGarde: motif });
    this.name = "ErreurGarde";
    this.motifGarde = motif;
  }
}

/** Dollars à la française, arrondis VERS LE HAUT au centime : « 2,90 $ ». */
export function formaterDollars(nano: bigint): string {
  const centimes = (nano + 9_999_999n) / 10_000_000n;
  const entier = centimes / 100n;
  const reste = (centimes % 100n).toString().padStart(2, "0");
  return `${entier.toString()},${reste} $`;
}

export function messageGarde(motif: MotifGarde): string {
  switch (motif) {
    case "plafond_absent":
      return "Aucun plafond n'est défini pour ce livre : aucun appel envoyé. Fixe un plafond pour reprendre.";
    case "reserve_impossible":
      return "La réserve d'argent n'a pas pu être enregistrée : aucun appel envoyé.";
    case "modele_sans_prix":
      return "Ce modèle n'a pas de prix connu : aucun appel envoyé.";
    case "echeance":
      return "L'échéance de ce livre est passée : aucun appel envoyé.";
    case "commande_en_attente":
      return "Une demande attend pour ce livre : ce passage s'arrête, aucun appel envoyé.";
    case "plafond":
      return "Plafond atteint : aucun appel envoyé.";
  }
}

export function erreurPlafond(plafond: bigint, depense: bigint, prochain: bigint): ErreurGarde {
  return new ErreurGarde(
    "plafond",
    `Plafond de ${formaterDollars(plafond)} atteint : ${formaterDollars(depense)} dépensés ou réservés, ` +
      `le prochain appel peut coûter jusqu'à ${formaterDollars(prochain)}. Rien n'a été envoyé. ` +
      `Augmente le plafond pour reprendre.`,
  );
}

export function erreurMotif(motif: Exclude<MotifGarde, "plafond">): ErreurGarde {
  return new ErreurGarde(motif, messageGarde(motif));
}
