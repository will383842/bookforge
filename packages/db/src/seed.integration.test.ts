/**
 * TEST D'INTÉGRATION — LES SEEDS SONT REJOUABLES (docs/16 §1 : « Intégration (Vitest +
 * Postgres/Redis de test) » ; docs/04 « Points de conception » §3 : « toute migration
 * régénère les seeds idempotents »).
 *
 * Ce que ce fichier PROUVE, contre une vraie base PostgreSQL :
 *  1. `runSeeds` exécuté DEUX FOIS produit exactement le même référentiel — 9 moules,
 *     44 définitions de juges (22 clés × 2 langues), 3 profils de narration, 1 persona,
 *     57 gabarits hors phase `moule` (docs/03 §3, docs/07 §1, DECISIONS D-011) ;
 *  2. aucune clé unique n'est dédoublée par le second passage ;
 *  3. les invariants du référentiel tiennent EN BASE (et pas seulement dans les
 *     constantes TypeScript que `checkSeedInvariants` contrôle déjà) ;
 *  4. le comportement RÉEL du seed face à une ligne modifiée à la main : ce que Will
 *     édite est préservé, ce qui est versionné avec le code est rétabli (docs/07 §5).
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : la machine de développement n'a ni
 * Docker ni PostgreSQL. Le socle (création de la base + `migrate deploy`) est monté dans
 * `beforeAll` ; s'il n'aboutit pas, chaque test s'ARRÊTE par `ctx.skip(raison)` et
 * apparaît IGNORÉ dans le rapport Vitest — jamais vert en prétendant avoir vérifié quoi
 * que ce soit.
 */

import { beforeAll, afterAll, describe, expect, it, type TestContext } from "vitest";
import { errorMessage, judgeRubricSchema, MOLD_KEYS, PROMPT_PHASES } from "@bookforge/shared";
import type { PrismaClient } from "./client";
import {
  CORE_PROMPT_COUNT,
  EMPTY_TEMPLATE_MARKER,
  JUDGE_SEEDS,
  MOLD_SEEDS,
  NARRATION_SEEDS,
  PERSONA_SEEDS,
  runSeeds,
  type SeedReport,
} from "./seed";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "./testing";

/* ------------------------------------------------------- socle et honnêteté du rapport */

let client: PrismaClient | undefined;
/** Raison de l'ignorance, ou `undefined` si la base de test est réellement là. */
let unavailable: string | undefined;

/**
 * Monte la base de test. Ne JETTE JAMAIS : un socle absent doit produire des tests
 * IGNORÉS, pas une suite rouge (une machine sans Docker n'est pas une régression).
 */
async function prepareDatabase(): Promise<void> {
  const url = testDatabaseUrl();
  if (!url) {
    unavailable =
      "aucune base de test configurée : définir TEST_DATABASE_URL (ou DATABASE_URL) dans `.env`.";
    return;
  }
  if (!(await ensureTestDatabase())) {
    unavailable =
      `serveur PostgreSQL injoignable pour la base de test — ` +
      `lancer « docker compose up -d » (docs/03 §3).`;
    return;
  }
  try {
    migrateTestDatabase();
  } catch (error) {
    unavailable = `« prisma migrate deploy » a échoué sur la base de test : ${errorMessage(error)}`;
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    unavailable = "la base de test existe mais ne répond pas à « SELECT 1 ».";
    return;
  }
  client = createTestClient();
}

/** Coupe le test en IGNORÉ (avec la raison) quand le socle n'a pas pu être monté. */
function skipWithoutDatabase(ctx: TestContext): void {
  if (unavailable !== undefined) ctx.skip(unavailable);
}

/** Le client de test, ou test ignoré. */
function db(ctx: TestContext): PrismaClient {
  skipWithoutDatabase(ctx);
  if (!client) throw new Error("Base de test annoncée disponible mais client absent.");
  return client;
}

/** Valeur capturée par un `beforeAll`, ou test ignoré. */
function captured<T>(ctx: TestContext, value: T | undefined, what: string): T {
  skipWithoutDatabase(ctx);
  if (value === undefined) throw new Error(`${what} : non capturé par beforeAll.`);
  return value;
}

