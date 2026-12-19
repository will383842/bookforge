/**
 * `bookforge doctor` — vérifie TOUT et affiche un tableau vert/rouge
 * (docs/02 §5 : « l'outil anti-frustration n°1 »).
 *
 * Contrat de conception : aucune sonde n'est appelée en dur ; toutes passent par
 * `DoctorDeps`, ce qui rend chaque ligne du tableau testable sans machine réelle
 * (docs/16 §1) et garantit que le tableau affiche l'état RÉEL, jamais un état supposé.
 */

import { constants as fsConstants } from "node:fs";
import { access, stat, statfs } from "node:fs/promises";
import { connect } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  EXTERNAL_BINARIES,
  REQUIREMENTS,
  SECRET_SUFFIX,
  SERVICE_PORTS,
  errorMessage,
  javaBinary,
  listSecrets,
  loadDotEnv,
  type BookForgeConfig,
  type BookForgePaths,
  type SecretFileInfo,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import {
  MODEL_BY_INTENT,
  MODEL_BY_INTENT_NOUVEAUX_LIVRES,
  VARIABLES_CLES,
  decimalVersNano,
  formaterDollars,
  prixDuModele,
} from "@bookforge/llm";
import { execCommand, extractMajor, type ExecFn } from "../lib/exec";

export type CheckStatus = "ok" | "warn" | "fail" | "skip";

export type CheckCategory = "runtime" | "services" | "binaires" | "claude" | "disque" | "données";

export interface CheckResult {
  key: string;
  label: string;
  category: CheckCategory;
  status: CheckStatus;
  /** Ce qui a été observé — factuel, pas d'interprétation. */
  detail: string;
  /** Comment réparer, quand ce n'est pas OK. */
  fix?: string;
  /** Un échec d'une vérification requise rend le doctor rouge. */
  required: boolean;
}

export interface DoctorReport {
  checks: CheckResult[];
  /** Aucune vérification requise en échec. */
  ok: boolean;
  warnings: number;
  failures: number;
  durationMs: number;
  dataRoot: string;
  llmMode: BookForgeConfig["llm"]["mode"];
}

/**
 * Résultat d'une VRAIE requête applicative (`SELECT 1`, `PING`) — par opposition à une
 * simple connexion TCP, qu'un tout autre service écoutant sur le port satisferait
 * (le piège que D-006 cherchait précisément à éviter).
 */
export interface QueryProbeResult {
  /** Vrai si le service a répondu ce qu'un service de ce type doit répondre. */
  ok: boolean;
  /** Ce qui a été observé : réponse reçue, ou raison de l'échec. Jamais un secret. */
  detail: string;
}

export interface DoctorDeps {
  exec: ExecFn;
  env: NodeJS.ProcessEnv;
  paths: BookForgePaths;
  config: BookForgeConfig;
  nodeVersion: string;
  platform: NodeJS.Platform;
  /** Espace libre en gigaoctets sur le volume du chemin, `undefined` si indisponible. */
  freeDiskGb: (path: string) => Promise<number | undefined>;
  /** Vrai si un service TCP accepte la connexion — dit qu'un port est OUVERT, rien de plus. */
  tcpProbe: (host: string, port: number, timeoutMs?: number) => Promise<boolean>;
  /** Exécute `SELECT 1` sur la base désignée par l'URL. */
  postgresQuery: (url: string) => Promise<QueryProbeResult>;
  /** Envoie `PING` en protocole RESP et attend `+PONG`. */
  redisPing: (host: string, port: number, timeoutMs?: number) => Promise<QueryProbeResult>;
  pathExists: (path: string) => Promise<boolean>;
  /** Bits de permission POSIX (`0o700`…), `undefined` hors POSIX. */
  posixMode: (path: string) => Promise<number | undefined>;
  /**
   * Inventaire des clés déposées : noms, tailles, permissions. **Aucun contenu n'est lu** —
   * le doctor ne doit pas pouvoir divulguer un secret, même par accident (docs/18 §1).
   */
  secretFiles: () => Promise<SecretFileInfo[]>;
  /**
   * Vrai si un paquet est installé et résolvable depuis le dépôt. Sert aux SDK que les
   * modes LLM réels exigent — un `import.meta.resolve` ne charge pas le module et ne peut
   * donc rien exécuter d'un paquet tiers pendant un diagnostic.
   */
  moduleResolvable: (specifier: string) => Promise<boolean>;
  /**
   * Le binaire `java` que la fabrication exécutera RÉELLEMENT — `javaBinary` de
   * `@bookforge/shared`, JRE portable de `.tools/jre` d'abord, PATH ensuite.
   *
   * Le doctor n'a pas le droit d'avoir sa propre règle : il doit diagnostiquer ce qui
   * tournera, pas ce qu'il aurait choisi. Avec `java` en dur il rendait « NON PRÊT » sur une
   * machine où l'EPUB se validait sans faute — un rouge menteur, qui apprend à ne plus lire
   * le diagnostic.
   */
  javaCommand: () => string;
  /**
   * Dernier plafond de dépense posé sur un run (dollars, texte décimal), `undefined` si aucun.
   * Facultatif : sans base, le doctor dit « inconnu » plutôt que d'échouer.
   */
  dernierPlafond?: () => Promise<string | undefined>;
  /** Horloge injectable pour la durée mesurée. */
  now: () => number;
}

