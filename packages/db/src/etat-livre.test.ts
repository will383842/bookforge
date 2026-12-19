/**
 * 3.2-a — la sauvegarde d'UN livre : un seul `.tar.gz`, liste blanche, manifeste strict,
 * restauration prudente. Tests écrits AVANT le code (fichiers de l'utilisateur, argent).
 *
 * `tar` tourne pour de vrai dans un `mkdtemp` ; seuls `docker`/`pg_dump`/`psql` sont doublés.
 * Aucune base, aucun réseau, aucune Release GitHub.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPaths, type BookForgePaths } from "@bookforge/shared";
import type { RunCommand } from "./backup";
import {
  executer,
  manifesteLivreSchema,
  restaurerLivre,
  sauvegarderLivre,
  verifierArchiveLivre,
} from "./etat-livre";

const DATABASE_URL = "postgresql://bookforge:motdepasse@localhost:5433/bookforge";
const COMMIT = "a".repeat(40);
const LIVRE = "clivre0001";
const NOW = new Date("2026-12-19T10:15:00.000Z");
const FIN_DUMP = "-- PostgreSQL database dump complete\n";
const DUMP_SQL = `-- BookForge\nDROP TABLE IF EXISTS "Book";\n${FIN_DUMP}`;

let dir: string;
let paths: BookForgePaths;
let repoRoot: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-etat-livre-"));
  paths = createPaths(join(dir, "data"));
  paths.ensureBaseDirs();
  repoRoot = join(dir, "repo");
  migrations(["20260101_init", "20260201_ajout"]);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function migrations(noms: string[]): void {
  const base = join(repoRoot, "packages", "db", "prisma", "migrations");
  rmSync(base, { recursive: true, force: true });
  for (const nom of noms) mkdirSync(join(base, nom), { recursive: true });
}

/** `tar` réel, `docker` doublé. Garde la trace des appels à `psql`. */
function execDouble(): {
  exec: RunCommand;
  psql: string[][];
  entrees: string[];
  tar: { args: string[]; cwd?: string }[];
} {
  const psql: string[][] = [];
  const entrees: string[] = [];
  const tar: { args: string[]; cwd?: string }[] = [];
  const exec: RunCommand = (command, args, options) =>
    new Promise((resolve) => {
      if (command === "docker") {
        if (args.includes("pg_dump")) {
          void writeFile(options.stdoutFile ?? "", DUMP_SQL).then(() =>
            resolve({ ok: true, stdout: "", stderr: "" }),
          );
          return;
        }
        psql.push([...args]);
        entrees.push(options.input ?? "");
        resolve({ ok: true, stdout: "", stderr: "" });
        return;
      }
      if (command === "tar") tar.push({ args: [...args], cwd: options.cwd });
      execFile(command, [...args], { cwd: options.cwd }, (error, stdout, stderr) =>
        resolve({ ok: error === null, stdout, stderr }),
      );
    });
  return { exec, psql, entrees, tar };
}

function options(exec: RunCommand) {
  return { paths, databaseUrl: DATABASE_URL, repoRoot, now: NOW, exec };
}

function sauver(
  exec: RunCommand,
  extra: { finale?: boolean } = {},
  extra2: Partial<Parameters<typeof sauvegarderLivre>[0]> = {},
) {
  return sauvegarderLivre({
    livre: LIVRE,
    commit: COMMIT,
    passage: 3,
    finale: extra.finale ?? false,
    depenseNanoUsd: "1234567890",
    options: options(exec),
    livresDansBase: async () => [LIVRE],
    migrationsAppliquees: async () => ["20260101_init", "20260201_ajout"],
    ...extra2,
  });
}

function ecrireAsset(relatif: string, contenu: string): void {
  const cible = join(paths.assets, relatif);
  mkdirSync(join(cible, ".."), { recursive: true });
  writeFileSync(cible, contenu);
}

/* ------------------------------------------------------------------ manifeste */

