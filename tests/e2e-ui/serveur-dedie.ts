/**
 * Un serveur du Studio DÉDIÉ à un test (build de production déjà faite par le serveur de la
 * suite), sur son port, avec un dossier de console JETABLE, SANS base de données et avec la
 * source factice (exemples partagés). Il n'écrit jamais dans le vrai dossier de données et
 * ne touche pas à la base de la scène. Aucun appel payant, aucune clé.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export interface ServeurDedie {
  url: string;
  dossier: string;
  arreter(): void;
}

export async function demarrerServeurDedie(
  port: number,
  env: Record<string, string> = {},
): Promise<ServeurDedie> {
  const dossier = mkdtempSync(join(tmpdir(), "console-e2e-"));
  const url = `http://127.0.0.1:${port}`;
  const enfant: ChildProcess = spawn(
    "pnpm",
    [
      "--filter",
      "@bookforge/studio",
      "exec",
      "next",
      "start",
      "--port",
      String(port),
      "--hostname",
      "127.0.0.1",
    ],
    {
      cwd: RACINE,
      stdio: "ignore",
      shell: process.platform === "win32",
      // Son propre groupe : `pnpm` lance `next`, tuer `pnpm` seul laisserait un orphelin.
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        BOOKFORGE_CONSOLE_DIR: dossier,
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
        ...env,
      },
    },
  );
  const arreter = (): void => {
    if (enfant.pid !== undefined) {
      try {
        if (process.platform === "win32") enfant.kill();
        else process.kill(-enfant.pid, "SIGTERM");
      } catch {
        // déjà arrêté
      }
    }
    rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const fin = Date.now() + 60_000;
  for (;;) {
    try {
      if ((await fetch(url)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) {
      arreter();
      throw new Error("Le serveur dédié n'a pas démarré.");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { url, dossier, arreter };
}

/** Aucune erreur dans la console du navigateur ni de réponse en échec (hors icône d'onglet). */
export function surveillerErreurs(page: Page): string[] {
  const erreurs: string[] = [];
  page.on(
    "console",
    (m) =>
      m.type() === "error" && !/^Failed to load resource/.test(m.text()) && erreurs.push(m.text()),
  );
  page.on(
    "response",
    (r) =>
      r.status() >= 400 &&
      !r.url().includes("/favicon") &&
      erreurs.push(`${r.status()} ${new URL(r.url()).pathname}`),
  );
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}
