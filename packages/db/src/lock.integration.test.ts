/**
 * TEST D'INTÉGRATION — LE VERROU « UN SEUL RUN ACTIF PAR LIVRE »
 * (docs/04 « Points de conception » §3, docs/06 §4 ; migration
 * `20260726231000_run_actif_unique_par_livre`).
 *
 * `schema-coherence.test.ts` lit déjà le SQL de la migration et vérifie qu'il déclare un
 * index unique partiel couvrant exactement `ACTIVE_RUN_STATUSES`. Il ne prouve rien sur
 * le comportement : un index peut être décrit correctement et n'avoir jamais été appliqué.
 * Ce fichier fait l'autre moitié, contre une vraie base :
 *  - un second run ACTIF sur le même livre est REFUSÉ (violation d'unicité, code P2002) ;
 *  - les trois statuts actifs (`running`, `paused_quota`, `paused_user`) occupent chacun
 *    le verrou ;
 *  - les statuts terminaux (`failed`, `completed`, `cancelled`) ne l'occupent PAS —
 *    l'historique d'un livre peut être aussi long que voulu, et un nouveau run redevient
 *    possible dès que le précédent est terminé ;
 *  - deux livres différents ont chacun leur run actif, simultanément ;
 *  - CONCURRENCE : deux insertions lancées en parallèle sur le même livre — exactement
 *    UNE réussit. C'est le scénario réel que le verrou protège : « deux lancements
 *    simultanés sur le même livre produiraient deux DAG concurrents écrivant les mêmes
 *    chapitres — corruption silencieuse du manuscrit » (migration.sql).
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1, BLOCKED B-001) : sans PostgreSQL, chaque test
 * s'arrête par `ctx.skip(raison)` et apparaît IGNORÉ dans le rapport Vitest.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { ACTIVE_RUN_STATUSES, errorMessage, RUN_STATUSES } from "@bookforge/shared";
import { Prisma, type PrismaClient } from "./client";
import { runSeeds } from "./seed";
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
let unavailable: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;

/** Statuts terminaux = tout ce qui n'occupe PAS le verrou (docs/04, migration.sql). */
const TERMINAL_RUN_STATUSES = RUN_STATUSES.filter(
  (status) => !(ACTIVE_RUN_STATUSES as readonly string[]).includes(status),
);

/** Monte la base de test. Ne JETTE JAMAIS : un socle absent → tests IGNORÉS, pas rouges. */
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

function skipWithoutDatabase(ctx: TestContext): void {
  if (unavailable !== undefined) ctx.skip(unavailable);
}

function db(ctx: TestContext): PrismaClient {
  skipWithoutDatabase(ctx);
  if (!client) throw new Error("Base de test annoncée disponible mais client absent.");
  return client;
}

/* ------------------------------------------------------------------------- utilitaires */

let bookCounter = 0;

/** Un livre neuf par test : chaque scénario doit être indépendant du verrou des autres. */
async function createBook(prisma: PrismaClient): Promise<string> {
  if (!personaId || !moldId) throw new Error("Référentiel de test non seedé.");
  bookCounter += 1;
  const book = await prisma.book.create({
    data: {
      title: `Livre de test du verrou n°${bookCounter}`,
      personaId,
      moldId,
      audience: "tous",
      sliders: { technicite: 50, ton: 50, densite: 50, humour: 50 },
      status: "draft",
    },
  });
  return book.id;
}

function createRun(prisma: PrismaClient, bookId: string, status: string): Promise<{ id: string }> {
  return prisma.pipelineRun.create({
    data: { bookId, kind: "full", status },
    select: { id: true },
  });
}

/** Code d'erreur Prisma d'une violation de contrainte, ou `undefined` si autre chose. */
function prismaErrorCode(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

/** Exécute et rend l'erreur au lieu de la propager (aucune erreur → `undefined`). */
async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  try {
    await operation;
    return undefined;
  } catch (error) {
    return error;
  }
}

/* ------------------------------------------------------------------------------ suite */