describe("manifeste du livre (zod strict)", () => {
  const valide = {
    version: 1,
    livre: LIVRE,
    commit: COMMIT,
    passage: 3,
    date: NOW.toISOString(),
    migrations: ["20260101_init"],
    sha256: "b".repeat(64),
    depenseNanoUsd: "1234567890",
  };

  it("accepte un manifeste complet", () => {
    expect(manifesteLivreSchema.safeParse(valide).success).toBe(true);
  });

  it.each([
    ["version inconnue", { ...valide, version: 2 }],
    ["propriété en trop", { ...valide, surprise: "x" }],
    ["dépense non entière", { ...valide, depenseNanoUsd: "12.5" }],
    ["dépense numérique au lieu de texte", { ...valide, depenseNanoUsd: 12 }],
    ["empreinte trop courte", { ...valide, sha256: "abc" }],
    ["commit invalide", { ...valide, commit: "main" }],
    ["identifiant de livre dangereux", { ...valide, livre: "../x" }],
  ])("refuse : %s", (_nom, brut) => {
    expect(manifesteLivreSchema.safeParse(brut).success).toBe(false);
  });
});

/* ----------------------------------------------------------------- sauvegarde */

describe("sauvegarderLivre", () => {
  it("produit UN seul .tar.gz, nommé selon le livre, avec le manifeste attendu", async () => {
    ecrireAsset("couverture/c.png", "png-factice");
    const { exec } = execDouble();
    const { fichier, manifeste } = await sauver(exec);

    expect(fichier.endsWith(".tar.gz")).toBe(true);
    expect(fichier).toContain(LIVRE);
    expect(manifeste).toMatchObject({
      version: 1,
      livre: LIVRE,
      commit: COMMIT,
      passage: 3,
      migrations: ["20260101_init", "20260201_ajout"],
      depenseNanoUsd: "1234567890",
    });
    expect(manifesteLivreSchema.safeParse(manifeste).success).toBe(true);
    const verifie = await verifierArchiveLivre(fichier, { exec });
    expect(verifie.livre).toBe(LIVRE);
  });

  it("le préfixe `finale-` est réservé à la sauvegarde finale", async () => {
    const { exec } = execDouble();
    const normale = await sauver(exec);
    expect(normale.fichier.split("/").pop()).not.toMatch(/^finale-/);
    const finale = await sauvegarderLivre({
      livre: LIVRE,
      commit: COMMIT,
      passage: 4,
      finale: true,
      depenseNanoUsd: "0",
      options: { ...options(exec), now: new Date(NOW.getTime() + 60_000) },
      livresDansBase: async () => [LIVRE],
      migrationsAppliquees: async () => ["20260101_init", "20260201_ajout"],
    });
    expect(finale.fichier.split("/").pop()).toMatch(/^finale-/);
  });

  it("ne laisse aucune sauvegarde ordinaire dans le dossier de sauvegardes de l'utilisateur", async () => {
    const { exec } = execDouble();
    await sauver(exec);
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(paths.backups)).toEqual([]);
  });

  it("refuse un fichier .env dans les assets", async () => {
    ecrireAsset(".env", "A=1");
    await expect(sauver(execDouble().exec)).rejects.toThrow(/\.env|secret/i);
  });

  it("refuse un dossier secrets/", async () => {
    ecrireAsset("secrets/cle.txt", "rien");
    await expect(sauver(execDouble().exec)).rejects.toThrow(/secrets/i);
  });

  it("refuse un texte contenant une clé Anthropic", async () => {
    ecrireAsset("notes/a.txt", `clé : ${"sk-ant-"}${"x".repeat(30)}`);
    await expect(sauver(execDouble().exec)).rejects.toThrow(/secret|clé/i);
  });

  it.each(["ghp_", "gho_", "ghu_", "ghs_", "ghr_"])(
    "refuse un jeton GitHub %s dans les exports",
    async (prefixe) => {
      mkdirSync(paths.exports, { recursive: true });
      writeFileSync(join(paths.exports, "log.txt"), `${prefixe}${"A1".repeat(18)}`);
      await expect(sauver(execDouble().exec)).rejects.toThrow(/secret|jeton/i);
    },
  );

  it("accepte un binaire qui contient `ghp_` seul (octets d'image), sans faux positif", async () => {
    mkdirSync(paths.assets, { recursive: true });
    writeFileSync(
      join(paths.assets, "image.png"),
      Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        Buffer.from("ghp_ sk-ant- github_pat_ gho_x"),
      ]),
    );
    await expect(sauver(execDouble().exec)).resolves.toBeDefined();
  });

  it("refuse un faux jeton GitHub à cheval sur deux lectures du fichier", async () => {
    mkdirSync(paths.assets, { recursive: true });
    const jeton = `ghp_${"Ab1".repeat(12)}`; // 36 caractères après le préfixe
    const avant = Buffer.alloc(65536 - 10, 0x2e); // lecture de 64 Kio : le jeton est coupé en deux
    writeFileSync(join(paths.assets, "gros.bin"), Buffer.concat([avant, Buffer.from(jeton)]));
    await expect(sauver(execDouble().exec)).rejects.toThrow(/secret|jeton/i);
  });

  it("refuse un jeton GitHub à grain fin (`github_pat_`)", async () => {
    ecrireAsset("notes/b.txt", `github_pat_${"A1b2C3d4E5".repeat(8)}`);
    await expect(sauver(execDouble().exec)).rejects.toThrow(/secret|jeton/i);
  });

  it("refuse un secret même s'il est dans le dump", async () => {
    const { exec } = execDouble();
    const piege: RunCommand = async (commande, args, opt) => {
      if (args.includes("pg_dump")) {
        await writeFile(
          opt.stdoutFile ?? "",
          `INSERT INTO t VALUES ('${"sk-ant-"}${"y".repeat(30)}');`,
        );
        return { ok: true, stdout: "", stderr: "" };
      }
      return exec(commande, args, opt);
    };
    await expect(sauver(piege)).rejects.toThrow(/secret|clé/i);
  });

  it("refuse de sauvegarder si la base contient un autre livre que celui annoncé", async () => {
    const { exec, tar } = execDouble();
    await expect(
      sauver(exec, {}, { livresDansBase: async () => [LIVRE, "cautre0002"] }),
    ).rejects.toThrow(/seul livre|autre livre|annoncé/i);
    await expect(sauver(exec, {}, { livresDansBase: async () => [] })).rejects.toThrow(/livre/i);
    expect(tar).toEqual([]);
  });

  it("refuse un dump tronqué (fin de dump absente) dès la sauvegarde", async () => {
    const { exec } = execDouble();
    const tronque: RunCommand = async (commande, args, opt) => {
      if (args.includes("pg_dump")) {
        await writeFile(opt.stdoutFile ?? "", '-- BookForge\nCREATE TABLE "Book" (id text');
        return { ok: true, stdout: "", stderr: "" };
      }
      return exec(commande, args, opt);
    };
    await expect(sauver(tronque)).rejects.toThrow(/tronqu|incomplet/i);
  });

  it("le manifeste du livre porte les migrations lues DANS LA BASE, pas celles du code", async () => {
    migrations(["20260101_init", "20260201_ajout", "20260301_neuve"]);
    const { manifeste } = await sauver(execDouble().exec);
    expect(manifeste.migrations).toEqual(["20260101_init", "20260201_ajout"]);
  });

  it("une erreur de secret ne laisse aucun fichier .tar.gz", async () => {
    ecrireAsset(".env", "A=1");
    await expect(sauver(execDouble().exec)).rejects.toThrow();
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(dir).filter((f) => f.endsWith(".tar.gz"))).toEqual([]);
  });

  it("refuse un identifiant de livre dangereux", async () => {
    await expect(
      sauvegarderLivre({
        livre: "../evasion",
        commit: COMMIT,
        passage: 1,
        finale: false,
        depenseNanoUsd: "0",
        options: options(execDouble().exec),
        livresDansBase: async () => ["../evasion"],
        migrationsAppliquees: async () => [],
      }),
    ).rejects.toThrow(/livre/i);
  });
});

