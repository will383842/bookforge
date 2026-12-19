import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  cheminDe,
  dossierConsole,
  ecrireJson,
  identifiantValide,
  lireJson,
  listerIdentifiants,
  sousVerrou,
  type OperationsDisque,
} from "./depot-local";

const schema = z.object({ n: z.number().int(), t: z.string() }).strict();
let dossier: string;

beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), "bf-depot-"));
  process.env.BOOKFORGE_CONSOLE_DIR = dossier;
});
afterEach(async () => {
  delete process.env.BOOKFORGE_CONSOLE_DIR;
  await rm(dossier, { recursive: true, force: true });
});

describe("identifiants et chemins", () => {
  it.each(["..", "../x", "a/b", "a\\b", "", " a", "a b", "a\0b", ".caché", "é", "x".repeat(65)])(
    "refuse %j",
    (id) => {
      expect(identifiantValide(id)).toBe(false);
      expect(() => cheminDe("auteurs", id, ".json")).toThrow();
    },
  );
  it("accepte un identifiant simple et reste sous le dossier", () => {
    expect(identifiantValide("a-1b2c3_d")).toBe(true);
    expect(cheminDe("auteurs", "a-1", ".json").startsWith(dossier)).toBe(true);
  });
  it("refuse un sous-dossier ou une extension douteux", () => {
    expect(() => cheminDe("..", "a", ".json")).toThrow();
    expect(() => cheminDe("auteurs", "a", "/../x")).toThrow();
  });
  it("choisit le dossier : variable de test, puis LOCALAPPDATA, puis dossier de données", () => {
    expect(dossierConsole({ BOOKFORGE_CONSOLE_DIR: "/x/y" })).toMatch(/x[\\/]y$/);
    expect(dossierConsole({ LOCALAPPDATA: "C:\\L" })).toContain("BookForge");
    expect(dossierConsole({ XDG_DATA_HOME: "/d" })).toMatch(/BookForge[\\/]console$/);
  });
});

describe("lecture et écriture", () => {
  it("écrit, relit, et garde la copie précédente en .bak", async () => {
    await ecrireJson("auteurs", "a1", schema, { n: 1, t: "un" });
    await ecrireJson("auteurs", "a1", schema, { n: 2, t: "deux" });
    const r = await lireJson("auteurs", "a1", schema);
    expect(r).toEqual({ etat: "ok", valeur: { n: 2, t: "deux" } });
    const bak = JSON.parse(await readFile(join(dossier, "auteurs", "a1.json.bak"), "utf8"));
    expect(bak).toEqual({ n: 1, t: "un" });
  });
  it("absent = absent", async () => {
    expect(await lireJson("auteurs", "zz", schema)).toEqual({ etat: "absent" });
  });
  it("refuse d'écrire un contenu hors schéma", async () => {
    await expect(ecrireJson("auteurs", "a1", schema, { n: "x" })).rejects.toThrow();
    expect(await listerIdentifiants("auteurs")).toEqual([]);
  });
  it("écriture coupée : l'ancien fichier reste intact, aucun .tmp ne traîne", async () => {
    await ecrireJson("auteurs", "a1", schema, { n: 1, t: "un" });
    const coupee: OperationsDisque = {
      writeFile: async (chemin) => {
        await writeFile(chemin, '{"n": 2, "t": "de'); // moitié de fichier
        throw new Error("coupure");
      },
      rename: async () => undefined,
      copyFile: async () => undefined,
    };
    await expect(ecrireJson("auteurs", "a1", schema, { n: 2, t: "deux" }, coupee)).rejects.toThrow(
      "coupure",
    );
    expect(await lireJson("auteurs", "a1", schema)).toEqual({
      etat: "ok",
      valeur: { n: 1, t: "un" },
    });
    expect((await readdir(join(dossier, "auteurs"))).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });
  it("renommage qui échoue : ancien fichier intact", async () => {
    await ecrireJson("auteurs", "a1", schema, { n: 1, t: "un" });
    const ops: OperationsDisque = {
      writeFile: (c, d) => writeFile(c, d),
      rename: async () => {
        throw new Error("disque plein");
      },
      copyFile: async () => undefined,
    };
    await expect(ecrireJson("auteurs", "a1", schema, { n: 3, t: "x" }, ops)).rejects.toThrow();
    expect((await lireJson("auteurs", "a1", schema)).etat).toBe("ok");
  });
});

describe("fichier abîmé", () => {
  it("JSON illisible : mis de côté, jamais effacé, et signalé", async () => {
    await mkdir(join(dossier, "auteurs"), { recursive: true });
    await writeFile(join(dossier, "auteurs", "a1.json"), "{ pas du json");
    const r = await lireJson("auteurs", "a1", schema);
    expect(r.etat).toBe("abime");
    const noms = await readdir(join(dossier, "auteurs"));
    expect(noms.some((n) => n.includes(".abime-"))).toBe(true);
    expect(noms).not.toContain("a1.json");
    const aside = noms.find((n) => n.includes(".abime-"))!;
    expect(await readFile(join(dossier, "auteurs", aside), "utf8")).toBe("{ pas du json");
  });
  it("hors schéma : mis de côté", async () => {
    await mkdir(join(dossier, "auteurs"), { recursive: true });
    await writeFile(join(dossier, "auteurs", "a1.json"), '{"n":"x"}');
    expect((await lireJson("auteurs", "a1", schema)).etat).toBe("abime");
  });
  it("écrire sur un fichier abîmé ne l'écrase pas : il est mis de côté et signalé", async () => {
    await mkdir(join(dossier, "auteurs"), { recursive: true });
    await writeFile(join(dossier, "auteurs", "a1.json"), "poubelle précieuse");
    const r = await ecrireJson("auteurs", "a1", schema, { n: 1, t: "neuf" });
    expect(r.misDeCote).not.toBeNull();
    expect(await readFile(r.misDeCote!, "utf8")).toBe("poubelle précieuse");
    expect((await lireJson("auteurs", "a1", schema)).etat).toBe("ok");
  });
});

describe("verrou", () => {
  it("sérialise les travaux d'une même clé, même si l'un échoue", async () => {
    const ordre: number[] = [];
    const a = sousVerrou("k", async () => {
      await new Promise((r) => setTimeout(r, 30));
      ordre.push(1);
      throw new Error("x");
    });
    const b = sousVerrou("k", async () => {
      ordre.push(2);
    });
    await expect(a).rejects.toThrow();
    await b;
    expect(ordre).toEqual([1, 2]);
  });
});
