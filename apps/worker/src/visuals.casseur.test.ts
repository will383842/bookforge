/**
 * RELECTURE ADVERSARIALE — L'ATELIER IMAGES BRANCHÉ AU PIPELINE (docs/17 §5, lot 5).
 *
 * Cibles : `runJ11Control` (reprise idempotente APRÈS des verdicts déjà rendus, quota au
 * pire moment, repli immédiat, asset hors plan) et `runBrandControl` (les graphies de la
 * marque, les plafonds de docs/10 §1). Le juge et les régénérations passent par une
 * passerelle FACTICE en mémoire ; la base est un double en mémoire ; les fichiers du
 * gabarit de secours partent dans un répertoire temporaire via `BOOKFORGE_HOME` — jamais
 * dans les données réelles. Aucun navigateur n'est lancé (le repli est du pur SVG+sharp).
 */

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  artDirectionSchema,
  buildRunPlan,
  createLogger,
  isBookForgeError,
  launchOptionsSchema,
  moldConfigSchema,
  moldStructureSchema,
  resetRuntimeCache,
  visualPlanSchema,
  type LaunchOptions,
  type MoldConfig,
  type RunPlan,
  type RunPlanStep,
} from "@bookforge/shared";
import type { PrismaClient } from "@bookforge/db";
import type { LlmGateway } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import type { ExecutorDeps } from "./execute";
import type { PieceEcrite, RunContext } from "./context";
import { runBrandControl, runJ11Control } from "./visuals";

/* ===================================================== bac à sable de fichiers */

let home: string;
let homePrecedent: string | undefined;

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), "bookforge-casseur-visuels-"));
  homePrecedent = process.env["BOOKFORGE_HOME"];
  process.env["BOOKFORGE_HOME"] = home;
  resetRuntimeCache();
});

