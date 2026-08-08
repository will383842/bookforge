/**
 * LA CORBEILLE : suppression douce, restauration, purge (docs/18 §4).
 *
 * « `Book.deletedAt` : la suppression d'un livre est douce + purge explicite séparée
 * (« vider la corbeille ») qui exige confirmation et fait une sauvegarde préalable. »
 *
 * La colonne existait depuis le lot 1, indexée, et LUE partout comme filtre — jamais écrite.
 * Le dépôt avait donc l'apparence d'une suppression douce implémentée, ce qui est la forme
 * la plus coûteuse d'absence : elle ne se voit pas à la lecture du schéma, et la moitié
 * dangereuse (la purge, qui efface des fichiers) aurait fini par être écrite en croyant le
 * reste en place — donc sans la confirmation ni la sauvegarde que le document exige.
 *
 * ZONE FICHIERS UTILISATEUR (CLAUDE.md) : ces tests sont écrits AVANT le code. Rien n'écrit
 * hors d'un `mkdtemp`, et la sauvegarde préalable est injectée — aucun `pg_dump` réel.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPaths, errorMessage, type BookForgePaths } from "@bookforge/shared";
import type { PrismaClient } from "./client";
import { runSeeds } from "./seed";
import { archiverLivre, listerLaCorbeille, purgerLaCorbeille, restaurerLivre } from "./corbeille";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "./testing";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let racine: string;
let paths: BookForgePaths;

function exige<T>(ctx: { skip: (r: string) => void }, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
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
  } catch (error) {
    socleErreur = `mise en place impossible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

beforeEach(() => {
  racine = mkdtempSync(join(tmpdir(), "bookforge-corbeille-"));
  paths = createPaths(join(racine, "data"));
  paths.ensureBaseDirs();
});
afterEach(() => {
  rmSync(racine, { recursive: true, force: true });
});

let compteur = 0;

/** Un livre avec ses fichiers sur le disque, tel qu'une vraie fabrication les laisse. */
async function livreComplet(client: PrismaClient, titre: string): Promise<string> {
  compteur += 1;
  const persona = await client.authorPersona.findFirstOrThrow({ select: { id: true } });
  const mold = await client.mold.findFirstOrThrow({
    where: { key: "essai" },
    select: { id: true },
  });
  const book = await client.book.create({
    data: {
      title: `${titre} n°${compteur}`,
      personaId: persona.id,
      moldId: mold.id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
    },
    select: { id: true },
  });

  // Une pièce dans chaque table qui pend au livre : la purge doit toutes les emporter.
  const edition = await client.edition.create({
    data: { bookId: book.id, language: "fr", versionLabel: "1.0", status: "building" },
    select: { id: true },
  });
  const chapter = await client.chapter.create({
    data: { bookId: book.id, language: "fr", position: 1, kind: "chapitre", title: "Un" },
    select: { id: true },
  });
  await client.chapterVersion.create({
    data: { chapterId: chapter.id, number: 1, content: "Texte.", producedBy: "E3", wordCount: 1 },
  });
  await client.glossaryEntry.create({
    data: { bookId: book.id, language: "fr", term: "quota", definition: "…", firstChapter: 1 },
  });
  await client.fact.create({
    data: {
      bookId: book.id,
      claim: "Un fait.",
      sourceUrl: "https://example.test/a",
      sourceTitle: "Source",
      reliability: 4,
      critical: true,
    },
  });
  await client.asset.create({
    data: {
      bookId: book.id,
      type: "schema",
      source: "mermaid",
      figKey: "fig-1",
      filePath: join(racine, "fig-1.png"),
    },
  });
  await client.export.create({
    data: { editionId: edition.id, type: "epub", filePath: join(racine, "x.epub"), sizeBytes: 10 },
  });
  await client.pipelineRun.create({
    data: { bookId: book.id, editionId: edition.id, kind: "full", status: "completed", plan: {} },
  });

  // Les fichiers de l'utilisateur.
  mkdirSync(paths.bookAssets(book.id), { recursive: true });
  writeFileSync(join(paths.bookAssets(book.id), "schema.png"), "png", "utf8");
  mkdirSync(paths.bookExports(book.id, "fr-1.0"), { recursive: true });
  writeFileSync(join(paths.bookExports(book.id, "fr-1.0"), "livre.epub"), "epub", "utf8");
  return book.id;
}

