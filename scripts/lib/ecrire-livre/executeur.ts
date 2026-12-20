/**
 * Les exécuteurs de commandes du passage (tâche 3.2-b, D-194). La sauvegarde lance `docker`,
 * `tar` et `gh` : aucun de ces processus ne reçoit jamais une clé du fournisseur ni le jeton du
 * forfait ; `docker` et `tar` ne reçoivent pas non plus le jeton GitHub (PR 63, 2e passage, point 6). `gh` reçoit même un environnement reconstruit (chemin, maison, jeton du workflow).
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

/** Les jetons GitHub : seul `gh` en reçoit un (environnement sobre) ; `docker` et `tar` jamais. */
export const NOMS_JETONS_GITHUB = ["GH_TOKEN", "GITHUB_TOKEN"] as const;

type Env = Record<string, string | undefined>;

/**
 * Les variables AUTORISÉES pour `docker` et `tar` (PR 63, finitions point 6) : chemin, dossiers,
 * langue, et ce que `docker` (CLI et compose) lit pour trouver son démon et sa configuration. Tout
 * le reste est écarté, y compris un secret dont le nom n'existait pas encore : une liste d'exclusions
 * laisserait passer le premier jeton ajouté plus tard au workflow.
 */
export const NOMS_AUTORISES = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "TZ",
  "LANG",
  "LANGUAGE",
  "XDG_RUNTIME_DIR",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "DOCKER_HOST",
  "DOCKER_CONFIG",
  "DOCKER_CONTEXT",
  "DOCKER_TLS_VERIFY",
  "DOCKER_CERT_PATH",
  "DOCKER_API_VERSION",
  "COMPOSE_PROJECT_NAME",
  "COMPOSE_FILE",
  "COMPOSE_PROFILES",
  "COMPOSE_PATH_SEPARATOR",
  "COMPOSE_ENV_FILES",
] as const;

/** Les réglages de langue `LC_*` (LC_ALL, LC_CTYPE, …) : jamais de secret sous ce préfixe. */
const PREFIXE_LANGUE = /^LC_[A-Z_]+$/;

/** L'environnement de `docker` et `tar` : la liste autorisée, rien d'autre (aucun secret, aucun jeton). */
export function environnementSansSecrets(env: Env): Record<string, string> {
  const sortie: Record<string, string> = {};
  for (const [nom, valeur] of Object.entries(env)) {
    if (valeur === undefined) continue;
    if (!(NOMS_AUTORISES as readonly string[]).includes(nom) && !PREFIXE_LANGUE.test(nom)) continue;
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

/**
 * Durée maximale d'une commande de la sauvegarde (PR 63, point 5). Un `gh`, un `docker` ou un `tar`
 * qui ne rend jamais la main gèlerait le passage jusqu'à l'arrêt forcé, sans sauvegarde de fin.
 */
export const DELAIS_COMMANDES_MS: Readonly<Record<string, number>> = {
  gh: 10 * 60_000,
  docker: 15 * 60_000,
  tar: 10 * 60_000,
};
const DELAI_DEFAUT_MS = 10 * 60_000;

export interface OptionsExecuteur {
  /** Durées par nom de commande (défaut : `DELAIS_COMMANDES_MS`, puis 10 minutes). */
  delaisMs?: Readonly<Record<string, number>>;
}

/** Même contrat que `RunCommand` de la sauvegarde, avec un environnement imposé et une durée maximale. */
export function creerExecuteur(
  env: Record<string, string>,
  executeur: OptionsExecuteur = {},
): RunCommand {
  const delais = executeur.delaisMs ?? DELAIS_COMMANDES_MS;
  return (command, args, options) =>
    new Promise((resolve) => {
      const enfant = spawn(command, [...args], { cwd: options.cwd, env, windowsHide: true });
      const delai = delais[command] ?? DELAI_DEFAUT_MS;
      let expire = false;
      const minuteur = setTimeout(() => {
        expire = true;
        enfant.kill("SIGKILL");
      }, delai);
      minuteur.unref();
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
      const delaiDepasse = `${command} : durée maximale de ${Math.round(delai / 1000)} s dépassée, commande arrêtée.`;
      enfant.on("error", (e) => {
        clearTimeout(minuteur);
        resolve({ ok: false, stdout, stderr: e.message });
      });
      enfant.on("close", (code) => {
        clearTimeout(minuteur);
        if (expire) {
          resolve({ ok: false, stdout, stderr: delaiDepasse });
          return;
        }
        fichierFerme.then(
          () => resolve({ ok: code === 0, stdout, stderr }),
          (e: Error) => resolve({ ok: false, stdout, stderr: `${stderr}\n${e.message}`.trim() }),
        );
      });
    });
}
