/**
 * `bookforge doctor` — LE PAQUET QUE LE MODE RÉEL EXIGE.
 *
 * Le lot 10 a rendu `config.llm.mode` effectif (D-036 §1) : le worker construit désormais la
 * passerelle que la configuration demande, et refuse de démarrer si le SDK correspondant
 * n'est pas installé — plutôt que de retomber en silence sur la simulation.
 *
 * Ce refus crée aussitôt un devoir pour le doctor. Sans cette sonde, il rendait « TOUT VERT »
 * sur une installation où le worker meurt à la première seconde, et l'utilisateur aurait
 * cherché la panne partout sauf là. Un contrôle absent n'est pas un contrôle vert : c'est la
 * règle que ce dépôt applique depuis dix lots, et elle vaut pour le contrôle qu'on vient de
 * rendre nécessaire.
 */

import { describe, expect, it } from "vitest";
import { defaultConfig, createPaths, type BookForgeConfig } from "@bookforge/shared";
import { checkLlmSdk } from "./doctor";

function deps(
  mode: BookForgeConfig["llm"]["mode"],
  installes: readonly string[],
): Parameters<typeof checkLlmSdk>[0] {
  const config = defaultConfig();
  config.llm.mode = mode;
  return {
    config,
    paths: createPaths("/donnees"),
    moduleResolvable: async (specifier: string) => installes.includes(specifier),
  } as Parameters<typeof checkLlmSdk>[0];
}

describe("doctor — le SDK que le mode configuré réclame", () => {
  it("mode `mock` : aucun SDK n'est nécessaire, la sonde est IGNORÉE et non verte", async () => {
    // « Ignorée » et « verte » ne disent pas la même chose, et c'est tout le sujet : verte
    // affirmerait qu'un contrôle a eu lieu.
    const resultat = await checkLlmSdk(deps("mock", []));
    expect(resultat.status).toBe("skip");
  });

  it("mode `claude-max` sans le SDK : ÉCHEC, avec la commande d'installation", async () => {
    const resultat = await checkLlmSdk(deps("claude-max", []));
    expect(resultat.status).toBe("fail");
    expect(resultat.detail).toContain("@anthropic-ai/claude-agent-sdk");
    expect(resultat.fix).toContain("pnpm add");
  });

  it("mode `claude-max` avec le SDK : vert", async () => {
    const resultat = await checkLlmSdk(deps("claude-max", ["@anthropic-ai/claude-agent-sdk"]));
    expect(resultat.status).toBe("ok");
  });

  it("mode `api-key` : c'est l'AUTRE paquet qui est exigé", async () => {
    // Les deux modes réels ne demandent pas le même SDK. Vérifier l'un pour l'autre aurait
    // donné un vert exact et inutile.
    expect((await checkLlmSdk(deps("api-key", ["@anthropic-ai/claude-agent-sdk"]))).status).toBe(
      "fail",
    );
    expect((await checkLlmSdk(deps("api-key", ["@anthropic-ai/sdk"]))).status).toBe("ok");
  });
});
