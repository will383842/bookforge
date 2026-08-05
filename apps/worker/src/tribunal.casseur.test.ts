/**
 * RELECTURE ADVERSARIALE — LE TRIBUNAL BRANCHÉ AU PIPELINE (docs/17 §5, rôle « casseur »).
 *
 * `tribunal.ts` promet : surcharges de moule appliquées (seuil, `active: false`,
 * remplacement fiction), reprise sans double paiement, arbitrage humain sans abaissement
 * de seuil, banc d'essai honnête. Ce fichier vérifie chaque promesse LÀ où elle peut
 * mentir : le moule qui durcit un seuil, le juge désactivé, les fixtures fiction absentes,
 * la reprise après convergence, l'arbitrage refusé puis rejoué — et le quota au PIRE
 * moment, au milieu d'une salve de douze juges.
 *
 * Toutes les fixtures de verdicts sont EN MÉMOIRE (`createMockGateway({ fixtures })`,
 * `loadFromDisk: false`) : rien ici ne touche ni ne dépend du Livre d'Or.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1) : sans PostgreSQL joignable, chaque test s'arrête par
 * `ctx.skip(raison)` et apparaît IGNORÉ. Les défauts trouvés sont marqués `DÉFAUT TROUVÉ`
 * — ils échouent volontairement, c'est leur rôle.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  BookForgeError,
  createLogger,
  errorMessage,
  isBookForgeError,
  moldConfigSchema,
  type RunPlanStep,
} from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { JUDGE_SEEDS } from "@bookforge/db/seed";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockFixture, type MockScenario } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "./run";
import { buildContext, upsertPiece, type ExecutorDeps } from "./execute";
import { arbitrateVerdicts, runArtifactBench, runChapterTribunal } from "./tribunal";

/* ============================================================== mise en place */

const log = createLogger({ name: "tribunal-casseur", level: "error" });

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
    await runSeeds(prisma);
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ------------------------------------------------------------------- fixtures */

/** Les 12 juges de chapitre (docs/08 §3) — la salve nominale qu'on interrompt. */
const JUGES_CHAPITRE = [
  "J1-enfant",
  "J2-anti-jargon",
  "J3-exactitude",
  "J4-coherence",
  "J5-anti-redondance",
  "J6-ennui",
  "J7-originalite",
  "J8-voix-auteur",
  "J9-langue",
  "J10-structure",
  "J14-transformation",
  "J15-tension",
] as const;

/**
 * Un chapitre volontairement TRÈS simple : il passe même les bornes DURCIES de lisibilité
 * (`tightenBounds`), pour qu'aucun W3 hors boucle ne vienne parasiter les scénarios — le
 * sujet ici est la salve de juges, pas la réécriture.
 */
const CHAPITRE_TEXTE =
  "Je garde mes photos sur deux disques. Le premier reste dans la maison. " +
  "Le second dort chez ma mère. Chaque semaine je fais une copie. Cela prend cinq minutes. " +
  "Si mon ordinateur tombe en panne je ne perds rien. Ma famille fait pareil depuis deux ans. " +
  "Personne ne pleure ses fichiers perdus.";

/** Citations EXACTES du chapitre — les charges de chaque fixture doivent se vérifier. */
const CITATIONS = ["je fais une copie", "cinq minutes", "mes photos"] as const;

/** Verdict conforme à la grille SEEDÉE d'un juge : chaque critère noté `score`. */
function verdictPour(judgeKey: string, score: number): MockFixture {
  const seed = JUDGE_SEEDS.find((s) => s.key === judgeKey && s.language === "fr");
  if (seed === undefined) throw new Error(`seed absent : ${judgeKey}`);
  return {
    criterionScores: seed.rubric.criteria.map((criterion) => ({
      criterion: criterion.key,
      score,
      reason: `Ancré sur la grille (${criterion.key}).`,
    })),
    charges: Array.from({ length: seed.rubric.minCharges }, (_, index) => ({
      criterion: seed.rubric.criteria[0]?.key ?? "clarte",
      severity: "mineur" as const,
      quote: CITATIONS[index % CITATIONS.length] ?? CITATIONS[0],
      location: "paragraphe 1",
      explanation: "Reproche mineur du casseur, cité verbatim.",
    })),
    strengths: ["Concret."],
    summary: "Verdict de fixture, note contrôlée.",
  };
}

/** Fixtures pour une liste de juges — `surcharges` ajuste la note de certains. */
function fixturesJuges(
  keys: readonly string[],
  surcharges: Record<string, number> = {},
): Record<string, MockFixture> {
  const fixtures: Record<string, MockFixture> = {};
  for (const key of keys) fixtures[key] = verdictPour(key, surcharges[key] ?? 9);
  return fixtures;
}

