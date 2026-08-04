/**
 * Résolution INTENTION → modèle réel (docs/05 §3).
 *
 * « Mapping central dans `packages/llm/models.ts`, modifiable sans toucher au reste. »
 * C'est le point de bascule du projet : l'intention `opus`/`sonnet` ne doit JAMAIS fuiter
 * en identifiant de modèle ailleurs dans le code. Le jour où un modèle change de nom, un
 * seul fichier bouge.
 */

import type { ModelIntent } from "@bookforge/shared";

/**
 * Modèle visé par intention.
 * - `opus` : stratégie, architecture, juges de fond, traduction finale.
 * - `sonnet` : rédaction, passes mécaniques.
 */
export const MODEL_BY_INTENT: Readonly<Record<ModelIntent, string>> = Object.freeze({
  opus: "claude-opus-5",
  sonnet: "claude-sonnet-5",
});

/**
 * Ordre de repli si le plan ne donne pas accès au modèle demandé (docs/05 §3 : « repli
 * DÉCLARÉ et loggé vers le meilleur disponible »). Un repli silencieux serait pire que
 * l'échec : le livre serait écrit par un autre modèle que celui qu'annonce le journal, et
 * la qualité deviendrait inexplicable après coup.
 */
export const FALLBACK_ORDER: Readonly<Record<ModelIntent, readonly string[]>> = Object.freeze({
  opus: Object.freeze(["claude-opus-5", "claude-sonnet-5"]),
  sonnet: Object.freeze(["claude-sonnet-5", "claude-opus-5"]),
});

export interface ResolvedModel {
  /** Identifiant réellement demandé au service. */
  id: string;
  /** Vrai si ce n'est pas le modèle nominal de l'intention. */
  fellBack: boolean;
}

/**
 * Choisit le modèle pour une intention. `available` non fourni = tout est disponible
 * (cas nominal : c'est le service qui tranche, pas nous).
 */
export function resolveModel(intent: ModelIntent, available?: readonly string[]): ResolvedModel {
  // `MODEL_BY_INTENT` est un Record total sur `ModelIntent` : l'accès ne peut pas être
  // indéfini, mais `noUncheckedIndexedAccess` (tsconfig.base) l'ignore par construction.
  const nominal = MODEL_BY_INTENT[intent] ?? MODEL_BY_INTENT.sonnet;
  if (!available || available.length === 0) return { id: nominal, fellBack: false };
  if (available.includes(nominal)) return { id: nominal, fellBack: false };

  for (const candidate of FALLBACK_ORDER[intent] ?? []) {
    if (available.includes(candidate)) return { id: candidate, fellBack: true };
  }
  // Aucun modèle connu : on demande quand même le nominal plutôt que d'inventer un nom.
  // Le service refusera avec un message exploitable, ce qui vaut mieux qu'un identifiant
  // fabriqué par nos soins.
  return { id: nominal, fellBack: false };
}
