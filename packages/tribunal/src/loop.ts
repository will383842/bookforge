/**
 * La boucle qualité — les DÉCISIONS, pas l'exécution (docs/06 §2, docs/08 §2).
 *
 * « Boucle qualité : [juges du chapitre en ∥] → si échec : W1/W2/W3 ciblées → re-juges
 * (max 3). » Ce module est PUR : verdicts en entrée, décision en sortie. C'est ce qui rend
 * la convergence bornée TESTABLE sans base ni passerelle — et la borne des trois boucles
 * est précisément le genre de règle qui meurt quand elle vit diluée dans un exécuteur.
 *
 * Règle absolue (docs/08 §2.3) : « AUCUN abaissement automatique de seuil, jamais. » Rien
 * ici ne sait modifier un seuil ; la non-convergence rend `arbitration`, un point c'est
 * tout.
 */

import { BookForgeError } from "@bookforge/shared";

/** Bornes de docs/08 §2.3 : « 3 boucles max par cible ». */
export const MAX_JUDGE_LOOPS = 3;

/** Les passes de réécriture ciblées, dans l'ordre où elles s'appliquent. */
export const REWRITE_PASSES = ["W1", "W2", "W3"] as const;
export type RewritePass = (typeof REWRITE_PASSES)[number];

/**
 * Quelle passe répare quel juge.
 *
 * W1 (`chirurgien-du-fond`) « applique les verdicts des juges de FOND » : exactitude,
 * cohérence, redondance, ennui (il manque une histoire — c'est du fond), originalité,
 * structure, transformation, tension. W2 (`styliste`) répare la voix et la langue. W3
 * (`simplificateur-radical`) répare ce que J1 et J2 mesurent : densité et jargon.
 *
 * La table est FERMÉE : un juge absent d'ici qui échoue est une erreur de configuration,
 * pas un cas à deviner — deviner enverrait une passe de style réparer une erreur de fait.
 */
const PASS_BY_JUDGE: Readonly<Record<string, RewritePass>> = Object.freeze({
  "J1-enfant": "W3",
  "J2-anti-jargon": "W3",
  "J3-exactitude": "W1",
  "J4-coherence": "W1",
  "J5-anti-redondance": "W1",
  "J6-ennui": "W1",
  "J7-originalite": "W1",
  "J8-voix-auteur": "W2",
  "J9-langue": "W2",
  "J10-structure": "W1",
  "J14-transformation": "W1",
  "J15-tension": "W1",
  "J17-fluidite": "W1",
  // Les juges fiction (annexe 99 M) : le moule roman les substitue à J1/J3/J14 dans la
  // boucle de chapitre — sans ces lignes, le premier refus d'un J-F* levait CONFIG_INVALID
  // au lieu de réécrire, et la boucle qualité fiction était cassée PAR CONSTRUCTION.
  // Intrigue, personnages, continuité et émotion sont du FOND (W1) ; la prose est du style.
  "J-F1-intrigue": "W1",
  "J-F2-personnages": "W1",
  "J-F3-continuite": "W1",
  "J-F4-emotion": "W1",
  "J-F5-prose": "W2",
});

/** Vue minimale d'un verdict — ce que la décision a besoin de savoir, rien de plus. */
export interface VerdictView {
  judgeKey: string;
  blocking: boolean;
  passed: boolean;
}

export type LoopDecision =
  /** Tous les juges bloquants sont satisfaits : la cible est acquise. */
  | { kind: "converged"; loop: number }
  /** Des juges bloquants refusent : passes ciblées puis re-jugement. */
  | { kind: "rewrite"; loop: number; passes: RewritePass[]; failedJudges: string[] }
  /** Trois boucles épuisées : arbitrage humain, sans JAMAIS toucher un seuil. */
  | { kind: "arbitration"; loop: number; failedJudges: string[] };

/**
 * Décide de la suite après une salve de jugements.
 *
 * Seuls les juges BLOQUANTS commandent la boucle : un juge consultatif qui refuse est
 * archivé dans le rapport, pas transformé en réécriture — sinon « non bloquant » ne
 * voudrait rien dire.
 */
export function decideLoop(verdicts: readonly VerdictView[], loop: number): LoopDecision {
  if (loop < 1 || loop > MAX_JUDGE_LOOPS) {
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      `Boucle de jugement ${loop} hors bornes [1, ${MAX_JUDGE_LOOPS}] (docs/08 §2).`,
      { loop },
    );
  }
  if (verdicts.length === 0) {
    // Zéro verdict n'est pas une convergence : c'est une salve qui n'a pas eu lieu. La
    // déclarer acquise ferait passer une panne de Tribunal pour un texte parfait.
    throw new BookForgeError(
      "ILLEGAL_TRANSITION",
      "Aucun verdict rendu : la boucle ne peut pas conclure (docs/08 §2).",
      { loop },
    );
  }

  const refus = verdicts.filter((verdict) => verdict.blocking && !verdict.passed);
  if (refus.length === 0) return { kind: "converged", loop };

  const failedJudges = refus.map((verdict) => verdict.judgeKey);
  if (loop >= MAX_JUDGE_LOOPS) {
    return { kind: "arbitration", loop, failedJudges };
  }

  const passes = new Set<RewritePass>();
  for (const judgeKey of failedJudges) {
    const pass = PASS_BY_JUDGE[judgeKey];
    if (pass === undefined) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Aucune passe de réécriture n'est associée au juge « ${judgeKey} » : la table ` +
          `PASS_BY_JUDGE doit être complétée — deviner enverrait la mauvaise passe.`,
        { judgeKey },
      );
    }
    passes.add(pass);
  }

  // L'ordre est celui de REWRITE_PASSES : le fond d'abord (réécrire une phrase que W1 va
  // couper serait du travail perdu), le style ensuite, la simplification en dernier.
  return {
    kind: "rewrite",
    loop,
    passes: REWRITE_PASSES.filter((pass) => passes.has(pass)),
    failedJudges,
  };
}

/** La passe qui répare un juge — exposée pour les tests et le rapport. */
export function passForJudge(judgeKey: string): RewritePass | undefined {
  return PASS_BY_JUDGE[judgeKey];
}
