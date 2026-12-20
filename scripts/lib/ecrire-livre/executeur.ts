/**
 * Les exécuteurs de commandes du passage (tâche 3.2-b, D-194). La sauvegarde lance `docker`,
 * `tar` et `gh` : aucun de ces processus ne reçoit jamais une clé du fournisseur ni le jeton du
 * forfait. `gh` reçoit même un environnement reconstruit (chemin, maison, jeton du workflow).
 */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import type { RunCommand } from "@bookforge/db";

/** Les secrets de la tâche d'écriture : jamais transmis à un processus enfant de la sauvegarde. */
export const NOMS_SECRETS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_API_KEY_2",
  "ANTHROPIC_API_KEY_3",
  "CLAUDE_CODE_OAUTH_TOKEN",
] as const;

type Env = Record<string, string | undefined>;

/** Tout l'environnement, sauf les secrets. */
export function environnementSansSecrets(env: Env): Record<string, string> {
  const sortie: Record<string, string> = {};
  for (const [nom, valeur] of Object.entries(env)) {
    if (valeur === undefined) continue;
    if ((NOMS_SECRETS as readonly string[]).includes(nom)) continue;
    sortie[nom] = valeur;
  }
  return sortie;
}

/** L'environnement SOBRE de `gh` : chemin, maison, jeton du workflow, dépôt. Rien d'autre. */
export function environnementGhSobre(env: Env): Record<string, string> {
  const sobre: Record<string, string> = {};
  for (const nom of ["PATH", "HOME", "GH_TOKEN", "GITHUB_REPOSITORY", "GH_REPO"]) {
    const v = env[nom];
    if (v !== undefined) sobre[nom] = v;
  }
  if (sobre["GH_REPO"] === undefined && sobre["GITHUB_REPOSITORY"] !== undefined) {
    sobre["GH_REPO"] = sobre["GITHUB_REPOSITORY"];
  }
  return sobre;
}

/** Même contrat que `RunCommand` de la sauvegarde, avec un environnement imposé. */
export function creerExecuteur(env: Record<string, string>): RunCommand {
  return (command, args, options) =>
    new Promise((resolve) => {
      const enfant = spawn(command, [...args], { cwd: options.cwd, env, windowsHide: true });
      let stdout = "";
      let stderr = "";
      let fichierFerme: Promise<void> = Promise.resolve();
      if (options.stdoutFile) {
        const sortie = createWriteStream(options.stdoutFile);
        fichierFerme = new Promise<void>((fini, echec) => {
          sortie.on("close", () => fini());
          sortie.on("error", echec);
        });
        enfant.stdout?.pipe(sortie);
      } else {
        enfant.stdout?.on("data", (c: Buffer) => (stdout += c.toString("utf8")));
      }
      enfant.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf8")));
      enfant.stdin?.on("error", (e) => {
        stderr += `\n${e.message}`;
      });
      if (options.input !== undefined) enfant.stdin?.end(options.input);
      enfant.on("error", (e) => resolve({ ok: false, stdout, stderr: e.message }));
      enfant.on("close", (code) => {
        fichierFerme.then(
          () => resolve({ ok: code === 0, stdout, stderr }),
          (e: Error) => resolve({ ok: false, stdout, stderr: `${stderr}\n${e.message}`.trim() }),
        );
      });
    });
}