/* ---------------------------------------------------------------- vérification */

describe("verifierArchiveLivre", () => {
  it("refuse une archive dont un membre est hors liste blanche", async () => {
    const { exec } = execDouble();
    const { fichier } = await sauver(exec);
    // Reconstruit l'archive en y glissant un `.env`.
    const tmp = mkdtempSync(join(dir, "inj-"));
    await exec("tar", ["-xzf", fichier, "-C", tmp], {});
    writeFileSync(join(tmp, ".env"), "A=1");
    await exec("tar", ["-czf", fichier, "-C", tmp, "."], {});
    await expect(verifierArchiveLivre(fichier, { exec })).rejects.toThrow(
      /liste blanche|hors|inattendu/i,
    );
  });

  it("refuse une archive dont le dump a été altéré", async () => {
    const { exec } = execDouble();
    const { fichier } = await sauver(exec);
    const tmp = mkdtempSync(join(dir, "alt-"));
    await exec("tar", ["-xzf", fichier, "-C", tmp], {});
    const dumpPath = join(tmp, "base.sql.gz");
    writeFileSync(dumpPath, Buffer.concat([readFileSync(dumpPath), Buffer.from("x")]));
    await exec("tar", ["-czf", fichier, "-C", tmp, "."], {});
    await expect(verifierArchiveLivre(fichier, { exec })).rejects.toThrow(/empreinte|corrompu/i);
  });

  it("refuse un fichier qui n'est pas une archive", async () => {
    const faux = join(dir, "faux.tar.gz");
    writeFileSync(faux, "pas une archive");
    await expect(verifierArchiveLivre(faux, { exec: execDouble().exec })).rejects.toThrow();
  });

  it("l'empreinte du manifeste est celle du dump", async () => {
    const { exec } = execDouble();
    const { fichier, manifeste } = await sauver(exec);
    const tmp = mkdtempSync(join(dir, "emp-"));
    await exec("tar", ["-xzf", fichier, "-C", tmp], {});
    const sha = createHash("sha256")
      .update(readFileSync(join(tmp, "base.sql.gz")))
      .digest("hex");
    expect(manifeste.sha256).toBe(sha);
  });
});

