/**
 * `bookforge up` — « docker compose up, migrations Prisma, démarrage worker + studio,
 * ouverture du navigateur. Une commande, tout tourne. » (docs/02 §5)
 *
 * Les étapes dont le code arrive dans un lot ultérieur sont déclarées avec une
 * condition de disponibilité : elles s'affichent `IGNORÉE` avec la raison, jamais
 * silencieusement omises (docs/17 §4 — un lot ne prétend jamais faire plus qu'il ne fait).
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  PORTS,
  createPaths,
  defaultConfig,
  loadConfigFile,
  saveConfigFile,
  type BookForgePaths,
} from "@bookforge/shared";
import { execCommand, type ExecFn } from "../lib/exec";

export interface UpStepResult {
  key: string;
  label: string;
  status: "ok" | "skipped" | "failed";
  detail: string;
}

export interface UpDeps {
  exec: ExecFn;
  repoRoot: string;
  paths: BookForgePaths;
  /** Ouvre l'URL dans le navigateur (injectable : les tests ne lancent rien). */
  openBrowser: (url: string) => Promise<void>;
  /** Démarre un processus long (worker, studio) — injectable pour les tests. */
  startDetached: (label: string, command: string, args: readonly string[]) => Promise<void>;
  fileExists: (path: string) => boolean;
}

export function realUpDeps(repoRoot: string, paths: BookForgePaths): UpDeps {
  return {
    exec: execCommand,
    repoRoot,
    paths,
    fileExists: existsSync,
    async openBrowser(url) {
      const command =
        process.platform === "win32"
          ? "start"
          : process.platform === "darwin"
            ? "open"
            : "xdg-open";
      const args = process.platform === "win32" ? ["", url] : [url];
      await execCommand(command, args, { timeoutMs: 5_000 });
    },
    async startDetached(_label, command, args) {
      const { spawn } = await import("node:child_process");
      const child = spawn(command, [...args], {
        cwd: repoRoot,
        detached: true,
        stdio: "ignore",
        shell: process.platform === "win32",
      });
      child.unref();
    },
  };
}

/** Crée `~/BookForge/` et un `config.json` par défaut s'il manque. Idempotent. */
export function ensureDataRoot(paths: BookForgePaths): UpStepResult {
  paths.ensureBaseDirs();
  if (!existsSync(paths.configFile)) {
    saveConfigFile(paths.configFile, defaultConfig());
    return {
      key: "racine-donnees",
      label: "racine des données + config.json",
      status: "ok",
      detail: `créés : ${paths.root}`,
    };
  }
  // Relecture : une configuration invalide doit bloquer le démarrage, pas plus tard.
  loadConfigFile(paths.configFile);
  return {
    key: "racine-donnees",
    label: "racine des données + config.json",
    status: "ok",
    detail: `déjà en place : ${paths.root}`,
  };
}

export async function runUp(deps: UpDeps): Promise<{ steps: UpStepResult[]; ok: boolean }> {
  const steps: UpStepResult[] = [];

  steps.push(ensureDataRoot(deps.paths));

  const compose = await deps.exec("docker", ["compose", "up", "-d", "--wait"], {
    cwd: deps.repoRoot,
    timeoutMs: 180_000,
  });
  steps.push({
    key: "docker",
    label: "docker compose (postgres + redis)",
    status: compose.ok ? "ok" : "failed",
    detail: compose.ok
      ? "services démarrés et sains"
      : `échec : ${(compose.stderr || compose.stdout).trim().split("\n").slice(-3).join(" / ")}`,
  });

  // --- Migrations Prisma (lot 1) -------------------------------------------------
  const prismaSchema = join(deps.repoRoot, "packages", "db", "prisma", "schema.prisma");
  if (!deps.fileExists(prismaSchema)) {
    steps.push({
      key: "migrations",
      label: "migrations Prisma",
      status: "skipped",
      detail: "packages/db pas encore présent (arrive au lot 1)",
    });
  } else {
    const migrate = await deps.exec(
      "pnpm",
      ["--filter", "@bookforge/db", "run", "migrate:deploy"],
      {
        cwd: deps.repoRoot,
        timeoutMs: 180_000,
      },
    );
    steps.push({
      key: "migrations",
      label: "migrations Prisma",
      status: migrate.ok ? "ok" : "failed",
      detail: migrate.ok ? "schéma à jour" : (migrate.stderr || migrate.stdout).trim().slice(-300),
    });

    // docs/04 §3 (point de conception NORMATIF) : « toute migration régénère les seeds
    // idempotents ». Ce câblage manquait : `bookforge up` appliquait la migration puis
    // passait au worker, si bien qu'une base fraîchement migrée pouvait rester SANS ses
    // 9 moules / 44 juges / 3 profils / 1 persona / 57 gabarits. Les seeds étant
    // idempotents (et désormais atomiques), les rejouer à chaque démarrage est sans risque.
    if (migrate.ok) {
      const seed = await deps.exec("pnpm", ["--filter", "@bookforge/db", "run", "seed"], {
        cwd: deps.repoRoot,
        timeoutMs: 180_000,
      });
      steps.push({
        key: "seeds",
        label: "seeds du référentiel",
        status: seed.ok ? "ok" : "failed",
        detail: seed.ok
          ? "référentiel à jour (moules, juges, profils, persona, gabarits)"
          : (seed.stderr || seed.stdout).trim().slice(-300),
      });
    }
  }

  // --- Worker (lot 3) -----------------------------------------------------------
  const workerEntry = join(deps.repoRoot, "apps", "worker", "src", "main.ts");
  if (!deps.fileExists(workerEntry)) {
    steps.push({
      key: "worker",
      label: "worker (pipeline + WebSocket)",
      status: "skipped",
      detail: "apps/worker pas encore présent (arrive au lot 3)",
    });
  } else {
    await deps.startDetached("worker", "pnpm", ["--filter", "@bookforge/worker", "run", "start"]);
    steps.push({
      key: "worker",
      label: "worker (pipeline + WebSocket)",
      status: "ok",
      detail: `démarré — WebSocket sur le port ${PORTS.websocket}`,
    });
  }

  // --- Studio (lot 8) -----------------------------------------------------------
  const studioEntry = join(deps.repoRoot, "apps", "studio", "package.json");
  if (!deps.fileExists(studioEntry)) {
    steps.push({
      key: "studio",
      label: "studio (UI Next.js)",
      status: "skipped",
      detail: "apps/studio pas encore présent (arrive au lot 8)",
    });
  } else {
    await deps.startDetached("studio", "pnpm", ["--filter", "@bookforge/studio", "run", "start"]);
    steps.push({
      key: "studio",
      label: "studio (UI Next.js)",
      status: "ok",
      detail: `démarré sur http://localhost:${PORTS.studio}`,
    });
    await deps.openBrowser(`http://localhost:${PORTS.studio}`);
    steps.push({
      key: "navigateur",
      label: "ouverture du navigateur",
      status: "ok",
      detail: `http://localhost:${PORTS.studio}`,
    });
  }

  return { steps, ok: steps.every((s) => s.status !== "failed") };
}

/** Chemins par défaut pour l'exécution réelle (racine résolue par shared/paths). */
export function pathsFor(root: string): BookForgePaths {
  return createPaths(root);
}
