import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execCommand, extractMajor, extractVersion, hasWindowsExpansion } from "./exec";

describe("extraction de version", () => {
  it("trouve la version dans une sortie bruitée", () => {
    expect(extractVersion("v24.12.0")).toBe("24.12.0");
    expect(extractVersion('openjdk version "21.0.9" 2025-10-21 LTS')).toBe("21.0.9");
    expect(extractVersion("10.33.4\n")).toBe("10.33.4");
    expect(extractVersion("aucune version")).toBeUndefined();
  });

  it("déduit la majeure, y compris pour les anciens schémas Java", () => {
    expect(extractMajor("v24.12.0")).toBe(24);
    // « 1.8.0_392 » doit donner 1 : un Java 8 ne passe pas le plancher 11.
    expect(extractMajor('openjdk version "1.8.0_392"')).toBe(1);
    expect(extractMajor("rien")).toBeUndefined();
  });
});

describe("exécution de commandes externes", () => {
  it("capture la sortie standard d'une commande qui réussit", async () => {
    const result = await execCommand(process.execPath, ["-e", "process.stdout.write('bonjour')"]);
    expect(result.ok).toBe(true);
    expect(result.stdout).toBe("bonjour");
    expect(result.notFound).toBe(false);
  });

  it("rapporte un code d'erreur et la sortie d'erreur", async () => {
    const result = await execCommand(process.execPath, [
      "-e",
      "process.stderr.write('cassé'); process.exit(3)",
    ]);
    expect(result.ok).toBe(false);
    expect(result.code).toBe(3);
    expect(result.stderr).toContain("cassé");
  });

  it("signale un binaire introuvable sans lever", async () => {
    const result = await execCommand("binaire-qui-nexiste-pas-bookforge", ["--version"]);
    expect(result.ok).toBe(false);
    expect(result.notFound).toBe(true);
  });

  it("se résout même si l'enfant ignore SIGTERM (escalade SIGKILL)", async () => {
    // Risque signalé par le Casseur, non reproductible sous Windows mais réel sur POSIX :
    // un processus qui installe un handler SIGTERM no-op ne meurt pas, `close` n'arrive
    // jamais, et la promesse reste suspendue — doctor et gate se figeraient.
    const result = await execCommand(
      process.execPath,
      ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
      { timeoutMs: 300 },
    );
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  }, 15_000);

  it("interrompt une commande qui dépasse le délai", async () => {
    const result = await execCommand(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], {
      timeoutMs: 300,
    });
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  });
});

describe.skipIf(process.platform !== "win32")(
  "CASSEUR — repli .cmd sur Windows (les outils npm/pnpm sont des .cmd)",
  () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "bookforge-exec-cmd-"));
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it("résout toujours en ExecResult, ne rejette jamais la promesse, pour un .cmd invoqué sans shell", async () => {
      // spawn() sans shell sur un .cmd direct peut échouer avec EINVAL de façon
      // SYNCHRONE (pas via l'évènement 'error' async attendu par le code). Comme
      // `spawnOnce` n'entoure pas son appel à `spawn()` d'un try/catch, ce throw
      // synchrone est capturé par le constructeur de Promise et la transforme en
      // promesse REJETÉE au lieu de résoudre en `ExecResult` — ce qui contredit la
      // signature `Promise<ExecResult>` et ferait planter `bookforge doctor` entier
      // (aucun try/catch autour de `await deps.exec(...)` dans doctor.ts) au lieu de
      // signaler proprement un binaire absent/en échec.
      const cmdPath = join(dir, "simple.cmd");
      writeFileSync(cmdPath, "@echo off\r\necho hello\r\nexit /b 0\r\n");
      await expect(execCommand(cmdPath, ["--version"])).resolves.toMatchObject({
        ok: expect.any(Boolean),
      });
    });
  },
);

describe.skipIf(process.platform !== "win32")(
  "CASSEUR — repli par shell : quoteForShell/commandLine face à l'expansion cmd.exe",
  () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), "bookforge-exec-shell-"));
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it("refuse l'appel plutôt que de laisser cmd.exe étendre %VAR% (Windows)", async () => {
      // Trouvaille du Casseur : `quoteForShell` entoure la valeur de guillemets doubles,
      // mais cmd.exe étend `%VAR%` même à l'intérieur des guillemets, et aucun
      // échappement fiable n'existe hors fichier batch. Un argument contenant
      // accidentellement `%DATABASE_URL%` verrait donc la valeur réelle injectée dans un
      // binaire tiers — corruption d'argument, voire fuite de secret d'environnement.
      //
      // Correction retenue : le repli par shell REFUSE tout argument contenant « % »
      // (aucun appel de BookForge n'en passe : tous sont des constantes du code).
      process.env.BOOKFORGE_CASSEUR_MARKER = "VALEUR-ENV-QUI-NE-DEVRAIT-JAMAIS-FUITER";
      try {
        // On force le chemin « repli shell » en invoquant un `.cmd` réel, que Node
        // refuse de lancer sans shell (EINVAL).
        const cmdPath = join(dir, "echo-arg.cmd");
        writeFileSync(cmdPath, "@echo off\r\necho %1\r\n");
        const result = await execCommand(cmdPath, ["%BOOKFORGE_CASSEUR_MARKER%"]);

        // Quelle que soit l'issue, la valeur de la variable ne doit apparaître nulle part.
        expect(result.stdout).not.toContain("VALEUR-ENV-QUI-NE-DEVRAIT-JAMAIS-FUITER");
        if (process.platform === "win32") {
          expect(result.ok).toBe(false);
          expect(result.stderr).toMatch(/%/);
        }
      } finally {
        delete process.env.BOOKFORGE_CASSEUR_MARKER;
      }
    });

    it("expose la raison du refus : hasWindowsExpansion détecte le motif dangereux", () => {
      // C'est CE prédicat qui porte la protection : `commandLine`/`quoteForShell` ne
      // peuvent pas, à eux seuls, empêcher cmd.exe d'étendre `%VAR%`. Le garde-fou est
      // donc en amont, dans la décision de ne pas lancer la commande du tout.
      if (process.platform === "win32") {
        expect(hasWindowsExpansion(["%TEMP%"])).toBe(true);
        expect(hasWindowsExpansion(["--format", "50%"])).toBe(true);
        expect(hasWindowsExpansion(["--version"])).toBe(false);
      } else {
        // Hors Windows, `%` n'a aucune signification pour le shell : rien à refuser.
        expect(hasWindowsExpansion(["%TEMP%"])).toBe(false);
      }
    });
  },
);
