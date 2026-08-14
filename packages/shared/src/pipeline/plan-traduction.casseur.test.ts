/**
 * RELECTURE ADVERSARIALE — LA BRANCHE TRADUCTION DU PLAN (docs/17 §5, casseur, lot 7).
 *
 * plan.ts:528-579 construit la branche T d'un run bilingue : T1 → T2 (chapitres ET pièces)
 * → T3 → T4 → TRIBUNAL:<locale> → FABRICATION → KIT-KDP. Ce fichier attaque la branche là
 * où un moule inhabituel la déformerait :
 *
 * - un moule SANS préambule/essentiel (fiction) : les étapes `T2:…:piece:*` de pièces que
 *   la branche FR n'écrira JAMAIS seraient des étapes payées pour rien — et un échec
 *   garanti (« Aucune pièce source … en français : rien à traduire ») ;
 * - la validité du DAG bilingue complet (clés uniques, dépendances existantes, cycles) ;
 * - la forme des clés T2, dont TOUS les résolveurs de contexte et persisteurs dépendent
 *   par regex (`T2:<locale>:chapitre:<i>`, `T2:<locale>:piece:<kind>`).
 */

import { describe, expect, it } from "vitest";
import { buildRunPlan } from "./plan";
import type { RunPlanStep } from "./plan";
import { validatePlan } from "./dag";
import { launchOptionsSchema } from "../schemas/launch";
import { moldConfigSchema, moldStructureSchema } from "../schemas/mold";
import type { MoldConfig } from "../schemas/mold";

/* ------------------------------------------------------------------ fixtures */

const structureComplete = moldStructureSchema.parse({
  items: [
    { kind: "preambule", presence: "required", targetWords: 500 },
    { kind: "introduction", presence: "required", targetWords: 900 },
    { kind: "chapitre", presence: "required" },
    { kind: "conclusion", presence: "required", targetWords: 800 },
    { kind: "essentiel", presence: "required", targetWords: 1_200 },
    { kind: "lexique", presence: "optional" },
  ],
});

/** Un moule façon fiction : ni préambule, ni essentiel, ni lexique (docs/09 §4). */
const structureRoman = moldStructureSchema.parse({
  items: [
    { kind: "introduction", presence: "required", targetWords: 600 },
    { kind: "chapitre", presence: "required" },
    { kind: "conclusion", presence: "required", targetWords: 600 },
  ],
  requiresARetenir: false,
  glossaryMinTerms: 0,
});

function mold(overrides: Partial<MoldConfig> = {}): MoldConfig {
  return moldConfigSchema.parse({
    key: "essai",
    structure: structureComplete,
    wordsPerChapter: { min: 2_200, max: 3_000 },
    ...overrides,
  });
}

function options(overrides: Record<string, unknown> = {}) {
  return launchOptionsSchema.parse({
    title: "Livre bilingue du casseur",
    targetWords: 12_000,
    locales: ["fr", "en"],
    formats: ["ebook"],
    ...overrides,
  });
}

const cles = (steps: readonly { key: string }[]): string[] => steps.map((step) => step.key);

function etape(steps: readonly RunPlanStep[], key: string): RunPlanStep {
  const step = steps.find((candidate) => candidate.key === key);
  if (step === undefined) throw new Error(`étape absente du plan : ${key}`);
  return step;
}

/* ==================================== les pièces T2 suivent le moule, pas docs/09 */

