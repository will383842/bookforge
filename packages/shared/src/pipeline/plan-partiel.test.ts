import { describe, expect, it } from "vitest";
import { buildRunPlan } from "./plan";
import { buildUpdateRunPlan, etapesCibles } from "./plan-partiel";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";

/**
 * LES RUNS PARTIELS (docs/15 §1).
 *
 * Ce que ces plans décident n'est pas cosmétique : c'est le QUOTA. docs/15 §2 promet
 * qu'« une mise à jour d'un chapitre sur douze ne coûte qu'un douzième du quota ». Un plan
 * partiel trop large repaie ce qui n'a pas changé ; un plan trop étroit livre un livre
 * incohérent — la traduction qui pointe vers un chapitre disparu, la couverture composée
 * pour un autre nombre de pages. Les deux se testent AVANT d'être écrits (CLAUDE.md).
 */

/**
 * Le moule `essai` recopié, comme dans `plan.test.ts` : `packages/shared` ne dépend
 * d'aucun autre paquet BookForge (docs/02 §2), et importer les seeds inverserait la
 * dépendance.
 */
const MOULE = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
      { kind: "lexique", presence: "optional" },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});
const OPTIONS = launchOptionsSchema.parse({ title: "Un livre de test" });
const COMPLET = buildRunPlan({ options: OPTIONS, mold: MOULE });

function planDe(kind: Parameters<typeof buildUpdateRunPlan>[0]["kind"], scope = {}) {
  return buildUpdateRunPlan({ options: OPTIONS, mold: MOULE, kind, scope });
}

describe("buildUpdateRunPlan — chaque `kind` de docs/15 §1", () => {
  it("update-chapter ne réécrit QUE les chapitres demandés", () => {
    const plan = planDe("update-chapter", { chapterPositions: [3] });
    const cles = plan.steps.map((etape) => etape.key);

    expect(cles).toContain("E3:chapitre:3");
    // Le chapitre 2 n'est pas réécrit : c'est là que vit l'économie promise.
    expect(cles).not.toContain("E3:chapitre:2");
    // Mais il est re-fabriqué : un EPUB ne se compose pas d'un seul chapitre.
    expect(cles.some((cle) => cle.startsWith("F"))).toBe(true);
    // Et le checkpoint reste bloquant : une mise à jour se valide comme une génération.
    expect(plan.steps.find((etape) => etape.key === "CHECKPOINT-FINAL")?.humanGate).toBe(true);
  });

  it("update-chapter compte les CHAPITRES, pas les pièces du livre", () => {
    // Le piège : `Chapter.position` compte les liminaires (0 = préambule, 1 = introduction,
    // 2 = premier chapitre), tandis que les clés du plan comptent les chapitres
    // (`E3:chapitre:1` = premier chapitre). Confondre les deux décale d'un rang : on
    // réécrit le chapitre voisin, on dépense le quota sur un texte que personne n'a
    // signalé, et le vrai défaut reste en place.
    const plan = planDe("update-chapter", { chapterPositions: [1] });
    expect(plan.steps.map((etape) => etape.key)).toContain("E3:chapitre:1");
    // Et le rang 0 n'existe pas : ce serait une pièce liminaire, pas un chapitre.
    expect(() => planDe("update-chapter", { chapterPositions: [0] })).toThrow();
  });

  it("update-chapter refuse une position qui n'existe pas dans le plan", () => {
    // Une position forgée produirait un run qui n'avance pas, sans erreur nulle part.
    expect(() => planDe("update-chapter", { chapterPositions: [999] })).toThrow();
  });

  it("update-chapter sans position ne réécrit rien plutôt que tout", () => {
    // « Mettre à jour un chapitre » sans dire lequel relancerait le livre entier : le
    // contraire de l'économie que docs/15 §2 promet.
    expect(() => planDe("update-chapter", { chapterPositions: [] })).toThrow();
  });

  it("update-visuals régénère les figures demandées sans toucher au texte", () => {
    const plan = planDe("update-visuals", { figKeys: ["schema-1"] });
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles.some((cle) => cle.startsWith("I2:visuel:"))).toBe(true);
    // Aucune écriture de chapitre : ce serait payer un chapitre pour changer une image.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);
  });

  it("refabricate ne contient AUCUN appel LLM — docs/15 §1 : « 2 minutes, zéro LLM »", () => {
    const plan = planDe("refabricate");
    const llm = plan.steps.filter((etape) => etape.queue === "llm");
    expect(llm.map((etape) => etape.key)).toEqual([]);
    expect(plan.steps.length).toBeGreaterThan(0);
  });

  it("translate-sync ne retraduit que les langues demandées", () => {
    const plan = planDe("translate-sync", { locales: ["en"] });
    const cles = plan.steps.map((etape) => etape.key);
    expect(cles.some((cle) => cle.startsWith("T1:en"))).toBe(true);
    // La traduction part du FR VALIDÉ : elle ne réécrit pas le français au passage.
    expect(cles.some((cle) => cle.startsWith("E3:"))).toBe(false);
  });

  it("new-edition-full rend le plan COMPLET, sans exception", () => {
    // « Re-run complet avec les gabarits actuels » : toute étape retirée serait une
    // seconde édition qui n'est pas une édition.
    const plan = planDe("new-edition-full");
    expect(plan.steps.map((etape) => etape.key)).toEqual(COMPLET.steps.map((etape) => etape.key));
  });

  it("refresh-facts et retest-artifacts ciblent leur famille d'étapes", () => {
    // R2 extrait les faits, R3 les recoupe : ce sont ces deux-là qu'on rejoue.
    const faits = planDe("refresh-facts").steps.map((etape) => etape.key);
    expect(faits).toContain("R2");
    expect(faits).toContain("R3");

    // Le banc d'essai n'est au plan que pour les moules qui portent des artefacts : le
    // moule « essai » n'en a pas, et le refuser explicitement vaut mieux qu'un run vide.
    expect(() => planDe("retest-artifacts")).toThrow();
  });

  it("tout plan partiel reste un plan VALIDE et strictement plus court que le complet", () => {
    for (const kind of [
      "update-chapter",
      "update-visuals",
      "refresh-facts",
      "translate-sync",
      "refabricate",
    ] as const) {
      const scope =
        kind === "update-chapter"
          ? { chapterPositions: [2] }
          : kind === "update-visuals"
            ? { figKeys: ["schema-1"] }
            : kind === "translate-sync"
              ? { locales: ["en" as const] }
              : {};
      const plan = planDe(kind, scope);
      // Les dépendances sont intactes : le plan partiel passe le même validateur.
      const cles = new Set(plan.steps.map((etape) => etape.key));
      for (const etape of plan.steps) {
        for (const dependance of etape.dependsOn) {
          expect(cles.has(dependance), `${etape.key} dépend de ${dependance}, absent`).toBe(true);
        }
      }
      expect(plan.steps.length).toBeLessThan(COMPLET.steps.length);
      expect(plan.steps.length).toBeGreaterThan(0);
    }
  });
});

describe("etapesCibles — ce qu'un kind demande de RELANCER", () => {
  it("nomme des étapes qui existent réellement dans le plan complet", () => {
    const connues = new Set(COMPLET.steps.map((etape) => etape.key));
    for (const kind of ["update-visuals", "refresh-facts", "refabricate"] as const) {
      const cibles = etapesCibles(COMPLET, kind, {});
      expect(cibles.length, `aucune cible pour ${kind}`).toBeGreaterThan(0);
      for (const cible of cibles) {
        expect(connues.has(cible), `cible inconnue pour ${kind} : ${cible}`).toBe(true);
      }
    }
  });
});