describe("verrou « un seul run actif par livre » (docs/04 §3, docs/06 §4)", () => {
  beforeAll(async () => {
    await prepareDatabase();
    if (!client) return;

    await resetTestDatabase(client);
    // Le référentiel fournit un persona et un moule valides : `Book` exige les deux.
    await runSeeds(client);
    personaId = (await client.authorPersona.findFirstOrThrow()).id;
    moldId = (await client.mold.findUniqueOrThrow({ where: { key: "essai" } })).id;
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  it("refuse un second run actif sur le même livre, avec le code Prisma P2002", async (ctx) => {
    const prisma = db(ctx);
    const bookId = await createBook(prisma);

    await createRun(prisma, bookId, "running");
    const error = await errorOf(createRun(prisma, bookId, "running"));

    expect(error, "la seconde insertion aurait dû échouer").toBeDefined();
    expect(prismaErrorCode(error)).toBe("P2002");
    expect(await prisma.pipelineRun.count({ where: { bookId } })).toBe(1);
  });

  // Les TROIS statuts actifs : chacun occupe le verrou à lui seul.
  for (const status of ACTIVE_RUN_STATUSES) {
    it(`le statut actif « ${status} » occupe le verrou`, async (ctx) => {
      const prisma = db(ctx);
      const bookId = await createBook(prisma);

      await createRun(prisma, bookId, status);
      const error = await errorOf(createRun(prisma, bookId, "running"));

      expect(prismaErrorCode(error), `« ${status} » n'a pas tenu le verrou`).toBe("P2002");
    });
  }

  // Les statuts TERMINAUX : ils ne consomment pas le verrou.
  for (const status of TERMINAL_RUN_STATUSES) {
    it(`le statut terminal « ${status} » n'occupe PAS le verrou`, async (ctx) => {
      const prisma = db(ctx);
      const bookId = await createBook(prisma);

      await createRun(prisma, bookId, status);
      // Un run actif reste possible malgré la présence du run terminé.
      await expect(createRun(prisma, bookId, "running")).resolves.toBeDefined();
      expect(await prisma.pipelineRun.count({ where: { bookId } })).toBe(2);
    });
  }

  it("laisse un livre accumuler autant de runs terminés que voulu", async (ctx) => {
    const prisma = db(ctx);
    const bookId = await createBook(prisma);

    // Cinq exemplaires de chaque statut terminal : l'index partiel ne les voit pas.
    for (const status of TERMINAL_RUN_STATUSES) {
      for (let i = 0; i < 5; i += 1) {
        await createRun(prisma, bookId, status);
      }
    }
    expect(await prisma.pipelineRun.count({ where: { bookId } })).toBe(
      TERMINAL_RUN_STATUSES.length * 5,
    );
  });

  it("rend un nouveau run actif possible dès que le précédent devient terminal", async (ctx) => {
    const prisma = db(ctx);
    const bookId = await createBook(prisma);

    const first = await createRun(prisma, bookId, "running");
    expect(prismaErrorCode(await errorOf(createRun(prisma, bookId, "running")))).toBe("P2002");

    // Le run se termine : le verrou se libère par la simple mise à jour du statut.
    await prisma.pipelineRun.update({ where: { id: first.id }, data: { status: "completed" } });
    await expect(createRun(prisma, bookId, "running")).resolves.toBeDefined();

    // …et il est de nouveau tenu par le run qui vient d'être créé.
    expect(prismaErrorCode(await errorOf(createRun(prisma, bookId, "paused_user")))).toBe("P2002");
  });

  it("autorise deux livres différents à avoir chacun un run actif simultanément", async (ctx) => {
    const prisma = db(ctx);
    const firstBook = await createBook(prisma);
    const secondBook = await createBook(prisma);

    await createRun(prisma, firstBook, "running");
    await expect(createRun(prisma, secondBook, "running")).resolves.toBeDefined();

    const actifs = await prisma.pipelineRun.count({
      where: { status: { in: [...ACTIVE_RUN_STATUSES] }, bookId: { in: [firstBook, secondBook] } },
    });
    expect(actifs).toBe(2);
  });

  it("CONCURRENCE : deux insertions parallèles, exactement une réussit", async (ctx) => {
    const prisma = db(ctx);
    const bookId = await createBook(prisma);

    // Le scénario réel : deux lancements simultanés sur le même livre. Sans l'index
    // partiel, un contrôle applicatif « SELECT puis INSERT » laisserait passer les deux.
    const results = await Promise.allSettled([
      createRun(prisma, bookId, "running"),
      createRun(prisma, bookId, "running"),
    ]);

    const fulfilled = results.filter(
      (result): result is PromiseFulfilledResult<{ id: string }> => result.status === "fulfilled",
    );
    const rejected = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(prismaErrorCode(rejected[0]?.reason)).toBe("P2002");
    expect(await prisma.pipelineRun.count({ where: { bookId } })).toBe(1);
  });
});
