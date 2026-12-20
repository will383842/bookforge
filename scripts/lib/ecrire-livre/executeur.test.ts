/** Les enfants de la sauvegarde ne reçoivent jamais une clé (tâche 3.2-b, D-194). */
import { describe, expect, it } from "vitest";
import {
  NOMS_SECRETS,
  creerExecuteur,
  environnementGhSobre,
  environnementSansSecrets,
} from "./executeur";

const ENV = {
  PATH: "/usr/bin",
  HOME: "/home/x",
  GH_TOKEN: "jeton-du-workflow",
  GITHUB_REPOSITORY: "o/r",
  DATABASE_URL: "postgresql://x",
  ANTHROPIC_API_KEY: "sk-ant-xxxxxxxxxxxxxxxxxxxxxxxx",
  ANTHROPIC_API_KEY_2: "sk-ant-yyyyyyyyyyyyyyyyyyyyyyyy",
  ANTHROPIC_API_KEY_3: "sk-ant-zzzzzzzzzzzzzzzzzzzzzzzz",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth",
};

describe("environnement des processus enfants", () => {
  it("sans secrets : tout le reste passe, aucune clé ni jeton du forfait", () => {
    const e = environnementSansSecrets(ENV);
    for (const nom of NOMS_SECRETS) expect(e).not.toHaveProperty(nom);
    expect(e["DATABASE_URL"]).toBe("postgresql://x");
    expect(e["PATH"]).toBe("/usr/bin");
  });

  it("`gh` : seulement chemin, maison, jeton du workflow et dépôt", () => {
    const e = environnementGhSobre(ENV);
    expect(Object.keys(e).sort()).toEqual([
      "GH_REPO",
      "GH_TOKEN",
      "GITHUB_REPOSITORY",
      "HOME",
      "PATH",
    ]);
    expect(e["GH_REPO"]).toBe("o/r");
  });

  it("l'exécuteur lance vraiment le processus avec CET environnement et lui seul", async () => {
    const exec = creerExecuteur({ PATH: process.env["PATH"] ?? "", SEUL: "oui" });
    const r = await exec("sh", ["-c", 'echo "$SEUL:${ANTHROPIC_API_KEY:-absente}"'], {});
    expect(r.ok).toBe(true);
    expect(r.stdout.trim()).toBe("oui:absente");
    const rate = await exec("sh", ["-c", "exit 3"], {});
    expect(rate.ok).toBe(false);
  });
});