/* ------------------------------------------------------------------ sondes réelles */

/**
 * Espace libre du volume hébergeant `path`. La racine de données peut ne pas encore
 * exister : on remonte jusqu'au premier ancêtre présent plutôt que de renvoyer
 * « non mesurable », ce qui masquerait un disque réellement plein.
 */
export async function realFreeDiskGb(path: string): Promise<number | undefined> {
  let current = resolve(path);
  for (let depth = 0; depth < 32; depth += 1) {
    try {
      const info = await statfs(current);
      return (Number(info.bavail) * Number(info.bsize)) / 1024 ** 3;
    } catch {
      const parent = dirname(current);
      if (parent === current) return undefined;
      current = parent;
    }
  }
  return undefined;
}

export function realTcpProbe(host: string, port: number, timeoutMs = 1_500): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = connect({ host, port });
    let settled = false;
    const finish = (result: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePromise(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

/**
 * Une URL de connexion porte un mot de passe : aucun message de sonde ne doit pouvoir
 * le recracher dans le tableau du doctor ni dans la sortie `--json` (docs/18 §1).
 */
export function redactSecrets(text: string): string {
  return text.replace(/\/\/[^/@\s]*:[^/@\s]*@/g, "//***:***@");
}

/** Première ligne utile d'une erreur, expurgée et bornée. */
function probeFailureDetail(error: unknown): string {
  const lines = errorMessage(error)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return redactSecrets(lines.slice(0, 2).join(" ")).slice(0, 220) || "erreur sans message";
}

/**
 * VRAIE sonde PostgreSQL : `SELECT 1` via le client Prisma. Un port ouvert ne prouve
 * rien — mauvaise base, mauvais mot de passe ou tout autre service à l'écoute passeraient
 * pour vert. Le client est TOUJOURS refermé, y compris quand la requête échoue.
 */
export async function realPostgresQuery(url: string): Promise<QueryProbeResult> {
  let client: PrismaClient | undefined;
  try {
    // Import paresseux : le doctor ne charge le client Prisma que s'il en a besoin.
    const db = await import("@bookforge/db");
    client = db.createPrismaClient({ url });
    if (await db.pingDatabase(client)) return { ok: true, detail: "SELECT 1 exécuté" };
    // `pingDatabase` avale la cause : on redemande la requête pour dire POURQUOI.
    await client.$queryRaw`SELECT 1`;
    return { ok: false, detail: "la base n'a pas répondu à SELECT 1" };
  } catch (error) {
    return { ok: false, detail: probeFailureDetail(error) };
  } finally {
    if (client) await client.$disconnect().catch(() => undefined);
  }
}

/**
 * VRAIE sonde Redis : `PING` en clair sur une socket. Le protocole RESP se parle en
 * texte (`PING\r\n` → `+PONG\r\n`), donc aucune dépendance n'est nécessaire — et la
 * réponse prouve que c'est bien un Redis qui écoute, pas un port homonyme.
 * La socket est détruite dans TOUS les cas.
 */
export function realRedisPing(
  host: string,
  port: number,
  timeoutMs = 2_500,
): Promise<QueryProbeResult> {
  return new Promise((resolvePromise) => {
    const socket = connect({ host, port });
    let received = "";
    let settled = false;
    const finish = (result: QueryProbeResult): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePromise(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => socket.write("PING\r\n"));
    socket.on("data", (chunk: Buffer) => {
      received += chunk.toString("utf8");
      if (received.startsWith("+PONG")) {
        finish({ ok: true, detail: "PING → +PONG" });
      } else if (received.startsWith("-")) {
        // Redis répond, mais refuse : `-NOAUTH`, `-WRONGPASS`… C'est un vrai diagnostic.
        finish({ ok: false, detail: redactSecrets(received.split("\r\n")[0] ?? "refus Redis") });
      } else if (received.length >= 64) {
        finish({
          ok: false,
          detail: `réponse non RESP : ${JSON.stringify(received.slice(0, 40))}`,
        });
      }
    });
    socket.once("timeout", () =>
      finish({ ok: false, detail: `aucun +PONG après ${timeoutMs} ms` }),
    );
    socket.once("error", (error) => finish({ ok: false, detail: probeFailureDetail(error) }));
    socket.once("close", () => finish({ ok: false, detail: "connexion fermée sans répondre" }));
  });
}

export async function realPathExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function realPosixMode(path: string): Promise<number | undefined> {
  if (process.platform === "win32") return undefined;
  try {
    const info = await stat(path);
    return info.mode & 0o777;
  } catch {
    return undefined;
  }
}

/** Dépendances réelles pour l'exécution en machine. */
export function realDoctorDeps(paths: BookForgePaths, config: BookForgeConfig): DoctorDeps {
  // `DATABASE_URL`/`REDIS_URL` vivent dans le `.env` du dépôt : sans ce chargement, le
  // doctor sonderait les ports par défaut sans jamais pouvoir exécuter de requête.
  // `loadDotEnv` n'écrase jamais une variable déjà définie.
  loadDotEnv();
  return {
    exec: execCommand,
    env: process.env,
    paths,
    config,
    nodeVersion: process.version,
    platform: process.platform,
    freeDiskGb: realFreeDiskGb,
    tcpProbe: realTcpProbe,
    postgresQuery: realPostgresQuery,
    redisPing: realRedisPing,
    pathExists: realPathExists,
    posixMode: realPosixMode,
    secretFiles: async () => listSecrets(paths.secrets),
    /**
     * `import.meta.resolve` répond sans exécuter une ligne du paquet : le doctor constate
     * une installation, il n'ouvre pas de session et ne lit aucun identifiant.
     */
    moduleResolvable: async (specifier) => {
      try {
        import.meta.resolve(specifier);
        return true;
      } catch {
        return false;
      }
    },
    javaCommand: () => javaBinary(),
    dernierPlafond: async () => {
      const url = process.env.DATABASE_URL?.trim();
      if (!url) return undefined;
      let client: PrismaClient | undefined;
      try {
        const db = await import("@bookforge/db");
        client = db.createPrismaClient({ url });
        const run = await client.pipelineRun.findFirst({
          where: { maxCostUsd: { not: null } },
          orderBy: { createdAt: "desc" },
          select: { maxCostUsd: true },
        });
        return run?.maxCostUsd?.toString();
      } catch {
        return undefined;
      } finally {
        if (client) await client.$disconnect().catch(() => undefined);
      }
    },
    now: () => Date.now(),
  };
}

/* ------------------------------------------------------------------------- helpers */

/** Hôte + port d'une URL de service, avec repli sur les ports de docker-compose. */
export function serviceEndpoint(
  url: string | undefined,
  fallbackPort: number,
): { host: string; port: number } {
  if (url) {
    try {
      const parsed = new URL(url);
      const port = parsed.port ? Number.parseInt(parsed.port, 10) : fallbackPort;
      return {
        host: parsed.hostname || "localhost",
        port: Number.isNaN(port) ? fallbackPort : port,
      };
    } catch {
      // URL illisible : on retombe sur les valeurs du docker-compose plutôt que d'échouer.
    }
  }
  return { host: "localhost", port: fallbackPort };
}

/** Emplacement du jar epubcheck : surcharge d'environnement, sinon `.tools/` du dépôt. */
export function epubcheckJarPath(env: NodeJS.ProcessEnv, repoRoot: string): string {
  const override = env.EPUBCHECK_JAR?.trim();
  return override ? resolve(override) : join(repoRoot, ".tools", "epubcheck", "epubcheck.jar");
}

/* -------------------------------------------------------------------- les contrôles */

function checkNode(deps: DoctorDeps): CheckResult {
  const major = extractMajor(deps.nodeVersion);
  const ok = major !== undefined && major >= REQUIREMENTS.nodeMajorMin;
  return {
    key: "node",
    label: `Node.js ≥ ${REQUIREMENTS.nodeMajorMin}`,
    category: "runtime",
    required: true,
    status: ok ? "ok" : "fail",
    detail: `version détectée : ${deps.nodeVersion}`,
    ...(ok ? {} : { fix: `Installer Node ${REQUIREMENTS.nodeMajorMin} ou plus récent.` }),
  };
}

async function checkPnpm(deps: DoctorDeps): Promise<CheckResult> {
  const result = await deps.exec("pnpm", ["--version"]);
  const major = extractMajor(result.stdout);
  const ok = result.ok && major !== undefined && major >= REQUIREMENTS.pnpmMajorMin;
  return {
    key: "pnpm",
    label: `pnpm ≥ ${REQUIREMENTS.pnpmMajorMin}`,
    category: "runtime",
    required: true,
    status: ok ? "ok" : "fail",
    detail: result.notFound
      ? "binaire pnpm introuvable dans le PATH"
      : `version détectée : ${result.stdout.trim() || "inconnue"}`,
    ...(ok ? {} : { fix: "npm install -g pnpm@latest" }),
  };
}

async function checkBinary(
  deps: DoctorDeps,
  binary: (typeof EXTERNAL_BINARIES)[number],
): Promise<CheckResult> {
  // Pour `java`, on interroge le binaire que la fabrication exécutera vraiment : le JRE
  // portable de `.tools/jre` quand le dépôt l'a installé. Interroger `java` du PATH aurait
  // diagnostiqué une AUTRE machine que celle qui fabriquera le livre.
  const commande = binary.key === "java" ? deps.javaCommand() : binary.command;
  const result = await deps.exec(commande, [...binary.args]);
  // `java -version` écrit sur stderr : la présence compte, pas le flux.
  const output = `${result.stdout}${result.stderr}`.trim();
  const present = !result.notFound && (result.ok || output.length > 0);

  if (binary.key === "java") {
    const major = present ? extractMajor(output) : undefined;
    const okVersion = major !== undefined && major >= REQUIREMENTS.javaMajorMin;
    const portable = commande !== binary.command;
    return {
      key: "java",
      label: `Java ≥ ${REQUIREMENTS.javaMajorMin} (epubcheck)`,
      category: "binaires",
      required: true,
      status: okVersion ? "ok" : "fail",
      detail: present
        ? `${output.split("\n")[0] ?? "inconnue"}${portable ? " — JRE portable du dépôt" : " — java du PATH"}`
        : // Dire QUEL binaire a été essayé : « absent du PATH » sur une machine qui porte un
          // JRE dans `.tools/` envoie chercher au mauvais endroit.
          `binaire introuvable : ${commande}`,
      ...(okVersion
        ? {}
        : {
            fix: portable
              ? "Le JRE de `.tools/jre` ne répond pas : relancer `node scripts/install-tools.mjs`."
              : "Installer un JRE 11+, ou le poser dans `.tools/jre` avec `node scripts/install-tools.mjs`.",
          }),
    };
  }

  return {
    key: binary.key,
    label: `${binary.command} — ${binary.usage}`,
    category: "binaires",
    required: binary.required,
    status: present ? "ok" : binary.required ? "fail" : "warn",
    detail: present ? (output.split("\n")[0] ?? "présent").slice(0, 120) : "binaire absent du PATH",
    ...(present
      ? {}
      : {
          fix: binary.required
            ? `Installer ${binary.command} (${binary.usage}).`
            : `Optionnel : ${binary.command} manquant — « ${binary.usage} » sera dégradé.`,
        }),
  };
}

async function checkDockerDaemon(deps: DoctorDeps): Promise<CheckResult> {
  const result = await deps.exec("docker", ["info", "--format", "{{.ServerVersion}}"], {
    timeoutMs: 20_000,
  });
  const version = result.stdout.trim();
  const running = result.ok && version.length > 0;
  return {
    key: "docker-daemon",
    label: "démon Docker démarré",
    category: "services",
    required: true,
    status: running ? "ok" : "fail",
    detail: running ? `serveur Docker ${version}` : "impossible de joindre le démon Docker",
    ...(running ? {} : { fix: "Démarrer Docker Desktop, puis `docker compose up -d`." }),
  };
}

/**
 * PostgreSQL — trois diagnostics DISTINCTS, parce qu'ils n'appellent pas la même
 * réparation (dette du lot 0, cf. D-006) :
 *
 * 1. rien n'écoute sur le port → le conteneur est éteint → `docker compose up -d` ;
 * 2. quelque chose écoute mais `SELECT 1` échoue → mauvaise base, mauvais mot de passe
 *    ou tout autre service occupant le port → relancer le conteneur n'y changerait RIEN ;
 * 3. `SELECT 1` répond → et c'est la SEULE situation qui donne du vert.
 */
async function checkPostgres(deps: DoctorDeps): Promise<CheckResult> {
  const url = deps.env.DATABASE_URL?.trim();
  const { host, port } = serviceEndpoint(url, SERVICE_PORTS.postgres);
  const base = {
    key: "postgres",
    label: "PostgreSQL joignable (SELECT 1)",
    category: "services" as const,
    required: true,
  };

  // (1) Rien n'écoute : inutile d'attendre l'expiration d'une requête pour le dire.
  if (!(await deps.tcpProbe(host, port))) {
    return {
      ...base,
      status: "fail",
      detail: `${host}:${port} — rien n'écoute sur ce port`,
      fix: "docker compose up -d postgres",
    };
  }

  // (2 bis) Le port est ouvert mais on n'a aucune URL : impossible de vérifier la base.
  if (!url) {
    return {
      ...base,
      status: "fail",
      detail: `${host}:${port} — port ouvert, mais DATABASE_URL est absente : requête impossible`,
      fix: "Copier `.env.example` en `.env` et renseigner DATABASE_URL (docs/03 §4).",
    };
  }

  const query = await deps.postgresQuery(url);
  // (2) Quelqu'un écoute, mais ce n'est pas la base attendue — ou pas avec ces accès.
  if (!query.ok) {
    return {
      ...base,
      status: "fail",
      detail: `${host}:${port} — port ouvert, mais SELECT 1 a échoué : ${query.detail}`,
      fix:
        "Vérifier DATABASE_URL (base, utilisateur, mot de passe) et qu'aucun autre " +
        "service n'occupe le port : `docker compose up -d` ne répare pas un accès faux.",
    };
  }

  // (3) Réponse applicative : le vert est mérité.
  return {
    ...base,
    status: "ok",
    detail: `${host}:${port} — ${query.detail}`,
  };
}

/**
 * Redis — mêmes trois diagnostics que PostgreSQL, avec un vrai `PING` : (1) rien
 * n'écoute, (2) un port ouvert qui ne renvoie pas `+PONG` (autre service, mot de passe
 * exigé, instance en cours de chargement), (3) `+PONG` reçu.
 */
async function checkRedis(deps: DoctorDeps): Promise<CheckResult> {
  const { host, port } = serviceEndpoint(deps.env.REDIS_URL, SERVICE_PORTS.redis);
  const base = {
    key: "redis",
    label: "Redis joignable (PING, BullMQ)",
    category: "services" as const,
    required: true,
  };

  if (!(await deps.tcpProbe(host, port))) {
    return {
      ...base,
      status: "fail",
      detail: `${host}:${port} — rien n'écoute sur ce port`,
      fix: "docker compose up -d redis",
    };
  }

  const ping = await deps.redisPing(host, port);
  if (!ping.ok) {
    return {
      ...base,
      status: "fail",
      detail: `${host}:${port} — port ouvert, mais PING n'a pas renvoyé +PONG : ${ping.detail}`,
      fix:
        "Un port ouvert n'est pas un Redis : vérifier REDIS_URL, le service qui occupe " +
        "le port et le mot de passe éventuel — redémarrer le conteneur n'y suffira pas.",
    };
  }

  return {
    ...base,
    status: "ok",
    detail: `${host}:${port} — ${ping.detail}`,
  };
}

async function checkEpubcheck(deps: DoctorDeps, repoRoot: string): Promise<CheckResult> {
  const jar = epubcheckJarPath(deps.env, repoRoot);
  const present = await deps.pathExists(jar);
  return {
    key: "epubcheck",
    label: "epubcheck (jar)",
    category: "binaires",
    required: true,
    status: present ? "ok" : "fail",
    detail: present ? jar : `jar absent : ${jar}`,
    ...(present ? {} : { fix: "pnpm tools:install (télécharge epubcheck dans .tools/)" }),
  };
}

async function checkPlaywrightChromium(deps: DoctorDeps): Promise<CheckResult> {
  const result = await deps.exec("pnpm", ["exec", "playwright", "--version"], {
    timeoutMs: 60_000,
  });
  const installed = result.ok && /\d+\.\d+/.test(result.stdout);
  if (!installed) {
    return {
      key: "chromium",
      label: "Chromium headless (Playwright)",
      category: "binaires",
      required: false,
      status: "warn",
      detail: "Playwright non installé — requis pour le PDF print (docs/13) et l'e2e (docs/16)",
      fix: "pnpm add -Dw playwright && pnpm exec playwright install chromium",
    };
  }
  const browsers = await deps.exec("pnpm", ["exec", "playwright", "install", "--dry-run"], {
    timeoutMs: 60_000,
  });
  const chromiumMissing = /Install location:\s*<not installed>/i.test(
    `${browsers.stdout}${browsers.stderr}`,
  );
  return {
    key: "chromium",
    label: "Chromium headless (Playwright)",
    category: "binaires",
    required: false,
    status: chromiumMissing ? "warn" : "ok",
    detail: `Playwright ${result.stdout.trim()}${chromiumMissing ? " — navigateur non téléchargé" : ""}`,
    ...(chromiumMissing ? { fix: "pnpm exec playwright install chromium" } : {}),
  };
}

/**
 * Le SDK que le mode configuré exige (docs/05 §1, ADR-2 et ADR-10).
 *
 * Le lot 10 a rendu `config.llm.mode` effectif : le worker construit la passerelle demandée
 * et REFUSE de démarrer si le paquet manque, plutôt que de retomber en silence sur la
 * simulation (D-036 §1). Ce refus crée aussitôt un devoir ici — sans cette sonde, le doctor
 * rendait « tout vert » sur une installation où le worker meurt à la première seconde, et
 * l'utilisateur aurait cherché la panne partout sauf là.
 *
 * La sonde RÉSOUT le paquet, elle ne l'importe pas : exécuter le code d'un tiers pendant un
 * diagnostic ouvrirait des connexions et lirait des identifiants que le doctor n'a aucune
 * raison de toucher.
 */
export async function checkLlmSdk(deps: DoctorDeps): Promise<CheckResult> {
  const base = { key: "llm-sdk", label: "SDK de la passerelle LLM", category: "claude" as const };
  const mode = deps.config.llm.mode;
  if (mode === "mock") {
    return {
      ...base,
      required: false,
      status: "skip",
      detail: "passerelle en mode `mock` (ADR-8) — aucun SDK nécessaire",
    };
  }

  const paquet = mode === "api-key" ? "@anthropic-ai/sdk" : "@anthropic-ai/claude-agent-sdk";
  if (await deps.moduleResolvable(paquet)) {
    return { ...base, required: true, status: "ok", detail: `${paquet} installé (mode ${mode})` };
  }
  return {
    ...base,
    required: true,
    status: "fail",
    detail:
      `mode « ${mode} » configuré, mais ${paquet} n'est pas installé : le worker refusera ` +
      `de démarrer plutôt que de fabriquer un livre de fixtures sans le dire`,
    fix: `pnpm add -w ${paquet}`,
  };
}

/**
 * LA GARDE D'ARGENT (2.4-a). N'appelle JAMAIS le service : elle regarde quels comptes ont une clé
 * (leurs lettres, jamais leur valeur), que chaque modèle utilisé a un prix connu, et le dernier
 * plafond posé. Un modèle sans prix est refusé à l'appel : mieux vaut le voir ici.
 */
export async function checkGardeDepense(deps: DoctorDeps): Promise<CheckResult> {
  const base = { key: "garde-depense", label: "garde d'argent", category: "claude" as const };
  if (deps.config.llm.mode !== "api-key") {
    return {
      ...base,
      required: false,
      status: "skip",
      detail: `mode \`${deps.config.llm.mode}\` — rien ne se paie à l'appel, aucune garde nécessaire`,
    };
  }
  const comptes: string[] = [];
  for (const { compte, variable } of VARIABLES_CLES) {
    if ((deps.env[variable] ?? "").trim() !== "") comptes.push(compte);
  }
  if (comptes.length === 0) {
    const secret = (await deps.secretFiles()).find((i) => i.name === "anthropic" && !i.empty);
    if (secret !== undefined) comptes.push("A");
  }
  if (comptes.length === 0) {
    return {
      ...base,
      required: true,
      status: "fail",
      detail: "aucune clé Anthropic (comptes A, B, C)",
      fix: "Poser ANTHROPIC_API_KEY (et _2, _3) ou le secret « anthropic ».",
    };
  }
  const sansPrix = [
    ...Object.values(MODEL_BY_INTENT),
    ...Object.values(MODEL_BY_INTENT_NOUVEAUX_LIVRES),
  ].filter((modele) => prixDuModele(modele) === undefined);
  if (sansPrix.length > 0) {
    return {
      ...base,
      required: true,
      status: "fail",
      detail: `modèle sans prix connu : ${sansPrix.join(", ")} — aucun appel ne partirait`,
      fix: "Ajouter son prix dans packages/llm/src/tarifs.ts.",
    };
  }
  let plafond = "dernier plafond inconnu (aucun livre lancé ou base injoignable)";
  const lu = await deps.dernierPlafond?.();
  const nano = lu === undefined ? null : decimalVersNano(lu);
  if (nano !== null) plafond = `dernier plafond posé : ${formaterDollars(nano)}`;
  return {
    ...base,
    required: true,
    status: "ok",
    detail: `clés présentes : ${comptes.join(", ")} ; prix connus pour tous les modèles ; ${plafond}`,
  };
}

async function checkClaudeSession(deps: DoctorDeps): Promise<CheckResult> {
  const mode = deps.config.llm.mode;
  if (mode === "mock") {
    return {
      key: "claude",
      label: "session Claude Max",
      category: "claude",
      required: false,
      status: "skip",
      detail: "passerelle en mode `mock` (ADR-8) — aucune session nécessaire",
    };
  }
  if (mode === "api-key") {
    const key = (await deps.secretFiles()).find((info) => info.name === "anthropic");
    const base = {
      key: "claude",
      label: "clé API Anthropic (repli ADR-10)",
      category: "claude" as const,
      required: true,
    };
    if (!key) {
      return {
        ...base,
        status: "fail",
        detail: "clé absente du dossier secrets",
        fix: `Déposer la clé : pnpm bookforge secrets set anthropic < cle.txt (docs/18 §1).`,
      };
    }
    // Un fichier VIDE passait pour une clé présente : la passerelle partait alors en mode
    // `api-key` avec un en-tête d'autorisation vide, et l'échec ne survenait qu'au premier
    // appel réel — loin d'ici, sans rapport apparent avec le doctor qui l'avait dit vert.
    if (key.empty) {
      return {
        ...base,
        status: "fail",
        detail: `${key.file} existe mais est VIDE : aucune clé n'est déposée`,
        fix: "pnpm bookforge secrets set anthropic < cle.txt",
      };
    }
    return {
      ...base,
      status: "ok",
      detail: "clé présente dans le dossier secrets",
    };
  }

  const cli = await deps.exec("claude", ["--version"], { timeoutMs: 30_000 });
  if (cli.notFound || !cli.ok) {
    return {
      key: "claude",
      label: "session Claude Max (Agent SDK)",
      category: "claude",
      required: true,
      status: "fail",
      detail: "CLI `claude` introuvable ou non exécutable",
      fix: "Installer Claude Code puis `claude login` (docs/03 §2).",
    };
  }
  // Les identifiants sont gérés par le CLI Claude ; la passerelle ne les lit jamais
  // (docs/18 §1). On constate leur présence sans consommer de quota.
  const home = deps.env.USERPROFILE ?? deps.env.HOME ?? homedir();
  const credentialCandidates = [
    join(home, ".claude", ".credentials.json"),
    join(home, ".claude.json"),
  ];
  let loggedIn = false;
  for (const candidate of credentialCandidates) {
    if (await deps.pathExists(candidate)) {
      loggedIn = true;
      break;
    }
  }
  return {
    key: "claude",
    label: "session Claude Max (Agent SDK)",
    category: "claude",
    required: true,
    status: loggedIn ? "ok" : "warn",
    detail: loggedIn
      ? `CLI ${cli.stdout.trim()} — identifiants présents (validité non consommée ici)`
      : `CLI ${cli.stdout.trim()} — aucun fichier d'identifiants trouvé`,
    ...(loggedIn ? {} : { fix: "claude login" }),
  };
}

async function checkDisk(deps: DoctorDeps): Promise<CheckResult> {
  const free = await deps.freeDiskGb(deps.paths.root);
  if (free === undefined) {
    return {
      key: "disque",
      label: `espace libre ≥ ${REQUIREMENTS.freeDiskGbMin} Go`,
      category: "disque",
      required: false,
      status: "warn",
      detail: "espace disque non mesurable sur ce système",
    };
  }
  const status: CheckStatus =
    free < REQUIREMENTS.freeDiskGbWarn ? "fail" : free < REQUIREMENTS.freeDiskGbMin ? "warn" : "ok";
  return {
    key: "disque",
    label: `espace libre ≥ ${REQUIREMENTS.freeDiskGbMin} Go`,
    category: "disque",
    required: true,
    status,
    detail: `${free.toFixed(1)} Go disponibles sur le volume de la racine de données`,
    ...(status === "ok"
      ? {}
      : {
          fix: `Libérer de l'espace : seuil d'alerte ${REQUIREMENTS.freeDiskGbWarn} Go (docs/18 §3).`,
        }),
  };
}

async function checkDataRoot(deps: DoctorDeps): Promise<CheckResult> {
  const exists = await deps.pathExists(deps.paths.root);
  return {
    key: "racine-donnees",
    label: "racine des données (docs/02 §4)",
    category: "données",
    required: true,
    status: exists ? "ok" : "warn",
    detail: exists ? deps.paths.root : `${deps.paths.root} — pas encore créée`,
    ...(exists ? {} : { fix: "Sera créée au premier `bookforge up` (ou `scripts/install.sh`)." }),
  };
}

async function checkSecretsDir(deps: DoctorDeps): Promise<CheckResult> {
  const exists = await deps.pathExists(deps.paths.secrets);
  if (!exists) {
    return {
      key: "secrets",
      label: "permissions du dossier secrets",
      category: "données",
      required: false,
      status: "warn",
      detail: "dossier secrets absent (aucun secret enregistré)",
      fix: "Sera créé au premier `bookforge up`.",
    };
  }
  if (deps.platform === "win32") {
    return {
      key: "secrets",
      label: "permissions du dossier secrets",
      category: "données",
      required: false,
      status: "skip",
      detail: "contrôle POSIX non applicable sur Windows (ACL NTFS du profil utilisateur)",
    };
  }
  const mode = await deps.posixMode(deps.paths.secrets);
  if (mode === undefined) {
    return {
      key: "secrets",
      label: "permissions du dossier secrets",
      category: "données",
      required: false,
      status: "warn",
      detail: "permissions illisibles",
    };
  }
  // Aucun bit pour le groupe ni pour les autres (docs/18 §1).
  const tooOpen = (mode & 0o077) !== 0;
  return {
    key: "secrets",
    label: "permissions du dossier secrets",
    category: "données",
    required: true,
    status: tooOpen ? "fail" : "ok",
    detail: `mode 0${mode.toString(8)}`,
    ...(tooOpen ? { fix: `chmod 700 ${deps.paths.secrets}` } : {}),
  };
}

/**
 * Permissions des CLÉS elles-mêmes (docs/18 §1 : « `~/BookForge/secrets/` chmod 600 »).
 *
 * Le doctor ne regardait que le DOSSIER. Un dossier en 0700 contenant un `openai.key` en
 * 0644 donnait un tableau tout vert : la clé était pourtant lisible par tout compte de la
 * machine et par n'importe quel processus lancé sous un autre utilisateur — exactement ce
 * que le « chmod 600 » du document vient empêcher. Et c'est le cas le plus probable, parce
 * que `echo … > openai.key` crée le fichier avec l'umask, jamais en 0600.
 */
async function checkSecretFiles(deps: DoctorDeps): Promise<CheckResult> {
  const base = {
    key: "secrets-fichiers",
    label: "permissions des clés déposées",
    category: "données" as const,
  };
  const files = await deps.secretFiles();

  if (files.length === 0) {
    return {
      ...base,
      required: false,
      status: "skip",
      detail: "aucune clé déposée (le jeton Claude Max est géré par le CLI Claude, docs/18 §1)",
    };
  }

  // Les noms des fichiers, JAMAIS leur contenu : le détail du doctor part dans `--json`.
  const noms = files.map((info) => info.name).join(", ");

  const ouverts = files.filter((info) => info.tooOpen);
  if (ouverts.length > 0) {
    return {
      ...base,
      required: true,
      status: "fail",
      detail: ouverts
        .map((info) => `${info.name}${SECRET_SUFFIX} en 0${(info.mode ?? 0).toString(8)}`)
        .join(", "),
      fix: `chmod 600 ${ouverts.map((info) => info.file).join(" ")}`,
    };
  }

  const vides = files.filter((info) => info.empty);
  if (vides.length > 0) {
    return {
      ...base,
      required: false,
      status: "warn",
      detail: `${vides.map((info) => info.name).join(", ")} : fichier vide, donc clé absente`,
      fix: `pnpm bookforge secrets set ${vides[0]?.name ?? "<nom>"} < cle.txt`,
    };
  }

  return {
    ...base,
    required: true,
    status: "ok",
    detail:
      deps.platform === "win32"
        ? `${files.length} clé(s) : ${noms} (permissions POSIX non applicables sur Windows)`
        : `${files.length} clé(s) en 0600 : ${noms}`,
  };
}

/* --------------------------------------------------------------------- exécution */

export async function runDoctor(
  deps: DoctorDeps,
  options?: { repoRoot?: string },
): Promise<DoctorReport> {
  const startedAt = deps.now();
  const repoRoot = options?.repoRoot ?? process.cwd();

  const docker = EXTERNAL_BINARIES.find((b) => b.key === "docker");
  const java = EXTERNAL_BINARIES.find((b) => b.key === "java");
  if (!docker || !java) {
    throw new Error("EXTERNAL_BINARIES doit déclarer docker et java (packages/shared/constants).");
  }
  const optionalBinaries = EXTERNAL_BINARIES.filter((b) => !b.required);

  const checks: CheckResult[] = [];

  /**
   * Une sonde qui lève (DNS mort, permission refusée, binaire qui plante) ne doit JAMAIS
   * emporter tout le doctor : c'est précisément quand la machine va mal qu'on a besoin du
   * tableau. L'exception devient une ligne en échec, avec son message.
   */
  const safely = async (
    key: string,
    label: string,
    category: CheckCategory,
    required: boolean,
    run: () => CheckResult | Promise<CheckResult>,
  ): Promise<void> => {
    try {
      checks.push(await run());
    } catch (error) {
      checks.push({
        key,
        label,
        category,
        required,
        status: "fail",
        detail: `la vérification a échoué : ${error instanceof Error ? error.message : String(error)}`,
        fix: "Anomalie de la sonde elle-même — relancer, puis signaler si cela persiste.",
      });
    }
  };

  await safely("node", `Node.js ≥ ${REQUIREMENTS.nodeMajorMin}`, "runtime", true, () =>
    checkNode(deps),
  );
  await safely("pnpm", `pnpm ≥ ${REQUIREMENTS.pnpmMajorMin}`, "runtime", true, () =>
    checkPnpm(deps),
  );
  await safely("docker", `docker — ${docker.usage}`, "binaires", true, () =>
    checkBinary(deps, docker),
  );
  await safely("docker-daemon", "démon Docker démarré", "services", true, () =>
    checkDockerDaemon(deps),
  );
  await safely("postgres", "PostgreSQL joignable (SELECT 1)", "services", true, () =>
    checkPostgres(deps),
  );
  await safely("redis", "Redis joignable (PING, BullMQ)", "services", true, () => checkRedis(deps));
  await safely("java", `Java ≥ ${REQUIREMENTS.javaMajorMin} (epubcheck)`, "binaires", true, () =>
    checkBinary(deps, java),
  );
  await safely("epubcheck", "epubcheck (jar)", "binaires", true, () =>
    checkEpubcheck(deps, repoRoot),
  );
  for (const binary of optionalBinaries) {
    await safely(binary.key, `${binary.command} — ${binary.usage}`, "binaires", false, () =>
      checkBinary(deps, binary),
    );
  }
  await safely("chromium", "Chromium headless (Playwright)", "binaires", false, () =>
    checkPlaywrightChromium(deps),
  );
  await safely("claude", "session Claude Max", "claude", true, () => checkClaudeSession(deps));
  await safely("llm-sdk", "SDK de la passerelle LLM", "claude", true, () => checkLlmSdk(deps));
  await safely("garde-depense", "garde d'argent", "claude", true, () => checkGardeDepense(deps));
  await safely("disque", `espace libre ≥ ${REQUIREMENTS.freeDiskGbMin} Go`, "disque", true, () =>
    checkDisk(deps),
  );
  await safely("racine-donnees", "racine des données (docs/02 §4)", "données", true, () =>
    checkDataRoot(deps),
  );
  await safely("secrets", "permissions du dossier secrets", "données", false, () =>
    checkSecretsDir(deps),
  );
  await safely("secrets-fichiers", "permissions des clés déposées", "données", true, () =>
    checkSecretFiles(deps),
  );

  return {
    checks,
    ok: checks.every((c) => !(c.required && c.status === "fail")),
    failures: checks.filter((c) => c.status === "fail").length,
    warnings: checks.filter((c) => c.status === "warn").length,
    durationMs: deps.now() - startedAt,
    dataRoot: deps.paths.root,
    llmMode: deps.config.llm.mode,
  };
}
