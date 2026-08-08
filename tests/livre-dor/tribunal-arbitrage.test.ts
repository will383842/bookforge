/**
 * NON-CONVERGENCE → ARBITRAGE, et BANC D'ESSAI (gate du lot 4, docs/17 §4).
 *
 * « Test de non-convergence → arbitrage » : trois boucles de Tribunal échouent, le run se
 * GÈLE (`paused_user`), un humain tranche (`humanOverride`), le run repart et conclut —
 * sans qu'aucun seuil n'ait bougé (docs/08 §2.3).
 *
 * « Artefact-prompt testé via mock » : un `BookArtifact` est réellement exécuté par le banc
 * (runner Claude en mock), ses sorties jugées par J16, ses `ArtifactTest` archivés, et le
 * périmètre testé affiché honnêtement (docs/10 §5, annexe 99 L.3).
 *
 * Fichier séparé du Livre d'Or maître : le scénario d'arbitrage SUBSTITUE des fixtures
 * (J7 refuse trois fois le chapitre 1) qui ne doivent jamais s'appliquer au run nominal.
 */

import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, testedModelsSchema } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, createPrismaJournal, loadFixtures } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "@bookforge/worker/run";
import { driveRun } from "@bookforge/worker/drive";
import { arbitrateVerdicts, runArtifactBench } from "@bookforge/worker/tribunal";
import { buildContext } from "@bookforge/worker/execute";
import type { ExecutorDeps } from "@bookforge/worker/execute";

