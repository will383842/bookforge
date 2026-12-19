/**
 * LE CHOIX DE LA PASSERELLE — le défaut qui rendait le produit incapable d'écrire un livre.
 *
 * `config.llm.mode` existe depuis le lot 1, avec ses trois valeurs (`mock`, `claude-max`,
 * `api-key`), son schéma, sa documentation et sa ligne dans `.env.example`. Personne ne le
 * lisait. `main.ts` écrivait `options?.gateway ?? createMockGateway()`, et comme le
 * démarrage réel appelle `startWorker()` sans options, le worker tournait sur la passerelle
 * de simulation — toujours, quelle que soit la configuration.
 *
 * La conséquence n'est pas un inconfort : un utilisateur qui pose `mode: "claude-max"`,
 * lance un livre et attend deux heures obtient un manuscrit de FIXTURES, croit avoir
 * consommé son quota, et n'a reçu aucun message. C'est la même famille que
 * `rearmerLesPausesQuota` — écrit, testé, appelé par personne — au seul endroit où elle
 * coûte le produit entier.
 *
 * Ce que ces tests fixent, et qui ne doit jamais reculer :
 * 1. le mode CONFIGURÉ est celui qui décide ;
 * 2. le défaut de configuration reste `mock`, donc une installation neuve ne consomme
 *    jamais de quota par surprise (ADR-8) ;
 * 3. un mode réel dont le SDK manque ÉCHOUE en le disant, et ne retombe JAMAIS en silence
 *    sur la simulation — un repli muet est précisément le défaut qu'on corrige.
 */

import { describe, expect, it } from "vitest";
import { defaultConfig, type BookForgeConfig } from "@bookforge/shared";
import { passerelleDuMode } from "./passerelle";

/** Un journal qui ne fait rien mais EXISTE : le paramètre est requis, c'est le sujet. */
const journalFactice = () => async () => {};

function config(mode: BookForgeConfig["llm"]["mode"]): BookForgeConfig {
  const base = defaultConfig();
  base.llm.mode = mode;
  return base;
}

describe("passerelleDuMode — ce que `config.llm.mode` commande vraiment", () => {
  it("`mock` rend la passerelle de simulation", async () => {
    const passerelle = await passerelleDuMode(config("mock"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
    });
    expect(passerelle.mode).toBe("mock");
    expect(passerelle.gateway).toBeDefined();
  });

  it("le défaut de la configuration est `mock` : rien ne consomme de quota par surprise", () => {
    // ADR-8. Le garde-fou déplacé, pas retiré : il n'est plus dans une valeur par défaut de
    // code (que la configuration ne pouvait pas contredire), il est dans la configuration.
    expect(defaultConfig().llm.mode).toBe("mock");
  });

  it("`claude-max` sans le SDK ÉCHOUE, et nomme ce qu'il faut installer", async () => {
    // Le repli silencieux sur le mock serait le défaut d'origine, reconduit : deux heures
    // de fabrication et un manuscrit de fixtures, sans un mot.
    await expect(
      passerelleDuMode(config("claude-max"), {
        secretsDir: "/inexistant",
        journal: journalFactice(),
        charger: async () => {
          throw new Error("ERR_MODULE_NOT_FOUND");
        },
      }),
    ).rejects.toThrow(/claude-agent-sdk/);
  });

  it("`api-key` sans clé ÉCHOUE, et dit où la déposer", async () => {
    await expect(
      passerelleDuMode(config("api-key"), {
        secretsDir: "/inexistant",
        journal: journalFactice(),
        // Environnement explicitement vide : le résultat ne dépend pas de la machine du test.
        env: {},
      }),
    ).rejects.toThrow(/anthropic/i);
  });

  it("`claude-max` construit la vraie passerelle quand le SDK est là", async () => {
    const passerelle = await passerelleDuMode(config("claude-max"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env: {},
      // On prouve le CHEMIN, pas le SDK : ce que le test garantit est qu'aucune branche ne
      // retombe sur la simulation.
      charger: async () => ({ query: () => ({}) as never }),
    });
    expect(passerelle.mode).toBe("claude-max");
    expect(passerelle.gateway).toBeDefined();
  });
});