/** Sauvegarde injectée : elle NOTE qu'on l'a appelée, elle ne lance aucun `pg_dump`. */
function sauvegardeFactice(): { appels: number; fn: () => Promise<{ id: string }> } {
  const etat = { appels: 0, fn: async () => ({ id: "2026-08-07T120000" }) };
  etat.fn = async () => {
    etat.appels += 1;
    return { id: "2026-08-07T120000" };
  };
  return etat;
}

describe("suppression douce (docs/18 §4)", () => {
  it("archiver POSE une date : le livre disparaît des listes sans rien perdre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "À archiver");

    const quand = new Date("2026-08-07T12:00:00.000Z");
    await archiverLivre(client, bookId, quand);

    const livre = await client.book.findUniqueOrThrow({
      where: { id: bookId },
      select: { deletedAt: true, status: true },
    });
    expect(livre.deletedAt?.toISOString()).toBe(quand.toISOString());
    // Le contenu est INTACT : c'est ce qui distingue une suppression douce d'une purge.
    expect(await client.chapter.count({ where: { bookId } })).toBe(1);
    expect(existsSync(paths.bookAssets(bookId))).toBe(true);
  });

  it("restaurer efface la date : la corbeille est réversible", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "À restaurer");
    await archiverLivre(client, bookId, new Date());

    await restaurerLivre(client, bookId);

    const livre = await client.book.findUniqueOrThrow({
      where: { id: bookId },
      select: { deletedAt: true },
    });
    expect(livre.deletedAt).toBeNull();
  });

  it("archiver deux fois ne déplace pas la date d'origine", async (ctx) => {
    // L'ancienneté dans la corbeille est ce qui permettra un jour une purge automatique :
    // la réécrire à chaque clic remettrait le compteur à zéro sans que personne le voie.
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "Deux fois");
    const premier = new Date("2026-08-01T09:00:00.000Z");
    await archiverLivre(client, bookId, premier);
    await archiverLivre(client, bookId, new Date("2026-08-07T09:00:00.000Z"));

    const livre = await client.book.findUniqueOrThrow({
      where: { id: bookId },
      select: { deletedAt: true },
    });
    expect(livre.deletedAt?.toISOString()).toBe(premier.toISOString());
  });

  it("un livre dont un run est ACTIF ne part pas à la corbeille", async (ctx) => {
    // Archiver sous les pieds du worker laisserait un run qui écrit dans un livre que l'UI
    // n'affiche plus : la panne serait invisible des deux côtés.
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "Occupé");
    const edition = await client.edition.findFirstOrThrow({ where: { bookId } });
    await client.pipelineRun.create({
      data: { bookId, editionId: edition.id, kind: "full", status: "running", plan: {} },
    });

    await expect(archiverLivre(client, bookId, new Date())).rejects.toThrow(/en cours/i);
  });
});

