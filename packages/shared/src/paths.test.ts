import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import type * as NodeOs from "node:os";
import { join, resolve, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

// `getRuntime()` appelle `homedir()` en interne, sans jamais l'exposer en option :
// pour tester sa résolution sans jamais toucher le VRAI dossier personnel de la
// machine qui exécute les tests, on intercepte `node:os` et on ne redéfinit
// `homedir()` que le temps du test qui en a besoin (voir plus bas).
const { getHomedirOverride, setHomedirOverride } = vi.hoisted(() => {
  let value: string | undefined;
  return {
    getHomedirOverride: () => value,
    setHomedirOverride: (next: string | undefined) => {
      value = next;
    },
  };
});
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>();
  return { ...actual, homedir: () => getHomedirOverride() ?? actual.homedir() };
});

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

  it.skipIf(process.platform === "win32")(
    "ferme le dossier secrets dès sa création : 0700, quel que soit l'umask (docs/18 §1)",
    () => {
      const paths = createPaths(dir);
      // Un umask permissif ne doit PAS pouvoir laisser le dossier des secrets ouvert.
      const previousUmask = process.umask(0o000);
      try {
        paths.ensureBaseDirs();
      } finally {
        process.umask(previousUmask);
      }
      const mode = statSync(paths.secrets).mode & 0o777;
      expect(mode & 0o077).toBe(0);
      expect(mode).toBe(0o700);
    },
  );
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

describe("CASSEUR — collision de casse Windows/NTFS (docs/18 §4)", () => {
  /*
   * Trouvaille du Casseur : `bookAssets("LIVRE1")` et `bookAssets("livre1")` produisent
   * deux chemins logiques distincts, mais NTFS (et APFS par défaut) est insensible à la
   * casse — un seul répertoire réel, donc deux livres qui s'écrasent en silence. Aucune
   * comparaison de chaînes ne peut rattraper ça après coup.
   *
   * Correction retenue : la situation est rendue impossible à la source. Les segments de
   * répertoire de données doivent être en minuscules (`assertCaseSafeSegment`), ce que
   * `cuid()` garantit déjà. Les tests ci-dessous vérifient la règle, pas le symptôme.
   */
  it("refuse un identifiant de livre contenant des majuscules", () => {
    const paths = createPaths(dir);
    expect(() => paths.bookAssets("LIVRE1")).toThrowError(/majuscules/);
    expect(() => paths.bookAssets("Livre1")).toThrowError(/majuscules/);
    expect(() => paths.bookExports("OK", "1.0")).toThrowError(/majuscules/);
    expect(() => paths.bookExports("ok", "V1.0")).toThrowError(/majuscules/);
  });

  it("porte le code PATH_ESCAPE et nomme le champ fautif", () => {
    const paths = createPaths(dir);
    try {
      paths.bookAssets("LIVRE1");
      expect.unreachable("un identifiant en majuscules doit être refusé");
    } catch (error) {
      expect(isBookForgeError(error)).toBe(true);
      if (!isBookForgeError(error)) return;
      expect(error.code).toBe("PATH_ESCAPE");
      expect(error.message).toContain("Identifiant de livre");
    }
  });

  it("accepte les identifiants réellement produits par cuid() et les libellés de version", () => {
    const paths = createPaths(dir);
    expect(paths.bookAssets("clh7x9a0000008l3f2k1m4n5")).toContain("clh7x9a0000008l3f2k1m4n5");
    expect(paths.bookExports("clh7x9a0000008l3f2k1m4n5", "1.0")).toContain("1.0");
  });

  it("deux identifiants valides ne peuvent plus entrer en collision de casse", () => {
    const paths = createPaths(dir);
    // Deux segments acceptés étant tous deux en minuscules, leur égalité
    // insensible à la casse implique leur égalité stricte : plus de collision possible.
    const a = paths.bookAssets("livre1");
    const b = paths.bookAssets("livre2");
    expect(a.toLowerCase()).not.toBe(b.toLowerCase());
    mkdirSync(a, { recursive: true });
    writeFileSync(join(a, "manifest.json"), "livre1");
    mkdirSync(b, { recursive: true });
    writeFileSync(join(b, "manifest.json"), "livre2");
    expect(readFileSync(join(a, "manifest.json"), "utf8")).toBe("livre1");
    expect(readFileSync(join(b, "manifest.json"), "utf8")).toBe("livre2");
  });
});

describe("CASSEUR — BOOKFORGE_HOME pointant vers un fichier (pas un dossier)", () => {
  it("ensureBaseDirs() devrait échouer proprement (BookForgeError), pas avec une erreur Node brute", () => {
    const fileNotDir = join(dir, "ceci-est-un-fichier");
    writeFileSync(fileNotDir, "je ne suis pas un dossier");
    const paths = createPaths(fileNotDir);
    let thrown: unknown;
    try {
      paths.ensureBaseDirs();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeDefined();
    // Le contrat implicite du module (toutes les erreurs utilisateur passent par
    // BookForgeError, cf. errors.ts) n'est pas respecté ici : ensureBaseDirs laisse
    // fuiter l'EEXIST/ENOTDIR brut de Node.
    expect(isBookForgeError(thrown)).toBe(true);
  });
});

describe("CASSEUR — cohérence config/chemins de getRuntime() (docs/02 §4)", () => {
  it("le config utilisé doit provenir du MÊME fichier que paths.configFile, même quand config.dataRoot redirige la racine", () => {
    // Sans BOOKFORGE_HOME, getRuntime() résout d'abord une racine « par défaut »
    // (ici : home simulé) pour y lire config.json, PUIS recalcule la racine finale
    // à partir de `config.dataRoot`. Si ce dernier redirige vers un autre dossier,
    // `paths.configFile` pointe désormais vers un fichier qui n'a jamais été lu —
    // le `config` mis en cache reste celui du fichier « bootstrap » d'origine.
    const home = join(dir, "home-simule");
    const externalRoot = join(dir, "disque-externe", "BookForge");
    mkdirSync(home, { recursive: true });
    mkdirSync(externalRoot, { recursive: true });

    const bootstrapConfigDir = join(home, DATA_ROOT_NAME);
    mkdirSync(bootstrapConfigDir, { recursive: true });
    writeFileSync(
      join(bootstrapConfigDir, "config.json"),
      JSON.stringify({ version: 1, dataRoot: externalRoot, uiLocale: "fr" }, null, 2),
    );
    // La « vraie » configuration de l'utilisateur vit désormais à la racine externe,
    // avec un réglage différent du fichier bootstrap (llm.mode).
    writeFileSync(
      join(externalRoot, "config.json"),
      JSON.stringify({ version: 1, llm: { mode: "claude-max", concurrency: 1 } }, null, 2),
    );

    delete process.env[DATA_ROOT_ENV];
    setHomedirOverride(home);
    try {
      const runtime = getRuntime({ reload: true });
      expect(runtime.paths.root).toBe(resolve(externalRoot));
      // Le fichier que `paths.configFile` désigne est bien celui de la racine externe…
      expect(runtime.paths.configFile).toBe(resolve(join(externalRoot, "config.json")));
      // …donc le `config` résolu devrait refléter SON contenu (llm.mode = claude-max),
      // pas celui du fichier bootstrap resté en `mock` par défaut.
      expect(runtime.config.llm.mode).toBe("claude-max");
    } finally {
      setHomedirOverride(undefined);
    }
  });
});
