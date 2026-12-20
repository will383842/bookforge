/**
 * `bookforge up` — « docker compose up, migrations Prisma, démarrage worker + studio,
 * ouverture du navigateur. Une commande, tout tourne. » (docs/02 §5)
 *
 * Les étapes dont le code arrive dans un lot ultérieur sont déclarées avec une
 * condition de disponibilité : elles s'affichent `IGNORÉE` avec la raison, jamais
 * silencieusement omises (docs/17 §4 — un lot ne prétend jamais faire plus qu'il ne fait).
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DailyBackupReport } from "@bookforge/db/backup";
import {
  PORTS,
  createPaths,
  defaultConfig,
  loadConfigFile,
  saveConfigFile,
  type BookForgeConfig,
  type BookForgePaths,
} from "@bookforge/shared";
import { execCommand, type ExecFn } from "../lib/exec";
import { decisionCompilation, empreinteFichiers, type EtatCode } from "../lib/etat-compilation";

/**
 * Prépare un lancement SANS shell sur Windows.
 *
 * - Un wrapper npm (`pnpm`) est résolu vers son entrée JavaScript et lancé par le node
 *   courant : le `.cmd` exigeait un shell, et detached+shell perd le journal (cf.
 *   `startDetached`).
 * - Un exécutable (chemin `.exe` ou binaire du PATH) se lance tel quel : sans shell,
 *   `spawn` n'a plus besoin qu'on protège les espaces du chemin.
 * - Dernier recours, si le wrapper est introuvable : le shell d'avant, qui démarre le
 *   service mais journalise mal — un service qui tourne sans journal vaut mieux qu'un
 *   service qui ne démarre pas.
 */
export function resoudreSansShell(
  command: string,
  argv: string[],
  plateforme: NodeJS.Platform = process.platform,
  chercherWrapper: (nom: string) => string | undefined = entreeJsDuWrapperNpm,
): { executable: string; argv: string[]; shell: boolean } {
  if (plateforme !== "win32") return { executable: command, argv, shell: false };
  const entree = chercherWrapper(command);
  if (entree !== undefined) {
    return { executable: process.execPath, argv: [entree, ...argv], shell: false };
  }
  const estChemin = command.includes("/") || command.includes("\\");
  return estChemin || command.toLowerCase().endsWith(".exe")
    ? { executable: command, argv, shell: false }
    : { executable: command, argv, shell: true };
}

/**
 * L'entrée JavaScript d'un wrapper npm global : `where pnpm` → `…\npm\pnpm.CMD`, dont
 * l'entrée réelle vit à côté dans `node_modules/<nom>/bin/<nom>.cjs` (convention npm).
 * `undefined` si la commande n'est pas un wrapper de cette forme.
 */
function entreeJsDuWrapperNpm(nom: string): string | undefined {
  // Un chemin explicite n'est pas un wrapper à résoudre.
  if (nom.includes("/") || nom.includes("\\")) return undefined;
  const ou = spawnSync("where", [nom], { encoding: "utf8" });
  if (ou.status !== 0 || typeof ou.stdout !== "string") return undefined;
  for (const ligne of ou.stdout.split(/\r?\n/)) {
    const emplacement = ligne.trim();
    if (emplacement === "") continue;
    const dossier = emplacement.slice(0, Math.max(0, emplacement.lastIndexOf("\\")));
    const candidat = join(dossier, "node_modules", nom, "bin", `${nom}.cjs`);
    if (existsSync(candidat)) return candidat;
  }
  return undefined;
}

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
  /**
   * Démarre un processus long (worker, studio) et rend compte de ce qui s'est passé.
   *
   * Le type de retour est la correction d'un défaut, pas une commodité : tant que cette
   * fonction rendait `void`, `up` affichait « démarré » quoi qu'il advienne du processus —
   * y compris quand la commande n'existait pas. Un démarrage détaché ne peut pas prouver
   * que le service TIENT, mais il peut prouver qu'il n'est pas mort dans la seconde, et
   * c'est exactement ce qui manquait.
   */
  startDetached: (
    label: string,
    command: string,
    args: readonly string[],
  ) => Promise<{ ok: boolean; detail?: string }>;
  fileExists: (path: string) => boolean;
  /**
   * Quelqu'un écoute-t-il déjà sur ce port ? Injectable : un test n'ouvre pas de socket.
   *
   * Sert à ne PAS relancer un service déjà en vie. Le besoin est né d'une panne coûteuse
   * (D-112) : `startDetached` lance inconditionnellement, si bien qu'un `up` sur une
   * installation déjà démarrée créait un SECOND worker qui mourait aussitôt sur le port
   * occupé — pendant que le premier, avec ses gabarits chargés en mémoire au démarrage,
   * continuait de servir. `up` annonçait « démarré », et un prompt corrigé sur disque
   * n'était jamais rechargé.
   */
  portEcoute?: (port: number) => Promise<boolean>;
  /**
   * La sauvegarde quotidienne automatique (docs/18 §2). Injectable : aucun test ne doit
   * lancer un `pg_dump` ni écrire hors de son répertoire temporaire.
   */
  dailyBackup?: () => Promise<DailyBackupReport>;
  /**
   * L'état du code compilé (D-185). Absent = on ne peut rien prouver = on recompile.
   * `ecrire(null)` efface l'état (avant une compilation, ou après son échec).
   */
  etatCompilation?: {
    actuel: () => Promise<EtatCode | null>;
    lire: () => Promise<EtatCode | null>;
    ecrire: (etat: EtatCode | null) => Promise<void>;
  };
}

