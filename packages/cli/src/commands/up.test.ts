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

  it("lance worker et studio dès qu'ils sont présents, et ouvre le navigateur", async () => {
    const started: string[] = [];
    const opened: string[] = [];
    const { steps } = await runUp(
      deps({
        fileExists: () => true,
        startDetached: async (label) => {
          started.push(label);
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
});
