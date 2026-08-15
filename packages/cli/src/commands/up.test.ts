import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPaths, loadConfigFile } from "@bookforge/shared";
import { ensureDataRoot, runUp, type UpDeps } from "./up";
import type { ExecResult } from "../lib/exec";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-up-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const okExec = (): ExecResult => ({
  ok: true,
  code: 0,
  stdout: "",
  stderr: "",
  notFound: false,
  timedOut: false,
});

function deps(overrides: Partial<UpDeps> = {}): UpDeps {
  const started: string[] = [];
  return {
    exec: async () => okExec(),
    repoRoot: join(dir, "repo"),
    paths: createPaths(join(dir, "data")),
    openBrowser: async () => undefined,
    startDetached: async (label) => {
      started.push(label);
      return { ok: true };
    },
    fileExists: () => false,
    ...overrides,
  };
}

describe("bookforge up — racine de données (docs/02 §4, docs/03 §4)", () => {
  it("crée la racine et un config.json valide au premier lancement", () => {
    const paths = createPaths(join(dir, "data"));
    const result = ensureDataRoot(paths);
    expect(result.status).toBe("ok");
    expect(existsSync(paths.configFile)).toBe(true);
    expect(loadConfigFile(paths.configFile).llm.mode).toBe("mock");
  });

  it("est idempotent : le second appel ne réécrit pas la configuration", () => {
    const paths = createPaths(join(dir, "data"));
    ensureDataRoot(paths);
    const before = readFileSync(paths.configFile, "utf8");
    const second = ensureDataRoot(paths);
    expect(second.detail).toMatch(/déjà en place/);
    expect(readFileSync(paths.configFile, "utf8")).toBe(before);
  });
});

