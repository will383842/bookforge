/**
 * RELECTURE ADVERSARIALE — LE RANGEMENT DES SORTIES (docs/17 §5, rôle « casseur »).
 *
 * `persist.ts` pose son propre contrat en tête de fichier : « chaque persisteur écrit tout
 * ou lève. Un chapitre écrit sans sa version courante serait un chapitre invisible. » Ce
 * fichier vérifie les deux moitiés de la phrase, sur les cas où elles se contredisent :
 *
 * - **écrit tout OU LÈVE** : que se passe-t-il quand la sortie casse au MILIEU du rangement ?
 * - **écrit tout** : que se passe-t-il quand on range DEUX FOIS la même sortie — ce que la
 *   reprise après coupure (docs/06 §5, « zéro artefact dupliqué ») et les trois tentatives
 *   de docs/06 §5 rendent parfaitement banal ?
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1) : sans PostgreSQL joignable, chaque test s'arrête par
 * `ctx.skip(raison)` et apparaît IGNORÉ.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { BookForgeError, errorMessage, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates, type PromptTemplate } from "@bookforge/prompts";
import { persistStepOutput, positionDuChapitre } from "./persist";
import { upsertPiece } from "./execute";

/* ============================================================== mise en place */

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId: string | undefined;
let moldId: string | undefined;
const gabarits = new Map(loadTemplates().map((template) => [template.key, template]));

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

function gabarit(key: string): PromptTemplate {
  const template = gabarits.get(key);
  if (template === undefined) throw new Error(`gabarit absent du catalogue : ${key}`);
  return template;
}

function etape(key: string, chapterIndex?: number): RunPlanStep {
  return {
    key,
    dependsOn: [],
    cost: 1,
    queue: "llm",
    mechanical: false,
    humanGate: false,
    ...(chapterIndex === undefined ? {} : { chapterIndex }),
  };
}

async function livre(client: PrismaClient, titre: string): Promise<string> {
  const book = await client.book.create({
    data: {
      title: titre,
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
  });
  return book.id;
}

/** Un fait bien formé — c'est la forme que `R2` rend et que `sourceRefSchema` accepte. */
function fait(id: string, url = `https://exemple.test/${id}`) {
  return {
    id,
    claim: `Affirmation ${id}.`,
    source: { url, title: `Source ${id}`, quote: "extrait", date: "2026-01-01", reliability: 4 },
    reliability: 4,
    critical: false,
  };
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
    return;
  }
  if (!(await isTestDatabaseReachable())) {
    socleErreur = "base de test injoignable après migration";
    return;
  }
  personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
  moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ================================================== ranger deux fois la même sortie */

describe("ranger deux fois la même sortie (docs/06 §5, « zéro artefact dupliqué »)", () => {
  it("ne crée pas deux fois les mêmes faits", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "faits rangés deux fois");
    const sortie = { facts: [fait("f01"), fait("f02")] };
    const entree = {
      prisma: client,
      runId: "run-casseur",
      bookId,
      step: etape("R2"),
      template: gabarit("R2-extracteur-de-faits"),
      output: sortie,
      locale: "fr",
      pieces: [],
      chapterCount: 3,
    };

    await persistStepOutput(entree);
    await persistStepOutput(entree);

    // DÉFAUT TROUVÉ (important) : le persisteur R2 fait `prisma.fact.create` en boucle, sans
    // clé naturelle ni transaction. Or ranger deux fois la MÊME sortie n'a rien d'exotique :
    // une étape qui échoue après la persistance repart (les trois tentatives de docs/06 §5),
    // un run partiel de docs/15 rejoue R2, une coupure entre l'écriture et le `markStep`
    // suffit. Le livre se retrouve alors avec chaque fait en double — donc chaque
    // affirmation chiffrée citée deux fois au Juge Exactitude, et un `factIds` ambigu. La
    // promesse « zéro artefact dupliqué » ne tient que tant que rien ne rejoue.
    const faits = await client.fact.count({ where: { bookId } });
    expect(faits, "les faits ont été créés deux fois").toBe(2);
  }, 120_000);

  it("laisse les chapitres versionnés, pas dupliqués", async (ctx) => {
    // Le pendant réussi : `upsertPiece` upserte le chapitre et EMPILE les versions. C'est le
    // comportement voulu (docs/06 §5 : une édition manuelle crée une nouvelle version) et
    // ce test le verrouille — un `create` à la place de l'upsert ferait deux chapitres à la
    // même position, que la contrainte d'unicité refuserait au pire moment.
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "chapitre écrit deux fois");
    for (const texte of ["Première rédaction.", "Seconde rédaction."]) {
      await upsertPiece(
        { prisma: client },
        {
          bookId,
          locale: "fr",
          position: positionDuChapitre(1),
          kind: "chapitre",
          title: "Chapitre 1",
          content: texte,
          producedBy: "E3-redacteur-chapitre",
        },
      );
    }
    const chapitres = await client.chapter.findMany({
      where: { bookId, language: "fr" },
      select: { id: true, currentVersion: { select: { number: true, content: true } } },
    });
    expect(chapitres).toHaveLength(1);
    expect(chapitres[0]?.currentVersion?.number).toBe(2);
    expect(chapitres[0]?.currentVersion?.content).toBe("Seconde rédaction.");
  }, 120_000);
});

