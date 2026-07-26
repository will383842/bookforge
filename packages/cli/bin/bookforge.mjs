#!/usr/bin/env node
// Point d'entrée du binaire `bookforge` (docs/02 §5).
// Les paquets internes sont consommés en TypeScript source (DECISIONS D-002) :
// le binaire délègue donc à tsx, qui transpile à la volée.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const entry = resolve(here, "../src/cli.ts");

const child = spawn(process.execPath, ["--import", "tsx", entry, ...process.argv.slice(2)], {
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
