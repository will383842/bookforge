/** Les enfants de la sauvegarde ne reçoivent jamais une clé (tâche 3.2-b, D-194). */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  NOMS_SECRETS,
  DELAIS_COMMANDES_MS,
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
  it("sans secrets : aucune clé ni jeton du forfait, le chemin et la maison passent", () => {
    const e = environnementSansSecrets(ENV);
    for (const nom of NOMS_SECRETS) expect(e).not.toHaveProperty(nom);
    expect(e["PATH"]).toBe("/usr/bin");
    expect(e["HOME"]).toBe("/home/x");
  });

  it("liste AUTORISÉE (PR 63, finitions point 6) : un secret au nom inconnu ne passe pas", () => {
    const e = environnementSansSecrets({
      ...ENV,
      STRIPE_SECRET_KEY: "sk_live_inconnu",
      MON_NOUVEAU_JETON: "x",
      OPENAI_API_KEY: "sk-autre",
      AWS_SECRET_ACCESS_KEY: "aws",
      NPM_TOKEN: "npm",
    });
    for (const nom of [
      "STRIPE_SECRET_KEY",
      "MON_NOUVEAU_JETON",
      "OPENAI_API_KEY",
      "AWS_SECRET_ACCESS_KEY",
      "NPM_TOKEN",
      "DATABASE_URL",
    ]) {
      expect(e).not.toHaveProperty(nom);
    }
  });

  it("ce dont `docker` et `tar` ont besoin passe : chemin, dossiers, langue, contexte docker", () => {
    const attendu = {
      PATH: "/usr/bin",
      HOME: "/home/x",
      TMPDIR: "/tmp",
      LANG: "fr_FR.UTF-8",
      LC_ALL: "C.UTF-8",
      TZ: "UTC",
      XDG_RUNTIME_DIR: "/run/user/1000",
      DOCKER_HOST: "unix:///var/run/docker.sock",
      DOCKER_CONFIG: "/home/x/.docker",
      COMPOSE_PROJECT_NAME: "bookforge",
    };
    expect(environnementSansSecrets({ ...ENV, ...attendu })).toMatchObject(attendu);
  });

  it("`docker` et `tar` ne reçoivent plus le jeton du workflow (PR 63, 2e passage, point 6)", () => {
    const e = environnementSansSecrets({ ...ENV, GITHUB_TOKEN: "autre-jeton" });
    expect(e).not.toHaveProperty("GH_TOKEN");
    expect(e).not.toHaveProperty("GITHUB_TOKEN");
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

describe("PR 63 point 5 : durée maximale des commandes", () => {
  const env = { PATH: process.env["PATH"] ?? "" };

  it("`gh`, `docker` et `tar` ont une durée maximale par défaut", () => {
    expect(Object.keys(DELAIS_COMMANDES_MS).sort()).toEqual(["docker", "gh", "tar"]);
    for (const d of Object.values(DELAIS_COMMANDES_MS)) {
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(30 * 60_000);
    }
  });

  it("une commande qui dépasse sa durée est tuée : échec net, message clair, sans attendre", async () => {
    const exec = creerExecuteur(env, { delaisMs: { sleep: 150 } });
    const debut = Date.now();
    const r = await exec("sleep", ["30"], {});
    expect(r.ok).toBe(false);
    expect(r.stderr).toContain("sleep");
    expect(r.stderr).toMatch(/durée maximale/);
    expect(Date.now() - debut).toBeLessThan(5_000);
  });

  it("une commande rapide n'est pas touchée", async () => {
    const exec = creerExecuteur(env, { delaisMs: { sh: 5_000 } });
    const r = await exec("sh", ["-c", "echo ok"], {});
    expect(r).toMatchObject({ ok: true, stdout: "ok\n" });
  });

  it("avec un fichier de sortie aussi : l'échec est dit", async () => {
    const exec = creerExecuteur(env, { delaisMs: { sh: 150 } });
    const dossier = await mkdtemp(join(tmpdir(), "bookforge-delai-"));
    try {
      const r = await exec("sh", ["-c", "sleep 30"], { stdoutFile: join(dossier, "sortie") });
      expect(r.ok).toBe(false);
      expect(r.stderr).toMatch(/durée maximale/);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });
});
