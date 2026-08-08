/**
 * L'ÉDITION MANUELLE D'UN CHAPITRE (docs/06 §5, docs/14 §2).
 *
 * Le tableau des comportements contractuels de docs/06 §5 porte cinq lignes. Quatre étaient
 * tenues. La cinquième — « Édition manuelle d'un chapitre pendant pause → nouvelle
 * `ChapterVersion` `producedBy:"user"` ; à la reprise, re-jugement ciblé du chapitre
 * modifié » — n'avait AUCUN support : `producedBy` n'apparaissait nulle part dans le Studio,
 * et l'onglet Manuscrit de docs/14 §2 (« éditeur Markdown, diff entre versions ») n'existait
 * pas. C'est la plus vieille dette du projet (D-032, reportée depuis le lot 8).
 *
 * Ce fichier fixe la moitié qui touche aux DONNÉES : le versionnage. « Versionnage intégral
 * — rien n'est écrasé » (docs/04, ADR-7) n'est pas une commodité d'historique : c'est ce qui
 * permet de revenir en arrière après une correction manuelle malheureuse, et ce qui donne au
 * Tribunal de quoi juger un diff plutôt qu'un texte sorti de nulle part.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { errorMessage } from "@bookforge/shared";
import type { PrismaClient } from "./client";
import { runSeeds } from "./seed";
import { enregistrerEditionManuelle } from "./edition-manuelle";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "./testing";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let compteur = 0;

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

/** Un livre avec un chapitre déjà écrit par le pipeline. */
async function livreAvecChapitre(
  client: PrismaClient,
  contenu = "Le texte produit par le pipeline. Deux phrases suffisent.",
): Promise<{ bookId: string; chapterId: string; versionId: string }> {
  compteur += 1;
  const persona = await client.authorPersona.findFirstOrThrow({ select: { id: true } });
  const mold = await client.mold.findFirstOrThrow({
    where: { key: "essai" },
    select: { id: true },
  });
  const book = await client.book.create({
    data: {
      title: `Édition manuelle n°${compteur}`,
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
  const chapter = await client.chapter.create({
    data: { bookId: book.id, language: "fr", position: 2, kind: "chapitre", title: "Chapitre un" },
    select: { id: true },
  });
  const version = await client.chapterVersion.create({
    data: {
      chapterId: chapter.id,
      number: 1,
      content: contenu,
      wordCount: contenu.split(/\s+/).length,
      producedBy: "E3-redacteur-chapitre",
    },
    select: { id: true },
  });
  await client.chapter.update({
    where: { id: chapter.id },
    data: { currentVersionId: version.id },
  });
  return { bookId: book.id, chapterId: chapter.id, versionId: version.id };
}

describe("enregistrerEditionManuelle (docs/06 §5)", () => {
  it("crée une NOUVELLE version `producedBy: user` sans écraser la précédente", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { chapterId, versionId } = await livreAvecChapitre(client);

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Le texte corrigé à la main par l'auteur. Il dit autre chose.",
    });

    expect(resultat.numero).toBe(2);
    const versions = await client.chapterVersion.findMany({
      where: { chapterId },
      orderBy: { number: "asc" },
    });
    // « Versionnage intégral — rien n'est écrasé » (docs/04, ADR-7).
    expect(versions).toHaveLength(2);
    expect(versions[0]?.id).toBe(versionId);
    expect(versions[1]?.producedBy).toBe("user");
    // Le diff pointe la version d'où l'on vient : c'est ce qui rend la vue diff possible.
    expect(versions[1]?.diffFromId).toBe(versionId);
  });

  it("la nouvelle version devient la version COURANTE", async (ctx) => {
    // Sans cela, l'édition serait archivée et invisible : la fabrication continuerait de
    // composer l'ancien texte, et l'utilisateur croirait avoir corrigé son livre.
    const client = exige(ctx, prisma, "base");
    const { chapterId } = await livreAvecChapitre(client);

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Un texte tout neuf, écrit à la main.",
    });

    const chapitre = await client.chapter.findUniqueOrThrow({ where: { id: chapterId } });
    expect(chapitre.currentVersionId).toBe(resultat.versionId);
  });

  it("recompte les mots — le compte suit le texte, jamais l'inverse", async (ctx) => {
    // Le compte de mots décide du nombre de pages, donc de l'épaisseur du dos imprimé
    // (docs/11 §4) : un compte périmé se voit sur la couverture d'un livre déjà tiré.
    const client = exige(ctx, prisma, "base");
    const { chapterId } = await livreAvecChapitre(client);

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Un deux trois quatre cinq.",
    });

    const version = await client.chapterVersion.findUniqueOrThrow({
      where: { id: resultat.versionId },
    });
    expect(version.wordCount).toBe(5);
  });

  it("REFUSE une édition pendant qu'un run TOURNE", async (ctx) => {
    /**
     * docs/06 §5 dit « pendant pause », et ce n'est pas une nuance de vocabulaire : le
     * worker relit le chapitre depuis la base à chaque étape. Une correction posée pendant
     * qu'il écrit serait écrasée par l'étape suivante — l'utilisateur verrait son texte
     * disparaître sans qu'aucune erreur ne s'affiche.
     */
    const client = exige(ctx, prisma, "base");
    const { bookId, chapterId } = await livreAvecChapitre(client);
    const edition = await client.edition.create({
      data: { bookId, language: "fr", versionLabel: "1.0", status: "building" },
      select: { id: true },
    });
    await client.pipelineRun.create({
      data: { bookId, editionId: edition.id, kind: "full", status: "running", plan: {} },
    });

    await expect(
      enregistrerEditionManuelle(client, { chapterId, content: "Trop tard." }),
    ).rejects.toThrow(/en cours|pause/i);
  });

  it("ACCEPTE une édition pendant une pause utilisateur", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId, chapterId } = await livreAvecChapitre(client);
    const edition = await client.edition.create({
      data: { bookId, language: "fr", versionLabel: "1.0", status: "building" },
      select: { id: true },
    });
    await client.pipelineRun.create({
      data: { bookId, editionId: edition.id, kind: "full", status: "paused_user", plan: {} },
    });

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Corrigé pendant la pause, comme le document le prévoit.",
    });
    expect(resultat.numero).toBe(2);
  });

  it("REFUSE un texte identique — une version vide de changement est du bruit", async (ctx) => {
    // Elle ferait croire à une correction, déclencherait un re-jugement payé en quota, et
    // polluerait la vue diff d'une entrée sans différence.
    const client = exige(ctx, prisma, "base");
    const texte = "Le texte produit par le pipeline. Deux phrases suffisent.";
    const { chapterId } = await livreAvecChapitre(client, texte);

    await expect(
      enregistrerEditionManuelle(client, { chapterId, content: `  ${texte}  ` }),
    ).rejects.toThrow(/identique|inchangé/i);
  });

  it("REMET l'étape de Tribunal du chapitre EN ATTENTE : la reprise ne peut pas l'oublier", async (ctx) => {
    /**
     * « À la reprise, re-jugement ciblé du chapitre modifié » (docs/06 §5).
     *
     * Le mécanisme est celui que le pipeline a DÉJÀ : l'étape `TRIBUNAL:chapitre:N` repasse
     * en `pending`, et l'ordonnanceur la relance à la reprise. Poser une commande nouvelle
     * aurait demandé un consommateur nouveau — c'est-à-dire exactement la façon dont ce dépôt
     * a produit six lots de code appelé par personne.
     *
     * La marque est EN BASE, dans la même transaction que la version : si elle vivait en
     * mémoire ou dans un rappel du Studio, un worker redémarré entre-temps reprendrait le run
     * sans savoir qu'un humain est passé, et le texte corrigé partirait en fabrication sans
     * avoir été relu par un seul juge.
     *
     * Le numéro d'étape compte les CHAPITRES (1 = premier chapitre), pas `Chapter.position`
     * (0 = préambule) — le piège nommé en D-034, et retrouvé indépendamment par deux
     * escouades.
     */
    const client = exige(ctx, prisma, "base");
    const { bookId, chapterId } = await livreAvecChapitre(client);
    const edition = await client.edition.create({
      data: { bookId, language: "fr", versionLabel: "1.0", status: "building" },
      select: { id: true },
    });
    const run = await client.pipelineRun.create({
      data: { bookId, editionId: edition.id, kind: "full", status: "paused_user", plan: {} },
      select: { id: true },
    });
    await client.stepState.create({
      data: { runId: run.id, stepKey: "TRIBUNAL:chapitre:1", status: "done", attempt: 1 },
    });

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Texte corrigé à la main, qui doit repasser devant les juges.",
    });

    expect(resultat.etapesARejuger).toEqual(["TRIBUNAL:chapitre:1"]);
    const etape = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: run.id, stepKey: "TRIBUNAL:chapitre:1" } },
    });
    expect(etape.status).toBe("pending");
    // L'empreinte d'idempotence est EFFACÉE : sans cela, l'étape se croirait déjà faite pour
    // les mêmes entrées et se sauterait elle-même (docs/04, inputHash).
    expect(etape.inputHash).toBeNull();
  });

  it("sans run en cours, l'édition passe et ne remet AUCUNE étape en attente", async (ctx) => {
    // Un livre terminé se corrige encore : la relecture par les juges viendra d'une mise à
    // jour ciblée (docs/15), pas d'un run qui n'existe plus.
    const client = exige(ctx, prisma, "base");
    const { chapterId } = await livreAvecChapitre(client);

    const resultat = await enregistrerEditionManuelle(client, {
      chapterId,
      content: "Une correction sur un livre déjà terminé.",
    });
    expect(resultat.etapesARejuger).toEqual([]);
  });
});