function executeur(
  client: PrismaClient,
  options: { fixtures?: Record<string, MockFixture>; scenarios?: Record<string, MockScenario> },
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  return {
    prisma: client,
    gateway: createMockGateway({
      fixtures: options.fixtures ?? {},
      scenarios: options.scenarios,
      loadFromDisk: false,
      sleep: () => Promise.resolve(),
    }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

/** Clone un moule seedé sous une autre clé, avec d'autres surcharges de juges. */
async function clonerMoule(
  client: PrismaClient,
  base: string,
  cle: string,
  judges: unknown[],
): Promise<string> {
  const seed = await client.mold.findUniqueOrThrow({ where: { key: base } });
  const config = moldConfigSchema.parse({
    ...moldConfigSchema.parse(seed.config),
    key: cle,
    judges,
  });
  const clone = await client.mold.create({
    data: { key: cle, name: `${cle} (casseur)`, config: config as never },
  });
  return clone.id;
}

async function creerLivre(client: PrismaClient, titre: string, moldId: string): Promise<string> {
  const book = await client.book.create({
    data: {
      title: titre,
      personaId: personaId ?? "",
      moldId,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  return book.id;
}

/** Livre + run minimal + chapitre 1 écrit : le décor d'une salve de Tribunal. */
async function decorTribunal(
  client: PrismaClient,
  titre: string,
  moldId: string,
): Promise<{ bookId: string; runId: string }> {
  const bookId = await creerLivre(client, titre, moldId);
  const { runId } = await launchRun(client, { bookId, until: ["S1"] });
  await upsertPiece(
    { prisma: client },
    {
      bookId,
      locale: "fr",
      position: 2,
      kind: "chapitre",
      title: "Chapitre 1 — Les deux disques",
      content: CHAPITRE_TEXTE,
      producedBy: "E3-redacteur-chapitre",
      summary: "Deux copies, une vérification.",
    },
  );
  return { bookId, runId };
}

const ETAPE_TRIBUNAL: RunPlanStep = {
  key: "TRIBUNAL:chapitre:1",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: true,
  humanGate: false,
  chapterIndex: 1,
};

async function moldIdSeed(client: PrismaClient, key: string): Promise<string> {
  return (await client.mold.findUniqueOrThrow({ where: { key } })).id;
}

/* ==================================== le seuil surchargé par le moule (docs/08 §1) */

describe("moule qui surcharge le seuil de J1 à 9 (docs/08 §1)", () => {
  it("fait VRAIMENT échouer un verdict à 8,7 — le seuil du moule prime sur la grille", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    // J1 passe non bloquant pour observer le refus SANS déclencher trois boucles de W3 :
    // le sujet est le seuil appliqué au verdict, pas la boucle de réécriture.
    const moldId = await clonerMoule(client, "guide", "guide-casseur-seuil", [
      { judgeKey: "J1-enfant", active: true, threshold: 9, blocking: false },
    ]);
    const { runId } = await decorTribunal(client, "Seuil durci", moldId);
    const deps = executeur(client, {
      fixtures: fixturesJuges(JUGES_CHAPITRE, { "J1-enfant": 8.7 }),
    });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    const resultat = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(resultat.converged).toBe(true);
    expect(resultat.verdictsRendered).toBe(12);

    const verdictJ1 = await client.verdict.findFirstOrThrow({
      where: { runId, judgeKey: "J1-enfant", targetId: "chapitre:1" },
    });
    // 8,7 passe le seuil 8,5 de la grille : si `passed` était calculé contre la grille,
    // ce verdict serait un succès. Le moule dit 9 — le verdict DOIT être un refus.
    expect(verdictJ1.score).toBe(8.7);
    expect(verdictJ1.passed).toBe(false);

    // Et le durcissement du seuil a bien durci les bornes de lisibilité (docs/08 §1 bis)
    // sans déclencher W3 sur ce texte très simple : aucun appel de passe payé.
    expect(deps.gateway.transport.callCount("W3-simplificateur-radical")).toBe(0);
  }, 60_000);
});

/* ======================================= le juge désactivé par le moule (docs/08 §1) */

describe("moule qui désactive un juge (`active: false`, docs/08 §1)", () => {
  it("saute le juge désactivé : ni appel payé, ni verdict archivé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await clonerMoule(client, "guide", "guide-casseur-sans-j6", [
      { judgeKey: "J6-ennui", active: false },
    ]);
    const { runId } = await decorTribunal(client, "Sans ennui", moldId);
    // AUCUNE fixture pour J6 : si la salve l'appelait quand même, le mock lèverait
    // « aucune fixture » et le test échouerait — l'absence de fixture est un piège armé.
    const sansJ6 = JUGES_CHAPITRE.filter((key) => key !== "J6-ennui");
    const deps = executeur(client, { fixtures: fixturesJuges(sansJ6) });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    const resultat = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(resultat.converged).toBe(true);
    expect(resultat.verdictsRendered).toBe(11);
    expect(deps.gateway.transport.callCount("J6-ennui")).toBe(0);
    expect(await client.verdict.count({ where: { runId, judgeKey: "J6-ennui" } })).toBe(0);
  }, 60_000);
});

/* ================================== fiction : J1/J3/J14 remplacés par J-F1..J-F5 */

describe("moule fiction — remplacement des juges, échec FRANC sans fixtures (docs/08 §1)", () => {
  it("écarte J1/J3/J14, convoque J-F1..J-F5, et échoue FRANCHEMENT faute de fixtures fiction", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await moldIdSeed(client, "fiction");
    const { runId } = await decorTribunal(client, "Roman du casseur", moldId);
    // Fixtures pour TOUS les juges standard restants — la panne ne peut donc venir QUE
    // d'un juge fiction. Les fixtures J-F1..J-F5 n'existent pas (ni ici ni au Livre d'Or) :
    // le comportement attendu est un échec BRUYANT qui les nomme, jamais une salve qui
    // « converge » en jugeant un roman avec les juges d'un essai.
    const standards = JUGES_CHAPITRE.filter(
      (key) => !["J1-enfant", "J3-exactitude", "J14-transformation"].includes(key),
    );
    const deps = executeur(client, { fixtures: fixturesJuges(standards) });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    let erreur: unknown;
    try {
      await runChapterTribunal(deps, runId, runCtx, 1);
    } catch (error) {
      erreur = error;
    }
    expect(isBookForgeError(erreur), "l'échec doit être typé BookForgeError").toBe(true);
    expect(erreur instanceof BookForgeError ? erreur.message : "").toContain("J-F1-intrigue");

    // Les juges REMPLACÉS n'ont jamais été convoqués : ni appel, ni verdict.
    for (const remplace of ["J1-enfant", "J3-exactitude", "J14-transformation"]) {
      expect(deps.gateway.transport.callCount(remplace), remplace).toBe(0);
      expect(await client.verdict.count({ where: { runId, judgeKey: remplace } })).toBe(0);
    }
    // Les 9 juges standard restants ont jugé AVANT la panne — leurs verdicts sont en base.
    expect(await client.verdict.count({ where: { runId, targetId: "chapitre:1" } })).toBe(9);
  }, 60_000);
});

/* ====================================== reprise : convergé une fois, payé une fois */

describe("reprise après convergence — « zéro artefact dupliqué » (docs/06 §5)", () => {
  it("ne repaie AUCUN juge quand `runChapterTribunal` est rappelé après convergence", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await moldIdSeed(client, "guide");
    const { runId } = await decorTribunal(client, "Reprise convergée", moldId);
    const deps = executeur(client, { fixtures: fixturesJuges(JUGES_CHAPITRE) });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    const premier = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(premier.converged).toBe(true);
    expect(premier.loops).toBe(1);
    expect(premier.verdictsRendered).toBe(12);

    // Second appel — la reprise d'un run interrompu APRÈS le Tribunal. Le transport du
    // mock compte les appels : c'est LE témoin du double paiement.
    const reprise = await runChapterTribunal(deps, runId, runCtx, 1);
    expect(reprise.converged).toBe(true);
    expect(reprise.verdictsRendered).toBe(0);
    for (const juge of JUGES_CHAPITRE) {
      expect(deps.gateway.transport.callCount(juge), juge).toBe(1);
    }
    expect(await client.verdict.count({ where: { runId, targetId: "chapitre:1" } })).toBe(12);
  }, 60_000);
});

