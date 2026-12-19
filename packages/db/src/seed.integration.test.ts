/**
 * TEST D'INTÉGRATION — LES SEEDS SONT REJOUABLES (docs/16 §1 : « Intégration (Vitest +
 * Postgres/Redis de test) » ; docs/04 « Points de conception » §3 : « toute migration
 * régénère les seeds idempotents »).
 *
 * Ce que ce fichier PROUVE, contre une vraie base PostgreSQL :
 *  1. `runSeeds` exécuté DEUX FOIS produit exactement le même référentiel — 9 moules,
 *     44 définitions de juges (22 clés × 2 langues), 5 profils de narration, 1 persona,
 *     57 gabarits hors phase `moule` (docs/03 §3, docs/07 §1, DECISIONS D-011) et, en
 *     plus, « la somme des gabarits déclarés par les moules seedés » (docs/10 §4) ;
 *  2. aucune clé unique n'est dédoublée par le second passage ;
 *  3. les invariants du référentiel tiennent EN BASE (et pas seulement dans les
 *     constantes TypeScript que `checkSeedInvariants` contrôle déjà) ;
 *  4. le TEXTE des gabarits vient réellement du disque (docs/07 §1 : « le seed les charge
 *     en base »), et non d'un placeholder ;
 *  5. le comportement RÉEL du seed face à une ligne modifiée à la main : ce que Will
 *     édite est préservé, ce qui est versionné avec le code est rétabli (docs/07 §5).
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : la machine de développement n'a ni
 * Docker ni PostgreSQL. Le socle (création de la base + `migrate deploy`) est monté dans
 * `beforeAll` ; s'il n'aboutit pas, chaque test s'ARRÊTE par `ctx.skip(raison)` et
 * apparaît IGNORÉ dans le rapport Vitest — jamais vert en prétendant avoir vérifié quoi
 * que ce soit.
 */

