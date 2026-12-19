/**
 * Point d'entrée du CLI `bookforge` (docs/02 §5).
 * Commandes disponibles : `doctor`, `up`, `backup`, `restore`, `corbeille`, `secrets`, `smoke`,
 * `calibrate`, `help`, `version`. Une commande dont le code n'est pas encore écrit se
 * déclare ici avec son lot d'arrivée, pour que `bookforge help` ne mente jamais.
 */

import { parseArgs } from "node:util";
import { getRuntime, loadConfigFile, saveConfigFile } from "@bookforge/shared";
import {
  runBackupAuto,
  runBackupCreate,
  runBackupList,
  runRestore,
  type BackupDeps,
} from "./commands/backup";
import { runConfigSet, runConfigShow, type ConfigDeps } from "./commands/config";
import { runCorbeilleList, runPurge } from "./commands/corbeille";
import { realDoctorDeps, runDoctor } from "./commands/doctor";
import { runCalibrate } from "./commands/calibrate";
import { runEssai } from "./commands/essai";
import { runSecretsList, runSecretsSet } from "./commands/secrets";
import { runSmoke } from "./commands/smoke";
import { realUpDeps, runUp } from "./commands/up";
import {
  renderBackupList,
  renderBackupReport,
  renderConfigSet,
  renderConfigShow,
  renderDailyBackup,
  renderCorbeille,
  renderDoctorReport,
  renderPurge,
  renderRestoreReport,
  renderSecretsList,
  renderSecretsSet,
  renderSmokeReport,
} from "./lib/render";
import { readStdin } from "./lib/stdin";
import { repoRoot } from "./lib/repo";

const VERSION = "1.0.0";

interface CommandSpec {
  name: string;
  summary: string;
  /** Lot d'arrivée si la commande n'est pas encore disponible. */
  arrivesInLot?: number;
}

const COMMANDS: readonly CommandSpec[] = [
  { name: "doctor", summary: "vérifie l'état complet du système (prérequis, services, session)" },
  { name: "up", summary: "démarre tout : services, migrations, worker, studio, navigateur" },
  {
    name: "backup",
    summary:
      "sauvegarde base + assets + exports (--list pour la liste, --auto pour la quotidienne)",
  },
  { name: "restore", summary: "restaure une sauvegarde datée — destructeur, exige --yes" },
  {
    name: "corbeille",
    summary:
      "liste les livres archivés ; `corbeille --vider --yes` les efface DÉFINITIVEMENT " +
      "(sauvegarde préalable automatique)",
  },
  {
    name: "secrets",
    summary: "liste les clés déposées ; `secrets set <nom>` en dépose une (valeur sur stdin)",
  },
  {
    name: "config",
    summary:
      "affiche les réglages actifs ; `config set <clé> <valeur>` en modifie un " +
      "(ex. `config set llm.mode claude-max`)",
  },
  { name: "smoke", summary: "test d'intégration de la passerelle (--real consomme du quota)" },
  {
    name: "calibrate",
    summary:
      "étalonne les juges sur des livres exemples (--lang fr|en ; --pieges ; --real --pieges --plafond 100 : plafond en dollars obligatoire, un appel de juge réserve environ 66 $ au pire)",
  },
  {
    name: "essai",
    summary:
      "réécrit 3 passages d'un dossier d'essai et les fait juger (simulé ; --reel --plafond <$> pour de vrai)",
  },
];

function renderHelp(): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  const lines = [
    "",
    "  bookforge — usine locale de production de livres",
    "",
    "  Usage : pnpm bookforge <commande> [options]",
    "",
    "  Commandes :",
    ...COMMANDS.map((c) => {
      const suffix =
        c.arrivesInLot === undefined ? "" : `  (indisponible — arrive au lot ${c.arrivesInLot})`;
      return `    ${c.name.padEnd(width)}  ${c.summary}${suffix}`;
    }),
    "",
    "  Options :",
    "    --json      sortie machine (doctor)",
    "    --list      liste les sauvegardes existantes (backup)",
    "    --auto      backup : sauvegarde quotidienne, sans effet si le jour est déjà couvert",
    "    --yes       confirme une opération destructrice (restore, corbeille --vider) — alias --oui",
    "    --vider     vide la corbeille : efface définitivement les livres archivés",
    "    --no-files  restaure la base seule, sans assets/ ni exports/ (restore)",
    "    --real      smoke : UN appel réel via Claude Max — CONSOMME DU QUOTA, jamais en CI",
    "    --no-color  désactive les couleurs",
    "    --help      cette aide",
    "    --version   version de l'outil",
    "",
  ];
  return lines.join("\n");
}