const FICHIER_ETAT_COMPILATION = ["apps", "studio", ".next", "etat-compile.json"] as const;

/** Lecture/écriture de l'état dans `apps/studio/.next` (ignoré par git) et lecture de git. */
function etatCompilationReel(repoRoot: string): NonNullable<UpDeps["etatCompilation"]> {
  const fichier = join(repoRoot, ...FICHIER_ETAT_COMPILATION);
  const git = (args: string[]): string | null => {
    const r = spawnSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return r.status === 0 && typeof r.stdout === "string" ? r.stdout : null;
  };
  return {
    async actuel() {
      const commit = git(["rev-parse", "HEAD"])?.trim();
      if (commit === undefined || !/^[0-9a-f]{40,64}$/.test(commit)) return null;
      const statut = git([
        "status",
        "--porcelain=v1",
        "-z",
        "-uall",
        "--",
        "apps/studio",
        "packages",
      ]);
      if (statut === null) return null;
      const fichiers: { chemin: string; contenu: Buffer | null }[] = [];
      for (const entree of statut.split("\0")) {
        if (entree.length < 4) continue;
        const code = entree.slice(0, 2);
        // Renommage : l'ancien chemin arrive comme entrée suivante, lue comme un fichier
        // absent ; il entre dans l'empreinte, ce qui est voulu.
        const chemin = entree.slice(3);
        let contenu: Buffer | null = null;
        try {
          contenu = readFileSync(join(repoRoot, chemin));
        } catch {
          contenu = null;
        }
        fichiers.push({ chemin: `${code}${chemin}`, contenu });
      }
      return { commit, empreinte: empreinteFichiers(fichiers) };
    },
    async lire() {
      try {
        const brut: unknown = JSON.parse(readFileSync(fichier, "utf8"));
        if (typeof brut !== "object" || brut === null) return null;
        const { commit, empreinte } = brut as Record<string, unknown>;
        return typeof commit === "string" && typeof empreinte === "string"
          ? { commit, empreinte }
          : null;
      } catch {
        return null;
      }
    },
    async ecrire(etat) {
      if (etat === null) {
        rmSync(fichier, { force: true });
        return;
      }
      mkdirSync(join(repoRoot, "apps", "studio", ".next"), { recursive: true });
      writeFileSync(fichier, JSON.stringify(etat), "utf8");
    },
  };
}

