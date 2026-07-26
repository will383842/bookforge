import { describe, expect, it } from "vitest";
import { displayWidth, renderDoctorReport } from "./render";
import type { CheckResult, DoctorReport } from "../commands/doctor";

function check(partial: Partial<CheckResult>): CheckResult {
  return {
    key: "k",
    label: "libellé",
    category: "runtime",
    status: "ok",
    detail: "détail",
    required: true,
    ...partial,
  };
}

function report(partial: Partial<DoctorReport> = {}): DoctorReport {
  const checks = partial.checks ?? [check({})];
  return {
    checks,
    ok: checks.every((c) => !(c.required && c.status === "fail")),
    warnings: checks.filter((c) => c.status === "warn").length,
    failures: checks.filter((c) => c.status === "fail").length,
    durationMs: 12,
    dataRoot: "/data/BookForge",
    llmMode: "mock",
    ...partial,
  };
}

describe("rendu du tableau doctor (docs/02 §5)", () => {
  it("affiche un verdict PRÊT sans couleur quand tout est vert", () => {
    const out = renderDoctorReport(report(), false);
    expect(out).toContain("Verdict : PRÊT");
    expect(out).not.toContain(String.fromCharCode(27));
  });

  it("affiche NON PRÊT et la liste des réparations quand une exigence échoue", () => {
    const out = renderDoctorReport(
      report({
        checks: [
          check({ key: "docker", label: "démon Docker", status: "fail", fix: "Démarrer Docker." }),
        ],
      }),
      false,
    );
    expect(out).toContain("NON PRÊT");
    expect(out).toContain("À FAIRE");
    expect(out).toContain("Démarrer Docker.");
  });

  it("compte les avertissements dans le verdict sans passer au rouge", () => {
    const out = renderDoctorReport(
      report({ checks: [check({ status: "warn", detail: "optionnel absent" })] }),
      false,
    );
    expect(out).toContain("PRÊT (avec 1 avertissement)");
  });

  it("ne propose pas de réparation pour une vérification non applicable", () => {
    const out = renderDoctorReport(
      report({ checks: [check({ status: "skip", fix: "ne devrait pas apparaître" })] }),
      false,
    );
    expect(out).not.toContain("ne devrait pas apparaître");
  });

  it("groupe les lignes par catégorie", () => {
    const out = renderDoctorReport(
      report({
        checks: [
          check({ key: "node", category: "runtime" }),
          check({ key: "redis", category: "services" }),
        ],
      }),
      false,
    );
    expect(out).toContain("RUNTIME");
    expect(out).toContain("SERVICES");
  });

  it("mesure la largeur d'affichage en ignorant les séquences ANSI", () => {
    const colored = `${String.fromCharCode(27)}[32mOK${String.fromCharCode(27)}[0m`;
    expect(displayWidth(colored)).toBe(2);
  });

  it("émet des séquences de couleur quand les couleurs sont activées", () => {
    const out = renderDoctorReport(report(), true);
    expect(out).toContain(String.fromCharCode(27));
  });
});
