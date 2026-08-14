/**
 * L'HÉRITAGE DES SORTIES D'ÉTAPES PAR LES RUNS PARTIELS, CONTRE UNE VRAIE BASE.
 *
 * Ce fichier existe à cause d'un défaut mesuré en production le 2026-08-13, et il vaut de le
 * raconter parce qu'il appartient à une famille précise : celle des chemins que personne ne
 * teste parce que tous les tests construisent leur contexte à la main.
 *
 * `stepOutputs` ne lisait que `where: { runId }` — les étapes DU RUN COURANT. Or un run
 * partiel ne rejoue que ce qu'il doit rejouer : `refabricate` fabrique, il ne planifie pas
 * les visuels, et son plan ne porte donc aucune étape `A5`. La fabrication mourait sur
 * « Le plan des visuels A5 est illisible : Required » — c'est-à-dire que le seul remède que
 * docs/15 §1 propose pour « couverture changée » ne pouvait jamais aboutir sur un livre à
 * figures. Le contournement existait déjà pour I6 (`visuals.ts`, `chargerI6`), écrit à la
 * main pour cette seule étape ; personne ne l'avait généralisé.
 *
 * Les suites unitaires ne pouvaient pas l'attraper : elles fabriquent `RunContext` en
 * littéral et lui passent les sorties dont elles ont besoin. Il fallait donc une vraie base,
 * deux vrais runs, et la vérification que le second VOIT ce que le premier a écrit.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : sans base joignable, chaque test
 * s'arrête par `ctx.skip(raison)` et apparaît IGNORÉ — jamais vert par absence.
 */

import { beforeAll, describe, expect, it, type TestContext } from "vitest";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { launchRun, markRun, stepOutputs } from "./run";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
let compteur = 0;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

async function livre(client: PrismaClient, titre: string): Promise<string> {
  compteur += 1;
  const book = await client.book.create({
    data: {
      title: `${titre} n°${compteur}`,
      personaId: personaId ?? "",
      moldId: moldId ?? "",
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
    select: { id: true },
  });
  return book.id;
}

/**
 * Écrit une sortie d'étape TERMINÉE, comme le ferait `markStep` en fin d'exécution.
 *
 * `upsert` et non `create` : `launchRun` a déjà posé une ligne `pending` pour chaque étape
 * du plan, et la clé (`runId`, `stepKey`) est unique. Une étape hors plan, elle, se crée.
 */
async function sortie(
  client: PrismaClient,
  runId: string,
  stepKey: string,
  output: unknown,
): Promise<void> {
  await client.stepState.upsert({
    where: { runId_stepKey: { runId, stepKey } },
    update: { status: "done", output: output as never },
    create: { runId, stepKey, status: "done", attempt: 1, output: output as never },
  });
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test introuvable (TEST_DATABASE_URL)";
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    socleErreur = "base de test injoignable — PostgreSQL est-il démarré ?";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma, { onWarning: () => {} });
    personaId = (await prisma.authorPersona.findFirstOrThrow({ select: { id: true } })).id;
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" }, select: { id: true } }))
      .id;
  } catch (erreur) {
    socleErreur = `socle indisponible : ${String(erreur)}`;
  }
}, 180_000);

describe("stepOutputs — ce qu'un run partiel a le droit de LIRE", () => {
  it("le run de mise à jour VOIT le plan des visuels du run initial (le défaut du 13/08)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "heritage A5");

    // Le run initial, terminé, qui a produit A5 — comme tout `full` le fait.
    const initial = await launchRun(client, { bookId, kind: "full" });
    const planA5 = { visuals: [{ figKey: "schema-un", kind: "schema", chapterPosition: 2 }] };
    await sortie(client, initial.runId, "A5", planA5);
    await markRun(client, initial.runId, "completed");

    /**
     * La re-fabrication. La PRÉCONDITION du défaut n'est pas que A5 soit absente du plan,
     * c'est qu'elle ne soit pas TERMINÉE dans ce run-ci : `stepOutputs` ne retient que les
     * étapes `done`. Un plan partiel peut porter la clé sans jamais l'exécuter, et c'est
     * exactement ce qui laissait le contexte sans plan de visuels.
     */
    const partiel = await launchRun(client, { bookId, kind: "refabricate" });
    const siennes = await stepOutputs(client, partiel.runId);
    expect(siennes.has("A5"), "le run partiel n'a pas produit A5 lui-même").toBe(false);

    const heritees = await stepOutputs(client, partiel.runId, { bookId });
    expect(heritees.get("A5")).toEqual(planA5);
  });

  it("la sortie du run COURANT l'emporte sur celle qu'il hérite", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "heritage priorite");

    const initial = await launchRun(client, { bookId, kind: "full" });
    await sortie(client, initial.runId, "A3", { bible: "ancienne" });
    await markRun(client, initial.runId, "completed");

    const partiel = await launchRun(client, { bookId, kind: "update-chapter" });
    await sortie(client, partiel.runId, "A3", { bible: "recalculee" });

    const vues = await stepOutputs(client, partiel.runId, { bookId });
    expect(vues.get("A3")).toEqual({ bible: "recalculee" });
  });

  it("SANS héritage demandé, rien ne traverse — une génération initiale ne reprend rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "heritage refuse");

    const initial = await launchRun(client, { bookId, kind: "full" });
    await sortie(client, initial.runId, "A5", { visuals: [] });
    await markRun(client, initial.runId, "completed");

    const second = await launchRun(client, { bookId, kind: "new-edition-full" });
    const vues = await stepOutputs(client, second.runId);
    expect(vues.has("A5")).toBe(false);
  });

  it("n'hérite QUE des runs terminés : un run échoué n'a rien prouvé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "heritage echec");

    const rate = await launchRun(client, { bookId, kind: "full" });
    await sortie(client, rate.runId, "A5", { visuals: ["à moitié écrit"] });
    await markRun(client, rate.runId, "failed", "interrompu");

    const partiel = await launchRun(client, { bookId, kind: "refabricate" });
    const vues = await stepOutputs(client, partiel.runId, { bookId });
    expect(vues.has("A5")).toBe(false);
  });

  it("n'hérite jamais d'un AUTRE livre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const voisin = await livre(client, "heritage voisin");
    const mien = await livre(client, "heritage mien");

    const chezLeVoisin = await launchRun(client, { bookId: voisin, kind: "full" });
    await sortie(client, chezLeVoisin.runId, "A5", { visuals: ["pas les miens"] });
    await markRun(client, chezLeVoisin.runId, "completed");

    const partiel = await launchRun(client, { bookId: mien, kind: "refabricate" });
    const vues = await stepOutputs(client, partiel.runId, { bookId: mien });
    expect(vues.has("A5")).toBe(false);
  });
});
