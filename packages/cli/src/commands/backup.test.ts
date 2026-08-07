/**
 * `bookforge backup` / `bookforge restore <date>` — docs/18 §2 (« restore TESTÉ : c'est
 * le test qui compte »), docs/16 §1.
 *
 * Aucun conteneur, aucun PostgreSQL, aucun `pg_dump` sur la machine : la `RunCommand` de
 * `@bookforge/db/backup` est injectée, et tout le reste (arborescence, compression,
 * manifeste, rotation, nettoyage) s'exécute POUR DE VRAI dans un répertoire temporaire.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPaths, defaultConfig, type BookForgePaths } from "@bookforge/shared";
import { backupId, rotationTier, type RunCommand } from "@bookforge/db/backup";
import {
  resolveBackupId,
  runBackupAuto,
  runBackupCreate,
  runBackupList,
  runRestore,
  type BackupDeps,
} from "./backup";
import {
  renderBackupList,
  renderBackupReport,
  renderDailyBackup,
  renderRestoreReport,
} from "../lib/render";

/** URL de test — aucun secret réel (docs/18 §1). */
const DATABASE_URL = "postgresql://bookforge:motdepasse@localhost:5433/bookforge";
const DUMP_SQL = '-- BookForge\nDROP TABLE IF EXISTS "Book";\nCREATE TABLE "Book" ();\n';
/** Mardi 28 juillet 2026 : ni 1er du mois, ni lundi → niveau « quotidienne ». */
const NOW = new Date("2026-07-28T10:15:00.000Z");

let dir: string;
let paths: BookForgePaths;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-backup-"));
  paths = createPaths(join(dir, "data"));
  paths.ensureBaseDirs();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------- doublures */

interface ExecCall {
  command: string;
  args: string[];
  input?: string;
  stdoutFile?: string;
}

/**
 * Faux docker/tar : écrit ce que les vrais outils écriraient, sans les lancer.
 * `dumpOk: false` simule un `pg_dump` en échec, `restoreOk: false` un `psql` en échec.
 */
function recordingExec(behaviour: { dumpOk?: boolean; restoreOk?: boolean } = {}): {
  exec: RunCommand;
  calls: ExecCall[];
} {
  const calls: ExecCall[] = [];
  const exec: RunCommand = async (command, args, options) => {
    calls.push({
      command,
      args: [...args],
      input: options.input,
      stdoutFile: options.stdoutFile,
    });

    if (command === "tar") {
      // Le vrai `tar` résout un nom d'archive RELATIF depuis son `cwd` — et `backup.ts` lui
      // passe désormais un nom relatif exprès (un chemin `C:\…` derrière `-f` est lu comme
      // « hôte:chemin » par GNU tar). La doublure doit faire pareil, sinon elle écrit à côté
      // et ne teste plus le chemin réel.
      const archive = args[1] ? resolve(options.cwd ?? process.cwd(), args[1]) : undefined;
      if (args[0] === "-cf" && archive) await writeFile(archive, "archive-factice", "utf8");
      return { ok: true, stdout: "", stderr: "" };
    }
    if (args.includes("pg_dump")) {
      if (behaviour.dumpOk === false) {
        return { ok: false, stdout: "", stderr: "pg_dump: erreur : connexion refusée" };
      }
      if (options.stdoutFile) await writeFile(options.stdoutFile, DUMP_SQL, "utf8");
      return { ok: true, stdout: "", stderr: "" };
    }
    if (args.includes("psql") && behaviour.restoreOk === false) {
      return { ok: false, stdout: "", stderr: "psql: ERREUR : relation inexistante" };
    }
    return { ok: true, stdout: "", stderr: "" };
  };
  return { exec, calls };
}

function deps(overrides: Partial<BackupDeps> = {}): BackupDeps {
  return {
    paths,
    databaseUrl: DATABASE_URL,
    repoRoot: join(dir, "repo"),
    exec: recordingExec().exec,
    now: () => NOW,
    ...overrides,
  };
}

/** Contenu du dump factice — son empreinte est inscrite au manifeste, comme en vrai. */
const CONTENU_FACTICE = "contenu";