describe("T2:piece — seulement les pièces que le moule DÉCLARE (docs/10 §4)", () => {
  it("moule complet : les quatre pièces hors chapitres ont chacune leur étape T2:en:piece", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const keys = cles(plan.steps);
    for (const kind of ["preambule", "introduction", "conclusion", "essentiel"]) {
      expect(keys, kind).toContain(`T2:en:piece:${kind}`);
    }
  });

  it("moule sans préambule ni essentiel : AUCUNE étape T2 pour ces pièces fantômes", () => {
    // Si la branche T recopiait la liste de docs/09 au lieu d'interroger le moule, un
    // roman bilingue paierait deux appels T2 condamnés d'avance : la pièce source
    // française n'existera jamais, et `pieceSourcePourTraduction` lèverait « rien à
    // traduire » au premier run. Le plan doit refermer la branche EN sur ce qui existe
    // réellement — comme il le fait pour E0/E9 côté FR.
    const plan = buildRunPlan({ options: options(), mold: mold({ structure: structureRoman }) });
    const keys = cles(plan.steps);
    expect(keys).not.toContain("T2:en:piece:preambule");
    expect(keys).not.toContain("T2:en:piece:essentiel");
    // Les pièces déclarées, elles, sont bien traduites…
    expect(keys).toContain("T2:en:piece:introduction");
    expect(keys).toContain("T2:en:piece:conclusion");
    // …et la branche FR est cohérente avec la branche EN : pas de E0/E9 non plus.
    expect(keys).not.toContain("E0");
    expect(keys).not.toContain("E9");
    expect(keys).not.toContain("LEXIQUE");
  });

  it("T3 attend TOUTES les traductions — chapitres ET pièces — avant d'harmoniser", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    const t3 = etape(plan.steps, "T3:en");
    const attendues = cles(plan.steps.filter((step) => step.key.startsWith("T2:en:"))).sort();
    expect([...t3.dependsOn].sort()).toEqual(attendues);
    // Harmoniser un manuscrit EN auquel il manque une pièce serait harmoniser un livre
    // incomplet — l'arête est la garantie.
    expect(attendues.length).toBeGreaterThanOrEqual(plan.chapterCount + 4);
  });
});

/* =========================== la forme des clés T2 — le contrat des regex d'aval */

describe("clés T2 — le contrat que context.ts et persist.ts lisent par regex", () => {
  it("chapitres : `T2:en:chapitre:<i>` avec chapterIndex et locale ; pièces : SANS chapterIndex", () => {
    const plan = buildRunPlan({ options: options(), mold: mold() });
    for (const step of plan.steps.filter((candidate) => candidate.key.startsWith("T2:en:"))) {
      expect(step.locale, step.key).toBe("en");
      expect(step.promptKey, step.key).toBe("T2-traducteur-chapitre");
      const chapitre = /^T2:en:chapitre:(\d+)$/.exec(step.key);
      const parKind = /^T2:en:piece:([a-z-]+)$/.exec(step.key);
      // Chaque clé T2 correspond à EXACTEMENT une des deux formes que les regex d'aval
      // savent lire — une troisième forme serait « rien à traduire » à l'exécution.
      expect(chapitre !== null || parKind !== null, step.key).toBe(true);
      if (chapitre !== null) {
        expect(step.chapterIndex, step.key).toBe(Number(chapitre[1]));
      } else {
        // Une pièce n'est PAS un chapitre : un chapterIndex ici enverrait
        // `resumesPrecedentsEnTraduction` chercher une continuité qui n'existe pas.
        expect(step.chapterIndex, step.key).toBeUndefined();
      }
    }
  });

  it("CORRIGÉ (B3) : les chapitres T2 s'ENCHAÎNENT — la continuité EN a de quoi être vraie", () => {
    // La sentinelle d'origine épinglait des T2 tous parallèles sur la seule bible T1 :
    // chaque chapitre croyait alors être le premier, et `previousSummariesEn` était
    // structurellement vide. La chaîne est désormais séquentielle comme les E2/E3
    // français — le chapitre i attend le chapitre i-1 (D-031).
    const plan = buildRunPlan({ options: options(), mold: mold() });
    expect(etape(plan.steps, "T2:en:chapitre:1").dependsOn).toEqual(["T1:en"]);
    for (let i = 2; i <= plan.chapterCount; i += 1) {
      expect(etape(plan.steps, `T2:en:chapitre:${i}`).dependsOn).toEqual([
        `T2:en:chapitre:${i - 1}`,
      ]);
    }
  });
});

/* ============================== le DAG bilingue : valide, complet, sans orphelin */