/* ============================================ écrire tout, ou ne rien écrire */

describe("un rangement qui casse au milieu (contrat « tout ou lève » de persist.ts)", () => {
  it("n'écrit AUCUN fait quand l'un d'eux n'a pas de source exploitable (N.1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "source sans URL");

    // « Une source sans URL n'est pas une source » (N.1). Le troisième fait est refusé par
    // `sourceRefSchema` — mais les deux premiers sont DÉJÀ en base quand l'erreur part.
    const sortie = {
      facts: [
        fait("f01"),
        fait("f02"),
        { ...fait("f03"), source: { title: "Rapport annuel", reliability: 3 } },
      ],
    };
    const erreur = await persistStepOutput({
      prisma: client,
      runId: "run-casseur",
      bookId,
      step: etape("R2"),
      template: gabarit("R2-extracteur-de-faits"),
      output: sortie,
      locale: "fr",
      pieces: [],
      chapterCount: 3,
    }).catch((error: unknown) => error);
    expect(erreur, "la source invalide n'a pas été refusée").toBeInstanceOf(Error);

    // DÉFAUT TROUVÉ (important, même racine que le précédent) : deux faits ont été écrits,
    // l'étape est en échec, et elle va repartir. À la tentative suivante, les deux premiers
    // faits seront réécrits — puis encore. Le fichier promet pourtant « chaque persisteur
    // écrit tout ou lève » : ici il écrit la moitié ET lève. Une seule transaction
    // (`prisma.$transaction`) autour de la boucle supprime les deux défauts d'un coup.
    const faits = await client.fact.count({ where: { bookId } });
    expect(faits, "écriture partielle laissée en base après un refus").toBe(0);
  }, 120_000);

  it("dit ce qu'il faut corriger quand E7 retitre un chapitre qui n'existe pas", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "E7 hors sommaire");
    await upsertPiece(
      { prisma: client },
      {
        bookId,
        locale: "fr",
        position: positionDuChapitre(1),
        kind: "chapitre",
        title: "Titre provisoire",
        content: "Texte.",
        producedBy: "E3-redacteur-chapitre",
      },
    );

    // E7 réécrit TOUS les titres d'un bloc. Le modèle en propose un pour un chapitre 2 qui
    // n'a jamais été écrit — cas banal si A4 et le plan ne comptent pas pareil.
    const erreur = await persistStepOutput({
      prisma: client,
      runId: "run-casseur",
      bookId,
      pieces: [],
      chapterCount: 3,
      step: etape("E7"),
      template: gabarit("E7-titres-internes"),
      output: {
        chapterTitles: [
          { index: 1, title: "Titre définitif" },
          { index: 2, title: "Titre d'un chapitre inexistant" },
        ],
      },
      locale: "fr",
    }).catch((error: unknown) => error);

    // DÉFAUT TROUVÉ (mineur) : c'est une erreur PRISMA brute qui remonte (« An operation
    // failed because it depends on one or more records that were required but not found »).
    // Elle arrive à l'utilisateur telle quelle, via `Persistance de E7 : …`, sans dire QUEL
    // chapitre manquait ni que le titre du chapitre 1, lui, a bien été posé. Le rangement
    // est donc à moitié appliqué, avec un message qui ne permet pas de le savoir.
    expect(erreur, "E7 n'a pas refusé un chapitre inexistant").toBeInstanceOf(BookForgeError);
  }, 120_000);

  it("refuse clairement une conclusion sans aucun chapitre (E6/E9)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "conclusion sans chapitre");
    for (const [key, template] of [
      ["E6", "E6-conclusion-envol"],
      ["E9", "E9-essentiel-du-livre"],
    ] as const) {
      const erreur = await persistStepOutput({
        prisma: client,
        runId: "run-casseur",
        bookId,
        pieces: [],
        chapterCount: 3,
        step: etape(key),
        template: gabarit(template),
        output: { content: "## Une pièce\n\nDu texte." },
        locale: "fr",
      }).catch((error: unknown) => error);
      // Attendu, et tenu : la position de la conclusion se calcule depuis le dernier
      // chapitre. Sans chapitre, il n'y a pas de place où la mettre, et le dire vaut mieux
      // que de la poser en position 1 par défaut — elle passerait avant l'introduction.
      expect(erreur, `${key} a rangé une pièce sans chapitre`).toBeInstanceOf(BookForgeError);
    }
  }, 120_000);
});