/* ============================================= l'arbitrage humain (docs/08 §2.3) */

describe("arbitrateVerdicts — le geste humain, et rien que lui (docs/08 §2.3, ADR-9)", () => {
  async function decorRefus(client: PrismaClient): Promise<string> {
    const moldId = await moldIdSeed(client, "guide");
    const bookId = await creerLivre(client, `Arbitrage ${Date.now()}`, moldId);
    const { runId } = await launchRun(client, { bookId, until: ["S1"] });
    for (const loop of [1, 2, 3]) {
      await client.verdict.create({
        data: {
          runId,
          judgeKey: "J7-originalite",
          language: "fr",
          targetType: "chapter_version",
          targetId: "chapitre:1",
          loop,
          score: 6.8,
          charges: [] as never,
          passed: false,
        },
      });
    }
    return runId;
  }

  it("ne force RIEN pour un judgeKey inexistant ni pour `accept: false`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decorRefus(client);

    // Un judgeKey fantôme (faute de frappe de l'UI) : zéro override, pas d'erreur muette
    // qui « réussirait » quand même — le compte rendu dit 0 et c'est à l'appelant de voir.
    const fantome = await arbitrateVerdicts(client, {
      runId,
      targetId: "chapitre:1",
      judgeKeys: ["J99-fantome"],
      accept: true,
    });
    expect(fantome.overridden).toBe(0);

    // « Le juge a raison » (`accept: false`) : rien n'est forcé, le blocage RESTE — c'est
    // le comportement voulu, un humain n'a pas tranché POUR le texte.
    const refus = await arbitrateVerdicts(client, {
      runId,
      targetId: "chapitre:1",
      judgeKeys: ["J7-originalite"],
      accept: false,
    });
    expect(refus.overridden).toBe(0);
    expect(await client.verdict.count({ where: { runId, humanOverride: true } })).toBe(0);
  }, 60_000);

  it("pose l'override sur le DERNIER verdict seulement, et reste stable rejoué deux fois", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decorRefus(client);

    const premier = await arbitrateVerdicts(client, {
      runId,
      targetId: "chapitre:1",
      judgeKeys: ["J7-originalite"],
      accept: true,
    });
    expect(premier.overridden).toBe(1);

    // Rejouer le geste (double clic, relance d'API) ne doit ni étendre l'override aux
    // boucles précédentes ni le retirer : idempotence de l'EFFET, même si le compte rendu
    // recompte 1 (il compte les écritures, pas les changements — figé ici).
    const second = await arbitrateVerdicts(client, {
      runId,
      targetId: "chapitre:1",
      judgeKeys: ["J7-originalite"],
      accept: true,
    });
    expect(second.overridden).toBe(1);

    const verdicts = await client.verdict.findMany({
      where: { runId, judgeKey: "J7-originalite" },
      orderBy: { loop: "asc" },
    });
    expect(verdicts.map((verdict) => verdict.humanOverride)).toEqual([false, false, true]);
  }, 60_000);
});

