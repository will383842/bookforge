import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createPaths,
  defaultConfig,
  type BookForgeConfig,
  type SecretFileInfo,
} from "@bookforge/shared";
import {
  epubcheckJarPath,
  redactSecrets,
  runDoctor,
  serviceEndpoint,
  type CheckResult,
  type DoctorDeps,
} from "./doctor";
import type { ExecResult } from "../lib/exec";

/** URL de test — aucun secret réel (docs/18 §1). */
const TEST_DATABASE_URL = "postgresql://bookforge:motdepasse@localhost:5433/bookforge";
const TEST_REDIS_URL = "redis://localhost:6380";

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

/**
 * Une clé déposée telle que le doctor la voit : nom, taille, permissions — jamais de
 * valeur, la structure n'en porte pas (docs/18 §1).
 */
function secretFile(name: string, overrides: Partial<SecretFileInfo> = {}): SecretFileInfo {
  const mode = overrides.mode ?? 0o600;
  return {
    name,
    file: join("/tmp/bookforge-test/secrets", `${name}.key`),
    sizeBytes: 51,
    mode,
    tooOpen: (mode & 0o077) !== 0,
    empty: false,
    ...overrides,
  };
}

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
      if (command === "claude") return okExec("2.0.0");
      return missingExec();
    },
    env: { DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL },
    paths: createPaths("/tmp/bookforge-test"),
    config,
    nodeVersion: "v24.12.0",
    platform: "linux",
    freeDiskGb: async () => 250,
    tcpProbe: async () => true,
    postgresQuery: async () => ({ ok: true, detail: "SELECT 1 exécuté" }),
    redisPing: async () => ({ ok: true, detail: "PING → +PONG" }),
    pathExists: async () => true,
    posixMode: async () => 0o700,
    // Machine sans clé tierce : c'est le cas nominal (le jeton Claude Max est géré par le
    // CLI Claude, docs/18 §1) — d'où un dossier de secrets vide sur la machine « parfaite ».
    secretFiles: async () => [],
    // Machine « parfaite » : les deux SDK des modes réels y sont installés. La sonde
    // `llm-sdk` a son propre fichier (`doctor-passerelle.test.ts`) ; ici, elle ne doit
    // simplement pas faire échouer les autres.
    moduleResolvable: async () => true,
    // Machine « parfaite » sans JRE portable dans `.tools/` : le doctor retombe sur le
    // `java` du PATH, ce que `exec` ci-dessus sait servir.
    javaCommand: () => "java",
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
    // docs/02 §5 : docker, binaires epubcheck/ghostscript/chromium, session Claude,
    // espace disque, base joignable. + docs/03 §2 : node, pnpm, java. `mmdc` a quitté la
    // liste (D-028 §1) : mermaid est rendu par le Chromium Playwright déjà vérifié.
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
      "chromium",
      "claude",
      "disque",
      "racine-donnees",
      "secrets",
      // docs/18 §1 : les permissions des CLÉS elles-mêmes, pas seulement celles du dossier.
      "secrets-fichiers",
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

  /**
   * LE ROUGE MENTEUR. Le doctor exécutait `java` du PATH ; la fabrication exécute le JRE
   * portable de `.tools/jre` quand il existe. Sur une machine où l'EPUB se validait sans
   * une faute, le verdict tombait « NON PRÊT — binaire java absent du PATH ».
   *
   * Le test décrit exactement cette machine : PATH sans java, JRE portable présent. Il
   * échoue sur la version d'avant — c'est sa seule raison d'exister.
   */
  it("interroge le JRE portable du dépôt, pas le PATH, quand `.tools/jre` existe", async () => {
    const interroges: string[] = [];
    const jrePortable = "/depot/.tools/jre/bin/java";
    const report = await runDoctor(
      healthyDeps({
        javaCommand: () => jrePortable,
        exec: async (command, args) => {
          interroges.push(command);
          // Cette machine n'a AUCUN java dans son PATH — comme celle de l'utilisateur.
          if (command === "java") return missingExec();
          if (command === jrePortable) return okExec('openjdk version "21.0.12" 2026-07-21 LTS');
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "pnpm") return okExec("Version 1.49.1");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          if (command === "gs") return okExec("10.04.0");
          return okExec("1.0.0");
        },
      }),
    );

    const java = find(report.checks, "java");
    expect(java.status).toBe("ok");
    expect(java.detail).toContain("JRE portable du dépôt");
    expect(interroges).toContain(jrePortable);
    // Et le verdict d'ensemble suit : c'est LUI qui refusait de dire prêt.
    expect(report.ok).toBe(true);
  });

  it("nomme le binaire réellement essayé quand aucun java ne répond", async () => {
    const jrePortable = "/depot/.tools/jre/bin/java";
    const report = await runDoctor(
      healthyDeps({
        javaCommand: () => jrePortable,
        exec: async (command, args) => {
          if (command === jrePortable) return missingExec();
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          return okExec("1.0.0");
        },
      }),
    );

    const java = find(report.checks, "java");
    expect(java.status).toBe("fail");
    // « absent du PATH » enverrait chercher au mauvais endroit : le dépôt a bien un
    // emplacement pour ce binaire, et c'est celui-là qui est vide.
    expect(java.detail).toContain(jrePortable);
    expect(java.detail).not.toContain("du PATH");
  });

  it("signale un binaire optionnel manquant en avertissement, sans rougir", async () => {
    const report = await runDoctor(
      healthyDeps({
        exec: async (command, args) => {
          if (command === "gs") return missingExec();
          if (command === "pnpm" && args[0] === "--version") return okExec("10.33.4");
          if (command === "pnpm") return okExec("Version 1.49.1");
          if (command === "docker" && args[0] === "info") return okExec("29.4.3");
          if (command === "java") return okExec('openjdk version "21"');
          return okExec("1.0.0");
        },
      }),
    );
    expect(find(report.checks, "ghostscript").status).toBe("warn");
    expect(report.ok).toBe(true);
    expect(report.warnings).toBeGreaterThanOrEqual(1);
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

describe("bookforge doctor — sondes de service : un port ouvert ne prouve RIEN (D-006)", () => {
  /* --------------------------------------------------------------- PostgreSQL */

  it("(1) rien n'écoute : le diagnostic dit le port muet et propose de démarrer le service", async () => {
    const report = await runDoctor(healthyDeps({ tcpProbe: async () => false }));
    const postgres = find(report.checks, "postgres");
    expect(postgres.status).toBe("fail");
    expect(postgres.detail).toMatch(/rien n'écoute/);
    expect(postgres.fix).toBe("docker compose up -d postgres");
  });

  it("(1) n'interroge même pas la base quand le port est muet", async () => {
    let queried = 0;
    await runDoctor(
      healthyDeps({
        tcpProbe: async () => false,
        postgresQuery: async () => {
          queried += 1;
          return { ok: true, detail: "SELECT 1 exécuté" };
        },
      }),
    );
    expect(queried).toBe(0);
  });

  it("(2) un port ouvert mais un SELECT 1 en échec ne passe PAS pour vert", async () => {
    const report = await runDoctor(
      healthyDeps({
        tcpProbe: async () => true,
        postgresQuery: async () => ({
          ok: false,
          detail: "P1000 : authentification refusée pour l'utilisateur « bookforge »",
        }),
      }),
    );
    const postgres = find(report.checks, "postgres");
    expect(postgres.status).toBe("fail");
    expect(postgres.detail).toMatch(/port ouvert/);
    expect(postgres.detail).toMatch(/SELECT 1 a échoué/);
    expect(postgres.detail).toMatch(/authentification refusée/);
    // Un mot de passe faux ne se répare pas en redémarrant le conteneur : la
    // réparation proposée DOIT différer de celle du cas (1).
    expect(postgres.fix).not.toBe("docker compose up -d postgres");
    expect(postgres.fix).toMatch(/DATABASE_URL/);
    expect(report.ok).toBe(false);
  });

  it("(2) le port est ouvert mais DATABASE_URL manque : on l'avoue au lieu de deviner", async () => {
    const report = await runDoctor(healthyDeps({ env: { REDIS_URL: TEST_REDIS_URL } }));
    const postgres = find(report.checks, "postgres");
    expect(postgres.status).toBe("fail");
    expect(postgres.detail).toMatch(/DATABASE_URL est absente/);
    expect(postgres.fix).toMatch(/\.env/);
  });

  it("(3) SELECT 1 répond : la ligne est verte et le dit", async () => {
    const report = await runDoctor(healthyDeps());
    const postgres = find(report.checks, "postgres");
    expect(postgres.status).toBe("ok");
    expect(postgres.detail).toMatch(/SELECT 1/);
    expect(postgres.fix).toBeUndefined();
  });

  it("interroge la base désignée par DATABASE_URL, pas une base devinée", async () => {
    const urls: string[] = [];
    await runDoctor(
      healthyDeps({
        postgresQuery: async (url) => {
          urls.push(url);
          return { ok: true, detail: "SELECT 1 exécuté" };
        },
      }),
    );
    expect(urls).toEqual([TEST_DATABASE_URL]);
  });

  /* -------------------------------------------------------------------- Redis */

  it("(1) rien n'écoute côté Redis : port muet et démarrage proposé", async () => {
    const report = await runDoctor(healthyDeps({ tcpProbe: async () => false }));
    const redis = find(report.checks, "redis");
    expect(redis.status).toBe("fail");
    expect(redis.detail).toMatch(/rien n'écoute/);
    expect(redis.fix).toBe("docker compose up -d redis");
  });

  it("(1) n'envoie aucun PING quand le port est muet", async () => {
    let pings = 0;
    await runDoctor(
      healthyDeps({
        tcpProbe: async () => false,
        redisPing: async () => {
          pings += 1;
          return { ok: true, detail: "PING → +PONG" };
        },
      }),
    );
    expect(pings).toBe(0);
  });

  it("(2) un port ouvert qui ne renvoie pas +PONG n'est pas un Redis — et le fix le dit", async () => {
    const report = await runDoctor(
      healthyDeps({
        tcpProbe: async () => true,
        redisPing: async () => ({ ok: false, detail: "-NOAUTH Authentication required." }),
      }),
    );
    const redis = find(report.checks, "redis");
    expect(redis.status).toBe("fail");
    expect(redis.detail).toMatch(/port ouvert/);
    expect(redis.detail).toMatch(/\+PONG/);
    expect(redis.detail).toMatch(/NOAUTH/);
    expect(redis.fix).not.toBe("docker compose up -d redis");
    expect(redis.fix).toMatch(/REDIS_URL/);
    expect(report.ok).toBe(false);
  });

  it("(3) +PONG reçu : la ligne est verte et cite la réponse", async () => {
    const report = await runDoctor(healthyDeps());
    const redis = find(report.checks, "redis");
    expect(redis.status).toBe("ok");
    expect(redis.detail).toMatch(/\+PONG/);
    expect(redis.fix).toBeUndefined();
  });

  it("sonde l'hôte et le port de REDIS_URL", async () => {
    const seen: string[] = [];
    await runDoctor(
      healthyDeps({
        env: { DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: "redis://cache.local:6399" },
        redisPing: async (host, port) => {
          seen.push(`${host}:${port}`);
          return { ok: true, detail: "PING → +PONG" };
        },
      }),
    );
    expect(seen).toEqual(["cache.local:6399"]);
  });

  /* ------------------------------------------------------------- confidentialité */

  it("n'écrit jamais un mot de passe de connexion dans le rapport", async () => {
    const report = await runDoctor(
      healthyDeps({
        postgresQuery: async (url) => ({ ok: false, detail: redactSecrets(`connexion ${url}`) }),
      }),
    );
    expect(JSON.stringify(report)).not.toMatch(/motdepasse/);
  });

  it("expurge les identifiants de n'importe quel message de sonde", () => {
    expect(redactSecrets("postgresql://bookforge:motdepasse@localhost:5433/bookforge")).toBe(
      "postgresql://***:***@localhost:5433/bookforge",
    );
    expect(redactSecrets("aucun secret ici")).toBe("aucun secret ici");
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
    const absent = await runDoctor(healthyDeps({ config }));
    expect(find(absent.checks, "claude").status).toBe("fail");
    const present = await runDoctor(
      healthyDeps({ config, secretFiles: async () => [secretFile("anthropic")] }),
    );
    expect(find(present.checks, "claude").status).toBe("ok");
  });

  it("un anthropic.key VIDE n'est pas une clé : le doctor le dit avant le premier appel", async () => {
    // Un fichier vide passait pour une clé présente. La passerelle partait alors en mode
    // `api-key` avec un en-tête d'autorisation vide, et l'échec ne survenait qu'au premier
    // appel réel — loin d'ici, sans rapport apparent avec le doctor qui l'avait dit vert.
    const config = defaultConfig();
    config.llm.mode = "api-key";
    const report = await runDoctor(
      healthyDeps({
        config,
        secretFiles: async () => [secretFile("anthropic", { sizeBytes: 0, empty: true })],
      }),
    );
    const claude = find(report.checks, "claude");
    expect(claude.status).toBe("fail");
    expect(claude.detail).toMatch(/VIDE/);
    expect(claude.fix).toMatch(/bookforge secrets set anthropic/);
  });

  it("ne divulgue jamais le contenu d'un secret dans le rapport", async () => {
    const config = defaultConfig();
    config.llm.mode = "api-key";
    const report = await runDoctor(
      healthyDeps({ config, secretFiles: async () => [secretFile("anthropic")] }),
    );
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

  it("ROUGIT sur une CLÉ lisible par d'autres, même dans un dossier bien fermé", async () => {
    // Le doctor ne regardait que le dossier : un `secrets/` en 0700 contenant un
    // `openai.key` en 0644 donnait un tableau tout vert. La clé était pourtant lisible par
    // tout compte de la machine — et c'est le cas le plus probable, `echo … > openai.key`
    // créant le fichier avec l'umask, jamais en 0600 (docs/18 §1).
    const report = await runDoctor(
      healthyDeps({
        posixMode: async () => 0o700,
        secretFiles: async () => [secretFile("openai", { mode: 0o644 })],
      }),
    );
    const fichiers = find(report.checks, "secrets-fichiers");
    expect(fichiers.status).toBe("fail");
    expect(fichiers.required).toBe(true);
    expect(fichiers.fix).toMatch(/chmod 600 .*openai\.key/);
    expect(report.ok).toBe(false);
  });

  it("est vert quand les clés sont en 0600, et le dit sans les lire", async () => {
    const report = await runDoctor(
      healthyDeps({ secretFiles: async () => [secretFile("openai"), secretFile("gemini")] }),
    );
    const fichiers = find(report.checks, "secrets-fichiers");
    expect(fichiers.status).toBe("ok");
    expect(fichiers.detail).toMatch(/openai/);
    expect(JSON.stringify(report)).not.toMatch(/sk-/);
  });

  it("avertit sur une clé vide au lieu de la compter comme déposée", async () => {
    const report = await runDoctor(
      healthyDeps({
        secretFiles: async () => [secretFile("openai", { sizeBytes: 0, empty: true })],
      }),
    );
    const fichiers = find(report.checks, "secrets-fichiers");
    expect(fichiers.status).toBe("warn");
    expect(fichiers.fix).toMatch(/bookforge secrets set openai/);
  });

  it("sans aucune clé déposée, ne prétend ni vert ni rouge", async () => {
    const fichiers = find((await runDoctor(healthyDeps())).checks, "secrets-fichiers");
    expect(fichiers.status).toBe("skip");
    expect(fichiers.detail).toMatch(/aucune clé/);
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
