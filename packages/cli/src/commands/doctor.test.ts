import { describe, expect, it } from "vitest";
import { createPaths, defaultConfig, type BookForgeConfig } from "@bookforge/shared";
import {
  epubcheckJarPath,
  runDoctor,
  serviceEndpoint,
  type CheckResult,
  type DoctorDeps,
} from "./doctor";
import type { ExecResult } from "../lib/exec";

/* ------------------------------------------------------------------- doublures */

const okExec = (stdout: string): ExecResult => ({
  ok: true,
  code: 0,
  stdout,
  stderr: "",
  notFound: false,
  timedOut: false,
});

const missingExec = (): ExecResult => ({
  ok: false,
  code: null,
  stdout: "",
  stderr: "ENOENT",
  notFound: true,
  timedOut: false,
});

/** Machine « parfaite » : tout est vert. Chaque test dégrade une seule chose. */
function healthyDeps(overrides: Partial<DoctorDeps> = {}): DoctorDeps {
  const config: BookForgeConfig = defaultConfig();
  return {
    exec: async (command, args) => {
      if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
      if (command === "pnpm" && args.includes("playwright")) return okExec("Version 1.49.1");
      if (command === "docker" && args[0] === "info") return okExec("29.4.3");
      if (command === "docker") return okExec("Docker version 29.4.3");
      if (command === "java") return okExec('openjdk version "21.0.9" 2025-10-21 LTS');
      if (command === "gs") return okExec("10.04.0");
      if (command === "mmdc") return okExec("11.4.2");
      if (command === "claude") return okExec("2.0.0");
      return missingExec();
    },
    env: {},
    paths: createPaths("/tmp/bookforge-test"),
    config,
    nodeVersion: "v24.12.0",
    platform: "linux",
    freeDiskGb: async () => 250,
    tcpProbe: async () => true,
    pathExists: async () => true,
    posixMode: async () => 0o700,
    now: () => 0,
    ...overrides,
  };
}

const find = (checks: CheckResult[], key: string): CheckResult => {
  const check = checks.find((c) => c.key === key);
  if (!check) throw new Error(`vérification « ${key} » absente du rapport`);
  return check;
};

/* ---------------------------------------------------------------------- tests */

describe("bookforge doctor — couverture des prérequis (docs/02 §5, docs/03 §2)", () => {
  it("vérifie TOUT ce que la spécification demande, en une passe", async () => {
    const report = await runDoctor(healthyDeps());
    const keys = report.checks.map((c) => c.key);
    // docs/02 §5 : docker, binaires epubcheck/ghostscript/mmdc/chromium, session
    // Claude, espace disque, base joignable. + docs/03 §2 : node, pnpm, java.
    for (const expected of [
      "node",
      "pnpm",
      "docker",
      "docker-daemon",
      "postgres",
      "redis",
      "java",
      "epubcheck",
      "ghostscript",
      "mmdc",
      "chromium",
      "claude",
      "disque",
      "racine-donnees",
      "secrets",
    ]) {
      expect(keys, `vérification manquante : ${expected}`).toContain(expected);
    }
  });

  it("est vert sur une machine complète", async () => {
    const report = await runDoctor(healthyDeps());
    expect(report.ok).toBe(true);
    expect(report.failures).toBe(0);
  });
});