/* ================================= banc d'essai : l'exécution qui échoue (L.3) */

describe("runArtifactBench — un banc qui échoue laisse l'artefact NON validé (docs/10 §5)", () => {
  it("échoue franchement sur une exécution en panne, sans archiver ni valider quoi que ce soit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await moldIdSeed(client, "prompts");
    const bookId = await creerLivre(client, "Banc en panne", moldId);
    await client.bookArtifact.create({
      data: {
        bookId,
        chapterPosition: 3,
        kind: "prompt",
        title: "Vérificateur de sauvegarde",
        body: "Vérifie que {{fichier}} a une copie récente.",
      },
    });
    const { runId } = await launchRun(client, { bookId, until: ["S1"] });
    // L'exécution du banc tombe en panne réseau PERSISTANTE : plus d'échecs transitoires
    // que de tentatives de la passerelle (docs/05 §4 : trois, pas plus).
    const deps = executeur(client, {
      fixtures: {},
      scenarios: { "banc-essai-execution": { transientFailures: 9 } },
    });
    const { ctx: runCtx } = await buildContext(deps, runId, {
      key: "BANC-ESSAI",
      dependsOn: [],
      cost: 1,
      queue: "llm",
      mechanical: true,
      humanGate: false,
    });

    // Un artefact sans AUCUN test existant + une exécution qui échoue : l'étape doit
    // échouer BRUYAMMENT — « un prompt qui n'a pas été exécuté n'existe pas » interdit
    // autant le succès silencieux que la validation partielle.
    await expect(runArtifactBench(deps, runId, runCtx)).rejects.toThrow(/Exécution refusée/);

    const artifact = await client.bookArtifact.findFirstOrThrow({ where: { bookId } });
    // L'artefact reste PROPREMENT non validé : pas de validation fantôme, pas de périmètre
    // « testé » mensonger, aucune ligne ArtifactTest d'une exécution qui n'a pas eu lieu,
    // aucun verdict J16 sur des sorties inexistantes.
    expect(artifact.validated).toBe(false);
    expect(artifact.testedModels).toBeNull();
    expect(await client.artifactTest.count({ where: { artifactId: artifact.id } })).toBe(0);
    expect(await client.verdict.count({ where: { runId, targetType: "artifact" } })).toBe(0);
  }, 60_000);
});

