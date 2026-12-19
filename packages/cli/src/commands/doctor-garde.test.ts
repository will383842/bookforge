/**
 * `bookforge doctor` — la garde d'argent (2.4-a) : clés A/B/C PRÉSENTES (jamais leur valeur),
 * prix connus pour les modèles des deux générations, dernier plafond. Il n'appelle jamais le service.
 */

import { describe, expect, it } from "vitest";
import { defaultConfig, createPaths, type BookForgeConfig } from "@bookforge/shared";
import { checkGardeDepense } from "./doctor";

const SECRET = "sk-ant-api03-SECRET-NE-DOIT-JAMAIS-APPARAITRE";

function deps(
  mode: BookForgeConfig["llm"]["mode"],
  env: Record<string, string>,
  plafond?: string,
): Parameters<typeof checkGardeDepense>[0] {
  const config = defaultConfig();
  config.llm.mode = mode;
  return {
    config,
    paths: createPaths("/donnees"),
    env,
    secretFiles: async () => [],
    dernierPlafond: plafond === undefined ? undefined : async () => plafond,
  } as unknown as Parameters<typeof checkGardeDepense>[0];
}

describe("doctor — garde d'argent", () => {
  it("mode `mock` : ignorée, jamais verte", async () => {
    expect((await checkGardeDepense(deps("mock", {}))).status).toBe("skip");
  });

  it("api-key : dit quels comptes ont une clé, sans jamais en écrire la valeur", async () => {
    const r = await checkGardeDepense(
      deps("api-key", { ANTHROPIC_API_KEY: SECRET, ANTHROPIC_API_KEY_2: SECRET + "2" }, "60.00"),
    );
    expect(r.status).toBe("ok");
    expect(r.detail).toContain("A, B");
    expect(r.detail).not.toContain("C présente");
    expect(JSON.stringify(r)).not.toContain("SECRET");
    expect(r.detail).toContain("60,00 $");
  });

  it("api-key sans aucune clé : échec", async () => {
    const r = await checkGardeDepense(deps("api-key", {}));
    expect(r.status).toBe("fail");
  });

  it("dernier plafond inconnu : le dit, sans échec", async () => {
    const r = await checkGardeDepense(deps("api-key", { ANTHROPIC_API_KEY: SECRET }));
    expect(r.status).toBe("ok");
    expect(r.detail).toMatch(/plafond.*(inconnu|aucun)/i);
  });
});
