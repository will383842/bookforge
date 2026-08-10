/**
 * CE QUI VOYAGE D'UNE ÉTAPE À L'AUTRE, ET CE QUI RESTE AUX ARCHIVES.
 *
 * Plusieurs étapes rendent un champ `sources`. Le même nom y recouvre deux rôles opposés :
 *
 * - chez **S3 et S4**, la source PROUVE une analyse que l'étape suivante prend pour acquise.
 *   Le rédacteur d'un titre ou d'un contrat de lecture n'en fait rien : 5 582 caractères pour
 *   S3 et 3 115 pour S4, recopiés dans chaque prompt qui les lit, qui ont fait dépasser leur
 *   borne à S5 et S6 ;
 * - chez **R2**, la source ACCOMPAGNE une donnée que l'étape suivante doit CITER. E3 a pour
 *   règle qu'« un chiffre sans source dans FAITS est une faute ».
 *
 * J'ai d'abord écrit l'allègement comme une règle générale, dans `fromStep`. Elle aurait
 * effacé les sources de la recherche aussi — laissant le rédacteur sans un seul chiffre
 * citable, ou avec des chiffres inventés, dans un livre dont tous les contrôles seraient
 * restés verts. Ces deux tests tiennent les deux bouts, parce qu'une seule des deux moitiés
 * se voit à l'exécution.
 */

import { describe, expect, it } from "vitest";
import {
  buildRunPlan,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  type MoldConfig,
  type RunPlan,
} from "@bookforge/shared";
import { resolveVariables, type RunContext } from "./context";

const moule: MoldConfig = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

const OPTIONS = launchOptionsSchema.parse({
  title: "Ce qui voyage",
  forcedChapters: 3,
  locales: ["fr"],
});
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

function contexte(sorties: ReadonlyArray<readonly [string, unknown]>): RunContext {
  return {
    step: PLAN.steps.find((s) => s.key === "S5") ?? PLAN.steps[0]!,
    bookId: "livre",
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-10T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>(sorties),
    pieces: [],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
  };
}

describe("l'étude de marché voyage SANS ses pièces justificatives", () => {
  const etude = {
    attestedComparables: [{ title: "Un livre du rayon" }],
    proposedOpportunities: ["une place à prendre"],
    attestedComplaints: ["trop théorique"],
    sources: [{ url: "https://exemple.fr/etude", quote: "…" }],
    notEvaluated: ["un titre trouvé puis écarté"],
  };

  it("`marketStudy` garde l'analyse et laisse les sources aux archives", () => {
    const rendu = JSON.parse(
      resolveVariables(["marketStudy"], contexte([["S3", etude]])).marketStudy ?? "{}",
    ) as Record<string, unknown>;

    expect(rendu.attestedComparables).toBeDefined();
    expect(rendu.proposedOpportunities).toBeDefined();
    expect(rendu.sources).toBeUndefined();
    expect(rendu.notEvaluated).toBeUndefined();
  });

  it("`positioning` suit la même règle — S4 aussi produit des justificatifs", () => {
    const rendu = JSON.parse(
      resolveVariables(
        ["positioning"],
        contexte([["S4", { promise: "une promesse", sources: [{ url: "https://x.fr" }] }]]),
      ).positioning ?? "{}",
    ) as Record<string, unknown>;

    expect(rendu.promise).toBe("une promesse");
    expect(rendu.sources).toBeUndefined();
  });
});

describe("les faits de la recherche voyagent AVEC leurs sources", () => {
  it("`facts` conserve `sources` : sans elles, E3 ne peut plus citer aucun chiffre", () => {
    // Le test qui manquait quand j'ai généralisé l'allègement. Sa disparition n'aurait pas
    // rougi un seul contrôle : elle aurait produit des chapitres sans chiffres, ou des
    // chiffres sans source — exactement ce que docs/04 §3 interdit, et qu'aucune étape aval
    // ne sait détecter puisque le prompt aurait été « conforme ».
    const faits = {
      facts: [{ id: "f1", statement: "Une donnée", reliability: "confirme" }],
      sources: [{ url: "https://source.fr/page", quote: "la citation exacte" }],
    };
    const rendu = JSON.parse(
      resolveVariables(["facts"], contexte([["R2", faits]])).facts ?? "{}",
    ) as Record<string, unknown>;

    expect(rendu.facts).toBeDefined();
    expect(rendu.sources).toEqual(faits.sources);
  });
});
