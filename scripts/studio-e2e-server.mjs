#!/usr/bin/env node
/**
 * Le serveur du Studio pour les tests d'interface (docs/16 §1).
 *
 * Il sert la BUILD DE PRODUCTION, pas le mode développement : docs/17 fait du « build
 * production OK » une partie du gate du lot 8, et tester le mode dev laisserait passer
 * exactement les défauts que la compilation de production révèle (limites des composants
 * serveur, `server-only`, routes typées).
 *
 * La build est refaite à chaque lancement SAUF si l'appelant déclare l'avoir déjà faite
 * (`BOOKFORGE_E2E_SKIP_BUILD=1`) — c'est le cas du gate, qui vient d'exécuter l'étape
 * « build studio ». Sans cette règle, un lancement manuel testerait une build périmée et
 * rendrait vert du code qui n'existe plus : le faux positif le plus coûteux qui soit.
 */

import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = process.env.BOOKFORGE_E2E_PORT ?? "4782";

/**
 * `next` est une dépendance de `apps/studio`, PAS de la racine : avec l'arborescence
 * isolée de pnpm, `<repo>/node_modules/.bin/next` n'existe pas. On passe donc par pnpm,
 * qui sait où vit le binaire de chaque paquet de l'espace de travail.
 */
function lancerNext(args) {
  return new Promise((resolvePromise, rejectPromise) => {
    const enfant = spawn("pnpm", ["--filter", "@bookforge/studio", "exec", "next", ...args], {
      cwd: REPO_ROOT,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    enfant.on("error", rejectPromise);
    enfant.on("close", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`next ${args.join(" ")} → code ${code}`));
    });
  });
}

if (process.env.BOOKFORGE_E2E_SKIP_BUILD !== "1") {
  await lancerNext(["build"]);
}

// Même hôte que `pnpm start` : la console n'écoute jamais le réseau local (3.8b, règle 1).
await lancerNext(["start", "--hostname", "127.0.0.1", "--port", PORT]);
