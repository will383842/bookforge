/**
 * LE CÂBLAGE DE `main.ts` — ce que les tests de comportement ne peuvent pas voir.
 *
 * Ce fichier lit le SOURCE plutôt que d'exécuter du code, et ce n'est pas une facilité :
 * `startWorker` ouvre Redis, BullMQ, un serveur WebSocket sur le port 4781 et une connexion
 * Prisma. L'exécuter dans la suite unitaire coûterait plus cher que tout le reste, et
 * échouerait sur une machine sans Redis — c'est-à-dire qu'il serait ignoré, donc inutile.
 *
 * Le dépôt a déjà ce réflexe ailleurs : `pipeline.test.ts` lit `migration.sql` pour vérifier
 * que le code et le SQL déclarent les mêmes statuts actifs. Même raison ici.
 *
 * **Pourquoi ce test existe.** `rearmerLesPausesQuota` a passé six lots écrit, testé, et
 * appelé par personne : le comportement était juste, la fonction couverte, et le produit
 * cassé — un run pausé pour quota restait figé pour toujours. Aucun test de comportement ne
 * pouvait le voir, parce qu'ils appelaient tous la fonction directement. Le seul défaut
 * était l'absence d'un appel dans `main.ts`, et c'est très exactement ce que ce fichier
 * surveille.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const MAIN = readFileSync(fileURLToPath(new URL("./main.ts", import.meta.url)), "utf8");

/** Le source sans ses commentaires : un mot cité dans une explication n'est pas un appel. */
const CODE = MAIN.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("câblage de main.ts — les branchements que rien d'autre ne vérifie", () => {
  it("le battement périodique est BRANCHÉ au consommateur de commandes", () => {
    // C'est le seul tic du worker : sans lui, le réveil des pauses de quota n'est appelé
    // par personne, et un run pausé reste figé pour toujours (docs/06 §5).
    expect(CODE).toContain("battementDuWorker");
    expect(CODE).toMatch(/aChaqueTour:\s*async\s*\(\)\s*=>\s*\{[\s\S]*?battementDuWorker/);
  });

  it("le consommateur de `CommandQueue` est démarré", () => {
    // Sans lui, les neuf boutons du Studio écrivent une ligne que personne ne lit : l'UI
    // dit « le worker la prendra » et rien ne se passe, sans erreur nulle part (D-032).
    expect(CODE).toContain("startCommandConsumer(");
    expect(CODE).toMatch(/relancer:\s*async\s*\(runId\)/);
  });

  it("les runs actifs sont repris au démarrage (docs/06 §5)", () => {
    // « Après extinction de la machine, le DAG reprend EXACTEMENT où il était. »
    expect(CODE).toContain("runningRunIds(");
    expect(CODE).toContain("resumeRun(");
  });

  it("tout ce qui est ouvert est refermé — sinon le port 4781 reste pris", () => {
    for (const fermeture of ["commandes.close()", "websocket.close()", "prisma.$disconnect()"]) {
      expect(CODE, `fermeture manquante : ${fermeture}`).toContain(fermeture);
    }
  });

  it("la passerelle par défaut est le MOCK, jamais la vraie", () => {
    // Un worker qui consommerait du quota parce que quelqu'un a oublié un argument serait
    // un défaut coûteux et silencieux (ADR-8).
    expect(CODE).toMatch(/options\?\.gateway\s*\?\?\s*createMockGateway\(\)/);
  });
});