const log = createLogger({ name: "livre-dor-arbitrage", level: "warn" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

/** Les fixtures d'arbitrage vivent HORS de `fixtures/` : elles REMPLACENT J7 et W1. */
function depsArbitrage(client: PrismaClient): ExecutorDeps {
  const surcharges = loadFixtures(resolve(process.cwd(), "packages", "llm", "fixtures-arbitrage"));
  return {
    prisma: client,
    // Journal branché, comme en production (ADR-7) — voir `livre-dor.test.ts`.
    gateway: createMockGateway({ fixtures: surcharges, journal: createPrismaJournal(client) }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

async function creerLivre(client: PrismaClient, subtitle: string): Promise<string> {
  const persona = await client.authorPersona.findFirstOrThrow();
  const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });
  const book = await client.book.create({
    data: {
      title: "Guide de test",
      subtitle,
      personaId: persona.id,
      moldId: mold.id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  return book.id;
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
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 120_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ==================================================== non-convergence → arbitrage */

describe("non-convergence → arbitrage humain (docs/08 §2.3)", () => {
  it("gèle après 3 boucles, laisse l'humain trancher, repart et conclut", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const executeur = depsArbitrage(client);
    const bookId = await creerLivre(client, "Non-convergence");

    const lance = await launchRun(client, { bookId, until: ["TRIBUNAL:chapitre:1"] });

    // 1. Trois boucles : J7 refuse à chaque fois (fixtures d'arbitrage). Le run se GÈLE.
    const premier = await driveRun(executeur, lance.runId, { maxSteps: 100 });
    expect(premier.status, "le run aurait dû se geler, pas conclure").toBeUndefined();

    const gele = await client.pipelineRun.findUniqueOrThrow({ where: { id: lance.runId } });
    expect(gele.status).toBe("paused_user");
    expect(gele.pausedReason ?? "").toContain("J7-originalite");
    expect(gele.pausedReason ?? "").toContain("Arbitrage");

    // Les trois boucles ont réellement eu lieu — et pas une de plus : « 3 boucles max par
    // cible », puis PLUS RIEN d'automatique (docs/08 §2.3).
    const verdictsJ7 = await client.verdict.findMany({
      where: { runId: lance.runId, judgeKey: "J7-originalite", targetId: "chapitre:1" },
      orderBy: { loop: "asc" },
    });
    expect(verdictsJ7.map((verdict) => verdict.loop)).toEqual([1, 2, 3]);
    expect(verdictsJ7.every((verdict) => !verdict.passed)).toBe(true);

    // L'étape est restée PENDING : rien n'a été déclaré fait, rien n'a été condamné.
    const etape = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: lance.runId, stepKey: "TRIBUNAL:chapitre:1" } },
    });
    expect(etape.status).toBe("pending");

    // 2. Relancer SANS arbitrer ne force rien : le run se regèle aussitôt. AUCUN
    //    abaissement automatique, aucune usure du blocage.
    await client.pipelineRun.update({
      where: { id: lance.runId },
      data: { status: "running", pausedReason: null },
    });
    const sansArbitrage = await driveRun(executeur, lance.runId, { maxSteps: 100 });
    expect(sansArbitrage.status).toBeUndefined();
    const regele = await client.pipelineRun.findUniqueOrThrow({ where: { id: lance.runId } });
    expect(regele.status).toBe("paused_user");
    // Et les verdicts n'ont PAS été repayés : toujours trois boucles, pas six.
    const apresRelance = await client.verdict.count({
      where: { runId: lance.runId, judgeKey: "J7-originalite", targetId: "chapitre:1" },
    });
    expect(apresRelance, "les boucles ont été repayées à la relance").toBe(3);

    // 3. L'humain tranche : override du dernier verdict de J7 (ADR-9, docs/08 §2.3).
    const { overridden } = await arbitrateVerdicts(client, {
      runId: lance.runId,
      targetId: "chapitre:1",
      judgeKeys: ["J7-originalite"],
      accept: true,
    });
    expect(overridden).toBe(1);

    // 4. Reprise : le Tribunal relit les verdicts arbitrés et conclut sans rien repayer.
    await client.pipelineRun.update({
      where: { id: lance.runId },
      data: { status: "running", pausedReason: null },
    });
    const reprise = await driveRun(executeur, lance.runId, { maxSteps: 100 });
    expect(reprise.failed.map((f) => `${f.stepKey} → ${f.message}`)).toEqual([]);
    expect(reprise.status).toBe("completed");

    const final = await client.verdict.count({
      where: { runId: lance.runId, judgeKey: "J7-originalite", targetId: "chapitre:1" },
    });
    expect(final, "l'arbitrage a déclenché de nouveaux appels").toBe(3);
  }, 240_000);
});

/* ======================================================= banc d'essai (L.3) */

describe("l'artefact-prompt du Livre d'Or est testé via mock (docs/10 §5, L.3)", () => {
  it("exécute l'artefact, juge ses sorties par J16, archive tests et périmètre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await creerLivre(client, "Banc d'essai");

    // L'artefact-prompt de docs/16 : un prompt copiable publié dans le livre.
    const artifact = await client.bookArtifact.create({
      data: {
        bookId,
        chapterPosition: 3,
        kind: "prompt",
        title: "Vérificateur de sauvegarde",
        body:
          "Tu es un vérificateur de sauvegardes. Pour le fichier que je te donne, rends un " +
          "plan en trois étapes : où chercher la copie, comment vérifier qu'elle s'ouvre, " +
          "et quand refaire le test. Fichier : {{fichier}}",
      },
    });

    // Le banc a besoin d'un run porteur (traçabilité des verdicts) et du contexte du livre.
    const lance = await launchRun(client, { bookId, until: ["S1"] });
    const executeur = depsArbitrage(client);
    await driveRun(executeur, lance.runId, { maxSteps: 10 });

    const { ctx: runCtx } = await buildContext(executeur, lance.runId, {
      key: "BANC-ESSAI",
      dependsOn: [],
      cost: 1,
      queue: "llm",
      mechanical: true,
      humanGate: false,
    });
    const resultat = await runArtifactBench(executeur, lance.runId, runCtx);

    expect(resultat.tested).toBe(1);
    expect(resultat.validated, `échecs : ${resultat.failed.join(", ")}`).toBe(1);

    // « 2-3 cas d'entrée différents » (L.3) — réellement exécutés, réellement archivés.
    const tests = await client.artifactTest.findMany({ where: { artifactId: artifact.id } });
    expect(tests.length).toBeGreaterThanOrEqual(2);
    for (const test of tests) {
      expect(test.targetModel).toBe("claude");
      expect(test.output.length, "une sortie de banc vide n'est pas une sortie").toBeGreaterThan(0);
      expect(test.verdict).toBe("pass");
    }

    // Le verdict J16 existe et porte sur l'artefact.
    const j16 = await client.verdict.findFirst({
      where: { runId: lance.runId, judgeKey: "J16-banc-essai", targetId: artifact.id },
    });
    expect(j16?.passed).toBe(true);

    // docs/10 §5 : « testés sur Claude <version>, <date> » — l'affichage honnête.
    const valide = await client.bookArtifact.findUniqueOrThrow({ where: { id: artifact.id } });
    expect(valide.validated).toBe(true);
    /**
     * Cette assertion lisait `testedModels[0].model` — un TABLEAU NU — et elle passait
     * depuis le lot 4. Le champ ne pouvait pourtant pas avoir cette forme : la colonne est
     * gouvernée par `testedModelsSchema`, qui exige un objet portant `models`, `locale` et
     * `disclosure`, et qui REJETTE le tableau que le worker y écrivait (D-036 §3). Le Livre
     * d'Or certifiait donc la forme du défaut, et non celle du contrat — la même famille de
     * vert menteur que le lot 8 avait trouvée sur la forme des données de test.
     *
     * On valide désormais par le schéma lui-même : un test qui recopie la forme attendue
     * peut se tromper avec le code, un test qui la fait valider par le contrat ne le peut
     * pas.
     */
    const testedModels = testedModelsSchema.parse(valide.testedModels);
    expect(testedModels.models[0]?.runner).toBe("claude");
    expect(testedModels.models[0]?.testedAt).toBeTruthy();
    // La phrase imprimée dans le livre (docs/10 §5) n'avait aucun producteur avant le
    // lot 10 : elle doit NOMMER Claude, et nommer aussi ce qui n'a pas été testé.
    expect(testedModels.disclosure).toContain("Claude");
    expect(testedModels.disclosure).toMatch(/Non testés sur[\s\S]*ChatGPT/);
  }, 240_000);
});
