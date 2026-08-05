/**
 * Point d'entrée du CLI `bookforge` (docs/02 §5).
 * Commandes disponibles : `doctor`, `up`, `backup`, `restore`, `smoke`, `help`, `version`.
 * Les commandes des lots suivants (`calibrate`) sont déclarées ici avec leur lot d'arrivée,
 * pour que `bookforge help` ne mente jamais.
 */

import { parseArgs } from "node:util";
import { getRuntime } from "@bookforge/shared";
import { runBackupCreate, runBackupList, runRestore, type BackupDeps } from "./commands/backup";
import { realDoctorDeps, runDoctor } from "./commands/doctor";
import { runCalibrate } from "./commands/calibrate";
import { runSmoke } from "./commands/smoke";
import { realUpDeps, runUp } from "./commands/up";
import {
  renderBackupList,
  renderBackupReport,
  renderDoctorReport,
  renderRestoreReport,
  renderSmokeReport,
} from "./lib/render";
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
  { name: "backup", summary: "sauvegarde base + assets + exports (--list pour la liste)" },
  { name: "restore", summary: "restaure une sauvegarde datée — destructeur, exige --yes" },
  { name: "smoke", summary: "test d'intégration de la passerelle (--real consomme du quota)" },
  {
    name: "calibrate",
    summary: "étalonne les juges sur des livres exemples (--lang fr|en ; --real consomme du quota)",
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
    "    --yes       confirme une opération destructrice (restore) — alias --oui",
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
      yes: { type: "boolean", default: false },
      oui: { type: "boolean", default: false },
      // `calibrate --lang en` (docs/12 §2) : `runCalibrate` acceptait la locale depuis le
      // lot 4, mais aucun drapeau ne la lui passait — l'étalonnage anglais était
      // inatteignable en ligne de commande (relecture lot 7, I6).
      lang: { type: "string" },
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
    return runCalibrate({ real: values.real === true, locale: lang });
  }

  if (command === "up") {
    const root = repoRoot();
    const result = await runUp(realUpDeps(root, paths));
    for (const step of result.steps) {
      const marker = step.status === "ok" ? "OK" : step.status === "skipped" ? "IGNORÉE" : "ÉCHEC";
      process.stdout.write(`  [${marker}] ${step.label} — ${step.detail}\n`);
    }
    if (!result.ok) {
      process.stdout.write("\n  Démarrage incomplet : lancer `pnpm bookforge doctor`.\n");
    }
    return result.ok ? 0 : 1;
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
    const deps: BackupDeps = { paths, databaseUrl: databaseUrl(), repoRoot: root };

    if (command === "backup") {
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