describe("bookforge doctor — affiche l'état RÉEL, jamais un état supposé", () => {
  it("rougit quand le démon Docker est éteint, et propose la réparation", async () => {
    const report = await runDoctor(
      healthyDeps({
        exec: async (command, args) => {
          if (command === "docker" && args[0] === "info") {
            return {
              ok: false,
              code: 1,
              stdout: "",
              stderr: "cannot connect",
              notFound: false,
              timedOut: false,
            };
          }
          if (command === "docker") return okExec("Docker version 29.4.3");
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "pnpm") return okExec("Version 1.49.1");
          if (command === "java") return okExec('openjdk version "21"');
          return okExec("1.0.0");
        },
      }),
    );
    const daemon = find(report.checks, "docker-daemon");
    expect(daemon.status).toBe("fail");
    expect(daemon.fix).toMatch(/Docker/);
    expect(report.ok).toBe(false);
  });

  it("rougit quand Postgres ou Redis ne répond pas", async () => {
    const report = await runDoctor(healthyDeps({ tcpProbe: async () => false }));
    expect(find(report.checks, "postgres").status).toBe("fail");
    expect(find(report.checks, "redis").status).toBe("fail");
    expect(report.ok).toBe(false);
  });

  it("refuse une version de Node inférieure au plancher", async () => {
    const report = await runDoctor(healthyDeps({ nodeVersion: "v18.20.4" }));
    expect(find(report.checks, "node").status).toBe("fail");
    expect(report.ok).toBe(false);
  });

  it("refuse un Java trop ancien pour epubcheck", async () => {
    const report = await runDoctor(
      healthyDeps({
        exec: async (command, args) => {
          if (command === "java") return okExec('openjdk version "1.8.0_392"');
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          return okExec("1.0.0");
        },
      }),
    );
    // « 1.8 » → majeure 1 < 11 : la version doit être refusée, pas approuvée.
    expect(find(report.checks, "java").status).toBe("fail");
  });

  it("signale un binaire optionnel manquant en avertissement, sans rougir", async () => {
    const report = await runDoctor(
      healthyDeps({
        exec: async (command, args) => {
          if (command === "gs" || command === "mmdc") return missingExec();
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "pnpm") return okExec("Version 1.49.1");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          if (command === "java") return okExec('openjdk version "21"');
          return okExec("1.0.0");
        },
      }),
    );
    expect(find(report.checks, "ghostscript").status).toBe("warn");
    expect(find(report.checks, "mmdc").status).toBe("warn");
    expect(report.ok).toBe(true);
    expect(report.warnings).toBeGreaterThanOrEqual(2);
  });

  it("rougit quand le jar epubcheck est absent (le gate du lot 6 en dépend)", async () => {
    const report = await runDoctor(healthyDeps({ pathExists: async () => false }));
    expect(find(report.checks, "epubcheck").status).toBe("fail");
  });

  it("rougit sous le seuil d'alerte disque et avertit sous le seuil confortable", async () => {
    const critique = await runDoctor(healthyDeps({ freeDiskGb: async () => 3 }));
    expect(find(critique.checks, "disque").status).toBe("fail");
    const juste = await runDoctor(healthyDeps({ freeDiskGb: async () => 7 }));
    expect(find(juste.checks, "disque").status).toBe("warn");
    expect(juste.ok).toBe(true);
  });

  it("mesure la durée avec l'horloge injectée", async () => {
    let t = 0;
    const report = await runDoctor(healthyDeps({ now: () => (t += 5) }));
    expect(report.durationMs).toBeGreaterThan(0);
  });
});

describe("bookforge doctor — session Claude (docs/05, docs/18 §1)", () => {
  it("n'exige aucune session en mode mock (ADR-8)", async () => {
    const report = await runDoctor(healthyDeps());
    const claude = find(report.checks, "claude");
    expect(claude.status).toBe("skip");
    expect(claude.required).toBe(false);
  });

  it("exige le CLI claude en mode claude-max", async () => {
    const config = defaultConfig();
    config.llm.mode = "claude-max";
    const report = await runDoctor(
      healthyDeps({
        config,
        exec: async (command, args) => {
          if (command === "claude") return missingExec();
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "pnpm") return okExec("Version 1.49.1");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          if (command === "java") return okExec('openjdk version "21"');
          return okExec("1.0.0");
        },
      }),
    );
    const claude = find(report.checks, "claude");
    expect(claude.status).toBe("fail");
    expect(claude.fix).toMatch(/claude login|Claude Code/);
    expect(report.ok).toBe(false);
  });

  it("avertit si le CLI est là mais qu'aucun identifiant n'est présent", async () => {
    const config = defaultConfig();
    config.llm.mode = "claude-max";
    const report = await runDoctor(
      healthyDeps({ config, pathExists: async (p) => !p.includes(".claude") }),
    );
    const claude = find(report.checks, "claude");
    expect(claude.status).toBe("warn");
    expect(claude.fix).toBe("claude login");
    // Un simple avertissement ne doit pas bloquer : le doctor reste utilisable.
    expect(report.ok).toBe(true);
  });

  it("ne consomme jamais de quota : aucun appel `claude -p` n'est émis", async () => {
    const config = defaultConfig();
    config.llm.mode = "claude-max";
    const calls: string[] = [];
    await runDoctor(
      healthyDeps({
        config,
        exec: async (command, args) => {
          calls.push(`${command} ${args.join(" ")}`);
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          if (command === "java") return okExec('openjdk version "21"');
          return okExec("2.0.0");
        },
      }),
    );
    const claudeCalls = calls.filter((c) => c.startsWith("claude "));
    expect(claudeCalls).toEqual(["claude --version"]);
  });

  it("exige la clé dans le dossier secrets en mode api-key (ADR-10)", async () => {
    const config = defaultConfig();
    config.llm.mode = "api-key";
    const absent = await runDoctor(healthyDeps({ config, pathExists: async () => false }));
    expect(find(absent.checks, "claude").status).toBe("fail");
    const present = await runDoctor(healthyDeps({ config }));
    expect(find(present.checks, "claude").status).toBe("ok");
  });

  it("ne divulgue jamais le contenu d'un secret dans le rapport", async () => {
    const config = defaultConfig();
    config.llm.mode = "api-key";
    const report = await runDoctor(healthyDeps({ config }));
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/sk-/);
  });
});