afterAll(() => {
  if (homePrecedent === undefined) delete process.env["BOOKFORGE_HOME"];
  else process.env["BOOKFORGE_HOME"] = homePrecedent;
  resetRuntimeCache();
  rmSync(home, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ fixtures */

const log = createLogger({ name: "casseur-visuels", level: "error" });
const templates = new Map(loadTemplates().map((template) => [template.key, template]));

const moule: MoldConfig = moldConfigSchema.parse({
  key: "essai",
  structure: moldStructureSchema.parse({
    items: [
      { kind: "preambule", presence: "required", targetWords: 500 },
      { kind: "introduction", presence: "required", targetWords: 900 },
      { kind: "chapitre", presence: "required" },
      { kind: "conclusion", presence: "required", targetWords: 800 },
      { kind: "essentiel", presence: "required", targetWords: 1_200 },
    ],
  }),
  wordsPerChapter: { min: 2_200, max: 3_000 },
});

function options(surcharges: Record<string, unknown> = {}): LaunchOptions {
  return launchOptionsSchema.parse({
    title: "Livre du casseur",
    forcedChapters: 3,
    locales: ["fr"],
    ...surcharges,
  });
}

const OPTIONS = options();
const PLAN: RunPlan = buildRunPlan({ options: OPTIONS, mold: moule });

const CHARTE = artDirectionSchema.parse({
  palette: [
    { role: "fond", hex: "#f7f5f0", grayscaleLuminance: 95, usage: "Fond des visuels." },
    { role: "encre", hex: "#1f2430", grayscaleLuminance: 14, usage: "Traits et texte." },
  ],
  contrastPairs: [{ foreground: "#1f2430", background: "#f7f5f0", ratio: 12.5 }],
  typography: {
    schemaFamily: "Source Sans 3",
    captionFamily: "Source Serif 4",
    licence: "OFL",
    baseSizePt: 11,
    minSizePt: 8,
  },
  diagramStyle: {
    shapeVocabulary: ["rectangle à coins arrondis"],
    strokeWidthPt: 1.5,
    cornerRadiusPt: 4,
    arrowStyle: "plein",
    maxElements: 7,
    labelMaxWords: 6,
  },
  illustrationStyle: {
    description: "Aplats sobres.",
    medium: "vectoriel",
    lighting: "plate",
    composition: "centrée",
    forbidden: ["texte"],
  },
  captionStyle: { position: "sous", prefix: "Figure — ", sentenceCase: true },
  einkRules: ["30 points d'écart de gris minimum."],
  forbidden: ["ampoules"],
  rationale: "Sobriété lisible.",
});

const A5 = visualPlanSchema.parse({
  visuals: [
    {
      figKey: "schema-flux",
      chapterPosition: 1,
      type: "schema",
      title: "Le flux 3-2-1",
      singleMessage: "Trois copies valent mieux qu'une.",
      factIds: [],
      placement: "après le premier exemple",
      justification: "Un processus se montre.",
    },
  ],
  totalVisuals: 1,
  ratioNote: "1 visuel : essai.",
});

const BOOK_ID = "livre-casseur-visuels";
const RUN_ID = "run-casseur-visuels";

function etape(key: string): RunPlanStep {
  return (
    PLAN.steps.find((step) => step.key === key) ?? {
      key,
      dependsOn: [],
      cost: 1,
      queue: "llm",
      mechanical: false,
      humanGate: false,
    }
  );
}

function contexte(overrides: Partial<RunContext> = {}): RunContext {
  const chapitre: PieceEcrite = {
    position: 2,
    kind: "chapitre",
    title: "Chapitre 1",
    content: `Le début du chapitre. {{fig:schema-flux}} La suite du chapitre.`,
    wordCount: 12,
    summary: null,
  };
  return {
    step: etape("I5"),
    bookId: BOOK_ID,
    plan: PLAN,
    options: OPTIONS,
    mold: moule,
    runDate: new Date("2026-08-04T09:00:00.000Z"),
    persona: { penName: "Plume", bio: null, styleGuide: {}, sampleTexts: [] },
    narration: null,
    sharedBible: null,
    outputs: new Map<string, unknown>([
      ["A5", A5],
      ["I1", CHARTE],
    ]),
    pieces: [chapitre],
    glossary: [],
    approvedGlossary: [],
    glossaryEntries: [],
    piecesSource: [],
    ...overrides,
  };
}

/* --------------------------------------------------- doubles base + passerelle */

interface AssetLigne {
  id: string;
  bookId: string;
  figKey: string | null;
  chapterPosition: number | null;
  type: string;
  source: string;
  sourceCode: string | null;
  filePath: string;
  altText: string | null;
  caption: string | null;
  einkChecked: boolean;
  approved: boolean;
}

interface VerdictLigne {
  runId: string;
  judgeKey: string;
  targetType: string;
  targetId: string;
  loop: number;
  score: number;
  passed: boolean;
}

function fauxPrisma(etat: { assets: AssetLigne[]; verdicts: VerdictLigne[] }): PrismaClient {
  const prisma = {
    asset: {
      findMany: async ({ where }: { where: { bookId: string; type: { in: string[] } } }) =>
        etat.assets
          .filter((a) => a.bookId === where.bookId && where.type.in.includes(a.type))
          .sort((a, b) => (a.figKey ?? "").localeCompare(b.figKey ?? "")),
      findFirst: async ({ where }: { where: { bookId: string; figKey?: string } }) =>
        etat.assets.find(
          (a) =>
            a.bookId === where.bookId && (where.figKey === undefined || a.figKey === where.figKey),
        ) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<AssetLigne> }) => {
        const ligne = etat.assets.find((a) => a.id === where.id);
        if (ligne === undefined) throw new Error(`asset introuvable : ${where.id}`);
        Object.assign(ligne, data);
        return ligne;
      },
      create: async ({ data }: { data: Omit<AssetLigne, "id"> }) => {
        const ligne = { ...data, id: `asset-${etat.assets.length + 1}` } as AssetLigne;
        etat.assets.push(ligne);
        return ligne;
      },
    },
    verdict: {
      findMany: async ({
        where,
      }: {
        where: { runId: string; targetType: string; targetId: string };
      }) =>
        etat.verdicts
          .filter(
            (v) =>
              v.runId === where.runId &&
              v.targetType === where.targetType &&
              v.targetId === where.targetId,
          )
          .sort((a, b) => a.loop - b.loop),
      create: async ({ data }: { data: VerdictLigne }) => {
        etat.verdicts.push({ ...data });
        return data;
      },
    },
  };
  return prisma as unknown as PrismaClient;
}

type ReponsePasserelle =
  { ok: true; data: unknown } | { ok: false; failure: { kind: string; message: string } };

function faussePasserelle(reponses: ReponsePasserelle[]): {
  gateway: LlmGateway;
  appels: { promptKey: string; stepKey: string }[];
} {
  const appels: { promptKey: string; stepKey: string }[] = [];
  const gateway = {
    run: async (req: { promptKey: string; meta: { stepKey: string } }) => {
      appels.push({ promptKey: req.promptKey, stepKey: req.meta.stepKey });
      const reponse = reponses.shift();
      if (reponse === undefined) {
        throw new Error(`Appel passerelle inattendu : ${req.promptKey} (${req.meta.stepKey})`);
      }
      return reponse;
    },
  };
  return { gateway: gateway as unknown as LlmGateway, appels };
}

function verdictJuge(surcharges: Record<string, unknown> = {}): unknown {
  return {
    target: "visuel-interne",
    figKey: "schema-flux",
    seen: "Un schéma à trois boîtes, lisible, sans texte parasite.",
    scores: [],
    overall: 9,
    threshold: 8.5,
    passed: true,
    charges: [
      {
        criterion: "lisibilite",
        severity: "mineur",
        observation: "Libellé un peu long.",
        zone: "boîte du bas",
        correction: "Raccourcir le libellé.",
      },
    ],
    textDetected: false,
    einkReadable: true,
    secondsToUnderstand: 2,
    decision: "accepter",
    ...surcharges,
  };
}

function assetDeBase(surcharges: Partial<AssetLigne> = {}): AssetLigne {
  return {
    id: "asset-1",
    bookId: BOOK_ID,
    figKey: "schema-flux",
    chapterPosition: 1,
    type: "schema",
    source: "mermaid",
    sourceCode: "graph TD; A-->B;",
    filePath: join(home, "hors-base", "schema-flux.png"),
    altText: "Un flux.",
    caption: "Le flux.",
    einkChecked: true,
    approved: false,
    ...surcharges,
  };
}

function executeur(
  etat: { assets: AssetLigne[]; verdicts: VerdictLigne[] },
  reponses: ReponsePasserelle[],
): { deps: ExecutorDeps; appels: { promptKey: string; stepKey: string }[] } {
  const { gateway, appels } = faussePasserelle(reponses);
  return { deps: { prisma: fauxPrisma(etat), gateway, templates, log }, appels };
}

/* ================================================================ runJ11Control */

describe("runJ11Control — reprise, quota, repli : là où l'idempotence peut mentir", () => {
  let etat: { assets: AssetLigne[]; verdicts: VerdictLigne[] };

  beforeEach(() => {
    etat = { assets: [assetDeBase()], verdicts: [] };
  });

  it("un asset déjà approuvé n'est JAMAIS rejugé — zéro appel, zéro paiement", async () => {
    etat.assets[0]!.approved = true;
    const { deps, appels } = executeur(etat, []);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toHaveLength(0);
    expect(resultat).toEqual({ controlled: 0, approved: 1, regenerated: 0, fallbacks: 0 });
  });

  it("acceptation au premier essai : verdict persisté loop 1, asset approuvé, e-ink recopié", async () => {
    const { deps, appels } = executeur(etat, [
      { ok: true, data: verdictJuge({ einkReadable: false }) },
    ]);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toEqual([{ promptKey: "I5-juge-visuel", stepKey: "J11:schema-flux:essai:1" }]);
    expect(etat.verdicts).toHaveLength(1);
    expect(etat.verdicts[0]).toMatchObject({ loop: 1, passed: true, targetId: "schema-flux" });
    expect(etat.assets[0]).toMatchObject({ approved: true, einkChecked: false });
    expect(resultat).toEqual({ controlled: 1, approved: 1, regenerated: 0, fallbacks: 0 });
  });

  it("REPRISE APRÈS QUOTA : trois verdicts déjà en base ⇒ le jugement suivant est le QUATRIÈME (le dernier), pas un recommencement", async () => {
    etat.verdicts.push(
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 1,
        score: 5,
        passed: false,
      },
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 2,
        score: 6,
        passed: false,
      },
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 3,
        score: 6,
        passed: false,
      },
    );
    const { deps, appels } = executeur(etat, [
      {
        ok: true,
        data: verdictJuge({
          overall: 5,
          passed: false,
          decision: "regenerer",
          regenerationBrief: "Épurer.",
        }),
      },
    ]);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    // UN SEUL appel de juge, au 4e jugement (1 + 3 régénérations) — puis le repli, SANS
    // nouvelle régénération (le budget est épuisé) : la pause quota reprend exactement où
    // elle a coupé, sans rejuger les essais déjà payés.
    expect(appels).toEqual([{ promptKey: "I5-juge-visuel", stepKey: "J11:schema-flux:essai:4" }]);
    expect(resultat).toEqual({ controlled: 1, approved: 0, regenerated: 0, fallbacks: 1 });
    expect(etat.assets[0]).toMatchObject({ approved: true, source: "svg_template" });
  });

  it("QUATRE verdicts déjà rendus (budget épuisé) : plus aucun appel payant, repli direct sur le gabarit", async () => {
    etat.verdicts.push(
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 1,
        score: 5,
        passed: false,
      },
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 2,
        score: 5,
        passed: false,
      },
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 3,
        score: 5,
        passed: false,
      },
      {
        runId: RUN_ID,
        judgeKey: "J11-visuel",
        targetType: "asset",
        targetId: "schema-flux",
        loop: 4,
        score: 5,
        passed: false,
      },
    );
    const { deps, appels } = executeur(etat, []);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toHaveLength(0);
    expect(resultat.fallbacks).toBe(1);
    expect(etat.assets[0]).toMatchObject({ approved: true, source: "svg_template" });
    // Le gabarit de secours a réellement écrit ses fichiers — dans le bac à sable.
    const pngGabarit = join(home, "assets", BOOK_ID, "visuels", "schema-flux.png");
    expect(existsSync(pngGabarit)).toBe(true);
    expect(etat.assets[0]!.filePath).toBe(pngGabarit);
  });

  it("« replier-sur-gabarit » AU PREMIER ESSAI : pas de régénération gaspillée, le filet tout de suite", async () => {
    const { deps, appels } = executeur(etat, [
      {
        ok: true,
        data: verdictJuge({ overall: 3, passed: false, decision: "replier-sur-gabarit" }),
      },
    ]);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toHaveLength(1);
    expect(resultat).toEqual({ controlled: 1, approved: 0, regenerated: 0, fallbacks: 1 });
    expect(etat.assets[0]).toMatchObject({
      approved: true,
      source: "svg_template",
      sourceCode: expect.stringContaining("<svg"),
    });
  });

  it("QUOTA au moment du verdict : LLM_QUOTA_REACHED, AUCUN verdict fantôme, asset intact", async () => {
    const { deps } = executeur(etat, [
      { ok: false, failure: { kind: "quota_exhausted", message: "quota" } },
    ]);
    await expect(runJ11Control(deps, RUN_ID, contexte())).rejects.toSatisfy(
      (erreur: unknown) => isBookForgeError(erreur) && erreur.code === "LLM_QUOTA_REACHED",
    );
    expect(etat.verdicts).toHaveLength(0);
    expect(etat.assets[0]).toMatchObject({ approved: false, source: "mermaid" });
  });

  it("QUOTA pendant la RÉGÉNÉRATION : LLM_QUOTA_REACHED aussi — le verdict du refus, lui, est déjà en base", async () => {
    const { deps, appels } = executeur(etat, [
      {
        ok: true,
        data: verdictJuge({
          overall: 5,
          passed: false,
          decision: "regenerer",
          regenerationBrief: "Épurer.",
        }),
      },
      { ok: false, failure: { kind: "quota_exhausted", message: "quota" } },
    ]);
    await expect(runJ11Control(deps, RUN_ID, contexte())).rejects.toSatisfy(
      (erreur: unknown) => isBookForgeError(erreur) && erreur.code === "LLM_QUOTA_REACHED",
    );
    expect(appels.map((a) => a.promptKey)).toEqual(["I5-juge-visuel", "I2-concepteur-schema"]);
    // Le verdict de l'essai 1 est persisté : à la reprise, l'essai suivant sera le 2e.
    expect(etat.verdicts).toHaveLength(1);
    expect(etat.verdicts[0]).toMatchObject({ loop: 1, passed: false });
    expect(etat.assets[0]!.approved).toBe(false);
  });

  it("un asset ABSENT du plan A5 est ignoré sans un mot : ni contrôlé, ni approuvé, ni replié", async () => {
    etat.assets = [assetDeBase({ figKey: "figure-orpheline" })];
    const { deps, appels } = executeur(etat, []);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toHaveLength(0);
    expect(resultat).toEqual({ controlled: 0, approved: 0, regenerated: 0, fallbacks: 0 });
    // COMPORTEMENT DOCUMENTÉ : l'asset reste non approuvé, sans trace de décision — si un
    // {{fig:…}} du manuscrit le référence encore, le trou ne sera vu qu'à la fabrication.
    expect(etat.assets[0]!.approved).toBe(false);
  });

  it("un asset au figKey NULL (donnée héritée) est ignoré sans plantage", async () => {
    etat.assets = [assetDeBase({ figKey: null })];
    const { deps, appels } = executeur(etat, []);
    const resultat = await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toHaveLength(0);
    expect(resultat.controlled).toBe(0);
  });

  it("les verdicts d'un AUTRE run ne comptent pas dans les essais de celui-ci", async () => {
    etat.verdicts.push({
      runId: "run-precedent",
      judgeKey: "J11-visuel",
      targetType: "asset",
      targetId: "schema-flux",
      loop: 3,
      score: 5,
      passed: false,
    });
    const { deps, appels } = executeur(etat, [{ ok: true, data: verdictJuge() }]);
    await runJ11Control(deps, RUN_ID, contexte());
    expect(appels).toEqual([{ promptKey: "I5-juge-visuel", stepKey: "J11:schema-flux:essai:1" }]);
  });
});

