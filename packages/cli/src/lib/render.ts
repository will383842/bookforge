/** Rendu terminal : tableau du doctor, couleurs, largeurs. Sans dépendance externe. */

import type { CheckResult, CheckStatus, DoctorReport } from "../commands/doctor";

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
