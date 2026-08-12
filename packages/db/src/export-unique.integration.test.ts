/**
 * UN SEUL `Export` par (édition, type) — D-080, docs/13.
 *
 * Le fichier livré est RÉÉCRIT SUR PLACE au même chemin à chaque fabrication. Une seconde
 * ligne ne décrit donc pas un second livrable : elle décrit un fichier qui n'existe plus,
 * avec sa taille et ses contrôles d'époque. Le livre pilote du 2026-08-12 en portait SIX
 * pour un seul `interieur-print.pdf`, dont quatre annonçaient une taille périmée.
 *
 * Le kit KDP s'en tirait — il trie par date décroissante. L'onglet Exports du Studio, non :
 * il les aurait affichées toutes les six. Le code voisin avait déjà corrigé ce travers pour
 * les couvertures, avec un commentaire qui le dit ; les exports ne l'avaient pas reçu.
 *
 * L'invariant vit en base, pas dans la discipline de l'appelant : un `create` oublié
 * reconstituerait le tas en silence.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { Prisma, type PrismaClient } from "./client";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "./testing";
import { runSeeds } from "./seed";

let client: PrismaClient | undefined;
let socleErreur: string | undefined;
let editionId: string | undefined;

function db(ctx: TestContext): PrismaClient {
  if (client === undefined || editionId === undefined) {
    ctx.skip(socleErreur ?? "base de test indisponible");
    throw new Error("inatteignable");
  }
  return client;
}

/** Le code Prisma d'une violation d'unicité, ou `undefined`. */
function codePrisma(error: unknown): string | undefined {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined;
}

async function erreurDe(promesse: Promise<unknown>): Promise<unknown> {
  try {
    await promesse;
    return undefined;
  } catch (error) {
    return error;
  }
}

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    client = createTestClient();
    await resetTestDatabase(client);
    await runSeeds(client);
    const book = await client.book.create({
      data: {
        title: "Livre du test d'unicité des exports",
        personaId: (await client.authorPersona.findFirstOrThrow()).id,
        moldId: (await client.mold.findFirstOrThrow()).id,
        audience: "tous",
        sliders: { technicite: 50, ton: 50, densite: 50, humour: 50 },
        status: "draft",
      },
    });
    editionId = (
      await client.edition.create({
        data: { bookId: book.id, language: "fr", versionLabel: "1.0", status: "building" },
      })
    ).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${String(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await client?.$disconnect();
});

describe("un seul export par édition et par type (D-080)", () => {
  it("REFUSE une seconde ligne du même type sur la même édition", async (ctx) => {
    const prisma = db(ctx);
    await prisma.export.create({
      data: { editionId: editionId!, type: "epub", filePath: "/tmp/livre.epub", sizeBytes: 100 },
    });
    const erreur = await erreurDe(
      prisma.export.create({
        data: { editionId: editionId!, type: "epub", filePath: "/tmp/livre.epub", sizeBytes: 200 },
      }),
    );
    expect(erreur, "la seconde insertion aurait dû échouer").toBeDefined();
    expect(codePrisma(erreur)).toBe("P2002");
    expect(await prisma.export.count({ where: { editionId: editionId!, type: "epub" } })).toBe(1);
  });

  it("REFABRIQUER met la ligne à jour au lieu d'en ajouter une — taille et contrôles suivent", async (ctx) => {
    const prisma = db(ctx);
    const donnees = (taille: number) => ({
      filePath: "/tmp/interieur-print.pdf",
      sizeBytes: taille,
      checksLog: [{ check: `fabrication de ${taille} octets`, ok: true }] as never,
    });
    for (const taille of [227_012, 227_161, 227_998]) {
      await prisma.export.upsert({
        where: { editionId_type: { editionId: editionId!, type: "pdf_print" } },
        update: donnees(taille),
        create: { editionId: editionId!, type: "pdf_print", ...donnees(taille) },
      });
    }

    const lignes = await prisma.export.findMany({
      where: { editionId: editionId!, type: "pdf_print" },
    });
    expect(lignes).toHaveLength(1);
    // LE FAIT QUI COMPTE : la ligne décrit la DERNIÈRE fabrication, pas la première.
    expect(lignes[0]?.sizeBytes).toBe(227_998);
    expect(JSON.stringify(lignes[0]?.checksLog)).toContain("227998");
  });

  it("laisse coexister des types DIFFÉRENTS, et les éditions d'une autre langue", async (ctx) => {
    const prisma = db(ctx);
    // L'unicité porte sur le COUPLE : elle ne doit pas empêcher un livre d'avoir son EPUB
    // et son PDF, ni l'édition anglaise d'avoir les siens.
    const edition = await prisma.edition.findUniqueOrThrow({ where: { id: editionId! } });
    const anglaise = await prisma.edition.create({
      data: { bookId: edition.bookId, language: "en", versionLabel: "1.0", status: "building" },
    });
    await prisma.export.create({
      data: { editionId: anglaise.id, type: "epub", filePath: "/tmp/book.epub", sizeBytes: 42 },
    });
    expect(await prisma.export.count({ where: { editionId: anglaise.id } })).toBe(1);
    expect(await prisma.export.count({ where: { editionId: editionId! } })).toBe(2);
  });
});