/* ======================================= le sommaire et le plan ne comptent pas pareil */

describe("A4 rend plus de briefs que le plan n'a de chapitres", () => {
  it("ne crée pas de chapitres fantômes que personne n'écrira", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "briefs surnuméraires");

    // Le plan de run a arrêté le nombre de chapitres (docs/06 §3) et l'a injecté dans A4
    // (`{{targetChapters}}`). Si le modèle en rend cinq là où le plan en prévoit trois, le
    // schéma d'A4 ne peut pas le voir : il ne connaît pas le plan.
    const briefs = Array.from({ length: 5 }, (_, index) => ({
      position: index + 1,
      workingTitle: `Chapitre ${index + 1}`,
      brief: { promesse: `promesse ${index + 1}` },
    }));
    const erreur = await persistStepOutput({
      prisma: client,
      runId: "run-casseur",
      bookId,
      pieces: [],
      chapterCount: 3,
      step: etape("A4"),
      template: gabarit("A4-briefs-chapitres"),
      output: { briefs },
      locale: "fr",
    }).catch((error: unknown) => error);

    // DÉFAUT CORRIGÉ : cinq lignes `Chapter` étaient créées. Deux n'auraient jamais été
    // écrites — le plan ne prévoit que trois étapes E3 — et seraient restées des chapitres
    // sans version : invisibles dans le manuscrit assemblé (le contexte les filtre), bien
    // visibles dans l'UI et dans le sommaire. Le contexte savait déjà lever quand il MANQUE
    // un brief ; le cas symétrique passait sans un mot. Il refuse désormais, en NOMMANT les
    // positions surnuméraires — le plan de run fait autorité sur le sommaire.
    expect(erreur, "les briefs surnuméraires n'ont pas été refusés").toBeInstanceOf(BookForgeError);
    expect(String((erreur as BookForgeError).message)).toContain("4, 5");

    const chapitres = await client.chapter.count({ where: { bookId, language: "fr" } });
    expect(chapitres, "chapitres créés au-delà du plan de run").toBe(3);
  }, 120_000);
});