/** Sauvegarde factice déjà présente sur le disque (pour tester la rotation). */
function seedBackup(date: Date): string {
  const id = backupId(date);
  const directory = join(paths.backups, id);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "base.sql.gz"), CONTENU_FACTICE, "utf8");
  // Le manifeste fait la sauvegarde : un répertoire qui n'en a pas est un reliquat, et
  // `listBackups` l'ignore désormais (sinon la rotation comptait des répertoires vides et
  // pouvait expulser de vraies sauvegardes). La doublure doit donc en écrire un.
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({
      id,
      createdAt: date.toISOString(),
      database: "bookforge",
      tier: rotationTier(date),
      files: { dump: "base.sql.gz" },
      // Empreinte RÉELLE du contenu écrit ci-dessus : un manifeste sans empreinte est
      // désormais invalide (l'absence de vérification ne doit pas valoir laissez-passer),
      // et une doublure invalide serait un piège pour les lots suivants.
      digests: {
        dump: {
          name: "base.sql.gz",
          sizeBytes: Buffer.byteLength(CONTENU_FACTICE, "utf8"),
          sha256: createHash("sha256").update(CONTENU_FACTICE, "utf8").digest("hex"),
        },
      },
      migrations: [],
    }),
    "utf8",
  );
  return id;
}

/** Dates de niveau « quotidienne » (ni 1er du mois, ni lundi), en remontant. */
function dailyDatesBefore(from: Date, count: number): Date[] {
  const found: Date[] = [];
  const cursor = new Date(from.getTime());
  while (found.length < count) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (rotationTier(cursor) === "daily") found.push(new Date(cursor.getTime()));
  }
  return found;
}

/* -------------------------------------------------------------- bookforge backup */

