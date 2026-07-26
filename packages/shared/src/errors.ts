/**
 * Erreurs du domaine. Une erreur BookForge porte toujours un code stable
 * (exploitable par l'UI et les tests) et un message français destiné à l'humain.
 */

export type BookForgeErrorCode =
  /** Configuration ou environnement invalide (docs/03 §4). */
  | "CONFIG_INVALID"
  /** Chemin hors de la racine de données — tentative d'évasion (docs/18 §4). */
  | "PATH_ESCAPE"
  /** Prérequis machine manquant (docs/03 §2). */
  | "REQUIREMENT_MISSING"
  /** Quota Claude Max atteint : la passerelle se met en pause (docs/05). */
  | "LLM_QUOTA_REACHED"
  /** Sortie LLM non conforme au schéma zod attendu (docs/07). */
  | "LLM_OUTPUT_INVALID"
  /** Transition d'état illégale dans la machine à états (docs/06). */
  | "ILLEGAL_TRANSITION"
  /** Manuscrit non conforme au gabarit imposé (docs/09). */
  | "STRUCTURE_INVALID"
  /** Balise du format pivot malformée (ADR-6, docs/09). */
  | "PIVOT_SYNTAX"
  /** Validation de fabrication en échec (epubcheck, poids, KDP — docs/13). */
  | "FABRICATION_INVALID"
  /** Le Tribunal n'a pas convergé : arbitrage humain requis (docs/08). */
  | "ARBITRATION_REQUIRED";

export class BookForgeError extends Error {
  readonly code: BookForgeErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: BookForgeErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "BookForgeError";
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

export function isBookForgeError(value: unknown): value is BookForgeError {
  return value instanceof BookForgeError;
}

/** Message lisible pour n'importe quelle valeur jetée (catch en `unknown`). */
export function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
