/**
 * LA NATURE D'UNE PAUSE — parce que `paused_user` en recouvre trois, et qu'elles appellent
 * des gestes opposés.
 *
 * La machine à états n'a qu'un statut pour « le run est gelé et attend un humain ». Trois
 * situations très différentes y aboutissent :
 *
 * 1. **L'utilisateur a cliqué sur pause** — il reprendra au clic, quand il voudra. Rien ne
 *    l'attend.
 * 2. **Un point de contrôle est atteint** (ADR-9, docs/06 §2) — le travail est FAIT, le
 *    pipeline est allé au bout de ce qu'il pouvait, et il attend que l'auteur valide.
 * 3. **Le Tribunal ne converge pas** (docs/08 §2.3) — il faut trancher un verdict, pas
 *    valider un livre.
 *
 * La bibliothèque affichait les trois avec le même badge : « En pause — reprise au clic ».
 * Sur un livre TERMINÉ qui attendait sa validation, ce libellé disait exactement l'inverse
 * de la vérité — « vous avez mis ça en pause, reprenez quand vous voulez » au lieu de
 * « votre livre est prêt, il n'attend plus que vous ». Signalé par l'utilisateur le
 * 2026-08-09, sur le premier livre complet du produit.
 *
 * Les PHRASES sont ici, et le worker compose ses motifs avec elles : le Studio les
 * reconnaît donc par construction. C'est la règle de D-048 — une règle dupliquée est une
 * règle qui divergera — appliquée à une chaîne de caractères, qui est le pire endroit où
 * laisser deux copies.
 */

/** Le fragment que porte le motif d'un point de contrôle humain (ADR-9). */
export const PHRASE_VALIDATION_HUMAINE = "attend une validation humaine";

/** Le fragment que porte le motif d'un arbitrage de verdict (docs/08 §2.3). */
export const PHRASE_ARBITRAGE = "Arbitrage requis";

export type NaturePause = "validation" | "arbitrage" | "utilisateur";

/**
 * Ce que le run attend vraiment. Un motif absent ou méconnu vaut « utilisateur » : c'est le
 * cas le moins alarmant, et annoncer une validation qui n'est pas demandée enverrait
 * l'auteur chercher un bouton qui n'existe pas.
 */
export function naturePause(pausedReason: string | null | undefined): NaturePause {
  if (pausedReason === null || pausedReason === undefined) return "utilisateur";
  if (pausedReason.includes(PHRASE_VALIDATION_HUMAINE)) return "validation";
  if (pausedReason.includes(PHRASE_ARBITRAGE)) return "arbitrage";
  return "utilisateur";
}