describe("bookforge backup — sauvegarde (docs/18 §2)", () => {
  it("crée la sauvegarde, la compresse et écrit son manifeste", async () => {
    const { exec, calls } = recordingExec();
    const report = await runBackupCreate(deps({ exec }));

    expect(report.ok).toBe(true);
    const backup = report.backup;
    if (!backup) throw new Error("aucune sauvegarde dans le rapport");
    expect(backup.id).toBe("2026-07-28T101500");
    expect(backup.tier).toBe("daily");
    expect(backup.directory).toBe(join(paths.backups, backup.id));
    // La taille est relue sur le disque : elle prouve que des octets existent.
    expect(backup.sizeBytes).toBeGreaterThan(0);

    expect(existsSync(join(backup.directory, "base.sql.gz"))).toBe(true);
    // Le SQL brut est un intermédiaire : il ne doit pas rester dans la sauvegarde.
    expect(existsSync(join(backup.directory, "base.sql"))).toBe(false);

    const manifest = JSON.parse(
      readFileSync(join(backup.directory, "manifest.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(manifest.id).toBe(backup.id);
    expect(manifest.database).toBe("bookforge");

    // Le dump passe par le conteneur : rien n'est exigé sur la machine hôte.
    const dump = calls.find((call) => call.args.includes("pg_dump"));
    expect(dump?.command).toBe("docker");
    expect(dump?.args).toContain("--dbname");
    expect(dump?.args).toContain("bookforge");
  });

  it("archive assets/ et exports/ en plus de la base", async () => {
    const report = await runBackupCreate(deps());
    const directory = report.backup?.directory ?? "";
    expect(existsSync(join(directory, "assets.tar"))).toBe(true);
    expect(existsSync(join(directory, "exports.tar"))).toBe(true);
  });

  it("REFUSE d'écraser une sauvegarde portant déjà le même identifiant", async () => {
    const first = await runBackupCreate(deps());
    expect(first.ok).toBe(true);
    const marker = join(first.backup?.directory ?? "", "manifest.json");
    const before = readFileSync(marker, "utf8");

    const second = await runBackupCreate(deps());
    expect(second.ok).toBe(false);
    expect(second.error).toMatch(/identifiant 2026-07-28T101500/);
    // La sauvegarde existante est intacte : refuser, ce n'est pas détruire.
    expect(readFileSync(marker, "utf8")).toBe(before);
  });

  it("NETTOIE le répertoire partiel quand le dump échoue", async () => {
    const { exec } = recordingExec({ dumpOk: false });
    const report = await runBackupCreate(deps({ exec }));

    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/dump PostgreSQL a échoué/);
    expect(report.error).toMatch(/connexion refusée/);
    // Aucun répertoire à moitié écrit ne doit subsister : il passerait plus tard pour
    // une sauvegarde valable et se laisserait « restaurer ».
    expect(existsSync(join(paths.backups, "2026-07-28T101500"))).toBe(false);
    expect((await runBackupList(deps())).entries).toHaveLength(0);
  });

  it("ne divulgue jamais le mot de passe de la base, ni dans le rapport ni à l'écran", async () => {
    const report = await runBackupCreate(deps());
    expect(JSON.stringify(report)).not.toMatch(/motdepasse/);
    expect(renderBackupReport(report, false)).not.toMatch(/motdepasse/);
  });
});

describe("bookforge backup — rotation 7 / 4 / 6 (docs/18 §2)", () => {
  it("purge les quotidiennes au-delà de sept et annonce ce qui a été supprimé", async () => {
    expect(rotationTier(NOW)).toBe("daily");
    const previous = dailyDatesBefore(NOW, 8).map(seedBackup);
    expect((await runBackupList(deps())).entries).toHaveLength(8);

    const report = await runBackupCreate(deps());
    expect(report.ok).toBe(true);

    // 8 anciennes + 1 nouvelle = 9 JOURS distincts ; la rétention quotidienne en garde 7.
    // Les deux plus anciens jours sortent du quota quotidien — mais la rétention
    // hebdomadaire rattrape le plus récent des deux comme représentant de sa semaine ISO.
    // C'est le comportement voulu : avant, le niveau « hebdomadaire » n'était attribué
    // qu'aux lundis, si bien qu'un utilisateur ne lançant jamais l'outil un lundi n'avait
    // JAMAIS de sauvegarde hebdomadaire.
    const remaining = (await runBackupList(deps())).entries.map((entry) => entry.id);
    expect(remaining[0]).toBe("2026-07-28T101500");
    expect(report.pruned).toContain(previous[previous.length - 1]);
    for (const id of report.pruned) expect(existsSync(join(paths.backups, id))).toBe(false);

    // Les 7 jours les plus récents sont TOUS conservés, sans exception.
    for (const id of [backupId(NOW), ...previous.slice(0, 6)]) {
      expect(remaining, `${id} aurait dû être conservé`).toContain(id);
    }
    expect(renderBackupReport(report, false)).toMatch(/PURGÉES PAR LA ROTATION/);
  });

  it("SEPT JOURS de quotidiennes, pas sept fichiers : se sauvegarder souvent ne détruit rien", async () => {
    // Régression du défaut le plus dangereux de la rotation : `backupsToPrune` faisait
    // `.slice(7)` sur le NOMBRE d'entrées. Huit `bookforge backup` lancés le même jour —
    // le réflexe exact d'un utilisateur prudent avant une opération risquée, et docs/18 §2
    // encourage la commande manuelle — purgeaient toute la semaine d'historique, ne
    // laissant que des sauvegardes prises APRÈS la corruption qu'on voulait annuler.
    const histoire = dailyDatesBefore(NOW, 5).map(seedBackup);

    // Huit sauvegardes dans la même journée, à des heures différentes.
    for (const heure of [9, 11, 12, 13, 14, 15, 16, 17]) {
      const instant = new Date(NOW.getTime());
      instant.setUTCHours(heure, 0, 0, 0);
      seedBackup(instant);
    }

    const report = await runBackupCreate(deps());
    expect(report.ok).toBe(true);

    const restants = (await runBackupList(deps())).entries.map((entry) => entry.id);
    for (const id of histoire) {
      expect(restants, `l'historique du ${id} a été détruit par les sauvegardes du jour`).toContain(
        id,
      );
    }
    const jours = new Set(restants.map((id) => id.slice(0, 10)));
    expect(jours.size).toBeGreaterThanOrEqual(6);
  });

  it("ne purge rien quand la conservation n'est pas dépassée", async () => {
    const report = await runBackupCreate(deps());
    expect(report.pruned).toEqual([]);
    expect(renderBackupReport(report, false)).toMatch(/aucune sauvegarde à purger/);
  });
});

describe("bookforge backup — la conservation vient de config.json (docs/18 §2)", () => {
  it("suit `keepDaily` réglé par l'utilisateur au lieu du 7/4/6 en dur", async () => {
    // Le bloc `backups` de la configuration existait depuis le lot 0 et n'était lu par
    // personne : régler `keepDaily` à 2 ne changeait strictement rien à la rotation.
    const anciennes = dailyDatesBefore(NOW, 4).map(seedBackup);

    const config = defaultConfig();
    config.backups.keepDaily = 2;
    config.backups.keepWeekly = 1;
    config.backups.keepMonthly = 1;
    const report = await runBackupCreate(deps({ config }));

    expect(report.ok).toBe(true);
    // Avec 7/4/6, aucune de ces quatre-là n'aurait bougé.
    expect(report.pruned.length).toBeGreaterThan(0);
    const restantes = (await runBackupList(deps())).entries.map((entry) => entry.id);
    expect(restantes).toContain("2026-07-28T101500");
    expect(restantes).toContain(anciennes[0]);
    expect(restantes.length).toBeLessThan(anciennes.length + 1);
  });

  it("sans configuration, garde le 7/4/6 du document", async () => {
    dailyDatesBefore(NOW, 4).map(seedBackup);
    const report = await runBackupCreate(deps());
    expect(report.pruned).toEqual([]);
  });
});

describe("bookforge backup --auto — la quotidienne (docs/18 §2)", () => {
  it("sauvegarde une fois, puis ne fait plus rien de la journée", async () => {
    const premier = await runBackupAuto(deps({ config: defaultConfig() }));
    expect(premier.status).toBe("creee");
    expect(renderDailyBackup(premier, false)).toMatch(/créée/);

    const { exec, calls } = recordingExec();
    const second = await runBackupAuto(
      deps({ exec, config: defaultConfig(), now: () => new Date("2026-07-28T22:00:00.000Z") }),
    );
    expect(second.status).toBe("deja-faite");
    expect(calls).toEqual([]);
    expect(renderDailyBackup(second, false)).toMatch(/déjà faite/);
  });

  it("obéit à `autoDaily: false` et le dit à l'écran", async () => {
    const config = defaultConfig();
    config.backups.autoDaily = false;
    const { exec, calls } = recordingExec();

    const report = await runBackupAuto(deps({ exec, config }));
    expect(report.status).toBe("desactivee");
    expect(calls).toEqual([]);
    expect(renderDailyBackup(report, false)).toMatch(/désactivée/);
  });

  it("un échec s'affiche comme un échec, sans mot de passe dans le message", async () => {
    const { exec } = recordingExec({ dumpOk: false });
    const report = await runBackupAuto(deps({ exec, config: defaultConfig() }));
    expect(report.status).toBe("echec");
    const rendu = renderDailyBackup(report, false);
    expect(rendu).toMatch(/ÉCHEC/);
    expect(rendu).not.toMatch(/motdepasse/);
  });
});

describe("bookforge backup --list", () => {
  it("le dit franchement quand il n'y a aucune sauvegarde", async () => {
    const report = await runBackupList(deps());
    expect(report.entries).toEqual([]);
    expect(report.root).toBe(paths.backups);
    const rendered = renderBackupList(report, false);
    expect(rendered).toMatch(/Aucune sauvegarde/);
    expect(rendered).toMatch(/bookforge backup/);
  });

  it("affiche la plus récente en premier, avec son niveau de rotation", async () => {
    for (const date of dailyDatesBefore(NOW, 3)) seedBackup(date);
    await runBackupCreate(deps());

    const report = await runBackupList(deps());
    const ids = report.entries.map((entry) => entry.id);
    expect(ids).toHaveLength(4);
    expect(ids[0]).toBe("2026-07-28T101500");
    expect([...ids]).toEqual([...ids].sort().reverse());
    expect(renderBackupList(report, false)).toMatch(/quotidienne/);
  });
});

/* ------------------------------------------------------------- bookforge restore */

describe("bookforge restore — garde-fou de confirmation (opération destructrice)", () => {
  it("sans --yes : annonce ce qui serait écrasé et NE FAIT RIEN", async () => {
    await runBackupCreate(deps());
    const { exec, calls } = recordingExec();

    const report = await runRestore(deps({ exec }), {
      id: "2026-07-28T101500",
      confirmed: false,
    });

    expect(report.ok).toBe(false);
    expect(report.applied).toBe(false);
    expect(report.error).toMatch(/--yes/);
    expect(report.wouldOverwrite.join(" ")).toMatch(/bookforge/);
    expect(report.wouldOverwrite).toHaveLength(3);
    // Preuve par l'absence : aucune commande n'a été lancée du tout.
    expect(calls).toEqual([]);
    // Et le contenu de la sauvegarde reste utilisable pour un futur essai.
    expect(existsSync(join(paths.backups, "2026-07-28T101500", "base.sql.gz"))).toBe(true);

    const rendered = renderRestoreReport(report, false);
    expect(rendered).toMatch(/DÉFINITIVEMENT écrasé/);
    expect(rendered).not.toMatch(/motdepasse/);
  });

  it("un identifiant inconnu liste les sauvegardes disponibles", async () => {
    await runBackupCreate(deps());
    const { exec, calls } = recordingExec();

    const report = await runRestore(deps({ exec }), { id: "2020-01-01T000000", confirmed: true });
    expect(report.ok).toBe(false);
    expect(report.applied).toBe(false);
    expect(report.error).toMatch(/Aucune sauvegarde « 2020-01-01T000000 »/);
    expect(report.error).toMatch(/2026-07-28T101500/);
    expect(calls).toEqual([]);
  });

  it("sans aucune sauvegarde, le dit au lieu de renvoyer une liste vide muette", async () => {
    const report = await runRestore(deps(), { id: "2026-07-28T101500", confirmed: true });
    expect(report.error).toMatch(/Disponibles : aucune/);
  });

  it("sans date, rappelle l'usage plutôt que de deviner", async () => {
    await runBackupCreate(deps());
    const report = await runRestore(deps(), { id: "", confirmed: true });
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/bookforge restore <date> --yes/);
  });
});

describe("bookforge restore — restauration effective (docs/18 §2 : « restore TESTÉ »)", () => {
  it("réinjecte le dump dans la base et remet assets/ et exports/", async () => {
    await runBackupCreate(deps());
    const { exec, calls } = recordingExec();

    const report = await runRestore(deps({ exec }), {
      id: "2026-07-28T101500",
      confirmed: true,
    });

    expect(report.ok).toBe(true);
    expect(report.applied).toBe(true);
    expect(report.resolved).toBe("2026-07-28T101500");
    expect(report.manifest?.database).toBe("bookforge");
    expect(report.restoredAssets).toBe(true);
    expect(report.restoredExports).toBe(true);

    // Le SQL réellement envoyé est celui qui avait été sauvegardé, décompressé.
    const psql = calls.find((call) => call.args.includes("psql"));
    expect(psql?.command).toBe("docker");
    expect(psql?.input).toBe(DUMP_SQL);
    expect(psql?.args).toContain("ON_ERROR_STOP=on");

    // Les archives sont extraites vers la racine de données, pas ailleurs.
    const extractions = calls.filter((call) => call.command === "tar" && call.args[0] === "-xf");
    expect(extractions.map((call) => call.args[3])).toEqual([paths.assets, paths.exports]);

    // Le SQL décompressé est un intermédiaire : il ne traîne pas sur le disque.
    expect(existsSync(join(paths.backups, "2026-07-28T101500", "restore.sql"))).toBe(false);
    expect(renderRestoreReport(report, false)).toMatch(/Restauration terminée/);
  });

  it("--no-files restaure la base seule et ne touche pas aux fichiers", async () => {
    await runBackupCreate(deps());
    const { exec, calls } = recordingExec();

    const report = await runRestore(deps({ exec }), {
      id: "2026-07-28T101500",
      confirmed: true,
      restoreFiles: false,
    });

    expect(report.ok).toBe(true);
    expect(report.restoredAssets).toBe(false);
    expect(calls.some((call) => call.command === "tar")).toBe(false);
  });

  it("un psql en échec ne se déguise pas en succès", async () => {
    await runBackupCreate(deps());
    const { exec } = recordingExec({ restoreOk: false });

    const report = await runRestore(deps({ exec }), {
      id: "2026-07-28T101500",
      confirmed: true,
    });
    expect(report.ok).toBe(false);
    expect(report.applied).toBe(false);
    expect(report.error).toMatch(/restauration a échoué/);
    expect(renderRestoreReport(report, false)).toMatch(/ÉCHEC/);
  });

  it("une date seule désigne la sauvegarde la plus récente de ce jour", async () => {
    await runBackupCreate(deps());
    await runBackupCreate(deps({ now: () => new Date("2026-07-28T18:00:00.000Z") }));
    const { exec } = recordingExec();

    const report = await runRestore(deps({ exec }), { id: "2026-07-28", confirmed: true });
    expect(report.ok).toBe(true);
    expect(report.resolved).toBe("2026-07-28T180000");
  });
});

describe("résolution de la date demandée", () => {
  const entries = [
    { id: "2026-07-28T180000", createdAt: new Date("2026-07-28T18:00:00.000Z") },
    { id: "2026-07-28T101500", createdAt: new Date("2026-07-28T10:15:00.000Z") },
    { id: "2026-07-27T101500", createdAt: new Date("2026-07-27T10:15:00.000Z") },
  ].map((entry) => ({
    ...entry,
    directory: join("backups", entry.id),
    sizeBytes: 1,
    tier: "daily" as const,
  }));

  it("accepte l'identifiant complet", () => {
    expect(resolveBackupId("2026-07-27T101500", entries)?.id).toBe("2026-07-27T101500");
  });

  it("accepte la date seule et choisit la plus récente du jour", () => {
    expect(resolveBackupId("2026-07-28", entries)?.id).toBe("2026-07-28T180000");
  });

  it("ne devine rien à partir d'une saisie qui n'est ni une date ni un identifiant", () => {
    expect(resolveBackupId("hier", entries)).toBeUndefined();
    expect(resolveBackupId("2026-07", entries)).toBeUndefined();
    expect(resolveBackupId("2026-07-26", entries)).toBeUndefined();
  });
});
