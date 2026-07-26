/** Exécution de commandes externes, avec délai maximal et sortie capturée. */

import { spawn } from "node:child_process";

export interface ExecResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  /** Vrai si le binaire n'existe pas (ENOENT). */
  notFound: boolean;
  /** Vrai si la commande a dépassé le délai. */
  timedOut: boolean;
}

export type ExecFn = (
  command: string,
  args: readonly string[],
  options?: { timeoutMs?: number; cwd?: string },
) => Promise<ExecResult>;

/**
 * Lance une commande SANS shell : les arguments arrivent tels quels au binaire, donc
 * ni les parenthèses ni les guillemets ne sont réinterprétés (cmd.exe le ferait).
 *
 * Repli Windows : les outils installés par npm/pnpm sont des `.cmd`, que `spawn`
 * sans shell ne sait pas lancer (ENOENT/EINVAL). Dans ce seul cas — et une seule fois —
 * on réessaie avec `shell: true`. Les arguments sont toujours fixés par le code,
 * jamais saisis par l'utilisateur : aucune injection possible.
 */
export const execCommand: ExecFn = (command, args, options = {}) => {
  // Le contrôle est fait ICI, avant toute tentative : sous Windows, un `.cmd` force le
  // repli par shell, et cmd.exe développerait alors `%VAR%` même entre guillemets. On
  // refuse donc l'appel d'entrée de jeu, pas seulement dans la branche shell — sinon la
  // ligne de commande reconstruite passerait le contrôle avec un tableau d'arguments vide.
  if (hasWindowsExpansion(args)) {
    return Promise.resolve({
      ok: false,
      code: null,
      stdout: "",
      stderr:
        "Argument contenant « % » refusé : sous Windows, cmd.exe développerait la " +
        "variable d'environnement avant l'appel (aucun échappement fiable n'existe).",
      notFound: false,
      timedOut: false,
    });
  }
  return spawnOnce(command, args, options, false);
};

/** Cite un argument pour un passage par shell (Windows cmd.exe ou POSIX sh). */
export function quoteForShell(value: string): string {
  if (/^[A-Za-z0-9._:\\/=+@-]+$/.test(value)) return value;
  return process.platform === "win32"
    ? `"${value.replace(/"/g, '""')}"`
    : `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * `cmd.exe` développe `%VARIABLE%` AVANT de passer la ligne au programme, y compris
 * entre guillemets : aucun échappement fiable n'existe hors fichier batch. Un argument
 * contenant `%` est donc REFUSÉ dans le repli par shell, plutôt que d'injecter
 * silencieusement le contenu d'une variable d'environnement dans une commande.
 *
 * Aucun appel de BookForge ne passe de `%` : tous les arguments sont des constantes du
 * code (docs/05, docs/13). Ce garde-fou protège les évolutions futures.
 */
export function hasWindowsExpansion(args: readonly string[]): boolean {
  return process.platform === "win32" && args.some((arg) => arg.includes("%"));
}

/** Ligne de commande complète, arguments cités — utilisée pour le repli par shell. */
export function commandLine(command: string, args: readonly string[]): string {
  return [command, ...args].map(quoteForShell).join(" ");
}

function spawnOnce(
  command: string,
  args: readonly string[],
  options: { timeoutMs?: number; cwd?: string },
  useShell: boolean,
): Promise<ExecResult> {
  const timeoutMs = options.timeoutMs ?? 15_000;

  return new Promise<ExecResult>((resolvePromise) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    if (useShell && hasWindowsExpansion(args)) {
      resolvePromise({
        ok: false,
        code: null,
        stdout: "",
        stderr:
          "Argument contenant « % » refusé : cmd.exe développerait la variable " +
          "d'environnement avant l'appel (aucun échappement fiable).",
        notFound: false,
        timedOut: false,
      });
      return;
    }

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, [...args], {
        cwd: options.cwd,
        shell: useShell,
        windowsHide: true,
      });
    } catch (error) {
      // Depuis le correctif de sécurité de Node, `spawn` d'un `.cmd`/`.bat` sans shell
      // lève EINVAL de façon SYNCHRONE : l'événement « error » n'arrive jamais. Sans ce
      // try/catch, la promesse rejette et l'appelant (doctor, gate) plante au lieu
      // d'obtenir un `ExecResult`.
      const errno = error as NodeJS.ErrnoException;
      const wrapperOnWindows =
        process.platform === "win32" &&
        !useShell &&
        (errno.code === "EINVAL" || errno.code === "ENOENT");
      if (wrapperOnWindows) {
        void spawnOnce(commandLine(command, args), [], options, true).then(resolvePromise);
        return;
      }
      resolvePromise({
        ok: false,
        code: null,
        stdout: "",
        stderr: errno.message ?? String(error),
        notFound: errno.code === "ENOENT",
        timedOut: false,
      });
      return;
    }

    /**
     * Délai dépassé : SIGTERM, puis SIGKILL après un sursis. Sur POSIX, un processus peut
     * IGNORER SIGTERM ; sans escalade, `close` n'arriverait jamais et la promesse ne se
     * résoudrait pas — le doctor ou le gate resteraient suspendus indéfiniment. On force
     * donc la résolution, même si l'enfant refuse de mourir.
     */
    const KILL_GRACE_MS = 2_000;
    let killTimer: NodeJS.Timeout | undefined;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
      killTimer = setTimeout(() => {
        child.kill("SIGKILL");
        settle({ ok: false, code: null, stdout, stderr, notFound: false, timedOut: true });
      }, KILL_GRACE_MS);
      killTimer.unref?.();
    }, timeoutMs);

    const settle = (result: ExecResult): void => {
      if (settled) return;
      if (killTimer) clearTimeout(killTimer);
      settled = true;
      clearTimeout(timer);
      resolvePromise(result);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (error: NodeJS.ErrnoException) => {
      const wrapperOnWindows =
        process.platform === "win32" &&
        !useShell &&
        (error.code === "ENOENT" || error.code === "EINVAL");
      if (wrapperOnWindows) {
        // Peut-être un `.cmd` (pnpm, mmdc, claude…) : une seule nouvelle tentative,
        // via shell, avec les arguments cités par nous (pas concaténés à l'aveugle).
        clearTimeout(timer);
        settled = true;
        void spawnOnce(commandLine(command, args), [], options, true).then(resolvePromise);
        return;
      }
      settle({
        ok: false,
        code: null,
        stdout,
        stderr: error.message,
        notFound: error.code === "ENOENT",
        timedOut,
      });
    });

    child.on("close", (code) => {
      // Via shell, un binaire absent produit un code non nul et un message
      // « not recognized » plutôt qu'ENOENT : on normalise pour que le doctor
      // dise la vérité sur la présence du binaire.
      const notRecognized = /not recognized|introuvable|n'est pas reconnu|command not found/i.test(
        stderr,
      );
      settle({
        ok: code === 0,
        code,
        stdout,
        stderr,
        notFound: notRecognized,
        timedOut,
      });
    });
  });
}

/**
 * Première version trouvée dans un texte (`v20.11.1`, `1.2.3`, `21`…).
 * Les composants sont optionnels : `java -version` peut annoncer « 21 » tout court,
 * et refuser cette forme reviendrait à déclarer un prérequis satisfait comme absent.
 */
export function extractVersion(text: string): string | undefined {
  const match = /\d+(?:\.\d+)*/.exec(text);
  return match?.[0];
}

/** Numéro de version majeure trouvé dans un texte. */
export function extractMajor(text: string): number | undefined {
  const version = extractVersion(text);
  if (!version) return undefined;
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);
  return Number.isNaN(major) ? undefined : major;
}
