/**
 * RELECTURE ADVERSARIALE — LA DÉCISION DE BOUCLE (docs/17 §5, rôle « casseur »).
 *
 * `decideLoop` est pur et borné — c'est sa force. Ce fichier l'attaque sur les salves que
 * personne n'écrit en exemple : le même juge DEUX fois dans une salve (un rejeu partiel,
 * un bug d'exécuteur), et le juge non bloquant qui refuse seul jusqu'à la dernière boucle.
 * La règle « AUCUN abaissement automatique de seuil » (docs/08 §2.3) ne vaut que si la
 * décision reste juste sur ces entrées-là aussi.
 */

import { describe, expect, it } from "vitest";
import { MAX_JUDGE_LOOPS, decideLoop } from "./loop";

const vue = (judgeKey: string, passed: boolean, blocking = true) => ({
  judgeKey,
  passed,
  blocking,
});

describe("verdicts contradictoires — le même juge deux fois dans une salve", () => {
  it("fait gagner l'ÉCHEC quand le même juge dit oui puis non", () => {
    // Un rejeu partiel (reprise après coupure au milieu d'une salve) peut produire deux
    // verdicts du même juge dans la même boucle. La décision doit être CONSERVATRICE :
    // un refus présent dans la salve commande une réécriture, même si un doublon du même
    // juge dit le contraire — l'inverse ferait converger un chapitre sur le verdict le
    // plus complaisant des deux.
    const decision = decideLoop([vue("J1-enfant", true), vue("J1-enfant", false)], 1);
    expect(decision.kind).toBe("rewrite");
    if (decision.kind === "rewrite") {
      expect(decision.failedJudges).toEqual(["J1-enfant"]);
      expect(decision.passes).toEqual(["W3"]);
    }
  });

  it("dédoublonne les PASSES mais pas les juges en échec — asymétrie figée", () => {
    // Deux refus du même juge : les passes sont dédupliquées (un Set), mais `failedJudges`
    // garde le doublon. Conséquence en aval : le message d'arbitrage et les verdicts
    // transmis aux passes W citent deux fois le même juge — bruyant mais sans danger.
    // Le test FIGE cette asymétrie : si quelqu'un déduplique les juges, il doit le faire
    // en connaissance de cause (le rapport d'arbitrage change de forme).
    const decision = decideLoop([vue("J1-enfant", false), vue("J1-enfant", false)], 1);
    expect(decision.kind).toBe("rewrite");
    if (decision.kind === "rewrite") {
      expect(decision.passes).toEqual(["W3"]);
      expect(decision.failedJudges).toEqual(["J1-enfant", "J1-enfant"]);
    }
  });

  it("escalade en arbitrage avec le doublon tel quel à la dernière boucle", () => {
    const decision = decideLoop([vue("J6-ennui", false), vue("J6-ennui", false)], MAX_JUDGE_LOOPS);
    expect(decision.kind).toBe("arbitration");
    if (decision.kind === "arbitration") {
      expect(decision.failedJudges).toEqual(["J6-ennui", "J6-ennui"]);
    }
  });
});

describe("juge non bloquant seul en échec — « non bloquant » doit vouloir dire quelque chose", () => {
  it("converge à CHAQUE boucle, y compris la troisième, sur un refus purement consultatif", () => {
    // Un juge consultatif qui refuse trois boucles de suite ne doit JAMAIS envoyer le run
    // en arbitrage : docs/08 — un refus non bloquant s'archive dans le rapport, point.
    // Si cette propriété cassait, chaque livre paierait des arbitrages humains pour des
    // avis qui n'engagent rien.
    for (let boucle = 1; boucle <= MAX_JUDGE_LOOPS; boucle += 1) {
      const decision = decideLoop([vue("J13-buzz", false, false), vue("J1-enfant", true)], boucle);
      expect(decision.kind, `boucle ${boucle}`).toBe("converged");
    }
  });

  it("ne demande pas de passe de réécriture pour un juge non bloquant SANS passe associée", () => {
    // « J13-buzz » n'est pas dans PASS_BY_JUDGE. S'il était compté parmi les échecs, la
    // table fermée LÈVERAIT (CONFIG_INVALID) — le filtre « bloquant d'abord » est donc ce
    // qui protège la salve entière d'un crash pour un avis consultatif.
    expect(() => decideLoop([vue("J13-buzz", false, false)], 1)).not.toThrow();
  });

  it("une salve ENTIÈREMENT non bloquante et en échec converge — figé, pour que ce soit un choix", () => {
    // Cas extrême : un moule qui rendrait tous ses juges consultatifs. La boucle déclare
    // la cible acquise sans qu'aucun juge ne l'ait approuvée — c'est la conséquence logique
    // de « seuls les bloquants commandent », et elle mérite d'être visible dans un test.
    const decision = decideLoop([vue("J13-buzz", false, false), vue("J6-ennui", false, false)], 1);
    expect(decision.kind).toBe("converged");
  });
});
