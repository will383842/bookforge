/**
 * PARCOURS ALÉATOIRES À GRAINE FIXE du tribunal `clarte-1`, contre une VRAIE base PostgreSQL
 * (PR 64, 3e passage, point 6 ; 5e passage, point 1). Le parcours et ses assertions sont dans
 * `parcours-commun.ts`, les MÊMES que ceux du banc en mémoire (`parcours.memoire.test.ts`,
 * 2 000 parcours ou plus) : ici, 200 parcours suffisent, la base ajoute ce que la mémoire ne
 * prouve pas (vraies requêtes Prisma, vraies contraintes).
 *
 * PARCOURS (défaut 200) et PARCOURS_GRAINE (défaut 20261220) règlent la taille et la graine.
 */
import { afterAll, beforeAll, describe, it, type TestContext } from "vitest";
import { errorMessage } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { launchRun } from "../run";
import { ALPHA, BREF_CLARTE, SORTIES_DES_ETAPES, ecrire, parcours } from "./parcours-commun";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;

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
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

async function decor(
  client: PrismaClient,
  clarte: boolean,
  texte: string,
  moule?: string,
): Promise<string> {
  const livre = await client.book.create({
    data: {
      title: clarte ? "Livre clarté" : "Livre ancien",
      personaId: personaId ?? "",
      moldId:
        moule === undefined
          ? (moldId ?? "")
          : (await client.mold.findFirstOrThrow({ where: { key: moule } })).id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
      ...(clarte
        ? {
            launchBrief: BREF_CLARTE as never,
          }
        : {}),
    },
  });
  const { runId } = await launchRun(client, { bookId: livre.id, until: ["S1"] });
  // Les sorties dont les passes de réécriture ont besoin pour se compiler.
  for (const [stepKey, output] of SORTIES_DES_ETAPES) {
    await client.stepState.upsert({
      where: { runId_stepKey: { runId, stepKey } },
      update: { status: "done", output: output as never },
      create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
    });
  }
  await ecrire(client, livre.id, texte);
  return runId;
}

const NB_PARCOURS = Number(process.env.PARCOURS ?? 200);
const GRAINE = Number(process.env.PARCOURS_GRAINE ?? 20261220);

describe("3e passage, point 6 : parcours aléatoires à graine fixe", () => {
  it(`${NB_PARCOURS} parcours : aucune acceptation indue, aucun arbitrage sans bouton, aucun juge payé deux fois, tout finit`, async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const runId = await decor(client, true, ALPHA);
    for (let numero = 0; numero < NB_PARCOURS; numero += 1) {
      await parcours(client, runId, numero, GRAINE);
    }
  }, 90_000);
});