/* --------------------------------------------------------------------------- comptages */

interface ReferentialCounts {
  molds: number;
  judges: number;
  narrationProfiles: number;
  personas: number;
  promptTemplates: number;
  /** Décompte des 57 : la phase `moule` en est EXCLUE (DECISIONS D-011, docs/10 §4). */
  promptTemplatesHorsMoule: number;
}

async function countReferentials(prisma: PrismaClient): Promise<ReferentialCounts> {
  const [molds, judges, narrationProfiles, personas, promptTemplates, promptTemplatesHorsMoule] =
    await Promise.all([
      prisma.mold.count(),
      prisma.judgeDefinition.count(),
      prisma.narrationProfile.count(),
      prisma.authorPersona.count(),
      prisma.promptTemplate.count(),
      prisma.promptTemplate.count({ where: { phase: { not: "moule" } } }),
    ]);
  return { molds, judges, narrationProfiles, personas, promptTemplates, promptTemplatesHorsMoule };
}

/* ------------------------------------------------------------------------------ suite */

let firstReport: SeedReport | undefined;
let secondReport: SeedReport | undefined;
let countsAfterFirst: ReferentialCounts | undefined;
let countsAfterSecond: ReferentialCounts | undefined;

// Socle et fermeture au niveau du FICHIER : les deux suites ci-dessous partagent le même
// client, et un `afterAll` de suite le fermerait avant la seconde.
beforeAll(async () => {
  await prepareDatabase();
});

afterAll(async () => {
  await client?.$disconnect();
});