export async function main(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: false,
    options: {
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
      version: { type: "boolean", default: false },
      real: { type: "boolean", default: false },
      list: { type: "boolean", default: false },
      auto: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
      oui: { type: "boolean", default: false },
      vider: { type: "boolean", default: false },
      // `calibrate --lang en` (docs/12 §2) : `runCalibrate` acceptait la locale depuis le
      // lot 4, mais aucun drapeau ne la lui passait — l'étalonnage anglais était
      // inatteignable en ligne de commande (relecture lot 7, I6).
      lang: { type: "string" },
      // `essai` : un vrai appel exige --reel ET --plafond (dollars).
      reel: { type: "boolean", default: false },
      plafond: { type: "string" },
      // `calibrate --pieges` : le livre piégé, au lieu de l'étalonnage.
      pieges: { type: "boolean", default: false },
    },
  });

  const command = positionals[0] ?? (values.help ? "help" : "");

  if (values.version === true) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (command === "" || command === "help" || values.help === true) {
    process.stdout.write(renderHelp());
    return command === "" && values.help !== true ? 1 : 0;
  }

  const known = COMMANDS.find((c) => c.name === command);
  if (!known) {
    process.stderr.write(`\n  Commande inconnue : « ${command} ».\n${renderHelp()}`);
    return 1;
  }
  if (known.arrivesInLot !== undefined) {
    process.stderr.write(
      `\n  La commande « ${command} » n'est pas encore implémentée (arrive au lot ${known.arrivesInLot}).\n\n`,
    );
    return 1;
  }

  const { paths, config } = getRuntime({ reload: true });

  if (command === "doctor") {
    const report = await runDoctor(realDoctorDeps(paths, config), { repoRoot: repoRoot() });
    if (values.json === true) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(renderDoctorReport(report));
    }
    return report.ok ? 0 : 1;
  }

  if (command === "config") {
    const fichier = paths.configFile;
    const deps: ConfigDeps = {
      fichier,
      // Rechargé depuis le disque à chaque appel : `getRuntime` a déjà la configuration,
      // mais s'appuyer dessus ferait écrire une valeur lue avant la commande précédente.
      charger: () => loadConfigFile(fichier),
      ecrire: (config) => saveConfigFile(fichier, config),
    };

    if (positionals[1] === "set") {
      const [, , cle, ...reste] = positionals;
      // La valeur peut contenir des espaces (`config set defaults.locales "fr, en"`) : on
      // rejoint le reste plutôt que de ne prendre que le premier mot et d'écrire « fr, »
      // sans rien dire.
      const valeur = reste.join(" ");
      if (cle === undefined || cle === "" || valeur === "") {
        process.stderr.write("\n  Usage : pnpm bookforge config set <clé> <valeur>\n\n");
        return 1;
      }
      const report = runConfigSet(deps, cle, valeur);
      process.stdout.write(renderConfigSet(report));
      return report.ok ? 0 : 1;
    }
    if (positionals[1] !== undefined) {
      process.stderr.write(
        `\n  Sous-commande inconnue : « ${positionals[1]} ». Attendu : bookforge config [set <clé> <valeur>].\n\n`,
      );
      return 1;
    }
    process.stdout.write(renderConfigShow(runConfigShow(deps)));
    return 0;
  }

  if (command === "smoke") {
    const real = values.real === true;
    const report = await runSmoke({ real });
    process.stdout.write(renderSmokeReport(report));
    return report.ok ? 0 : 1;
  }

  if (command === "calibrate") {
    const lang = typeof values.lang === "string" ? values.lang : "fr";
    if (lang !== "fr" && lang !== "en") {
      process.stdout.write(`  Langue « ${lang} » inconnue : utilisez --lang fr ou --lang en.\n`);
      return 1;
    }
    return runCalibrate({
      real: values.real === true,
      locale: lang,
      pieges: values.pieges === true,
      ...(typeof values.plafond === "string" ? { plafond: Number(values.plafond) } : {}),
    });
  }

  if (command === "essai") {
    const dossier = positionals[1];
    if (dossier === undefined || dossier === "") {
      process.stderr.write(
        "\n  Usage : pnpm bookforge essai <dossier> [--reel --plafond <dollars>]\n\n",
      );
      return 1;
    }
    const plafond = typeof values.plafond === "string" ? Number(values.plafond) : undefined;
    if (plafond !== undefined && !Number.isFinite(plafond)) {
      process.stderr.write("\n  Le plafond doit être un nombre de dollars (ex. --plafond 2).\n\n");
      return 1;
    }
    return (await runEssai({ dossier, reel: values.reel === true, plafond })).code;
  }

  if (command === "secrets") {
    // `secrets set <nom>` : la valeur arrive sur l'entrée standard, JAMAIS en argument —
    // un argument resterait dans l'historique du shell et dans la liste des processus.
    if (positionals[1] === "set") {
      const name = positionals[2] ?? "";
      if (name === "") {
        process.stderr.write("\n  Usage : pnpm bookforge secrets set <nom> < cle.txt\n\n");
        return 1;
      }
      const value = await readStdin();
      if (value === undefined) {
        process.stderr.write(
          "\n  Aucune valeur reçue sur l'entrée standard.\n" +
            `  Usage : pnpm bookforge secrets set ${name} < cle.txt\n` +
            "  (la valeur n'est jamais passée en argument : elle resterait dans l'historique du shell)\n\n",
        );
        return 1;
      }
      const report = runSecretsSet({ paths }, { name, value });
      process.stdout.write(renderSecretsSet(report));
      return report.ok ? 0 : 1;
    }
    if (positionals[1] !== undefined) {
      process.stderr.write(
        `\n  Sous-commande inconnue : « ${positionals[1]} ». Attendu : bookforge secrets [set <nom>].\n\n`,
      );
      return 1;
    }
    const report = runSecretsList({ paths });
    process.stdout.write(renderSecretsList(report));
    return report.ok ? 0 : 1;
  }

  if (command === "up") {
    const root = repoRoot();
    const result = await runUp(realUpDeps(root, paths, config));
    for (const step of result.steps) {
      const marker = step.status === "ok" ? "OK" : step.status === "skipped" ? "IGNORÉE" : "ÉCHEC";
      process.stdout.write(`  [${marker}] ${step.label} — ${step.detail}\n`);
    }
    if (!result.ok) {
      process.stdout.write("\n  Démarrage incomplet : lancer `pnpm bookforge doctor`.\n");
    }
    return result.ok ? 0 : 1;
  }

  if (command === "corbeille") {
    const root = repoRoot();
    // Import paresseux, comme pour `backup` : `@bookforge/db` tire le client Prisma.
    const { createPrismaClient, databaseUrl, createBackup, listerLaCorbeille, purgerLaCorbeille } =
      await import("@bookforge/db");
    const prisma = createPrismaClient();
    try {
      if (values.vider !== true) {
        const rapport = await runCorbeilleList({ lister: () => listerLaCorbeille(prisma) });
        process.stdout.write(renderCorbeille(rapport));
        return 0;
      }
      const rapport = await runPurge(
        {
          lister: () => listerLaCorbeille(prisma),
          purger: () =>
            purgerLaCorbeille({
              prisma,
              paths,
              confirme: true,
              /**
               * La sauvegarde préalable EXIGÉE par docs/18 §4, et c'est la vraie : le même
               * `createBackup` que `bookforge backup`, pas un doublon qui divergerait.
               */
              sauvegarde: () => createBackup({ paths, databaseUrl: databaseUrl(), repoRoot: root }),
            }),
        },
        // Confirmation EXPLICITE, jamais déduite — même règle que `restore`.
        { confirmed: values.yes === true || values.oui === true },
      );
      process.stdout.write(renderPurge(rapport));
      return rapport.ok ? 0 : 1;
    } finally {
      await prisma.$disconnect();
    }
  }

  if (command === "backup" || command === "restore") {
    const root = repoRoot();

    // `--list` ne touche à rien et n'a besoin d'aucune base : on ne réclame pas
    // DATABASE_URL pour afficher un inventaire de fichiers.
    if (command === "backup" && values.list === true) {
      const report = await runBackupList({ paths, databaseUrl: "", repoRoot: root });
      process.stdout.write(renderBackupList(report));
      return 0;
    }

    // Import paresseux : `@bookforge/db` charge le client Prisma, inutile pour `doctor`.
    const { databaseUrl } = await import("@bookforge/db");
    // `config` porte `autoDaily` et la conservation `keepDaily`/`keepWeekly`/`keepMonthly`
    // (docs/18 §2) : sans lui, ces réglages restaient décoratifs.
    const deps: BackupDeps = { paths, databaseUrl: databaseUrl(), repoRoot: root, config };

    if (command === "backup") {
      // `--auto` : la quotidienne. Sans effet si le jour est déjà couvert — c'est la même
      // fonction que celle branchée au démarrage, pas une seconde implémentation.
      if (values.auto === true) {
        const report = await runBackupAuto(deps);
        process.stdout.write(renderDailyBackup(report));
        return report.status === "echec" ? 1 : 0;
      }
      const report = await runBackupCreate(deps);
      process.stdout.write(renderBackupReport(report));
      return report.ok ? 0 : 1;
    }

    const report = await runRestore(deps, {
      id: positionals[1] ?? "",
      // Confirmation EXPLICITE, jamais déduite : sans elle, rien n'est détruit.
      confirmed: values.yes === true || values.oui === true,
      restoreFiles: values["no-files"] === true ? false : undefined,
    });
    process.stdout.write(renderRestoreReport(report));
    return report.ok ? 0 : 1;
  }

  return 1;
}

export { renderHelp, COMMANDS };
