/**
 * LES DEUX PREUVES QUI MANQUAIENT (PR 51, point 10), contre une VRAIE base, passerelle simulée.
 *
 * 1. Sans l'option, un livre passe par `executeStep` (via `driveRun`) et sa demande compilée et
 *    son empreinte (`StepState.inputHash`) valent des valeurs FIGÉES : un livre d'avant ne repaie
 *    rien. Si ces valeurs bougent, on corrige le code, jamais la valeur.
 * 2. En `clarte-1`, une passe de réécriture passe par `appliquerPasse` (via le tribunal du
 *    chapitre) et le bloc de consignes se trouve dans sa demande.
 *
 * Sans base joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ ; la porte
 * `gate.yml` exige qu'il ne le soit pas.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, type RunPlanStep } from "@bookforge/shared";
import {
  createMockGateway,
  createPrismaJournal,
  type LlmGateway,
  type LlmRequest,
  type LlmResult,
} from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { driveRun } from "../drive";
import { buildContext, upsertPiece, type ExecutorDeps } from "../execute";
import { launchRun } from "../run";
import { runChapterTribunal } from "../tribunal";

const log = createLogger({ name: "clarte-preuves", level: "error" });
const TEMPLATES = new Map(loadTemplates().map((t) => [t.key, t]));
const sha = (texte: string): string => createHash("sha256").update(texte).digest("hex");

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma, { onWarning: () => {} });
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

const BREF = {
  version: 1,
  sujet: "Sauvegarder ses fichiers",
  lecteur: "Quelqu'un qui ne sait pas par où commencer",
  promesse: "Savoir en une soirée si ses fichiers sont vraiment protégés",
  style: { cle: "direct" },
  histoires: [],
  faits: [],
  mode: "api",
  nomAuteur: "Plume",
  biographie: { texte: "Une biographie.", versionFiche: "v1" },
};

async function livre(client: PrismaClient, titre: string, launchBrief?: object): Promise<string> {
  const mold = await client.mold.findFirstOrThrow({ where: { key: "guide" } });
  const book = await client.book.create({
    data: {
      title: titre,
      personaId: personaId ?? "",
      moldId: mold.id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
      ...(launchBrief === undefined ? {} : { launchBrief }),
    },
  });
  return book.id;
}

describe("sans l'option : demande et empreinte figées, par executeStep", () => {
  const demandes: { stepKey: string; compiled: string }[] = [];
  let empreintes = new Map<string, string>();

  beforeAll(async () => {
    if (prisma === undefined) return;
    const client = prisma;
    const bookId = await livre(client, "Guide d'avant");
    const { runId } = await launchRun(client, { bookId });
    const mock = createMockGateway({
      journal: createPrismaJournal(client, () => {}),
      sleep: async () => {},
    });
    const gateway: LlmGateway = {
      async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
        demandes.push({ stepKey: request.meta.stepKey ?? "", compiled: request.compiled });
        return mock.run<T>(request);
      },
    };
    const deps: ExecutorDeps = { prisma: client, gateway, templates: TEMPLATES, log };
    await driveRun(deps, runId, { maxSteps: 400, stopBefore: (pas) => pas.key === "E7" });
    const lignes = await client.stepState.findMany({
      where: { runId, stepKey: { in: ["A4", "E2:chapitre:1", "E3:chapitre:1"] } },
      select: { stepKey: true, inputHash: true },
    });
    empreintes = new Map(lignes.map((l) => [l.stepKey, l.inputHash ?? ""]));
  }, 300_000);

  // Mesurées sur l'ancienne chaîne, sans l'option, et stables d'un lancement à l'autre.
  const FIGE: Record<string, { sha256: string; longueur: number; empreinte: string }> = {
    A4: {
      sha256: "1ab73f9e8d40974879ee89ce34899521e97e4431cd20ea06790d76dc1f7ffb87",
      longueur: 32125,
      empreinte: "36e390a907ba5f61d5dec2d33fa5ffd6b5e1272afe1d8f9c4e36448c0d9c4416",
    },
    "E2:chapitre:1": {
      sha256: "d4042114f98d68afad65ce8fb29fb55c2c37112b3859377d5e584dea6a0c8991",
      longueur: 32561,
      empreinte: "21c125fe3dc3dc9c016dac7f054819e86056ea09c8ba0ef3bf237e7d4704f80b",
    },
    "E3:chapitre:1": {
      sha256: "909671bf4b23cf2269ac1890b4d578b6fef53162dca641a29a08a5a828f89e93",
      longueur: 39553,
      empreinte: "791d2b160b7b2b4f69c013d17f151f61f5f029a927a7ebeb07be2cbf4fade88e",
    },
  };

  for (const cle of ["A4", "E2:chapitre:1", "E3:chapitre:1"]) {
    it(`${cle} : demande et empreinte valent les valeurs figées`, (ctx) => {
      exige(ctx, prisma, "base");
      const demande = demandes.find((d) => d.stepKey === cle);
      expect(demande, `demande de ${cle}`).toBeDefined();
      const mesure = {
        sha256: sha(demande?.compiled ?? ""),
        longueur: demande?.compiled.length ?? 0,
        empreinte: empreintes.get(cle) ?? "",
      };
      expect(mesure).toEqual(FIGE[cle]);
    });
  }
});

describe("le glossaire arrive toujours dans le même ordre (D-201)", () => {
  it("suit la date de création, jamais l'ordre de lecture de la base", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "Guide au glossaire");
    const { runId } = await launchRun(client, { bookId });
    // Ni l'ordre d'insertion (a, b, c) ni l'ordre alphabétique (a, b, c) : seul le tri le donne.
    for (const [term, minute] of [
      ["a", 2],
      ["b", 3],
      ["c", 1],
    ] as const) {
      await client.glossaryEntry.create({
        data: {
          bookId,
          language: "fr",
          term,
          definition: `Définition de ${term}.`,
          firstChapter: 1,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
        },
      });
    }
    const gateway = createMockGateway({ fixtures: {}, loadFromDisk: false });
    const deps: ExecutorDeps = { prisma: client, gateway, templates: TEMPLATES, log };
    const etape: RunPlanStep = {
      key: "E2:chapitre:1",
      dependsOn: [],
      cost: 1,
      queue: "llm",
      mechanical: false,
      humanGate: false,
      chapterIndex: 1,
    };
    const { ctx: contexte } = await buildContext(deps, runId, etape);
    expect(contexte.glossary).toEqual(["c", "a", "b"]);
    expect(contexte.glossaryEntries.map((entree) => entree.term)).toEqual(["c", "a", "b"]);
  }, 60_000);
});

describe("clarte-1 : la passe de réécriture reçoit le bloc par appliquerPasse", () => {
  it("la demande de W3 contient le bloc et la fiche du chapitre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "Guide de clarté", { ...BREF, chaine: "clarte-1" });
    const { runId } = await launchRun(client, { bookId, until: ["TRIBUNAL:chapitre:1"] });
    const fiche = {
      principe: "Une copie unique n'est pas une sauvegarde.",
      questionLecteur: "Pourquoi mes fichiers peuvent-ils disparaître sans prévenir ?",
      reponse: "Parce qu'aucune copie n'existe ailleurs.",
      reprend: "rien",
      prepare: "rien",
      histoiresReservees: [],
      motsExpliques: [{ mot: "redondance", explication: "une copie de plus", exempleLocal: false }],
    };
    for (const [stepKey, output] of [
      ["S1", { identity: "Guide pratique de la sauvegarde personnelle." }],
      ["E1", { styleGuide: "Phrases courtes, verbes d'action, aucun jargon." }],
      ["R5", { analogies: [{ id: "a1", concept: "c", analogy: "les deux clés" }] }],
      [
        "A4",
        {
          briefs: [1, 2, 3].map((position) => ({
            position,
            workingTitle: `C${position}`,
            brief: { objective: "o", promise: "p", targetWords: 1_500, clarte: fiche },
          })),
          totalTargetWords: 4_500,
          wordBudgetNote: "ok",
        },
      ],
    ] as const) {
      await client.stepState.upsert({
        where: { runId_stepKey: { runId, stepKey } },
        update: { status: "done", output: output as never },
        create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
      });
    }
    await upsertPiece(
      { prisma: client },
      {
        bookId,
        locale: "fr",
        position: 2,
        kind: "chapitre",
        title: "Chapitre 1 — La redondance",
        content: PHRASE_LONGUE.repeat(8),
        producedBy: "E3-redacteur-chapitre",
        summary: "Trois phrases interminables.",
      },
    );

    const demandes: LlmRequest[] = [];
    const mock = createMockGateway({
      fixtures: {},
      scenarios: { "W3-simplificateur-radical": { quotaOnce: true } },
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    });
    const gateway: LlmGateway = {
      async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
        demandes.push(request);
        return mock.run<T>(request);
      },
    };
    const deps: ExecutorDeps = { prisma: client, gateway, templates: TEMPLATES, log };
    const etape: RunPlanStep = {
      key: "TRIBUNAL:chapitre:1",
      dependsOn: [],
      cost: 1,
      queue: "llm",
      mechanical: true,
      humanGate: false,
      chapterIndex: 1,
    };
    const { ctx: contexte } = await buildContext(deps, runId, etape);
    expect(contexte.options.chaine).toBe("clarte-1");
    await runChapterTribunal(deps, runId, contexte, 1).catch(() => undefined);

    const w3 = demandes.find((d) => d.promptKey === "W3-simplificateur-radical");
    expect(w3, "la passe W3 est partie").toBeDefined();
    expect(w3?.compiled).toContain("CONSIGNES DE CE LIVRE");
    expect(w3?.compiled).toContain("Pourquoi mes fichiers peuvent-ils disparaître sans prévenir ?");
    expect(w3?.compiled).toContain("DÉBUT DE LA FICHE");
  }, 120_000);
});

const PHRASE_LONGUE =
  "Lorsque l'on considère l'ensemble des dispositifs de sauvegarde disponibles aujourd'hui " +
  "pour un particulier soucieux de conserver durablement ses documents personnels, il " +
  "apparaît que la multiplication des supports constitue une réponse partielle mais " +
  "néanmoins raisonnable à la question posée. ";