describe("seeds idempotents sur une vraie base (docs/04 §3, docs/16 §1)", () => {
  beforeAll(async () => {
    if (!client) return;

    // Base vierge : le test doit mesurer l'effet des seeds, pas celui d'un état résiduel.
    await resetTestDatabase(client);

    firstReport = await runSeeds(client);
    countsAfterFirst = await countReferentials(client);

    // LE point du test : le SECOND passage, celui qui dédoublerait tout si un `upsert`
    // avait été écrit sur la mauvaise clé.
    secondReport = await runSeeds(client);
    countsAfterSecond = await countReferentials(client);
  });

  it("rend deux fois le même rapport de seed, aux valeurs exactes de docs/03 §3", (ctx) => {
    const first = captured(ctx, firstReport, "rapport du premier passage");
    const second = captured(ctx, secondReport, "rapport du second passage");

    const expected: SeedReport = {
      molds: 9,
      judges: 44,
      narrationProfiles: 3,
      personas: 1,
      promptTemplates: CORE_PROMPT_COUNT,
    };
    expect(first).toEqual(expected);
    expect(second).toEqual(expected);
  });

  it("laisse la base dans un état STRICTEMENT identique après le second passage", (ctx) => {
    const after1 = captured(ctx, countsAfterFirst, "comptes après le premier passage");
    const after2 = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(after2).toEqual(after1);
  });

  it("seede 9 moules, et exactement les 9 clés de MOLD_KEYS", async (ctx) => {
    const prisma = db(ctx);
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(counts.molds).toBe(9);

    const keys = (await prisma.mold.findMany({ select: { key: true } })).map((mold) => mold.key);
    expect([...keys].sort()).toEqual([...MOLD_KEYS].sort());
  });

  it("seede 44 définitions de juges : 22 clés × 2 langues (docs/08 §1)", async (ctx) => {
    const prisma = db(ctx);
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(counts.judges).toBe(44);

    const judges = await prisma.judgeDefinition.findMany({
      select: { key: true, language: true },
    });
    expect(new Set(judges.map((judge) => judge.key)).size).toBe(22);
    expect(judges.filter((judge) => judge.language === "fr")).toHaveLength(22);
    expect(judges.filter((judge) => judge.language === "en")).toHaveLength(22);
  });

  it("seede 3 profils de narration et 1 persona d'exemple (docs/03 §3)", (ctx) => {
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(counts.narrationProfiles).toBe(3);
    expect(counts.personas).toBe(1);
  });

  it("seede 57 gabarits HORS phase « moule » (docs/07 §1, DECISIONS D-011)", (ctx) => {
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    // D-011 : « Le décompte des 57 se fait en excluant la phase `moule` ». Au lot 1 le
    // seed cœur n'écrit aucun gabarit de moule — les deux comptes coïncident donc, et
    // c'est précisément ce que ce test fige avant que les moules n'en déclarent (docs/10 §4).
    expect(counts.promptTemplatesHorsMoule).toBe(CORE_PROMPT_COUNT);
    expect(counts.promptTemplatesHorsMoule).toBe(57);
    expect(counts.promptTemplates).toBe(CORE_PROMPT_COUNT);
  });

  it("ne dédouble AUCUNE clé unique après le second passage", async (ctx) => {
    const prisma = db(ctx);

    const molds = await prisma.mold.findMany({ select: { key: true } });
    const judges = await prisma.judgeDefinition.findMany({
      select: { key: true, language: true, version: true },
    });
    const profiles = await prisma.narrationProfile.findMany({ select: { name: true } });
    const personas = await prisma.authorPersona.findMany({ select: { penName: true } });
    const templates = await prisma.promptTemplate.findMany({
      select: { key: true, version: true },
    });

    // Garde-fou : un référentiel vide rendrait les unicités ci-dessous vraies pour rien.
    expect(molds.length).toBe(MOLD_SEEDS.length);
    expect(judges.length).toBe(JUDGE_SEEDS.length);
    expect(profiles.length).toBe(NARRATION_SEEDS.length);
    expect(personas.length).toBe(PERSONA_SEEDS.length);
    expect(templates.length).toBe(CORE_PROMPT_COUNT);

    const unique = (values: readonly string[]): number => new Set(values).size;
    expect(unique(molds.map((row) => row.key))).toBe(molds.length);
    expect(unique(judges.map((row) => `${row.key}|${row.language}|${row.version}`))).toBe(
      judges.length,
    );
    expect(unique(profiles.map((row) => row.name))).toBe(profiles.length);
    expect(unique(personas.map((row) => row.penName))).toBe(personas.length);
    expect(unique(templates.map((row) => `${row.key}|${row.version}`))).toBe(templates.length);
  });

  it("donne à CHAQUE juge une grille ancrée non vide (docs/08 §2)", async (ctx) => {
    const prisma = db(ctx);
    const judges = await prisma.judgeDefinition.findMany({
      select: { key: true, language: true, rubric: true },
    });
    expect(judges.length).toBe(44);

    for (const judge of judges) {
      const parsed = judgeRubricSchema.safeParse(judge.rubric);
      const label = `${judge.key} (${judge.language})`;
      expect(parsed.success, `${label} : grille non conforme au schéma zod`).toBe(true);
      if (!parsed.success) continue;
      expect(parsed.data.criteria.length, `${label} : grille sans critère`).toBeGreaterThan(0);
      for (const criterion of parsed.data.criteria) {
        expect(
          criterion.anchors.length,
          `${label} / ${criterion.key} : critère sans ancre chiffrée`,
        ).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("n'écrit aucune phase de gabarit hors de PROMPT_PHASES (docs/04, D-011)", async (ctx) => {
    const prisma = db(ctx);
    const templates = await prisma.promptTemplate.findMany({ select: { key: true, phase: true } });
    expect(templates.length).toBeGreaterThan(0);

    const allowed = new Set<string>(PROMPT_PHASES);
    for (const template of templates) {
      expect(
        allowed.has(template.phase),
        `${template.key} : phase inconnue « ${template.phase} »`,
      ).toBe(true);
    }
  });
});

/* ------------------------------------------------ ce que le seed écrase, ce qu'il garde */

describe("comportement RÉEL du seed face à une ligne modifiée à la main (docs/07 §5)", () => {
  const MOLD_KEY = "essai";
  const TEMPLATE_KEY = "E3-redacteur-chapitre";
  const TEXTE_REDIGE = "# Gabarit rédigé par Will au lot 3 — ne doit JAMAIS être écrasé.";

  beforeAll(async () => {
    if (!client) return;

    // Partir d'un référentiel sain, puis le salir volontairement.
    await runSeeds(client);

    await client.mold.update({ where: { key: MOLD_KEY }, data: { name: "NOM SABOTÉ" } });
    await client.judgeDefinition.updateMany({
      where: { key: "J1-enfant", language: "fr" },
      data: { name: "JUGE SABOTÉ", blocking: false },
    });
    await client.narrationProfile.updateMany({
      where: { name: "Fable à deux mentors" },
      data: { inspiredBy: "RÉFÉRENCE SABOTÉE" },
    });
    await client.authorPersona.updateMany({
      where: { penName: "Camille Roy" },
      data: { bio: "Bio réécrite par Will — son texte, pas celui du dépôt." },
    });
    await client.promptTemplate.update({
      where: { key_version: { key: TEMPLATE_KEY, version: 1 } },
      data: { template: TEXTE_REDIGE, phase: "moule", model: "opus" },
    });

    // Le passage qui tranche.
    await runSeeds(client);
  });

  it("RÉTABLIT le nom d'un moule (donnée versionnée avec le code, docs/10 §4)", async (ctx) => {
    const prisma = db(ctx);
    const mold = await prisma.mold.findUniqueOrThrow({ where: { key: MOLD_KEY } });
    const seeded = MOLD_SEEDS.find((candidate) => candidate.key === MOLD_KEY);
    expect(seeded).toBeDefined();
    expect(mold.name).toBe(seeded?.name);
  });

  it("RÉTABLIT le nom et le caractère bloquant d'un juge (docs/08 §1)", async (ctx) => {
    const prisma = db(ctx);
    const judge = await prisma.judgeDefinition.findFirstOrThrow({
      where: { key: "J1-enfant", language: "fr" },
    });
    const seeded = JUDGE_SEEDS.find(
      (candidate) => candidate.key === "J1-enfant" && candidate.language === "fr",
    );
    expect(seeded).toBeDefined();
    expect(judge.name).toBe(seeded?.name);
    expect(judge.blocking).toBe(seeded?.blocking);
    expect(judge.blocking).toBe(true);
  });

  it("RÉTABLIT la référence indicative d'un profil de narration", async (ctx) => {
    const prisma = db(ctx);
    const profile = await prisma.narrationProfile.findUniqueOrThrow({
      where: { name: "Fable à deux mentors" },
    });
    const seeded = NARRATION_SEEDS.find((candidate) => candidate.name === "Fable à deux mentors");
    expect(seeded).toBeDefined();
    expect(profile.inspiredBy).toBe(seeded?.inspiredBy ?? null);
  });

  it("PRÉSERVE la bio du persona : elle appartient à Will (seed.ts, `update: {}`)", async (ctx) => {
    const prisma = db(ctx);
    const persona = await prisma.authorPersona.findUniqueOrThrow({
      where: { penName: "Camille Roy" },
    });
    // Comportement VOULU et documenté dans seed.ts : « on ne réécrit que ce qui est
    // absent, jamais ce qu'il a édité ». Le seed n'est donc PAS un rétablissement
    // universel — il distingue référentiel (repris) et donnée utilisateur (gardée).
    expect(persona.bio).toBe("Bio réécrite par Will — son texte, pas celui du dépôt.");
    expect(persona.bio).not.toContain("Camille Roy écrit sur les technologies");
  });

  it("PRÉSERVE le TEXTE d'un gabarit rédigé mais RÉTABLIT ses métadonnées", async (ctx) => {
    const prisma = db(ctx);
    const template = await prisma.promptTemplate.findUniqueOrThrow({
      where: { key_version: { key: TEMPLATE_KEY, version: 1 } },
    });
    // seed.ts : « Ne JAMAIS écraser un gabarit rédigé (lot 3) ni une édition de Will ».
    expect(template.template).toBe(TEXTE_REDIGE);
    expect(template.template).not.toContain(EMPTY_TEMPLATE_MARKER);
    // …mais phase et modèle sont du référentiel : ils reviennent (`update: { phase, model }`).
    expect(template.phase).toBe("ecriture");
    expect(template.model).toBe("sonnet");
  });
});