/* =============================================================== runBrandControl */

describe("runBrandControl — les graphies de la marque et les plafonds de docs/10 §1", () => {
  function piecesAvec(...contenus: string[]): PieceEcrite[] {
    return contenus.map((content, index) => ({
      position: index + 2,
      kind: "chapitre",
      title: `Chapitre ${index + 1}`,
      content,
      wordCount: content.split(/\s+/).length,
      summary: null,
    }));
  }

  it("« aucune » et zéro mention : conforme, le rapport dit ce qu'il a balayé", () => {
    const ctx = contexte({
      options: options({ brand: "aucune" }),
      pieces: piecesAvec("Un chapitre sans marque.", "Un autre chapitre."),
    });
    expect(runBrandControl(ctx)).toEqual({ scanned: 2, occurrences: 0, level: "aucune" });
  });

  it("« aucune » : UNE seule mention suffit à faire échouer — zéro veut dire zéro", () => {
    const ctx = contexte({
      options: options({ brand: "aucune" }),
      pieces: piecesAvec("Comme le montre Axion-IA, sauvegarder est simple."),
    });
    expect(() => runBrandControl(ctx)).toThrowError(/SANS marque/);
  });

  it("les graphies usuelles sont TOUTES vues : « Axion-IA », « axion ia », « AXION-IA.COM », « axionia »", () => {
    const ctx = contexte({
      options: options({ brand: "aucune" }),
      pieces: piecesAvec("Axion-IA puis axion ia puis AXION-IA.COM puis axionia."),
    });
    let message = "";
    try {
      runBrandControl(ctx);
    } catch (erreur) {
      message = erreur instanceof Error ? erreur.message : String(erreur);
    }
    expect(message).toContain("4");
  });

  it("« axion-ia.com » compte pour UNE référence, pas deux (le domaine n'est pas un doublon)", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete" }),
      pieces: piecesAvec("Rendez-vous sur axion-ia.com pour le gabarit."),
    });
    expect(runBrandControl(ctx).occurrences).toBe(1);
  });

  it("« mention discrète » : EXACTEMENT deux références passent — le plafond est inclusif", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete" }),
      pieces: piecesAvec("Axion-IA aide ici.", "Et axion-ia.com est cité là."),
    });
    expect(runBrandControl(ctx)).toEqual({ scanned: 2, occurrences: 2, level: "mention-discrete" });
  });

  it("« mention discrète » : la TROISIÈME référence fait échouer, même répartie sur trois chapitres", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete" }),
      pieces: piecesAvec("Axion-IA.", "axion ia.", "AXION-IA."),
    });
    expect(() => runBrandControl(ctx)).toThrowError(/plafond/);
  });

  it("les mentions se CUMULENT à travers les pièces — deux par chapitre ne font pas deux au total", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete" }),
      pieces: piecesAvec("Axion-IA et encore Axion-IA.", "Axion-IA à nouveau."),
    });
    expect(() => runBrandControl(ctx)).toThrowError(/3 références/);
  });

  /**
   * D-113. Le plafond était écrit « 2 » en dur ICI et « DEUX » en toutes lettres dans la
   * consigne envoyée au modèle (`interdits()` de `context.ts`). Tant que les deux valeurs
   * coïncidaient, la duplication ne se voyait pas ; le jour où l'une bouge, le pipeline
   * demande un nombre au modèle et en contrôle un autre — un livre refusé pour avoir obéi.
   * Les deux passent désormais par `plafondDeMentions`.
   */
  it("le plafond demandé est celui qui est contrôlé : quatre mentions passent quand on en demande quatre", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete", brandMentions: 4 }),
      pieces: piecesAvec("Axion-IA et encore Axion-IA.", "axion-ia.com puis Axion IA."),
    });
    expect(runBrandControl(ctx)).toEqual({ scanned: 2, occurrences: 4, level: "mention-discrete" });
  });

  it("le plafond relevé reste un plafond : la cinquième mention échoue quand on en a demandé quatre", () => {
    const ctx = contexte({
      options: options({ brand: "mention-discrete", brandMentions: 4 }),
      pieces: piecesAvec("Axion-IA, Axion-IA, Axion-IA.", "axion-ia.com et Axion IA."),
    });
    expect(() => runBrandControl(ctx)).toThrowError(/plafond « mention discrète » est de 4/);
  });

  it("un manuscrit VIDE (aucune pièce) : zéro partout, pas de division ni de plantage", () => {
    const ctx = contexte({ options: options({ brand: "aucune" }), pieces: [] });
    expect(runBrandControl(ctx)).toEqual({ scanned: 0, occurrences: 0, level: "aucune" });
  });
});