describe("bookforge doctor — dossier secrets (docs/18 §1)", () => {
  it("rougit si le dossier secrets est lisible par d'autres", async () => {
    const report = await runDoctor(healthyDeps({ posixMode: async () => 0o755 }));
    const secrets = find(report.checks, "secrets");
    expect(secrets.status).toBe("fail");
    expect(secrets.fix).toMatch(/chmod 700/);
  });

  it("accepte 0700", async () => {
    const report = await runDoctor(healthyDeps({ posixMode: async () => 0o700 }));
    expect(find(report.checks, "secrets").status).toBe("ok");
  });

  it("déclare le contrôle non applicable sur Windows plutôt que de le prétendre vert", async () => {
    const report = await runDoctor(healthyDeps({ platform: "win32" }));
    const secrets = find(report.checks, "secrets");
    expect(secrets.status).toBe("skip");
    expect(secrets.detail).toMatch(/Windows/);
  });

  it("avertit si la racine de données n'existe pas encore", async () => {
    const report = await runDoctor(healthyDeps({ pathExists: async () => false }));
    const racine = find(report.checks, "racine-donnees");
    expect(racine.status).toBe("warn");
    expect(racine.fix).toMatch(/bookforge up|install/);
  });
});

describe("résolution des points d'accès et des outils", () => {
  it("lit hôte et port depuis DATABASE_URL", () => {
    expect(serviceEndpoint("postgresql://u:p@db.local:6000/x", 5433)).toEqual({
      host: "db.local",
      port: 6000,
    });
  });

  it("retombe sur le port du docker-compose si l'URL est absente ou illisible", () => {
    expect(serviceEndpoint(undefined, 5433)).toEqual({ host: "localhost", port: 5433 });
    expect(serviceEndpoint("pas-une-url", 6380)).toEqual({ host: "localhost", port: 6380 });
  });

  it("place epubcheck dans .tools/ et respecte EPUBCHECK_JAR", () => {
    expect(epubcheckJarPath({}, "/repo")).toMatch(/[\\/]\.tools[\\/]epubcheck[\\/]epubcheck\.jar$/);
    expect(epubcheckJarPath({ EPUBCHECK_JAR: "/ailleurs/ec.jar" }, "/repo")).toMatch(/ec\.jar$/);
  });
});

describe("CASSEUR — une sonde qui lève au lieu de renvoyer un statut", () => {
  it("runDoctor devrait quand même produire un rapport (pas planter tout le doctor)", async () => {
    // Aucun `try/catch` n'entoure les appels de sondes dans `runDoctor` : si UNE seule
    // dépendance (ici `tcpProbe`, pour Postgres) rejette au lieu de résoudre en
    // `false`, `runDoctor` lève entièrement. Le rapport n'est jamais produit, aucune
    // des vérifications suivantes (redis, disque, racine-données, secrets…) n'est
    // exécutée, et l'utilisateur voit une pile d'erreurs Node brute au lieu du
    // tableau vert/rouge — alors que docs/02 §5 présente `doctor` comme « l'outil
    // anti-frustration n°1 » censé montrer l'état RÉEL de tout le système en une
    // passe, jamais s'interrompre au milieu.
    await expect(
      runDoctor(
        healthyDeps({
          tcpProbe: async () => {
            throw new Error("sonde Postgres cassée (ex. DNS down, pare-feu, etc.)");
          },
        }),
      ),
    ).resolves.toBeDefined();
  });
});
