/**
 * La sauvegarde QUOTIDIENNE AUTOMATIQUE — docs/18 §2 (« quotidien automatique, au premier
 * démarrage du jour »), docs/16 §1.
 *
 * Tout s'exécute pour de vrai dans un `mkdtemp` : arborescence, jeton de journée,
 * compression, manifeste, rotation. Seuls `docker`/`pg_dump`/`tar` sont doublés — aucun
 * conteneur, aucun PostgreSQL, et surtout AUCUNE écriture hors du répertoire temporaire :
 * ce chantier touche les fichiers de l'utilisateur (docs/18 §2).
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPaths, defaultConfig, type BookForgePaths } from "@bookforge/shared";
import {
  DEFAULT_RETENTION,
  backupId,
  listBackups,
  retentionFromConfig,
  rotationTier,
  runDailyBackup,
  type RunCommand,
} from "./backup";

/** URL de test — aucun secret réel (docs/18 §1). */
const DATABASE_URL = "postgresql://bookforge:motdepasse@localhost:5433/bookforge";
const DUMP_SQL = '-- BookForge\nDROP TABLE IF EXISTS "Book";\n';
/** Mardi 28 juillet 2026, 10 h 15 UTC. */
const NOW = new Date("2026-07-28T10:15:00.000Z");

let dir: string;
let paths: BookForgePaths;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bookforge-quotidienne-"));
  paths = createPaths(join(dir, "data"));
  paths.ensureBaseDirs();
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/* ------------------------------------------------------------------- doublures */

