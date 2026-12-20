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
import { z } from "zod";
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
        // La garde est exigée AVANT la clé : ce test vise bien l'absence de clé.
        garde: { dernierRefus: null, reserver: async () => "r", solder: async () => {} },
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

describe("passerelleDuMode — la garde d'argent (2.4-a)", () => {
  const garde = {
    dernierRefus: null,
    reserver: async () => "r",
    solder: async () => {},
  };
  const env = { ANTHROPIC_API_KEY: "sk-ant-api03-FAUSSE-aaaaaaaaaaaaaaaa" };
  const charger = async () => ({
    default: class {
      messages = { stream: () => ({}) };
    },
  });

  it("`api-key` SANS garde : CONFIG_INVALID, avant toute lecture de clé", async () => {
    await expect(
      passerelleDuMode(config("api-key"), {
        secretsDir: "/inexistant",
        journal: journalFactice(),
        env,
        charger,
      }),
    ).rejects.toThrow(/garde d'argent est obligatoire/);
  });

  it("`api-key` avec garde : la passerelle se construit, en anciens ou nouveaux modèles", async () => {
    for (const modeles of ["anciens", "nouveaux"] as const) {
      const p = await passerelleDuMode(config("api-key"), {
        secretsDir: "/inexistant",
        journal: journalFactice(),
        env,
        charger,
        garde,
        modeles,
      });
      expect(p.mode).toBe("api-key");
    }
  });

  it("`api-key` accepte le choix de modèles par run (2.4-b)", async () => {
    const lus: (string | undefined)[] = [];
    const p = await passerelleDuMode(config("api-key"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env,
      charger,
      garde,
      modelesDuRun: async (runId) => {
        lus.push(runId);
        return "nouveaux";
      },
    });
    expect(p.mode).toBe("api-key");
    // Construire la passerelle ne lit rien : le choix se fait à chaque appel, par run.
    expect(lus).toEqual([]);
  });

  it("en forfait, aucune garde n'est exigée : rien ne se réserve", async () => {
    const p = await passerelleDuMode(config("claude-max"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env: {},
      charger: async () => ({ query: () => ({}) }),
    });
    expect(p.mode).toBe("claude-max");
  });
});

/* ====================================== le modèle ENVOYÉ, pas seulement la construction (2.4-b) */

describe("passerelleDuMode — les modèles par livre arrivent jusqu'à l'appel", () => {
  const requete = (runId?: string) => ({
    promptKey: "E3-redacteur-chapitre",
    compiled: "Rédige le chapitre 1.",
    model: "sonnet" as const,
    outputSchema: z.object({ ok: z.boolean() }),
    meta: { context: "test", ...(runId === undefined ? {} : { runId }) },
  });

  /** Faux SDK de l'agent : note le modèle demandé à chaque appel. */
  function fauxAgent() {
    const modeles: unknown[] = [];
    const query = (input: { options?: Record<string, unknown> }) => {
      modeles.push(input.options?.["model"]);
      return (async function* () {
        yield { type: "result", subtype: "success", result: '{"ok":true}' };
      })();
    };
    return { query, modeles };
  }

  /** Faux SDK de l'API : note le `model` du corps envoyé à chaque appel. */
  function fauxApi() {
    const modeles: unknown[] = [];
    class Anthropic {
      messages = {
        stream: (body: Record<string, unknown>) => {
          modeles.push(body["model"]);
          return {
            async *[Symbol.asyncIterator]() {
              yield { type: "message_stop" };
            },
            finalMessage: async () => ({
              content: [{ type: "text", text: '{"ok":true}' }],
              stop_reason: "end_turn",
              usage: { input_tokens: 1, output_tokens: 1 },
            }),
          };
        },
      };
    }
    return { charger: async () => ({ default: Anthropic }), modeles };
  }

  const garde = { dernierRefus: null, reserver: async () => "r", solder: async () => {} };
  const env = { ANTHROPIC_API_KEY: "sk-ant-api03-FAUSSE-aaaaaaaaaaaaaaaa" };

  it("`claude-max`, livre neuf (modelesDuRun) : le modèle DEMANDÉ est le nouveau", async () => {
    const { query, modeles } = fauxAgent();
    const lus: (string | undefined)[] = [];
    const p = await passerelleDuMode(config("claude-max"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env: {},
      charger: async () => ({ query }),
      modelesDuRun: async (runId) => {
        lus.push(runId);
        return "nouveaux";
      },
    });
    const sortie = await p.gateway.run(requete("run-1"));
    expect(sortie.ok).toBe(true);
    expect(modeles).toEqual(["claude-sonnet-5-5"]);
    expect(lus).toEqual(["run-1"]);
  });

  it("`claude-max`, livre commencé : l'ancien modèle, comme avant", async () => {
    const { query, modeles } = fauxAgent();
    const p = await passerelleDuMode(config("claude-max"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env: {},
      charger: async () => ({ query }),
      modelesDuRun: async () => "anciens",
    });
    await p.gateway.run(requete("run-2"));
    expect(modeles).toEqual(["claude-sonnet-5"]);
  });

  it("`claude-max` avec `modeles: nouveaux` (sans choix par run) : le nouveau modèle", async () => {
    const { query, modeles } = fauxAgent();
    const p = await passerelleDuMode(config("claude-max"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env: {},
      charger: async () => ({ query }),
      modeles: "nouveaux",
    });
    await p.gateway.run(requete());
    expect(modeles).toEqual(["claude-sonnet-5-5"]);
  });

  it("`api-key`, livre neuf : le `model` du corps envoyé est le nouveau", async () => {
    const { charger, modeles } = fauxApi();
    const p = await passerelleDuMode(config("api-key"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env,
      charger,
      garde,
      modelesDuRun: async () => "nouveaux",
    });
    const sortie = await p.gateway.run(requete("run-3"));
    expect(sortie.ok).toBe(true);
    expect(modeles).toEqual(["claude-sonnet-5-5"]);
  });

  it("`api-key` avec `modeles: nouveaux` (sans choix par run) : le nouveau modèle", async () => {
    const { charger, modeles } = fauxApi();
    const p = await passerelleDuMode(config("api-key"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env,
      charger,
      garde,
      modeles: "nouveaux",
    });
    await p.gateway.run(requete());
    expect(modeles).toEqual(["claude-sonnet-5-5"]);
  });

  it("`api-key`, livre commencé : l'ancien modèle ; sans run, l'ancien aussi", async () => {
    const { charger, modeles } = fauxApi();
    const p = await passerelleDuMode(config("api-key"), {
      secretsDir: "/inexistant",
      journal: journalFactice(),
      env,
      charger,
      garde,
      modelesDuRun: async () => "anciens",
    });
    await p.gateway.run(requete("run-4"));
    await p.gateway.run(requete());
    expect(modeles).toEqual(["claude-sonnet-5", "claude-sonnet-5"]);
  });
});
