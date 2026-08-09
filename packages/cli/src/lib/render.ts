/**
 * Rendu terminal : tableaux du doctor et des sauvegardes, couleurs, largeurs.
 * Sans dépendance externe.
 */

import type { DailyBackupReport } from "@bookforge/db/backup";
import type {
  BackupCreateReport,
  BackupListReport,
  BackupSummary,
  RestoreReport,
} from "../commands/backup";
import type { CheckResult, CheckStatus, DoctorReport } from "../commands/doctor";
import type { SecretsListReport, SecretsSetReport } from "../commands/secrets";
import { afficher, type ConfigSetReport, type ConfigShowReport } from "../commands/config";
import type { SmokeReport } from "../commands/smoke";

const ESC = `${String.fromCharCode(27)}[`;

const ANSI = {
  reset: `${ESC}0m`,
  bold: `${ESC}1m`,
  dim: `${ESC}2m`,
  green: `${ESC}32m`,
  red: `${ESC}31m`,
  yellow: `${ESC}33m`,
  gray: `${ESC}90m`,
} as const;

const ANSI_PATTERN = /\[[0-9;]*m/g;

export function colorsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NO_COLOR) return false;
  if (env.FORCE_COLOR) return true;
  return Boolean(process.stdout.isTTY);
}

function paint(text: string, color: keyof typeof ANSI, enabled: boolean): string {
  return enabled ? `${ANSI[color]}${text}${ANSI.reset}` : text;
}

/** Pictogramme + couleur par statut. Le texte reste lisible sans couleur. */
export const STATUS_GLYPH: Record<CheckStatus, { glyph: string; color: keyof typeof ANSI }> = {
  ok: { glyph: "OK", color: "green" },
  warn: { glyph: "ATT", color: "yellow" },
  fail: { glyph: "ÉCHEC", color: "red" },
  skip: { glyph: "N/A", color: "gray" },
};

/** Largeur d'affichage approchée (séquences ANSI exclues). */
export function displayWidth(text: string): number {
  return [...text.replace(ANSI_PATTERN, "")].length;
}

function pad(text: string, width: number): string {
  const missing = width - displayWidth(text);
  return missing > 0 ? text + " ".repeat(missing) : text;
}

export function renderCheckLine(check: CheckResult, labelWidth: number, colors: boolean): string {
  const { glyph, color } = STATUS_GLYPH[check.status];
  const status = paint(pad(glyph, 5), color, colors);
  const label = pad(check.label, labelWidth);
  const detail = paint(check.detail, "dim", colors);
  return `  ${status}  ${label}  ${detail}`;
}

/** Tableau complet — c'est la sortie de `bookforge doctor`. */
export function renderDoctorReport(report: DoctorReport, colors = colorsEnabled()): string {
  const lines: string[] = [];
  const labelWidth = Math.min(46, Math.max(...report.checks.map((c) => displayWidth(c.label)), 20));

  lines.push("");
  lines.push(paint("  BookForge — état du système", "bold", colors));
  lines.push(paint(`  racine des données : ${report.dataRoot}`, "dim", colors));
  lines.push(paint(`  passerelle LLM : ${report.llmMode}`, "dim", colors));
  lines.push("");

  const categories = [...new Set(report.checks.map((c) => c.category))];
  for (const category of categories) {
    lines.push(paint(`  ${category.toUpperCase()}`, "bold", colors));
    for (const check of report.checks.filter((c) => c.category === category)) {
      lines.push(renderCheckLine(check, labelWidth, colors));
    }
    lines.push("");
  }

  const toFix = report.checks.filter((c) => c.fix && c.status !== "ok" && c.status !== "skip");
  if (toFix.length > 0) {
    lines.push(paint("  À FAIRE", "bold", colors));
    for (const check of toFix) {
      const marker = paint("•", check.status === "fail" ? "red" : "yellow", colors);
      lines.push(`  ${marker} ${check.label} → ${check.fix}`);
    }
    lines.push("");
  }

  const verdict = report.ok
    ? paint(
        report.warnings > 0
          ? `PRÊT (avec ${report.warnings} avertissement${report.warnings > 1 ? "s" : ""})`
          : "PRÊT",
        "green",
        colors,
      )
    : paint(`NON PRÊT — ${report.failures} vérification(s) en échec`, "red", colors);
  lines.push(`  Verdict : ${verdict}   ${paint(`(${report.durationMs} ms)`, "dim", colors)}`);
  lines.push("");

  return lines.join("\n");
}