export function realUpDeps(
  repoRoot: string,
  paths: BookForgePaths,
  config?: BookForgeConfig,
): UpDeps {
  return {
    exec: execCommand,
    repoRoot,
    paths,
    fileExists: existsSync,
    etatCompilation: etatCompilationReel(repoRoot),
    /**
     * `@bookforge/db` n'est chargé QUE si la sauvegarde a lieu : il tire le client Prisma,
     * et `bookforge up` doit pouvoir dire « docker est éteint » sans l'avoir instancié.
     */
    async dailyBackup() {
      const { databaseUrl } = await import("@bookforge/db");
      const { runDailyBackup } = await import("@bookforge/db/backup");
      return runDailyBackup({
        paths,
        databaseUrl: databaseUrl(),
        repoRoot,
        ...(config ? { config } : {}),
      });
    },
    async portEcoute(port) {
      const { connect } = await import("node:net");
      return new Promise<boolean>((resolve) => {
        const socket = connect({ host: "127.0.0.1", port });
        const conclure = (occupe: boolean): void => {
          socket.destroy();
          resolve(occupe);
        };
        socket.setTimeout(700);
        socket.once("connect", () => conclure(true));
        // Refus, délai dépassé, erreur : dans les trois cas personne ne répond. On ne
        // distingue pas — la seule question posée est « faut-il lancer un service ? ».
        socket.once("timeout", () => conclure(false));
        socket.once("error", () => conclure(false));
      });
    },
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
    async startDetached(label, command, args) {
      const { spawn } = await import("node:child_process");
      const { openSync, mkdirSync } = await import("node:fs");
      const { join } = await import("node:path");

      /**
       * La sortie du service va dans `~/BookForge/logs/<label>.log` — plus jamais
       * `stdio: "ignore"`. La leçon avait déjà été payée une fois (BLOCKED B-001 : le
       * `stdio: "ignore"` de `testing.ts` a caché un chemin faux pendant des jours), et
       * elle est revenue sous une autre forme : le worker est mort en pleine exécution le
       * 2026-08-09, et sa mort n'avait laissé AUCUNE trace nulle part. docs/18 §2 nomme
       * `logs/` parmi les dossiers de la racine de données ; un dossier de logs vide à côté
       * d'un processus mort est exactement l'observabilité que ce document interdit.
       *
       * Ouverture en APPEND : `up` relancé n'efface pas la trace de la panne qu'on relance
       * précisément pour comprendre.
       */
      mkdirSync(paths.logs, { recursive: true });
      const journal = openSync(join(paths.logs, `${label}.log`), "a");

      /**
       * PAS DE SHELL. Le shell n'était là que parce que `pnpm` est un wrapper `.cmd` sur
       * Windows — et le trio detached+shell+journal PERD la sortie du petit-fils : mesuré
       * le 2026-08-09 par bissection, cmd.exe écrit ses propres erreurs dans le journal
       * mais le node qu'il lance n'y écrit jamais, même via une redirection `>>` posée
       * dans la ligne de commande. Un journal qui ne reçoit que les erreurs du shell est
       * un journal qui se tait précisément quand le SERVICE meurt.
       *
       * On résout donc le wrapper vers son entrée JavaScript et on lance node directement.
       * Sans shell, plus de cmd.exe intermédiaire, plus de découpage des chemins à
       * l'espace, et le descripteur du journal arrive au vrai processus.
       */
      const { executable, argv, shell } = resoudreSansShell(command, [...args]);
      const child = spawn(executable, argv, {
        cwd: repoRoot,
        detached: true,
        stdio: ["ignore", journal, journal],
        shell,
      });

      /**
       * On attend UNE seconde et demie avant de déclarer le démarrage réussi.
       *
       * Ce n'est pas une preuve que le service tient — rien de détaché ne peut le prouver
       * sans le sonder — mais les deux pannes réelles se voient toutes deux dans cet
       * intervalle : un script inexistant (`pnpm` sort en quelques dizaines de
       * millisecondes) et un `next start` sans construction préalable. Un serveur qui
       * démarre normalement, lui, ne rend pas la main du tout.
       */
      const verdict = await new Promise<{ ok: boolean; detail?: string }>((resolve) => {
        const minuteur = setTimeout(() => resolve({ ok: true }), 1_500);
        child.once("error", (cause: Error) => {
          clearTimeout(minuteur);
          resolve({ ok: false, detail: cause.message });
        });
        child.once("exit", (code: number | null) => {
          clearTimeout(minuteur);
          resolve(
            code === 0
              ? // Sortie immédiate SANS erreur : ce n'est pas un service, c'est une commande
                // qui a fini. Le dire, plutôt que d'annoncer un serveur qui n'écoute pas.
                {
                  ok: false,
                  detail: "le processus s'est terminé aussitôt (aucun service en écoute)",
                }
              : {
                  ok: false,
                  detail: `le processus s'est arrêté avec le code ${code ?? "inconnu"}`,
                },
          );
        });
      });

      child.unref();
      // Le descripteur appartient désormais à l'enfant : garder notre copie ouverte ne
      // servirait qu'à retenir le fichier dans le processus CLI.
      const { closeSync } = await import("node:fs");
      closeSync(journal);
      return verdict;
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

/**
 * L'étape « sauvegarde quotidienne » du démarrage. Elle ne lève jamais et n'interrompt
 * jamais la suite : l'outil doit démarrer même si la sauvegarde échoue. Mais elle rend
 * `failed` en cas d'échec, et c'est voulu — docs/18 §3 range « sauvegarde en échec » parmi
 * les alertes, et une sauvegarde qui échoue en silence est exactement le défaut que le
 * lot 10 vient fermer.
 */
async function runDailyBackupStep(deps: UpDeps, servicesUp: boolean): Promise<UpStepResult> {
  const base = { key: "sauvegarde", label: "sauvegarde quotidienne (docs/18 §2)" };
  if (!deps.dailyBackup) {
    return { ...base, status: "skipped", detail: "aucun déclencheur branché" };
  }
  if (!servicesUp) {
    // Sans base joignable, `pg_dump` produirait une sauvegarde vide ou un échec bruyant :
    // on le DIT plutôt que d'inventer une raison plus tard.
    return {
      ...base,
      status: "skipped",
      detail: "services non démarrés : la base n'est pas joignable, sauvegarde reportée",
    };
  }

  const report = await deps.dailyBackup();
  if (report.status === "echec") {
    return { ...base, status: "failed", detail: report.error ?? "cause inconnue" };
  }
  if (report.status === "desactivee") {
    return { ...base, status: "skipped", detail: "désactivée (config.json, backups.autoDaily)" };
  }
  return {
    ...base,
    status: "ok",
    detail:
      report.status === "creee"
        ? `créée : ${report.id ?? report.day}${report.pruned.length > 0 ? ` — ${report.pruned.length} purgée(s) par la rotation` : ""}`
        : `déjà faite aujourd'hui : ${report.id ?? report.day}`,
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

  // --- Sauvegarde quotidienne automatique (docs/18 §2) ---------------------------
  //
  // « Quotidien automatique, AU PREMIER DÉMARRAGE DU JOUR » : `bookforge up` EST ce
  // premier démarrage. Le déclencheur n'existait nulle part — `config.backups.autoDaily`
  // valait `true` par défaut et n'était lu par personne, si bien qu'un utilisateur qui ne
  // tape jamais `bookforge backup` n'avait, littéralement, aucune sauvegarde.
  //
  // Sa place est ICI et pas ailleurs : après `docker compose` (la base doit répondre) et
  // AVANT `migrate:deploy`. Une migration est la seule opération de ce démarrage qui puisse
  // détruire des données ; la sauvegarde du jour prise juste avant est celle dont on aura
  // besoin, et une sauvegarde prise après serait déjà celle du schéma migré.
  steps.push(await runDailyBackupStep(deps, compose.ok));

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
  } else if ((await deps.portEcoute?.(PORTS.websocket)) === true) {
    /**
     * UN WORKER TOURNE DÉJÀ — ET C'EST LUI QUI TRAVAILLE, PAS CELUI QU'ON ALLAIT LANCER.
     *
     * `up` lançait inconditionnellement. Le second worker mourait dans la seconde sur le
     * port occupé, mais `startDetached` ne l'attend qu'une seconde et demie : `up`
     * affichait « démarré — WebSocket sur le port 4781 », ce qui était vrai de l'ANCIEN
     * processus et faux de celui qu'il venait de lancer.
     *
     * Le coût réel, mesuré le 2026-08-15 : un gabarit corrigé sur disque, `up` relancé,
     * « seeds à jour » et « worker démarré » affichés — et le run suivant a exécuté
     * l'ANCIENNE version de la règle, parce que le worker de 3 h 31 gardait son catalogue
     * en mémoire. Trois heures de recherche jetées, sans une seule ligne rouge nulle part.
     *
     * D'où ce message, qui dit les deux choses qui comptent : le service tourne, et ses
     * gabarits datent de SON démarrage — pas de votre dernière édition.
     */
    steps.push({
      key: "worker",
      label: "worker (pipeline + WebSocket)",
      status: "skipped",
      detail:
        `déjà en cours sur le port ${PORTS.websocket} — RIEN n'a été relancé. Ses gabarits ` +
        `datent de son propre démarrage : après avoir édité un prompt, arrêtez ce processus ` +
        `(\`apps/worker/src/main.ts\`) puis relancez \`bookforge up\`, sinon la correction ` +
        `ne sera pas chargée`,
    });
  } else {
    const lance = await deps.startDetached("worker", "pnpm", [
      "--filter",
      "@bookforge/worker",
      "run",
      "start",
    ]);
    steps.push({
      key: "worker",
      label: "worker (pipeline + WebSocket)",
      status: lance.ok ? "ok" : "failed",
      detail: lance.ok
        ? `démarré — WebSocket sur le port ${PORTS.websocket}`
        : // Sans worker, aucune étape ne s'exécute : le Studio afficherait des runs
          // éternellement « en attente », sans une erreur nulle part.
          `le worker n'a pas démarré : ${lance.detail ?? "cause inconnue"}`,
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
    /**
     * LA CONSTRUCTION DU STUDIO — l'étape qui manquait entièrement.
     *
     * `next start` sert le contenu de `.next/` ; il ne le fabrique pas. Sur une machine
     * neuve, `up` lançait donc un serveur qui refuse de démarrer faute de construction —
     * et l'annonçait « démarré ». Le défaut était invisible en développement, où le gate
     * construit `.next` de son côté.
     *
     * `BUILD_ID` est le témoin, et non le dossier `.next` : celui-ci existe dès le premier
     * `next dev` alors qu'il ne contient rien de servable en production.
     */
    const buildId = join(deps.repoRoot, "apps", "studio", ".next", "BUILD_ID");
    const consoleEnCours = (await deps.portEcoute?.(PORTS.studio)) === true;
    const etat = deps.etatCompilation;
    const [actuel, enregistre] = etat ? [await etat.actuel(), await etat.lire()] : [null, null];
    const decision = decisionCompilation({
      buildIdPresent: deps.fileExists(buildId),
      consoleEnCours,
      enregistre,
      actuel,
    });

    if (decision.action === "arreter-d-abord") {
      steps.push({
        key: "studio-build",
        label: "construction du studio",
        status: "failed",
        detail: decision.message,
      });
      return { steps, ok: false };
    }

    if (decision.action === "garder") {
      steps.push({
        key: "studio-build",
        label: "construction du studio",
        status: "skipped",
        detail: "déjà compilée avec le code actuel",
      });
    } else {
      // L'ancien état est effacé AVANT : une compilation interrompue ne doit jamais laisser
      // croire que l'ancienne console correspond encore au code.
      await etat?.ecrire(null);
      const build = await deps.exec("pnpm", ["--filter", "@bookforge/studio", "run", "build"], {
        cwd: deps.repoRoot,
        timeoutMs: 600_000,
      });
      if (build.ok && actuel !== null) await etat?.ecrire(actuel);
      steps.push({
        key: "studio-build",
        label: "construction du studio",
        status: build.ok ? "ok" : "failed",
        detail: build.ok
          ? `interface construite — ${decision.message}`
          : `la compilation de la console a échoué, l'ancienne version n'est pas servie : ` +
            (build.stderr || build.stdout).trim().slice(-300),
      });
      // Jamais servir l'ancienne version : on s'arrête ici, sans lancer ni ouvrir le navigateur.
      if (!build.ok) return { steps, ok: false };
    }

    if (consoleEnCours) {
      steps.push({
        key: "studio",
        label: "studio (UI Next.js)",
        status: "skipped",
        detail: `déjà en cours sur http://localhost:${PORTS.studio} — RIEN n'a été relancé`,
      });
      return { steps, ok: steps.every((s) => s.status !== "failed") };
    }

    const lance = await deps.startDetached("studio", "pnpm", [
      "--filter",
      "@bookforge/studio",
      "run",
      "start",
    ]);
    steps.push({
      key: "studio",
      label: "studio (UI Next.js)",
      status: lance.ok ? "ok" : "failed",
      detail: lance.ok
        ? `démarré sur http://localhost:${PORTS.studio}`
        : `le studio n'a pas démarré : ${lance.detail ?? "cause inconnue"}`,
    });

    // Ouvrir un navigateur sur un serveur qui n'a pas démarré n'affiche qu'une erreur de
    // connexion, et fait douter l'utilisateur de son navigateur plutôt que de l'outil.
    if (lance.ok) {
      await deps.openBrowser(`http://localhost:${PORTS.studio}`);
      steps.push({
        key: "navigateur",
        label: "ouverture du navigateur",
        status: "ok",
        detail: `http://localhost:${PORTS.studio}`,
      });
    }
  }

  return { steps, ok: steps.every((s) => s.status !== "failed") };
}

/** Chemins par défaut pour l'exécution réelle (racine résolue par shared/paths). */
export function pathsFor(root: string): BookForgePaths {
  return createPaths(root);
}