import { beforeAll, afterAll, describe, expect, it, type TestContext } from "vitest";
import {
  errorMessage,
  jsonSchemaDocumentSchema,
  judgeRubricSchema,
  MOLD_KEYS,
  PROMPT_PHASES,
} from "@bookforge/shared";
import type { PrismaClient } from "./client";
import {
  CORE_PROMPT_COUNT,
  EMPTY_TEMPLATE_MARKER,
  JUDGE_SEEDS,
  MOLD_PROMPT_TEMPLATE_SEEDS,
  MOLD_SEEDS,
  NARRATION_SEEDS,
  PERSONA_SEEDS,
  expectedPromptTemplateCount,
  resolvePromptTemplates,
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
/** Ce que le seed a DIT à voix haute pendant le premier passage. */
const avertissements: string[] = [];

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

    firstReport = await runSeeds(client, {
      onWarning: (message) => avertissements.push(message),
    });
    countsAfterFirst = await countReferentials(client);

    // LE point du test : le SECOND passage, celui qui dédoublerait tout si un `upsert`
    // avait été écrit sur la mauvaise clé.
    secondReport = await runSeeds(client, { onWarning: () => undefined });
    countsAfterSecond = await countReferentials(client);
  });

  it("rend deux fois le même rapport de seed, aux valeurs exactes de docs/03 §3", (ctx) => {
    const first = captured(ctx, firstReport, "rapport du premier passage");
    const second = captured(ctx, secondReport, "rapport du second passage");

    // Deux passages, un seul rapport : l'idempotence se lit d'abord ici.
    expect(second).toEqual(first);

    // Le total N'EST PAS écrit en dur : « 57 + somme des gabarits déclarés par les moules
    // seedés » (docs/10 §4). Un nombre figé ici casserait au premier moule ajouté, et
    // quelqu'un le « corrigerait » à la main — le code nouveau que docs/10 §4 interdit.
    const disque = resolvePromptTemplates();
    expect(first.molds).toBe(9);
    expect(first.judges).toBe(56);
    expect(first.narrationProfiles).toBe(5);
    expect(first.personas).toBe(1);
    expect(first.promptTemplates).toBe(expectedPromptTemplateCount());
    expect(first.corePromptTemplates).toBe(CORE_PROMPT_COUNT);
    expect(first.moldPromptTemplates).toBe(MOLD_PROMPT_TEMPLATE_SEEDS.length);
    expect(first.corePromptTemplates + first.moldPromptTemplates).toBe(first.promptTemplates);
    expect([...first.missingTemplates]).toEqual([...disque.missingKeys]);
  });

  it("DIT ce qui manque au lieu de le taire (docs/07 §1, règle de fond du projet)", (ctx) => {
    const first = captured(ctx, firstReport, "rapport du premier passage");

    // Contrat : tout gabarit sans fichier `.md` figure dans le rapport ET a été annoncé.
    // Le tableau peut être vide — c'est alors que TOUT est rédigé, et le test le prouve en
    // le confrontant au disque, jamais en supposant.
    expect([...first.missingTemplates].sort()).toEqual([...resolvePromptTemplates().missingKeys]);

    if (first.missingTemplates.length > 0) {
      const annonce = avertissements.join("\n");
      for (const key of first.missingTemplates) {
        expect(annonce, `${key} : absence non annoncée`).toContain(key);
      }
    }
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

  it("seede 56 définitions de juges : 28 clés × 2 langues (docs/08 §1, 5.2)", async (ctx) => {
    const prisma = db(ctx);
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(counts.judges).toBe(56);

    const judges = await prisma.judgeDefinition.findMany({
      select: { key: true, language: true },
    });
    expect(new Set(judges.map((judge) => judge.key)).size).toBe(28);
    expect(judges.filter((judge) => judge.language === "fr")).toHaveLength(28);
    expect(judges.filter((judge) => judge.language === "en")).toHaveLength(28);
  });

  it("seede 5 profils de narration et 1 persona d'exemple (docs/03 §3)", (ctx) => {
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");
    expect(counts.narrationProfiles).toBe(5);
    expect(counts.personas).toBe(1);
  });

  it("seede « 57 + somme des gabarits déclarés par les moules » (docs/10 §4)", async (ctx) => {
    const prisma = db(ctx);
    const counts = captured(ctx, countsAfterSecond, "comptes après le second passage");

    // D-011 : « Le décompte des 57 se fait en excluant la phase `moule` ».
    expect(counts.promptTemplatesHorsMoule).toBe(CORE_PROMPT_COUNT);
    // Le nombre EN DUR double la constante à dessein : si quelqu'un modifie
    // `CORE_PROMPT_COUNT` pour faire passer un gate, cette ligne le rattrape. Elle se met à
    // jour avec une DÉCISION, jamais pour réparer un test rouge.
    // 58 → 59 : `T5-buzz-en` (D-106), le Bureau du Buzz de la langue traduite.
    expect(counts.promptTemplatesHorsMoule).toBe(59);

    // LE test de comptage contractuel de docs/10 §4, calculé DEPUIS les configs de moules.
    expect(counts.promptTemplates).toBe(expectedPromptTemplateCount());

    // …et il ne suffit pas que le TOTAL tombe juste : ce sont bien les clés déclarées par
    // les moules qui sont en base, chacune en phase « moule ».
    const enBase = await prisma.promptTemplate.findMany({
      where: { phase: "moule" },
      select: { key: true },
    });
    expect([...enBase.map((row) => row.key)].sort()).toEqual(
      [...MOLD_PROMPT_TEMPLATE_SEEDS.map((template) => template.key)].sort(),
    );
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
    expect(templates.length).toBe(expectedPromptTemplateCount());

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
    expect(judges.length).toBe(56);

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

  it("écrit le VRAI texte des gabarits, chargé depuis le disque (docs/07 §1)", async (ctx) => {
    const prisma = db(ctx);
    const disque = new Map(resolvePromptTemplates().templates.map((t) => [t.key, t]));
    const enBase = await prisma.promptTemplate.findMany({
      select: { key: true, phase: true, model: true, template: true, outputSchema: true },
    });
    expect(enBase.length).toBe(expectedPromptTemplateCount());

    for (const row of enBase) {
      const attendu = disque.get(row.key);
      expect(attendu, `${row.key} : ligne en base sans gabarit déclaré`).toBeDefined();
      if (!attendu) continue;

      expect(row.phase, `${row.key} : phase`).toBe(attendu.phase);
      expect(row.model, `${row.key} : modèle`).toBe(attendu.model);
      expect(row.template, `${row.key} : texte`).toBe(attendu.template);

      // Le miroir zod de la colonne `Json` (docs/04) doit accepter ce qu'on y a mis.
      const parsed = jsonSchemaDocumentSchema.safeParse(row.outputSchema);
      expect(parsed.success, `${row.key} : outputSchema non conforme au miroir zod`).toBe(true);

      if (attendu.missing) {
        // Un gabarit non rédigé le DIT en base : personne ne peut le confondre avec un
        // prompt prêt à l'emploi.
        expect(row.template).toContain(EMPTY_TEMPLATE_MARKER);
      } else {
        expect(row.template).not.toContain(EMPTY_TEMPLATE_MARKER);
        // `outputSchema` est un RENVOI vers le schéma zod du prompt, pas une copie du
        // schéma (voir seed/prompts.ts, arbitrage `PromptOutputSchemaRef`).
        expect(row.outputSchema).toMatchObject({ $ref: attendu.outputSchema.$ref });
      }
    }
  });
});

/* ------------------------------------------------ ce que le seed écrase, ce qu'il garde */

describe("comportement RÉEL du seed face à une ligne modifiée à la main (docs/07 §5)", () => {
  const MOLD_KEY = "essai";
  const TEMPLATE_KEY = "E3-redacteur-chapitre";
  const TEXTE_SABOTE = "# Version 1 sabotée — le seed doit la rétablir depuis le disque.";
  const TEXTE_EDITE_PAR_WILL = "# Ma version à moi (docs/07 §5 : une édition crée une VERSION).";

  beforeAll(async () => {
    if (!client) return;

    // Partir d'un référentiel sain, puis le salir volontairement.
    await runSeeds(client, { onWarning: () => undefined });

    // L'édition de Will telle que docs/07 §5 la définit : une NOUVELLE version. Le seed ne
    // doit ni la lire, ni la toucher, ni la compter.
    await client.promptTemplate.create({
      data: {
        key: TEMPLATE_KEY,
        version: 2,
        phase: "ecriture",
        model: "opus",
        template: TEXTE_EDITE_PAR_WILL,
        outputSchema: { $ref: "chapterDraftSchema" },
        active: true,
      },
    });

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
      data: { template: TEXTE_SABOTE, phase: "moule", model: "opus" },
    });

    // Le passage qui tranche.
    await runSeeds(client, { onWarning: () => undefined });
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

  it("RÉTABLIT la version 1 d'un gabarit depuis le disque (docs/07 §1)", async (ctx) => {
    const prisma = db(ctx);
    const template = await prisma.promptTemplate.findUniqueOrThrow({
      where: { key_version: { key: TEMPLATE_KEY, version: 1 } },
    });
    const surDisque = resolvePromptTemplates().templates.find((t) => t.key === TEMPLATE_KEY);
    expect(surDisque, `${TEMPLATE_KEY} : absent du référentiel résolu`).toBeDefined();

    // La version 1 appartient au DÉPÔT : « le seed les charge en base » (docs/07 §1). Elle
    // est donc rétablie comme le nom d'un moule ou la grille d'un juge — texte compris.
    expect(template.template).toBe(surDisque?.template);
    expect(template.template).not.toBe(TEXTE_SABOTE);
    if (surDisque && !surDisque.missing) {
      expect(template.template).not.toContain(EMPTY_TEMPLATE_MARKER);
    }
    // …et ses métadonnées avec (le sabotage avait mis phase « moule » et modèle « opus »).
    expect(template.phase).toBe("ecriture");
    expect(template.model).toBe(surDisque?.model);
  });

  it("NE TOUCHE PAS une version éditée par Will — docs/07 §5 : une édition crée une version", async (ctx) => {
    const prisma = db(ctx);
    const edite = await prisma.promptTemplate.findUniqueOrThrow({
      where: { key_version: { key: TEMPLATE_KEY, version: 2 } },
    });

    // C'est LA garantie qui remplace un `editedByUser` que le modèle `PromptTemplate` n'a
    // pas (ce champ vit sur `CompiledPrompt`) : côté gabarit maître, c'est le numéro de
    // version qui sépare le dépôt de l'utilisateur.
    expect(edite.template).toBe(TEXTE_EDITE_PAR_WILL);
    expect(edite.model).toBe("opus");
    expect(edite.phase).toBe("ecriture");
  });

  it("ne compte QUE la version 1 dans le référentiel seedé", async (ctx) => {
    const prisma = db(ctx);
    // La version 2 de Will s'ajoute au décompte total des lignes : le seed, lui, en écrit
    // exactement `expectedPromptTemplateCount()`, toutes en version 1.
    const version1 = await prisma.promptTemplate.count({ where: { version: 1 } });
    expect(version1).toBe(expectedPromptTemplateCount());
    expect(await prisma.promptTemplate.count()).toBe(expectedPromptTemplateCount() + 1);
  });
});