/* ------------------------------------------------- sauvegardes (docs/18 §2) */

const BYTE_UNITS = ["o", "Ko", "Mo", "Go", "To"] as const;

/** Taille lisible, à la française : `12,4 Mo`. */
export function formatBytes(bytes: number): string {
  let value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rendered = unit === 0 ? String(Math.round(value)) : value.toFixed(1).replace(".", ",");
  return `${rendered} ${BYTE_UNITS[unit] ?? "o"}`;
}

/** Horodatage d'une sauvegarde : `2026-07-27 10:15:00 UTC` (les identifiants sont UTC). */
export function formatBackupDate(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

/** Niveau de rotation en toutes lettres. */
export const TIER_LABEL: Record<BackupSummary["tier"], string> = {
  daily: "quotidienne",
  weekly: "hebdomadaire",
  monthly: "mensuelle",
};

/** Rappel de la règle de conservation (docs/18 §2). */
const ROTATION_RULE = "conservation : 7 quotidiennes, 4 hebdomadaires, 6 mensuelles";

/** Petit tableau « libellé → valeur », aligné. */
function renderPairs(
  pairs: readonly (readonly [string, string])[],
  colors: boolean,
): readonly string[] {
  const width = Math.max(...pairs.map(([key]) => displayWidth(key)), 0);
  return pairs.map(([key, value]) => `  ${paint(pad(key, width), "dim", colors)}   ${value}`);
}

function renderFailure(title: string, message: string, colors: boolean): string {
  return [
    "",
    paint(`  BookForge — ${title}`, "bold", colors),
    "",
    `  ${paint("ÉCHEC", "red", colors)}  ${message}`,
    "",
  ].join("\n");
}

/** Sortie de `bookforge backup`. */
export function renderBackupReport(report: BackupCreateReport, colors = colorsEnabled()): string {
  if (!report.ok || !report.backup) {
    return renderFailure("sauvegarde", report.error ?? "sauvegarde impossible", colors);
  }
  const backup = report.backup;
  const lines: string[] = ["", paint("  BookForge — sauvegarde", "bold", colors), ""];
  lines.push(
    ...renderPairs(
      [
        ["identifiant", backup.id],
        ["date", formatBackupDate(backup.createdAt)],
        ["emplacement", backup.directory],
        ["taille", formatBytes(backup.sizeBytes)],
        ["rotation", `${TIER_LABEL[backup.tier]} (${ROTATION_RULE})`],
      ],
      colors,
    ),
  );
  lines.push("");

  if (report.pruned.length > 0) {
    lines.push(paint(`  PURGÉES PAR LA ROTATION (${report.pruned.length})`, "bold", colors));
    for (const id of report.pruned) {
      lines.push(`  ${paint("•", "yellow", colors)} ${id}`);
    }
  } else {
    lines.push(paint("  Rotation : aucune sauvegarde à purger.", "dim", colors));
  }
  lines.push("");
  lines.push(`  ${paint("Sauvegarde terminée.", "green", colors)}`);
  lines.push("");
  return lines.join("\n");
}

/** Sortie de `bookforge backup --list`. */
export function renderBackupList(report: BackupListReport, colors = colorsEnabled()): string {
  const lines: string[] = ["", paint("  BookForge — sauvegardes", "bold", colors)];
  lines.push(paint(`  dossier : ${report.root}`, "dim", colors));
  lines.push("");

  if (report.entries.length === 0) {
    lines.push("  Aucune sauvegarde pour l'instant.");
    lines.push(paint("  Lancer `pnpm bookforge backup` pour en créer une.", "dim", colors));
    lines.push("");
    return lines.join("\n");
  }

  const rows = report.entries.map((entry) => [
    entry.id,
    formatBackupDate(entry.createdAt),
    TIER_LABEL[entry.tier],
    formatBytes(entry.sizeBytes),
  ]);
  const header = ["IDENTIFIANT", "DATE", "NIVEAU", "TAILLE"];
  const widths = header.map((title, column) =>
    Math.max(displayWidth(title), ...rows.map((row) => displayWidth(row[column] ?? ""))),
  );
  const line = (cells: readonly string[]): string =>
    `  ${cells.map((cell, column) => pad(cell, widths[column] ?? 0)).join("  ")}`.trimEnd();

  lines.push(paint(line(header), "bold", colors));
  for (const row of rows) lines.push(line(row));
  lines.push("");
  lines.push(
    paint(
      `  ${report.entries.length} sauvegarde(s) — ${ROTATION_RULE} (docs/18 §2).`,
      "dim",
      colors,
    ),
  );
  lines.push("");
  return lines.join("\n");
}

/**
 * Sortie de la sauvegarde quotidienne automatique (docs/18 §2). Elle s'affiche au
 * démarrage : deux lignes, jamais un pavé — mais un échec se voit, docs/18 §3 range
 * « sauvegarde en échec » parmi les alertes.
 */
export function renderDailyBackup(report: DailyBackupReport, colors = colorsEnabled()): string {
  if (report.status === "echec") {
    return [
      `  ${paint("ÉCHEC", "red", colors)}  Sauvegarde quotidienne du ${report.day} : ${report.error ?? "cause inconnue"}`,
      "",
    ].join("\n");
  }
  const detail =
    report.status === "creee"
      ? `créée : ${report.id}${report.pruned.length > 0 ? ` (${report.pruned.length} purgée(s) par la rotation)` : ""}`
      : report.status === "deja-faite"
        ? `déjà faite aujourd'hui : ${report.id ?? "en cours"}`
        : "désactivée dans config.json (backups.autoDaily)";
  return `  ${paint("OK", "green", colors)}  Sauvegarde quotidienne (${report.day}) — ${detail}\n`;
}

/** Sortie de `bookforge restore <date>` — y compris le refus faute de confirmation. */
export function renderRestoreReport(report: RestoreReport, colors = colorsEnabled()): string {
  const lines: string[] = ["", paint("  BookForge — restauration", "bold", colors), ""];

  if (report.ok && report.manifest) {
    lines.push(
      ...renderPairs(
        [
          ["sauvegarde", report.resolved ?? report.requested],
          ["base restaurée", report.manifest.database],
          ["schéma du dump", report.manifest.migrations.at(-1) ?? "aucune migration listée"],
          ["assets", report.restoredAssets ? "restaurés" : "non inclus dans la sauvegarde"],
          ["exports", report.restoredExports ? "restaurés" : "non inclus dans la sauvegarde"],
        ],
        colors,
      ),
    );
    lines.push("");
    lines.push(`  ${paint("Restauration terminée.", "green", colors)}`);
    lines.push("");
    return lines.join("\n");
  }

  if (report.wouldOverwrite.length > 0) {
    lines.push(
      `  ${paint("ATT", "yellow", colors)}  Serait DÉFINITIVEMENT écrasé par ${report.resolved ?? report.requested} :`,
    );
    for (const item of report.wouldOverwrite) {
      lines.push(`  ${paint("•", "yellow", colors)} ${item}`);
    }
    lines.push("");
  }
  lines.push(`  ${paint("ÉCHEC", "red", colors)}  ${report.error ?? "restauration impossible"}`);
  lines.push("");
  return lines.join("\n");
}

/* ----------------------------------------------------- secrets (docs/18 §1) */

/** Permissions en octal, ou la mention honnête que le système n'en a pas. */
function formatMode(mode: number | undefined): string {
  return mode === undefined ? "n/a (Windows)" : `0${mode.toString(8)}`;
}

/**
 * Sortie de `bookforge secrets`. Elle n'affiche JAMAIS de valeur : ni entière, ni
 * tronquée, ni « les quatre derniers caractères ». Un aperçu suffit à identifier une clé
 * dans une capture d'écran, et docs/18 §1 dit « jamais dans les rapports ».
 */
export function renderSecretsList(report: SecretsListReport, colors = colorsEnabled()): string {
  const lines: string[] = ["", paint("  BookForge — secrets", "bold", colors)];
  lines.push(paint(`  dossier : ${report.directory}`, "dim", colors));
  lines.push("");

  const rows = report.lines.map((line) => [
    line.name,
    line.present ? (line.empty ? "VIDE" : "présent") : "absent",
    line.present ? formatMode(line.mode) : "—",
    line.usage ?? "",
  ]);
  const header = ["SECRET", "ÉTAT", "PERMISSIONS", "USAGE"];
  const widths = header.map((title, column) =>
    Math.max(displayWidth(title), ...rows.map((row) => displayWidth(row[column] ?? ""))),
  );
  const row = (cells: readonly string[]): string =>
    `  ${cells.map((cell, column) => pad(cell, widths[column] ?? 0)).join("  ")}`.trimEnd();

  lines.push(paint(row(header), "bold", colors));
  for (const cells of rows) lines.push(row(cells));
  lines.push("");

  for (const line of report.lines) {
    if (line.tooOpen) {
      lines.push(
        `  ${paint("ÉCHEC", "red", colors)}  ${line.name} est lisible au-delà de vous (${formatMode(line.mode)}) → chmod 600 ${line.file}`,
      );
    } else if (line.present && line.empty) {
      lines.push(
        `  ${paint("ATT", "yellow", colors)}  ${line.name} est un fichier VIDE : la clé est absente, pas déposée.`,
      );
    }
  }
  if (!report.ok) lines.push("");

  lines.push(
    paint(
      "  Déposer une clé : pnpm bookforge secrets set <nom> < fichier-de-la-cle.txt",
      "dim",
      colors,
    ),
  );
  lines.push(
    paint(
      "  La valeur n'est jamais passée en argument (elle resterait dans l'historique du shell).",
      "dim",
      colors,
    ),
  );
  lines.push("");
  return lines.join("\n");
}

/** Sortie de `bookforge secrets set <nom>` — le nom, le chemin, les permissions. Rien d'autre. */
export function renderSecretsSet(report: SecretsSetReport, colors = colorsEnabled()): string {
  if (!report.ok) {
    return renderFailure("secrets", report.error ?? "secret non enregistré", colors);
  }
  return [
    "",
    paint("  BookForge — secrets", "bold", colors),
    "",
    ...renderPairs(
      [
        ["secret", report.name ?? ""],
        ["fichier", report.file ?? ""],
        ["permissions", formatMode(report.mode)],
        ["précédent", report.replaced ? "remplacé" : "aucun"],
      ],
      colors,
    ),
    "",
    `  ${paint("Secret enregistré.", "green", colors)} ${paint("Sa valeur n'est affichée nulle part (docs/18 §1).", "dim", colors)}`,
    "",
  ].join("\n");
}

/**
 * Rapport de `bookforge smoke`. En mode réel, le rappel de consommation de quota est
 * affiché SANS ambiguïté : docs/16 §1 range ce test parmi les « tests réels (manuels
 * assistés, hors CI) », et l'utilisateur doit savoir qu'il vient d'en dépenser.
 */
export function renderSmokeReport(report: SmokeReport, colors = colorsEnabled()): string {
  const lines: string[] = [
    "",
    `  ${paint("BookForge — test d'intégration de la passerelle", "bold", colors)}`,
    "",
  ];

  lines.push(
    ...renderPairs(
      [
        ["mode", report.mode === "real" ? "RÉEL (Claude Max)" : "mock (aucun quota consommé)"],
        ["prompt", report.promptKey],
        ["modèle", report.resolvedModel ?? "non résolu"],
        ["durée", `${report.durationMs} ms`],
      ],
      colors,
    ),
  );
  lines.push("");

  if (report.consumedQuota) {
    lines.push(
      `  ${paint("ATT", "yellow", colors)}  Cet appel a consommé du quota de votre abonnement Claude Max.`,
    );
    lines.push("");
  }

  if (!report.ok) {
    lines.push(`  ${paint("ÉCHEC", "red", colors)}  ${report.error ?? "cause inconnue"}`);
    lines.push("");
    return lines.join("\n");
  }

  lines.push(`  réponse   ${JSON.stringify(report.data)}`);
  lines.push("");
  lines.push(`  ${paint("Passerelle opérationnelle.", "green", colors)}`);
  lines.push("");
  return lines.join("\n");
}

/* ------------------------------------------------------- corbeille (docs/18 §4) */

/** L'inventaire de la corbeille. Une corbeille vide le DIT — le silence n'informe pas. */
export function renderCorbeille(rapport: {
  livres: { id: string; title: string; deletedAt: Date }[];
  vide: boolean;
}): string {
  if (rapport.vide) {
    return "\n  La corbeille est vide.\n\n";
  }
  const lignes = rapport.livres
    .map(
      (livre) => `  ${livre.deletedAt.toISOString().slice(0, 10)}  ${livre.title}  (${livre.id})`,
    )
    .join("\n");
  return (
    `\n  CORBEILLE — ${rapport.livres.length} livre(s) archivé(s)\n\n${lignes}\n\n` +
    `  Restaurer : depuis le Studio, onglet Bibliothèque.\n` +
    `  Effacer définitivement : bookforge corbeille --vider --yes\n\n`
  );
}

/**
 * Le compte rendu de la purge.
 *
 * Le refus affiche CE QUI SERAIT DÉTRUIT, nommément. C'est le seul instant où l'utilisateur
 * peut encore constater qu'il s'est trompé de livre, et un « relancez avec --yes » sans la
 * liste le priverait de ce moment-là.
 */
export function renderPurge(rapport: {
  ok: boolean;
  livres: { id: string; title: string }[];
  sauvegardeId?: string;
  detail: string;
}): string {
  if (!rapport.ok) {
    return `\n  PURGE NON EFFECTUÉE\n\n  ${rapport.detail}\n\n`;
  }
  if (rapport.livres.length === 0) {
    return `\n  ${rapport.detail}\n\n`;
  }
  const lignes = rapport.livres.map((livre) => `  - ${livre.title} (${livre.id})`).join("\n");
  const sauvegarde =
    rapport.sauvegardeId === undefined
      ? ""
      : `  Sauvegarde faite AVANT la purge : ${rapport.sauvegardeId}\n` +
        `  Restauration : bookforge restore ${rapport.sauvegardeId}\n`;
  return `\n  PURGE EFFECTUÉE\n\n${lignes}\n\n${sauvegarde}  ${rapport.detail}\n\n`;
}

/* --------------------------------------------------------------------- config */

/**
 * Les réglages actifs, sous la forme exacte que `config set` accepte.
 *
 * Les chemins sont groupés par section et alignés : un fichier de configuration se lit en
 * diagonale pour y retrouver UNE ligne, et une colonne de valeurs alignée rend ce
 * balayage possible là où un JSON indenté oblige à suivre les accolades.
 */
export function renderConfigShow(rapport: ConfigShowReport): string {
  const largeur = Math.max(...rapport.entrees.map((e) => e.chemin.length));
  const lignes: string[] = [];
  let sectionCourante: string | undefined;
  for (const entree of rapport.entrees) {
    const section = entree.chemin.includes(".") ? entree.chemin.split(".")[0] : "";
    if (section !== sectionCourante) {
      if (sectionCourante !== undefined) lignes.push("");
      sectionCourante = section;
    }
    lignes.push(`  ${entree.chemin.padEnd(largeur)}  ${afficher(entree.valeur)}`);
  }
  return (
    `\n  RÉGLAGES — ${rapport.fichier}\n\n${lignes.join("\n")}\n\n` +
    `  Modifier : bookforge config set <clé> <valeur>\n\n`
  );
}

/**
 * Le compte rendu d'une modification.
 *
 * Le succès rappelle ce que le réglage ENGAGE quand il engage quelque chose. Basculer
 * `llm.mode` sur un mode réel fait passer le produit de la simulation aux appels facturés au
 * quota de l'abonnement : c'est la seule commande du CLI qui change le coût de tout ce qui
 * suit, et elle doit le dire au moment où elle le fait, pas dans une documentation.
 */
export function renderConfigSet(rapport: ConfigSetReport): string {
  if (!rapport.ok) return `\n  RÉGLAGE REFUSÉ\n\n  ${rapport.detail}\n\n`;

  const engagement =
    rapport.chemin === "llm.mode" && rapport.nouvelle !== undefined && rapport.nouvelle !== "mock"
      ? "\n  Les prochains runs feront des appels RÉELS et consommeront le quota.\n" +
        "  Vérifiez la session : bookforge doctor\n"
      : "";
  return `\n  RÉGLAGE MODIFIÉ\n\n  ${rapport.detail}\n${engagement}\n`;
}