function recordingExec(behaviour: { dumpOk?: boolean } = {}): {
  exec: RunCommand;
  calls: string[];
} {
  const calls: string[] = [];
  const exec: RunCommand = async (command, args, options) => {
    calls.push(`${command} ${args.join(" ")}`);
    if (command === "tar") {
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
    return { ok: true, stdout: "", stderr: "" };
  };
  return { exec, calls };
}

const CONTENU_FACTICE = "contenu";

/** Sauvegarde déjà présente sur le disque, manifeste valide compris. */
function seedBackup(date: Date): string {
  const id = backupId(date);
  const directory = join(paths.backups, id);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "base.sql.gz"), CONTENU_FACTICE, "utf8");
  writeFileSync(
    join(directory, "manifest.json"),
    JSON.stringify({
      id,
      createdAt: date.toISOString(),
      database: "bookforge",
      tier: rotationTier(date),
      files: { dump: "base.sql.gz" },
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

function options(overrides: Record<string, unknown> = {}): Parameters<typeof runDailyBackup>[0] {
  return {
    paths,
    databaseUrl: DATABASE_URL,
    repoRoot: join(dir, "repo"),
    now: NOW,
    exec: recordingExec().exec,
    config: defaultConfig(),
    // Mesure de disque DÉTERMINISTE : la suite ne doit pas dépendre du remplissage réel
    // de la machine qui la lance. Les deux tests du garde-fou la surchargent.
    freeDiskGb: async () => 100,
    ...overrides,
  };
}

/* ---------------------------------------------------------------------- tests */

describe("sauvegarde quotidienne automatique (docs/18 §2)", () => {
  it("crée la sauvegarde du jour quand il n'y en a aucune", async () => {
    const { exec, calls } = recordingExec();
    const rapport = await runDailyBackup(options({ exec }));

    expect(rapport.status).toBe("creee");
    expect(rapport.day).toBe("2026-07-28");
    expect(rapport.id).toBe("2026-07-28T101500");
    expect(existsSync(join(paths.backups, "2026-07-28T101500", "manifest.json"))).toBe(true);
    expect(calls.some((call) => call.includes("pg_dump"))).toBe(true);
  });

  it("ne recommence pas dans la même journée — « au PREMIER démarrage du jour »", async () => {
    const premier = await runDailyBackup(options());
    expect(premier.status).toBe("creee");

    // Redémarrage deux heures plus tard : rien ne doit être relancé.
    const { exec, calls } = recordingExec();
    const second = await runDailyBackup(
      options({ exec, now: new Date("2026-07-28T12:30:00.000Z") }),
    );

    expect(second.status).toBe("deja-faite");
    expect(second.id).toBe("2026-07-28T101500");
    // Preuve par l'absence : aucune commande n'a été lancée du tout.
    expect(calls).toEqual([]);
    expect((await listBackups(paths)).map((entry) => entry.id)).toEqual(["2026-07-28T101500"]);
  });

  it("une sauvegarde MANUELLE du jour tient lieu de quotidienne", async () => {
    // docs/18 §2 veut une sauvegarde par jour, pas une sauvegarde automatique en plus de
    // celles que l'utilisateur a lancées lui-même une heure plus tôt.
    seedBackup(new Date("2026-07-28T08:00:00.000Z"));
    const { exec, calls } = recordingExec();

    const rapport = await runDailyBackup(options({ exec }));
    expect(rapport.status).toBe("deja-faite");
    expect(rapport.id).toBe("2026-07-28T080000");
    expect(calls).toEqual([]);
  });

  it("repart le lendemain : la sauvegarde de la veille ne vaut pas pour aujourd'hui", async () => {
    seedBackup(new Date("2026-07-27T10:15:00.000Z"));
    const rapport = await runDailyBackup(options());
    expect(rapport.status).toBe("creee");
    expect(rapport.id).toBe("2026-07-28T101500");
  });

  it("`autoDaily: false` ne lance RIEN — le réglage est enfin lu", async () => {
    const config = defaultConfig();
    config.backups.autoDaily = false;
    const { exec, calls } = recordingExec();

    const rapport = await runDailyBackup(options({ exec, config }));
    expect(rapport.status).toBe("desactivee");
    expect(calls).toEqual([]);
    expect(await listBackups(paths)).toEqual([]);
  });

  it("applique la conservation RÉGLÉE, pas 7/4/6 en dur", async () => {
    // `keepDaily`/`keepWeekly`/`keepMonthly` existaient dans `config.json` depuis le lot 0
    // et n'étaient lus par personne : régler 30 ou 2 ne changeait strictement rien.
    const config = defaultConfig();
    config.backups.keepDaily = 1;
    config.backups.keepWeekly = 1;
    config.backups.keepMonthly = 1;

    const anciennes = [
      seedBackup(new Date("2026-07-20T10:00:00.000Z")),
      seedBackup(new Date("2026-07-14T10:00:00.000Z")),
      seedBackup(new Date("2026-06-10T10:00:00.000Z")),
    ];

    const rapport = await runDailyBackup(options({ config }));
    expect(rapport.status).toBe("creee");
    expect(rapport.pruned.length).toBeGreaterThan(0);

    const restantes = (await listBackups(paths)).map((entry) => entry.id);
    expect(restantes).toContain("2026-07-28T101500");
    // Avec 7/4/6 (les valeurs en dur), aucune de ces trois n'aurait été purgée.
    expect(restantes.length).toBeLessThan(anciennes.length + 1);
  });

  it("REFUSE de sauvegarder quand il ne reste presque plus de disque (docs/18 §3)", async () => {
    // C'est l'automatisation qui rend ce garde-fou indispensable : une sauvegarde par jour,
    // dump complet + archive intégrale des assets, personne ne l'ayant demandée — sur un
    // disque à bout, cela remplit les derniers gigaoctets pendant la nuit et rend la
    // machine inutilisable, pour PROTÉGER des données.
    const { exec, calls } = recordingExec();
    const rapport = await runDailyBackup(options({ exec, freeDiskGb: async () => 2.5 }));

    expect(rapport.status).toBe("echec");
    expect(rapport.error).toMatch(/2,5 Go|2\.5 Go/);
    expect(rapport.error).toMatch(/keepDaily/);
    expect(calls).toEqual([]);
    expect(await listBackups(paths)).toEqual([]);
  });

  it("un espace disque NON MESURABLE ne bloque pas la sauvegarde", async () => {
    // Un volume exotique qui ne répond pas à `statfs` ne doit pas priver l'utilisateur de
    // ses sauvegardes : on ne bloque que sur une mesure qui dit franchement « c'est plein ».
    const rapport = await runDailyBackup(options({ freeDiskGb: async () => undefined }));
    expect(rapport.status).toBe("creee");
  });

  it("un dump en échec est RENDU, jamais levé : le démarrage doit continuer", async () => {
    const { exec } = recordingExec({ dumpOk: false });
    const rapport = await runDailyBackup(options({ exec }));

    expect(rapport.status).toBe("echec");
    expect(rapport.error).toMatch(/dump PostgreSQL a échoué/);
    expect(rapport.error).toMatch(/connexion refusée/);
    // Aucun répertoire à moitié écrit ne subsiste (il passerait pour restaurable).
    expect(await listBackups(paths)).toEqual([]);
  });

  it("un échec ne consomme pas la journée : la tentative suivante REPART", async () => {
    // Sinon un `pg_dump` en échec à 8 h interdisait toute sauvegarde jusqu'au lendemain,
    // et l'échec se transformait en absence silencieuse de sauvegarde.
    const rate = await runDailyBackup(options({ exec: recordingExec({ dumpOk: false }).exec }));
    expect(rate.status).toBe("echec");

    const reussi = await runDailyBackup(options({ now: new Date("2026-07-28T11:00:00.000Z") }));
    expect(reussi.status).toBe("creee");
    expect(reussi.id).toBe("2026-07-28T110000");
  });

  it("deux démarrages SIMULTANÉS ne produisent qu'une seule sauvegarde", async () => {
    // `bookforge up` démarre le worker et le studio ensemble : sans jeton atomique, tous
    // deux voyaient un dossier vide et lançaient chacun un dump complet plus une archive
    // intégrale des assets — sur un disque dont docs/18 §3 surveille les 5 derniers Go.
    const premier = recordingExec();
    const second = recordingExec();
    const [a, b] = await Promise.all([
      runDailyBackup(options({ exec: premier.exec })),
      runDailyBackup(options({ exec: second.exec, now: new Date("2026-07-28T10:15:01.000Z") })),
    ]);

    const statuts = [a.status, b.status].sort();
    expect(statuts).toEqual(["creee", "deja-faite"]);
    expect(await listBackups(paths)).toHaveLength(1);
    const dumps = [...premier.calls, ...second.calls].filter((call) => call.includes("pg_dump"));
    expect(dumps).toHaveLength(1);
  });

  it("ne laisse pas traîner les jetons des jours passés", async () => {
    await runDailyBackup(options());
    await runDailyBackup(options({ now: new Date("2026-07-29T09:00:00.000Z") }));

    const jetons = readdirSync(paths.backups).filter((name) => name.startsWith(".quotidienne-"));
    expect(jetons).toEqual([".quotidienne-2026-07-29"]);
    // Et le jeton n'est jamais confondu avec une sauvegarde (il n'a pas de manifeste).
    expect((await listBackups(paths)).map((entry) => entry.id)).toEqual([
      "2026-07-29T090000",
      "2026-07-28T101500",
    ]);
  });
});

describe("conservation lue depuis la configuration", () => {
  it("reprend les valeurs du document quand aucune configuration n'est fournie", () => {
    expect(retentionFromConfig(undefined)).toEqual(DEFAULT_RETENTION);
    expect(DEFAULT_RETENTION).toEqual({ daily: 7, weekly: 4, monthly: 6 });
  });

  it("suit `config.backups.keep*` quand l'utilisateur les a réglés", () => {
    const config = defaultConfig();
    config.backups.keepDaily = 30;
    config.backups.keepWeekly = 8;
    config.backups.keepMonthly = 12;
    expect(retentionFromConfig(config)).toEqual({ daily: 30, weekly: 8, monthly: 12 });
  });
});

/**
 * LE JETON ORPHELIN — la panne que le jeton de journée introduit lui-même.
 *
 * Le jeton se pose AVANT le dump et ne tombe qu'aux deux issues connues : la réussite le
 * remplace par une vraie sauvegarde, l'échec le retire. Reste une troisième issue, qui
 * n'appartient à personne : la machine s'éteint, le processus est tué, l'onduleur lâche. Le
 * jeton survit alors sans sauvegarde derrière lui, et toutes les tentatives suivantes de la
 * journée voient `EEXIST` et se retirent poliment.
 *
 * Le résultat est le pire des trois : le rapport annonce « déjà faite », et il n'y a rien.
 */
describe("jeton de journée resté seul après une coupure", () => {
  const jeton = (jour: string): string => join(paths.backups, `.quotidienne-${jour}`);

  it("reprend la journée quand le jeton est vieux et qu'aucune sauvegarde n'existe", async () => {
    // Le processus de 2 h du matin a posé son jeton puis n'est jamais revenu.
    writeFileSync(jeton("2026-07-28"), "2026-07-28T02:00:00.000Z\n", "utf8");

    const rapport = await runDailyBackup(options());

    expect(rapport.status, rapport.error ?? "").toBe("creee");
    expect((await listBackups(paths)).map((entry) => entry.id)).toEqual(["2026-07-28T101500"]);
  });

  it("laisse la main quand le jeton est RÉCENT : un autre processus travaille", async () => {
    // Deux minutes plus tôt : `bookforge up` a lancé le worker et le studio ensemble, et
    // l'un des deux est en plein `pg_dump`. Reprendre ici lancerait un second dump complet
    // sur le même disque — exactement ce que le jeton sert à empêcher.
    writeFileSync(jeton("2026-07-28"), "2026-07-28T10:13:00.000Z\n", "utf8");

    const rapport = await runDailyBackup(options());

    expect(rapport.status).toBe("deja-faite");
    expect(await listBackups(paths)).toEqual([]);
  });

  it("un jeton illisible ne fige pas la journée", async () => {
    // Écriture interrompue au milieu : le fichier existe, sa date ne veut rien dire. Sans
    // date exploitable, le seul choix sûr est de considérer la tentative comme perdue —
    // l'inverse condamnerait la journée sur un fichier vide de deux octets.
    writeFileSync(jeton("2026-07-28"), "", "utf8");

    const rapport = await runDailyBackup(options());

    expect(rapport.status, rapport.error ?? "").toBe("creee");
  });
});