describe("bookforge up — enchaînement (docs/02 §5)", () => {
  it("démarre les services puis déclare honnêtement les étapes non encore codées", async () => {
    const { steps, ok } = await runUp(deps());
    expect(ok).toBe(true);
    const byKey = new Map(steps.map((s) => [s.key, s]));
    expect(byKey.get("docker")?.status).toBe("ok");
    // Aucune étape n'est passée sous silence : elle est présente et marquée ignorée.
    for (const key of ["migrations", "worker", "studio"]) {
      expect(byKey.get(key)?.status).toBe("skipped");
      expect(byKey.get(key)?.detail).toMatch(/lot \d/);
    }
  });

  it("échoue si docker compose échoue, sans prétendre que tout tourne", async () => {
    const { steps, ok } = await runUp(
      deps({
        exec: async () => ({
          ok: false,
          code: 1,
          stdout: "",
          stderr: "port is already allocated",
          notFound: false,
          timedOut: false,
        }),
      }),
    );
    expect(ok).toBe(false);
    expect(steps.find((s) => s.key === "docker")?.status).toBe("failed");
    expect(steps.find((s) => s.key === "docker")?.detail).toMatch(/already allocated/);
  });

  it("n'ouvre le navigateur que si le studio existe", async () => {
    const opened: string[] = [];
    const { steps } = await runUp(
      deps({
        openBrowser: async (url) => {
          opened.push(url);
        },
      }),
    );
    expect(opened).toEqual([]);
    expect(steps.some((s) => s.key === "navigateur")).toBe(false);
  });

  it("déclenche la sauvegarde quotidienne AVANT les migrations (docs/18 §2)", async () => {
    // « Quotidien automatique, au PREMIER DÉMARRAGE DU JOUR » : `bookforge up` est ce
    // premier démarrage, et rien ne l'appelait — `config.backups.autoDaily` valait `true`
    // et n'était lu par personne. L'ordre compte : une migration est la seule opération de
    // ce démarrage qui puisse détruire des données, la sauvegarde doit la précéder.
    const ordre: string[] = [];
    const { steps, ok } = await runUp(
      deps({
        fileExists: () => true,
        exec: async (command, args) => {
          ordre.push(`${command} ${args.join(" ")}`);
          return okExec();
        },
        dailyBackup: async () => {
          ordre.push("sauvegarde");
          return { status: "creee", day: "2026-08-06", id: "2026-08-06T090000", pruned: [] };
        },
      }),
    );

    expect(ok).toBe(true);
    const sauvegarde = steps.find((s) => s.key === "sauvegarde");
    expect(sauvegarde?.status).toBe("ok");
    expect(sauvegarde?.detail).toMatch(/2026-08-06T090000/);
    const rangSauvegarde = ordre.indexOf("sauvegarde");
    const rangMigration = ordre.findIndex((ligne) => ligne.includes("migrate:deploy"));
    expect(rangSauvegarde).toBeGreaterThan(0);
    expect(rangMigration).toBeGreaterThan(rangSauvegarde);
  });

  it("ne tente aucune sauvegarde si les services ne sont pas démarrés", async () => {
    // `pg_dump` sur une base injoignable ne produirait qu'un échec bruyant : on dit
    // « reportée » plutôt que d'inventer une cause plus tard.
    let appelee = false;
    const { steps } = await runUp(
      deps({
        exec: async () => ({
          ok: false,
          code: 1,
          stdout: "",
          stderr: "port is already allocated",
          notFound: false,
          timedOut: false,
        }),
        dailyBackup: async () => {
          appelee = true;
          return { status: "creee", day: "2026-08-06", pruned: [] };
        },
      }),
    );
    expect(appelee).toBe(false);
    expect(steps.find((s) => s.key === "sauvegarde")?.status).toBe("skipped");
  });

  it("une sauvegarde en échec n'empêche pas le démarrage, mais ne se tait pas", async () => {
    // docs/18 §3 range « sauvegarde en échec » parmi les alertes : elle doit se voir. Et
    // les services, eux, démarrent quand même — l'outil reste utilisable.
    const { steps, ok } = await runUp(
      deps({
        fileExists: () => true,
        dailyBackup: async () => ({
          status: "echec",
          day: "2026-08-06",
          pruned: [],
          error: "pg_dump: connexion refusée",
        }),
      }),
    );
    expect(ok).toBe(false);
    const sauvegarde = steps.find((s) => s.key === "sauvegarde");
    expect(sauvegarde?.status).toBe("failed");
    expect(sauvegarde?.detail).toMatch(/connexion refusée/);
    // Le reste du démarrage a bien eu lieu.
    expect(steps.find((s) => s.key === "worker")?.status).toBe("ok");
  });

  it("respecte `autoDaily: false` sans prétendre avoir sauvegardé", async () => {
    const { steps, ok } = await runUp(
      deps({
        dailyBackup: async () => ({ status: "desactivee", day: "2026-08-06", pruned: [] }),
      }),
    );
    expect(ok).toBe(true);
    const sauvegarde = steps.find((s) => s.key === "sauvegarde");
    expect(sauvegarde?.status).toBe("skipped");
    expect(sauvegarde?.detail).toMatch(/autoDaily/);
  });

  it("lance worker et studio dès qu'ils sont présents, et ouvre le navigateur", async () => {
    const started: string[] = [];
    const opened: string[] = [];
    const { steps } = await runUp(
      deps({
        fileExists: () => true,
        startDetached: async (label) => {
          started.push(label);
          return { ok: true };
        },
        openBrowser: async (url) => {
          opened.push(url);
        },
      }),
    );
    expect(started).toEqual(["worker", "studio"]);
    expect(opened).toEqual(["http://localhost:4780"]);
    expect(steps.find((s) => s.key === "worker")?.detail).toContain("4781");
  });

  /**
   * D-112. Ce test tient la panne du 2026-08-15 : `up` relancé sur une installation déjà
   * démarrée annonçait « worker démarré » alors que le processus qu'il venait de lancer
   * mourait sur le port occupé, et que celui qui travaillait vraiment gardait en mémoire
   * les gabarits chargés à SON démarrage. Un prompt corrigé n'était jamais rechargé, et
   * rien nulle part ne le disait.
   */
  it("ne relance pas un worker déjà en écoute, et prévient que ses gabarits datent", async () => {
    const started: string[] = [];
    const { steps } = await runUp(
      deps({
        fileExists: () => true,
        portEcoute: async (port) => port === 4781,
        startDetached: async (label) => {
          started.push(label);
          return { ok: true };
        },
      }),
    );
    // Le studio, lui, doit toujours démarrer : la sonde ne répond que pour le worker.
    expect(started).toEqual(["studio"]);
    const worker = steps.find((s) => s.key === "worker");
    expect(worker?.status).toBe("skipped");
    expect(worker?.detail).toMatch(/déjà en cours/);
    // La phrase doit nommer la CONSÉQUENCE, pas seulement l'état : c'est elle qui manquait.
    expect(worker?.detail).toMatch(/gabarits/);
  });
});
