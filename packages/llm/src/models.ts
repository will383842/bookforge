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
 * Modèles des livres NEUFS : Opus 5.5 et Sonnet 5.5.
 *
 * Le code actuel ne permet PAS de distinguer un livre neuf d'un livre déjà lancé au moment de
 * résoudre un modèle : `resolveModel` ne reçoit que l'intention, et un changement silencieux
 * du défaut ferait écrire la fin d'un livre par un autre modèle que son début. Le défaut
 * reste donc `MODEL_BY_INTENT` (ancien), et le choix devient EXPLICITE : l'appelant qui sait
 * qu'un livre est neuf passe `resolveModelNouveauLivre` en `modelResolver` de la passerelle.
 */
export const MODEL_BY_INTENT_NOUVEAUX_LIVRES: Readonly<Record<ModelIntent, string>> = Object.freeze(
  {
    opus: "claude-opus-5-5",
    sonnet: "claude-sonnet-5-5",
  },
);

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

export const FALLBACK_ORDER_NOUVEAUX_LIVRES: Readonly<Record<ModelIntent, readonly string[]>> =
  Object.freeze({
    opus: Object.freeze(["claude-opus-5-5", "claude-sonnet-5-5"]),
    sonnet: Object.freeze(["claude-sonnet-5-5", "claude-opus-5-5"]),
  });

/**
 * Plafond de jetons de SORTIE par modèle, pour relancer une réponse coupée (`max_tokens`) avec
 * une limite plus haute SEULEMENT si le modèle le permet. Modèle inconnu : `undefined`, donc
 * pas de relance — on ne devine pas une limite qu'on ne connaît pas.
 */
export const PLAFOND_SORTIE_PAR_MODELE: Readonly<Record<string, number>> = Object.freeze({
  "claude-opus-5": 128_000,
  "claude-sonnet-5": 128_000,
  "claude-opus-5-5": 128_000,
  "claude-sonnet-5-5": 128_000,
});

export function plafondSortie(model: string): number | undefined {
  return PLAFOND_SORTIE_PAR_MODELE[model];
}

export interface ResolvedModel {
  /** Identifiant réellement demandé au service. */
  id: string;
  /** Vrai si ce n'est pas le modèle nominal de l'intention. */
  fellBack: boolean;
}

function resoudre(
  table: Readonly<Record<ModelIntent, string>>,
  repli: Readonly<Record<ModelIntent, readonly string[]>>,
  intent: ModelIntent,
  available?: readonly string[],
): ResolvedModel {
  // Les tables sont des Record totaux sur `ModelIntent` : l'accès ne peut pas être
  // indéfini, mais `noUncheckedIndexedAccess` (tsconfig.base) l'ignore par construction.
  const nominal = table[intent] ?? table.sonnet;
  if (!available || available.length === 0) return { id: nominal, fellBack: false };
  if (available.includes(nominal)) return { id: nominal, fellBack: false };

  for (const candidate of repli[intent] ?? []) {
    if (available.includes(candidate)) return { id: candidate, fellBack: true };
  }
  // Aucun modèle connu : on demande quand même le nominal plutôt que d'inventer un nom.
  // Le service refusera avec un message exploitable, ce qui vaut mieux qu'un identifiant
  // fabriqué par nos soins.
  return { id: nominal, fellBack: false };
}

/**
 * Choisit le modèle pour une intention. `available` non fourni = tout est disponible
 * (cas nominal : c'est le service qui tranche, pas nous). Défaut : ANCIENS modèles, voir
 * `MODEL_BY_INTENT_NOUVEAUX_LIVRES`.
 */
export function resolveModel(intent: ModelIntent, available?: readonly string[]): ResolvedModel {
  return resoudre(MODEL_BY_INTENT, FALLBACK_ORDER, intent, available);
}

/** Même contrat, modèles des livres neufs (opus-5-5, sonnet-5-5). À passer explicitement. */
export function resolveModelNouveauLivre(
  intent: ModelIntent,
  available?: readonly string[],
): ResolvedModel {
  return resoudre(
    MODEL_BY_INTENT_NOUVEAUX_LIVRES,
    FALLBACK_ORDER_NOUVEAUX_LIVRES,
    intent,
    available,
  );
}