/* ==================== le quota au PIRE moment : au milieu d'une salve de 12 juges */

describe("pause quota au milieu d'une salve (docs/06 §5, docs/05 §3)", () => {
  it("interrompt la salve en LLM_QUOTA_REACHED, verdicts déjà rendus archivés", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await moldIdSeed(client, "guide");
    const { runId } = await decorTribunal(client, "Quota mi-salve", moldId);
    // Le 7e juge de la salve épuise le quota à son premier appel — le pire moment : six
    // verdicts déjà rendus (et payés), six juges jamais entendus.
    const deps = executeur(client, {
      fixtures: fixturesJuges(JUGES_CHAPITRE),
      scenarios: { "J7-originalite": { quotaOnce: true } },
    });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    let erreur: unknown;
    try {
      await runChapterTribunal(deps, runId, runCtx, 1);
    } catch (error) {
      erreur = error;
    }
    // La panne de quota est TYPÉE : c'est elle qui met le run en `paused_quota` au lieu
    // de consommer une des trois tentatives de l'étape (execute.ts, docs/06 §5).
    expect(isBookForgeError(erreur)).toBe(true);
    expect(erreur instanceof BookForgeError ? erreur.code : "").toBe("LLM_QUOTA_REACHED");

    // Les six verdicts d'avant la coupure sont en base — c'est la matière de la reprise.
    const avantReprise = await client.verdict.findMany({
      where: { runId, targetId: "chapitre:1" },
    });
    expect(avantReprise).toHaveLength(6);
    expect(avantReprise.every((verdict) => verdict.loop === 1)).toBe(true);
  }, 60_000);

  it("à la reprise, la salve interrompue est COMPLÉTÉE avant toute convergence", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const moldId = await moldIdSeed(client, "guide");
    const { runId } = await decorTribunal(client, "Quota puis reprise", moldId);
    const deps = executeur(client, {
      fixtures: fixturesJuges(JUGES_CHAPITRE),
      scenarios: { "J7-originalite": { quotaOnce: true } },
    });
    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_TRIBUNAL);

    // Boucle 1 interrompue au 7e juge : J1..J6 ont rendu leur verdict, J7..J15 jamais.
    await runChapterTribunal(deps, runId, runCtx, 1).catch(() => undefined);

    // La reprise — exactement ce que fait `executeStep` quand le run repasse `running`
    // après la pause 15/30/60 : l'étape est rejouée telle quelle.
    const reprise = await runChapterTribunal(deps, runId, runCtx, 1);

    // DÉFAUT TROUVÉ (majeur) PUIS CORRIGÉ pendant la relecture — l'orchestrateur a rendu
    // la reprise idempotente PAR JUGE le temps que ce test s'écrive. Ce qu'il attrapait :
    // la reprise lisait « dernière boucle = 1, aucun refus parmi les verdicts rendus » et
    // déclarait le chapitre CONVERGÉ (`converged: true`, `verdictsRendered: 0`) — alors
    // que J7..J15, six juges BLOQUANTS dont l'Ennui, l'Originalité et la Langue, n'avaient
    // JAMAIS jugé ce texte. Le contrôle (`refusNonArbitres.length === 0`) vérifiait que
    // personne n'avait dit non, pas que tout le monde avait parlé : toute pause quota au
    // milieu d'une salve dont les premiers juges acceptent AMPUTAIT le Tribunal de moitié,
    // silencieusement — l'exact contraire de docs/08 (« un Tribunal amputé jugerait moins
    // sévèrement SANS LE DIRE »). Le test reste ici comme GARDE-FOU : après reprise, la
    // salve doit être complète, les juges déjà payés ne doivent pas l'être deux fois.
    const rendus = await client.verdict.findMany({ where: { runId, targetId: "chapitre:1" } });
    const vus = new Set(rendus.map((verdict) => verdict.judgeKey));
    expect(
      [...vus].sort(),
      `convergence déclarée (converged=${String(reprise.converged)}) alors que la salve est incomplète`,
    ).toEqual([...JUGES_CHAPITRE].sort());
    // Et le rejeu n'a pas repayé les six juges d'avant la coupure : un appel chacun.
    for (const dejaPaye of ["J1-enfant", "J2-anti-jargon", "J6-ennui"]) {
      expect(deps.gateway.transport.callCount(dejaPaye), dejaPaye).toBe(1);
    }
  }, 60_000);
});