describe("purge de la corbeille (docs/18 §4)", () => {
  it("REFUSE sans confirmation explicite, et ne touche à RIEN", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "Sans confirmation");
    await archiverLivre(client, bookId, new Date());
    const sauvegarde = sauvegardeFactice();

    await expect(
      purgerLaCorbeille({ prisma: client, paths, sauvegarde: sauvegarde.fn, confirme: false }),
    ).rejects.toThrow(/confirm/i);

    // Pas de sauvegarde inutile, pas de fichier effacé : un refus ne fait rien du tout.
    expect(sauvegarde.appels).toBe(0);
    expect(await client.book.count({ where: { id: bookId } })).toBe(1);
    expect(existsSync(paths.bookAssets(bookId))).toBe(true);
  });

  it("SAUVEGARDE AVANT d'effacer — et renonce si la sauvegarde échoue", async (ctx) => {
    // L'ordre est tout : une purge qui efface puis tente de sauvegarder a déjà détruit ce
    // qu'elle devait protéger.
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "Sauvegarde en panne");
    await archiverLivre(client, bookId, new Date());

    await expect(
      purgerLaCorbeille({
        prisma: client,
        paths,
        confirme: true,
        sauvegarde: async () => {
          throw new Error("docker est éteint");
        },
      }),
    ).rejects.toThrow(/sauvegarde/i);

    expect(await client.book.count({ where: { id: bookId } })).toBe(1);
    expect(existsSync(paths.bookAssets(bookId))).toBe(true);
  });

  it("efface le livre, TOUTES ses lignes et TOUS ses fichiers", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livreComplet(client, "À purger");
    const garde = await livreComplet(client, "À garder");
    await archiverLivre(client, bookId, new Date());
    const sauvegarde = sauvegardeFactice();

    const rapport = await purgerLaCorbeille({
      prisma: client,
      paths,
      sauvegarde: sauvegarde.fn,
      confirme: true,
    });

    expect(sauvegarde.appels).toBe(1);
    // La corbeille peut contenir les livres archivés par les tests précédents de ce
    // fichier : c'est le comportement JUSTE de la purge (elle vide tout ce qui y est), et
    // l'assertion porte donc sur ce qui doit y être et ce qui ne doit pas y être.
    const purges = rapport.livres.map((livre) => livre.id);
    expect(purges).toContain(bookId);
    expect(purges).not.toContain(garde);

    // AUCUNE ligne ne survit. Ce test est le garde-fou contre l'oubli d'une table : le jour
    // où un modèle porteur de `bookId` s'ajoutera, c'est ici que ça se verra.
    expect(await client.book.count({ where: { id: bookId } })).toBe(0);
    for (const compte of [
      client.edition.count({ where: { bookId } }),
      client.chapter.count({ where: { bookId } }),
      client.glossaryEntry.count({ where: { bookId } }),
      client.fact.count({ where: { bookId } }),
      client.asset.count({ where: { bookId } }),
      client.pipelineRun.count({ where: { bookId } }),
      client.compiledPrompt.count({ where: { bookId } }),
      client.bookArtifact.count({ where: { bookId } }),
    ]) {
      expect(await compte).toBe(0);
    }
    expect(existsSync(paths.bookAssets(bookId))).toBe(false);
    expect(existsSync(paths.bookExports(bookId, "fr-1.0"))).toBe(false);

    // Le livre voisin n'a rien perdu : une purge ne déborde jamais sur ce qui n'est pas
    // dans la corbeille.
    expect(await client.book.count({ where: { id: garde } })).toBe(1);
    expect(existsSync(paths.bookAssets(garde))).toBe(true);
  });

  it("une corbeille VIDE ne déclenche même pas de sauvegarde", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await livreComplet(client, "Bien vivant");
    const sauvegarde = sauvegardeFactice();

    const rapport = await purgerLaCorbeille({
      prisma: client,
      paths,
      sauvegarde: sauvegarde.fn,
      confirme: true,
    });

    expect(rapport.livres).toEqual([]);
    expect(sauvegarde.appels).toBe(0);
  });

  it("lister la corbeille rend ce qui y est, du plus ancien au plus récent", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const vieux = await livreComplet(client, "Vieux");
    const recent = await livreComplet(client, "Récent");
    await archiverLivre(client, recent, new Date("2026-08-06T10:00:00.000Z"));
    await archiverLivre(client, vieux, new Date("2026-08-01T10:00:00.000Z"));

    const corbeille = await listerLaCorbeille(client);
    const ids = corbeille.map((livre) => livre.id);
    expect(ids.indexOf(vieux)).toBeLessThan(ids.indexOf(recent));
  });
});
