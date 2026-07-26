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
  SERVICE_PORTS,
  type BookForgeConfig,
  type BookForgePaths,
} from "@bookforge/shared";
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

export interface DoctorDeps {
  exec: ExecFn;
  env: NodeJS.ProcessEnv;
  paths: BookForgePaths;
  config: BookForgeConfig;
  nodeVersion: string;
  platform: NodeJS.Platform;
  /** Espace libre en gigaoctets sur le volume du chemin, `undefined` si indisponible. */
  freeDiskGb: (path: string) => Promise<number | undefined>;
  /** Vrai si un service TCP accepte la connexion. */
  tcpProbe: (host: string, port: number, timeoutMs?: number) => Promise<boolean>;
  pathExists: (path: string) => Promise<boolean>;
  /** Bits de permission POSIX (`0o700`…), `undefined` hors POSIX. */
  posixMode: (path: string) => Promise<number | undefined>;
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
  return {
    exec: execCommand,
    env: process.env,
    paths,
    config,
    nodeVersion: process.version,
    platform: process.platform,
    freeDiskGb: realFreeDiskGb,
    tcpProbe: realTcpProbe,
    pathExists: realPathExists,
    posixMode: realPosixMode,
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
  const result = await deps.exec(binary.command, [...binary.args]);
  // `java -version` écrit sur stderr : la présence compte, pas le flux.
  const output = `${result.stdout}${result.stderr}`.trim();
  const present = !result.notFound && (result.ok || output.length > 0);

  if (binary.key === "java") {
    const major = present ? extractMajor(output) : undefined;
    const okVersion = major !== undefined && major >= REQUIREMENTS.javaMajorMin;
    return {
      key: "java",
      label: `Java ≥ ${REQUIREMENTS.javaMajorMin} (epubcheck)`,
      category: "binaires",
      required: true,
      status: okVersion ? "ok" : "fail",
      detail: present
        ? `version détectée : ${output.split("\n")[0] ?? "inconnue"}`
        : "binaire java absent du PATH",
      ...(okVersion ? {} : { fix: "Installer un JRE 11+ (epubcheck en dépend)." }),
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

async function checkPostgres(deps: DoctorDeps): Promise<CheckResult> {
  const { host, port } = serviceEndpoint(deps.env.DATABASE_URL, SERVICE_PORTS.postgres);
  const up = await deps.tcpProbe(host, port);
  return {
    key: "postgres",
    label: "PostgreSQL joignable",
    category: "services",
    required: true,
    status: up ? "ok" : "fail",
    detail: `${host}:${port} — ${up ? "connexion acceptée" : "aucune réponse"}`,
    ...(up ? {} : { fix: "docker compose up -d postgres" }),
  };
}

async function checkRedis(deps: DoctorDeps): Promise<CheckResult> {
  const { host, port } = serviceEndpoint(deps.env.REDIS_URL, SERVICE_PORTS.redis);
  const up = await deps.tcpProbe(host, port);
  return {
    key: "redis",
    label: "Redis joignable (BullMQ)",
    category: "services",
    required: true,
    status: up ? "ok" : "fail",
    detail: `${host}:${port} — ${up ? "connexion acceptée" : "aucune réponse"}`,
    ...(up ? {} : { fix: "docker compose up -d redis" }),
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
    const keyFile = join(deps.paths.secrets, "anthropic.key");
    const present = await deps.pathExists(keyFile);
    return {
      key: "claude",
      label: "clé API Anthropic (repli ADR-10)",
      category: "claude",
      required: true,
      status: present ? "ok" : "fail",
      detail: present ? "clé présente dans le dossier secrets" : "clé absente du dossier secrets",
      ...(present
        ? {}
        : { fix: "Déposer la clé dans <racine>/secrets/anthropic.key (chmod 600)." }),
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
  checks.push(checkNode(deps));
  checks.push(await checkPnpm(deps));
  checks.push(await checkBinary(deps, docker));
  checks.push(await checkDockerDaemon(deps));
  checks.push(await checkPostgres(deps));
  checks.push(await checkRedis(deps));
  checks.push(await checkBinary(deps, java));
  checks.push(await checkEpubcheck(deps, repoRoot));
  for (const binary of optionalBinaries) {
    checks.push(await checkBinary(deps, binary));
  }
  checks.push(await checkPlaywrightChromium(deps));
  checks.push(await checkClaudeSession(deps));
  checks.push(await checkDisk(deps));
  checks.push(await checkDataRoot(deps));
  checks.push(await checkSecretsDir(deps));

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
