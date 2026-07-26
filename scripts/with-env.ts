/**
 * Lance une commande avec le `.env` du dépôt chargé dans l'environnement.
 *
 * Sert notamment au CLI Prisma : le schéma vit dans `packages/db`, mais la
 * configuration (`DATABASE_URL`) a une seule source de vérité, le `.env` racine
 * (docs/03 §4). Une variable déjà présente dans l'environnement n'est jamais écrasée.
 *
 * Usage : node --import tsx ../../scripts/with-env.ts prisma migrate deploy
 */

import { spawn } from "node:child_process";
import { loadDotEnv } from "@bookforge/shared";

const [command, ...args] = process.argv.slice(2);

if (!command) {
  process.stderr.write("Usage : with-env.ts <commande> [arguments…]\n");
  process.exit(2);
}

loadDotEnv();

// Sous Windows, les binaires npm sont des `.cmd` : il faut un shell. On passe alors une
// ligne de commande unique (arguments cités) plutôt qu'un tableau concaténé à l'aveugle
// par Node, ce que Node déprécie (DEP0190).
const needsShell = process.platform === "win32";
const quote = (value: string): string =>
  /^[A-Za-z0-9._:\\/=+@-]+$/.test(value) ? value : `"${value.replace(/"/g, '""')}"`;

const child = needsShell
  ? spawn([command, ...args].map(quote).join(" "), [], { stdio: "inherit", shell: true })
  : spawn(command, args, { stdio: "inherit" });

child.on("error", (error) => {
  process.stderr.write(`with-env : impossible de lancer « ${command} » — ${error.message}\n`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
