import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DATA_ROOT_NAME } from "./constants";
import {
  DATA_ROOT_ENV,
  assertInsideRoot,
  assertSafeSegment,
  createPaths,
  getRuntime,
  resetRuntimeCache,
  resolveDataRoot,
} from "./paths";
import { isBookForgeError } from "./errors";

let dir: string;
const savedEnv = process.env[DATA_ROOT_ENV];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-paths-"));
  resetRuntimeCache();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  if (savedEnv === undefined) delete process.env[DATA_ROOT_ENV];
  else process.env[DATA_ROOT_ENV] = savedEnv;
  resetRuntimeCache();
});

describe("racine des données (docs/02 §4)", () => {
  it("utilise <home>/BookForge par défaut", () => {
    const root = resolveDataRoot({ env: {}, home: join(sep, "maison") });
    expect(root).toBe(resolve(join(sep, "maison", DATA_ROOT_NAME)));
  });

  it("donne la priorité à BOOKFORGE_HOME sur config.dataRoot", () => {
    const root = resolveDataRoot({
      env: { [DATA_ROOT_ENV]: dir },
      configDataRoot: join(sep, "autre"),
    });
    expect(root).toBe(resolve(dir));
  });

  it("retient config.dataRoot quand l'environnement est muet", () => {
    const root = resolveDataRoot({ env: {}, configDataRoot: dir });
    expect(root).toBe(resolve(dir));
  });

  it("ignore une valeur d'environnement vide", () => {
    const root = resolveDataRoot({ env: { [DATA_ROOT_ENV]: "   " }, home: join(sep, "maison") });
    expect(root).toBe(resolve(join(sep, "maison", DATA_ROOT_NAME)));
  });
});

describe("arborescence (docs/02 §4)", () => {
  it("expose exactement les répertoires de la spécification", () => {
    const paths = createPaths(dir);
    expect(paths.configFile).toBe(join(resolve(dir), "config.json"));
    expect(paths.secrets).toBe(join(resolve(dir), "secrets"));
    expect(paths.assets).toBe(join(resolve(dir), "assets"));
    expect(paths.exports).toBe(join(resolve(dir), "exports"));
    expect(paths.backups).toBe(join(resolve(dir), "backups"));
    expect(paths.logs).toBe(join(resolve(dir), "logs"));
  });

  it("compose assets/<bookId> et exports/<bookId>/<edition>/kit-kdp", () => {
    const paths = createPaths(dir);
    expect(paths.bookAssets("livre42")).toBe(join(paths.assets, "livre42"));
    expect(paths.bookExports("livre42", "ed1")).toBe(join(paths.exports, "livre42", "ed1"));
    expect(paths.kdpKit("livre42", "ed1")).toBe(join(paths.exports, "livre42", "ed1", "kit-kdp"));
  });

  it("crée les répertoires de base, deux fois de suite sans erreur", () => {
    const paths = createPaths(dir);
    paths.ensureBaseDirs();
    paths.ensureBaseDirs();
    for (const target of [paths.secrets, paths.assets, paths.exports, paths.backups, paths.logs]) {
      expect(existsSync(target)).toBe(true);
    }
  });
});

describe("garde-fous d'évasion de chemin (docs/18 §4)", () => {
  it.each(["..", ".", "", "   ", "a/b", "a\\b", "/absolu", "livre\0nul"])(
    "refuse le segment « %s »",
    (segment) => {
      expect(() => assertSafeSegment(segment)).toThrowError();
      try {
        assertSafeSegment(segment);
      } catch (error) {
        expect(isBookForgeError(error) && error.code).toBe("PATH_ESCAPE");
      }
    },
  );

  it("accepte un identifiant normal et le débarrasse des espaces", () => {
    expect(assertSafeSegment("  clh7x9  ")).toBe("clh7x9");
  });

  it("refuse un bookId qui tenterait de remonter dans l'arborescence", () => {
    const paths = createPaths(dir);
    expect(() => paths.bookAssets("../../etc")).toThrowError(/PATH|chemin|invalide/i);
    expect(() => paths.bookExports("ok", "../..")).toThrowError();
  });

  it("assertInsideRoot laisse passer la racine et ses descendants", () => {
    expect(assertInsideRoot(dir, dir)).toBe(resolve(dir));
    expect(assertInsideRoot(dir, join(dir, "a", "b"))).toBe(resolve(join(dir, "a", "b")));
  });

  it("assertInsideRoot refuse un frère de la racine", () => {
    expect(() => assertInsideRoot(join(dir, "racine"), join(dir, "racine-bis"))).toThrowError();
    expect(() => assertInsideRoot(dir, join(dir, "..", "ailleurs"))).toThrowError();
  });

  it("under() refuse une évasion par segments relatifs", () => {
    const paths = createPaths(dir);
    expect(paths.under("assets", "x")).toBe(resolve(join(dir, "assets", "x")));
    expect(() => paths.under("..", "..", "etc")).toThrowError();
  });
});

describe("runtime résolu", () => {
  it("lit la configuration sous la racine imposée par l'environnement", () => {
    process.env[DATA_ROOT_ENV] = dir;
    const runtime = getRuntime({ reload: true });
    expect(runtime.paths.root).toBe(resolve(dir));
    // Aucun config.json : les défauts s'appliquent, sans erreur.
    expect(runtime.config.llm.mode).toBe("mock");
  });

  it("met le runtime en cache jusqu'à réinitialisation explicite", () => {
    process.env[DATA_ROOT_ENV] = dir;
    const first = getRuntime({ reload: true });
    expect(getRuntime()).toBe(first);
    resetRuntimeCache();
    expect(getRuntime()).not.toBe(first);
  });
});