describe("le plan bilingue est un DAG sain, de T1 au checkpoint final", () => {
  it("valide (clés uniques, dépendances existantes, sans cycle) pour les deux moules", () => {
    for (const [nom, moule] of [
      ["complet", mold()],
      ["roman", mold({ structure: structureRoman })],
    ] as const) {
      const plan = buildRunPlan({ options: options(), mold: moule });
      expect(() => validatePlan(plan.steps), nom).not.toThrow();
      expect(new Set(cles(plan.steps)).size, `${nom} : clés en double`).toBe(plan.steps.length);
      const connues = new Set(cles(plan.steps));
      for (const step of plan.steps) {
        for (const dependance of step.dependsOn) {
          expect(connues.has(dependance), `${nom} : ${step.key} → ${dependance}`).toBe(true);
        }
      }
    }
  });

  it("enchaîne T3 → T4 → TRIBUNAL:en → FABRICATION:en:* → KIT-KDP:en → CHECKPOINT-FINAL", () => {
    const plan = buildRunPlan({ options: options({ formats: ["ebook", "print"] }), mold: mold() });
    expect(etape(plan.steps, "T4:en").dependsOn).toEqual(["T3:en"]);
    expect(etape(plan.steps, "TRIBUNAL:en").dependsOn).toEqual(["T4:en"]);
    /**
     * LA COUVERTURE DE SA LANGUE, et c'est le cœur de D-100.
     *
     * La fabrication EN dépendait de `J11-COUVERTURE` — la couverture FRANÇAISE, jugée.
     * Elle partait donc avec elle : titre, accroche et 4e en français sur une édition
     * vendue en anglais, sans qu'aucun contrôle ne le voie (personne ne LIT l'image).
     * Elle dépend maintenant de `COUVERTURE:en`, qui compose la couverture anglaise — et
     * qui dépend elle-même de la couverture source, donc l'ordre reste tenu.
     */
    const couvertureEn = etape(plan.steps, "COUVERTURE:en");
    expect([...couvertureEn.dependsOn].sort()).toEqual(["COUVERTURE", "TRIBUNAL:en"]);
    expect(couvertureEn.locale).toBe("en");
    expect(couvertureEn.queue).toBe("render");

    /**
     * LE BUREAU DU BUZZ DE LA LANGUE (D-106) : la fabrication en dépend, parce que c'est
     * lui qui donne à l'EPUB son TITRE anglais et au kit sa DESCRIPTION anglaise. Sans
     * cette arête, l'anglais se fabriquait sous le titre français (dette D-031).
     */
    const buzzEn = etape(plan.steps, "T5:en");
    expect(buzzEn.dependsOn).toEqual(["TRIBUNAL:en"]);
    expect(buzzEn.locale).toBe("en");
    expect(buzzEn.promptKey).toBe("T5-buzz-en");

    for (const format of ["ebook", "print"]) {
      const fabrication = etape(plan.steps, `FABRICATION:en:${format}`);
      // La fabrication EN attend le Tribunal EN, la couverture DE SA LANGUE et son Bureau
      // du Buzz — jamais un EPUB EN fabriqué avant que les 15 juges n'aient parlé
      // (docs/12 §1.4), ni sous le titre d'une autre langue.
      expect(fabrication.dependsOn).toEqual([`TRIBUNAL:en`, "COUVERTURE:en", "T5:en"]);
      expect(fabrication.locale).toBe("en");
    }
    expect([...etape(plan.steps, "KIT-KDP:en").dependsOn].sort()).toEqual([
      "FABRICATION:en:ebook",
      "FABRICATION:en:print",
    ]);
    // Le checkpoint final (ADR-9) attend le kit EN : un livre bilingue n'est pas prêt
    // tant que sa branche traduite ne l'est pas.
    expect(etape(plan.steps, "CHECKPOINT-FINAL").dependsOn).toContain("KIT-KDP:en");
  });

  it("T1:en part du FR VALIDÉ (docs/12 §1) — après double jury et contrôle de marque", () => {
    // Au commit 909685f, T1 partait de MANUSCRIT-COMPLET : la traduction pouvait dépenser
    // son quota sur un texte que le double jury allait refuser. La relecture (I5) l'a
    // rattachée à `avantVisuels` — DOUBLE-JURY, plus CONTROLE-MARQUE quand il existe. Ce
    // test verrouille les deux topologies.
    const plan = buildRunPlan({ options: options(), mold: mold() });
    expect(etape(plan.steps, "T1:en").dependsOn).toEqual(["CONTROLE-MARQUE"]);

    const planMarque = buildRunPlan({
      options: options({ brand: "livre-de-marque" }),
      mold: mold(),
    });
    expect(etape(planMarque.steps, "T1:en").dependsOn).toEqual(["DOUBLE-JURY"]);
  });

  it("un livre FR seul ne porte AUCUNE étape de traduction", () => {
    const plan = buildRunPlan({ options: options({ locales: ["fr"] }), mold: mold() });
    expect(cles(plan.steps).filter((key) => /^T[1-4]:/.test(key) || key === "TRIBUNAL:en")).toEqual(
      [],
    );
  });
});