/* ------------------------------------------------------------------ restauration */

describe("restaurerLivre", () => {
  async function archive() {
    const { exec, psql, entrees, tar } = execDouble();
    ecrireAsset("a.txt", "bonjour");
    const { fichier } = await sauver(exec);
    return { exec, psql, entrees, tar, fichier };
  }

  function restaurer(
    fichier: string,
    exec: RunCommand,
    extra: Partial<Parameters<typeof restaurerLivre>[0]> = {},
  ) {
    const appels: string[] = [];
    return {
      appels,
      promesse: restaurerLivre({
        fichier,
        livre: LIVRE,
        options: options(exec),
        livresPresents: async () => 0,
        livresApres: async () => [LIVRE],
        migrer: async () => {
          appels.push("migrer");
        },
        ...extra,
      }),
    };
  }

  it("restaure une archive saine, sans migration si le schéma est identique", async () => {
    const { exec, psql, fichier } = await archive();
    rmSync(join(paths.assets, "a.txt"));
    const { appels, promesse } = restaurer(fichier, exec);
    await promesse;
    expect(psql.length).toBe(1);
    expect(psql[0]).toContain("--single-transaction");
    expect(readFileSync(join(paths.assets, "a.txt"), "utf8")).toBe("bonjour");
    expect(appels).toEqual([]);
  });

  it("refuse un autre identifiant de livre, sans toucher à la base", async () => {
    const { exec, psql, fichier } = await archive();
    const { promesse } = restaurer(fichier, exec, { livre: "cautre0002" });
    await expect(promesse).rejects.toThrow(/livre/i);
    expect(psql).toEqual([]);
  });

  it("refuse si la base contient déjà un livre, sans toucher à la base", async () => {
    const { exec, psql, fichier } = await archive();
    const { promesse } = restaurer(fichier, exec, { livresPresents: async () => 1 });
    await expect(promesse).rejects.toThrow(/déjà un livre/i);
    expect(psql).toEqual([]);
  });

  it("migrations plus récentes dans le code : restaure puis migre, dans cet ordre", async () => {
    const { exec, psql, fichier } = await archive();
    migrations(["20260101_init", "20260201_ajout", "20260301_neuve"]);
    const ordre: string[] = [];
    const base = options(exec);
    const surveille: RunCommand = (c, a, o) => {
      if (c === "docker" && a.includes("psql")) ordre.push("psql");
      return exec(c, a, o);
    };
    await restaurerLivre({
      fichier,
      livre: LIVRE,
      options: { ...base, exec: surveille },
      livresPresents: async () => 0,
      livresApres: async () => [LIVRE],
      migrer: async () => {
        ordre.push("migrer");
      },
    });
    expect(ordre).toEqual(["psql", "migrer"]);
    expect(psql.length).toBe(1);
  });

  it("migration inconnue du code : refus, rien n'est touché", async () => {
    const { exec, psql, fichier } = await archive();
    migrations(["20260101_init"]); // le code ne connaît plus 20260201_ajout
    const { appels, promesse } = restaurer(fichier, exec);
    await expect(promesse).rejects.toThrow(/migration/i);
    expect(psql).toEqual([]);
    expect(appels).toEqual([]);
  });

  it("archive altérée : refus avant toute écriture en base", async () => {
    const { exec, psql, fichier } = await archive();
    writeFileSync(fichier, "abîmée");
    const { promesse } = restaurer(fichier, exec);
    await expect(promesse).rejects.toThrow();
    expect(psql).toEqual([]);
  });

  it("la base ne doit contenir que le livre annoncé APRÈS la restauration", async () => {
    const { exec, fichier } = await archive();
    const { promesse } = restaurer(fichier, exec, {
      livresApres: async () => [LIVRE, "cautre0002"],
    });
    await expect(promesse).rejects.toThrow(/livre/i);
    const { promesse: p2 } = restaurer(fichier, exec, { livresApres: async () => [] });
    await expect(p2).rejects.toThrow(/livre/i);
  });

  it("schéma plus ancien que le code : la restauration repart d'un schéma vide, dans la MÊME transaction", async () => {
    const { exec, entrees, fichier } = await archive();
    migrations(["20260101_init", "20260201_ajout", "20260301_neuve"]);
    await restaurer(fichier, exec).promesse;
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatch(/DROP SCHEMA public CASCADE;\s*CREATE SCHEMA public;/);
    expect(entrees[0]?.indexOf("DROP SCHEMA")).toBeLessThan(
      entrees[0]?.indexOf("DROP TABLE") ?? -1,
    );
  });

  it("schéma identique : aucun schéma vidé", async () => {
    const { exec, entrees, fichier } = await archive();
    await restaurer(fichier, exec).promesse;
    expect(entrees[0]).not.toMatch(/DROP SCHEMA/);
  });

  it("dump tronqué dans l'archive : refus avant toute écriture en base", async () => {
    const { exec, psql } = execDouble();
    const tronque: RunCommand = async (commande, args, opt) => {
      if (args.includes("pg_dump")) {
        await writeFile(opt.stdoutFile ?? "", "-- BookForge\nCREATE TABLE x (");
        return { ok: true, stdout: "", stderr: "" };
      }
      return exec(commande, args, opt);
    };
    await expect(sauver(tronque)).rejects.toThrow();
    expect(psql).toEqual([]);
  });

  it("`tar` reçoit un NOM RELATIF et un dossier de travail (jamais un chemin absolu avec lettre de lecteur)", async () => {
    const { exec, tar, fichier } = await archive();
    tar.length = 0;
    await restaurer(fichier, exec).promesse;
    const lecture = tar.filter((t) => t.args[0] === "-tzf" || t.args[0] === "-xzf");
    expect(lecture.length).toBeGreaterThanOrEqual(2);
    for (const appel of lecture) {
      expect(appel.args[1]).toBe(basename(fichier));
      expect(appel.cwd).toBe(dirname(fichier));
    }
  });

  it("n'écrit rien dans le dossier de sauvegardes de l'utilisateur", async () => {
    const { exec, fichier } = await archive();
    const { promesse } = restaurer(fichier, exec);
    await promesse;
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(paths.backups)).toEqual([]);
  });
});

describe("executer (exécuteur par défaut)", () => {
  it("une erreur d'écriture sur stdin (processus qui ne lit pas) ne plante pas le processus", async () => {
    const r = await executer(process.execPath, ["-e", "process.exit(0)"], {
      input: "x".repeat(20_000_000),
    });
    expect(typeof r.ok).toBe("boolean");
  });
});
