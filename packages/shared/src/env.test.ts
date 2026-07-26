import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findRepoEnvFile, loadDotEnv, parseDotEnv } from "./env";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-env-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("parseur .env", () => {
  it("lit les paires simples et ignore commentaires et lignes vides", () => {
    expect(
      parseDotEnv(["# commentaire", "", "A=1", "  B = deux  ", "PAS_UNE_PAIRE"].join("\n")),
    ).toEqual({ A: "1", B: "deux" });
  });

  it("retire les guillemets et interprète \\n dans les doubles guillemets seulement", () => {
    expect(parseDotEnv('A="ligne1\\nligne2"').A).toBe("ligne1\nligne2");
    expect(parseDotEnv("B='litteral\\n'").B).toBe("litteral\\n");
  });

  it("préserve un mot de passe contenant un dièse quand il est entre guillemets", () => {
    // Cas réel : une URL Postgres avec un mot de passe contenant « # ».
    const parsed = parseDotEnv('DATABASE_URL="postgresql://u:p#a$$@localhost:5433/db"');
    expect(parsed.DATABASE_URL).toBe("postgresql://u:p#a$$@localhost:5433/db");
  });

  it("coupe un commentaire de fin de ligne hors guillemets", () => {
    expect(parseDotEnv("A=valeur # explication").A).toBe("valeur");
  });

  it("accepte le préfixe export et refuse une clé invalide", () => {
    expect(parseDotEnv("export A=1")).toEqual({ A: "1" });
    expect(parseDotEnv("1MAUVAIS=x")).toEqual({});
    expect(parseDotEnv("A-B=x")).toEqual({});
  });

  it("garde la dernière définition d'une clé répétée", () => {
    expect(parseDotEnv("A=1\nA=2").A).toBe("2");
  });

  it("accepte les fins de ligne Windows", () => {
    expect(parseDotEnv("A=1\r\nB=2\r\n")).toEqual({ A: "1", B: "2" });
  });
});

describe("chargement dans l'environnement", () => {
  it("n'écrase JAMAIS une variable déjà définie", () => {
    const file = join(dir, ".env");
    writeFileSync(file, "DEJA=du-fichier\nNOUVEAU=du-fichier\n");
    const env: NodeJS.ProcessEnv = { DEJA: "de-la-ligne-de-commande" };
    const added = loadDotEnv({ file, env });
    expect(env.DEJA).toBe("de-la-ligne-de-commande");
    expect(env.NOUVEAU).toBe("du-fichier");
    expect(added).toEqual(["NOUVEAU"]);
  });

  it("ne fait rien si le fichier est absent", () => {
    const env: NodeJS.ProcessEnv = {};
    expect(loadDotEnv({ file: join(dir, "absent.env"), env })).toEqual([]);
    expect(Object.keys(env)).toEqual([]);
  });

  it("trouve le .env à la racine du dépôt depuis un sous-répertoire profond", () => {
    mkdirSync(join(dir, "packages", "db", "prisma"), { recursive: true });
    writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages: []\n");
    writeFileSync(join(dir, ".env"), "A=1\n");
    expect(findRepoEnvFile(join(dir, "packages", "db", "prisma"))).toBe(join(dir, ".env"));
  });

  it("ne remonte pas au-delà de la racine du dépôt", () => {
    mkdirSync(join(dir, "depot", "packages"), { recursive: true });
    writeFileSync(join(dir, "depot", "pnpm-workspace.yaml"), "packages: []\n");
    // .env posé AU-DESSUS du dépôt : il ne doit pas être capté.
    writeFileSync(join(dir, ".env"), "A=1\n");
    expect(findRepoEnvFile(join(dir, "depot", "packages"))).toBeUndefined();
  });
});
