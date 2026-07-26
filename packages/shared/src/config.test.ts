import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configSchema, defaultConfig, loadConfigFile, parseConfig, saveConfigFile } from "./config";
import { isBookForgeError } from "./errors";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-config-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("configuration (docs/03 §4)", () => {
  it("fournit une configuration complète sans aucun champ fourni", () => {
    const config = defaultConfig();
    // « Tout paramètre a une valeur par défaut raisonnable » (docs/03 §4).
    expect(config.uiLocale).toBe("fr");
    expect(config.defaults.moldSlug).toBe("essai");
    expect(config.defaults.audienceSlug).toBe("grand-public");
    expect(config.defaults.wordCount).toBe(25_000);
    expect(config.defaults.locales).toEqual(["fr", "en"]);
    expect(config.defaults.formats).toEqual(["ebook", "print"]);
    expect(config.defaults.brandLevel).toBe("aucune");
    expect(config.defaults.tocCheckpoint).toBe(false);
    expect(config.limits.maxLoopsPerChapter).toBeGreaterThanOrEqual(1);
    expect(config.llm.mode).toBe("mock");
    expect(config.llm.concurrency).toBe(1);
  });

  it("sérialise puis relit une configuration à l'identique (idempotence)", () => {
    const file = join(dir, "config.json");
    const config = defaultConfig();
    saveConfigFile(file, config);
    saveConfigFile(file, config);
    expect(loadConfigFile(file)).toEqual(config);
  });

  it("renvoie les défauts si le fichier est absent ou vide", () => {
    expect(loadConfigFile(join(dir, "absent.json"))).toEqual(defaultConfig());
    const empty = join(dir, "vide.json");
    writeFileSync(empty, "   ");
    expect(loadConfigFile(empty)).toEqual(defaultConfig());
  });

  it("respecte les bornes du wizard : 5 000-50 000 mots (docs/10 §1)", () => {
    expect(configSchema.safeParse({ defaults: { wordCount: 4_999 } }).success).toBe(false);
    expect(configSchema.safeParse({ defaults: { wordCount: 50_001 } }).success).toBe(false);
    expect(configSchema.safeParse({ defaults: { wordCount: 5_000 } }).success).toBe(true);
    expect(configSchema.safeParse({ defaults: { wordCount: 50_000 } }).success).toBe(true);
  });

  it("impose la concurrence 1 de la file LLM (ADR-10)", () => {
    expect(configSchema.safeParse({ llm: { concurrency: 2 } }).success).toBe(false);
  });

  it("refuse un mode LLM inconnu et un champ inconnu", () => {
    expect(configSchema.safeParse({ llm: { mode: "gpt" } }).success).toBe(false);
    expect(configSchema.safeParse({ inconnu: true }).success).toBe(false);
  });

  it("lève CONFIG_INVALID en listant les champs fautifs", () => {
    try {
      parseConfig({ uiLocale: "de", limits: { maxLoopsPerChapter: 0 } }, "test.json");
      expect.unreachable("parseConfig aurait dû lever");
    } catch (error) {
      expect(isBookForgeError(error)).toBe(true);
      if (!isBookForgeError(error)) return;
      expect(error.code).toBe("CONFIG_INVALID");
      expect(error.message).toContain("uiLocale");
      expect(error.message).toContain("limits.maxLoopsPerChapter");
    }
  });

  it("lève CONFIG_INVALID sur un JSON illisible plutôt que de corriger en silence", () => {
    const file = join(dir, "casse.json");
    writeFileSync(file, "{ ceci n'est pas du json ");
    expect(() => loadConfigFile(file)).toThrowError(/JSON valide/);
  });

  it("CASSEUR — lève CONFIG_INVALID quand le fichier ne contient que `null` (JSON valide mais dépourvu de sens)", () => {
    // `parseConfig` fait `configSchema.safeParse(raw ?? {})` : le littéral JSON
    // `null` est nullish, donc `??` le transforme silencieusement en `{}` et le
    // schéma « valide » une config entièrement par défaut. Sans ce `?? {}`, zod
    // rejetterait `null` (« Expected object, received null ») comme il rejette déjà
    // un tableau ou un nombre à la racine (déjà correctement gérés par ailleurs).
    // Ce cas précis contredit le contrat explicite du module : « une configuration
    // silencieusement corrigée serait pire qu'une erreur. »
    const file = join(dir, "null.json");
    writeFileSync(file, "null");
    expect(() => loadConfigFile(file)).toThrowError();
  });

  it("CASSEUR — refuse un champ imbriqué inconnu (typo) au lieu de le supprimer en silence", () => {
    // Seul le schéma RACINE porte `.strict()`. Les objets imbriqués (`defaults`,
    // `limits`, `llm`, `backups`) utilisent `z.object({...})` sans `.strict()` : zod
    // les « nettoie » par défaut (`strip`) au lieu de rejeter les clés inconnues.
    // Une faute de frappe comme `wordCoutn` (au lieu de `wordCount`) est donc
    // silencieusement supprimée et `wordCount` retombe à sa valeur par défaut
    // (25 000) sans la moindre erreur — alors que le même genre de faute de frappe
    // AU NIVEAU RACINE (`{ inconnu: true }`) est correctement rejetée juste au-dessus.
    const result = configSchema.safeParse({ defaults: { wordCoutn: 40_000 } });
    expect(result.success).toBe(false);
  });
});
