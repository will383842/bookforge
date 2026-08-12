/**
 * RELECTURE ADVERSARIALE — LA BOUCLE DE CORRECTION NATIVE (docs/17 §5, rôle « casseur »).
 *
 * `runJugeNatif` (traduction.ts) promet ce que docs/12 §1.4 exige : un calque « cité ET
 * réécrit ». Avant elle, `T4:en` jugeait et le moteur relançait le JUGE sur un manuscrit
 * intact — trois lectures, zéro correction, et des notes qui oscillaient sans monter (run du
 * 2026-08-11 : 6.4 → 7.4 → 6.4 → 6.3, puis échec).
 *
 * Ce fichier éprouve donc la seule chose qui distingue la boucle du bégaiement qu'elle
 * remplace : le texte CHANGE entre deux lectures. Le reste suit — la borne des tours, le
 * refus d'une correction qui n'ancre rien, et l'arbitrage relu.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, isBookForgeError, type RunPlanStep } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, type MockFixture } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "./run";
import { buildContext, upsertPiece, type ExecutorDeps } from "./execute";
import { CORRECTIONS_NATIVES_MAX, CORRECTIONS_NATIVES_PLAFOND, runJugeNatif } from "./traduction";

const log = createLogger({ name: "traduction-casseur", level: "error" });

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
    await runSeeds(prisma);
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ------------------------------------------------------------------- fixtures */

/** La phrase que le juge reproche, et celle qui doit la remplacer. */
const CALQUE = "I remain available to find a time that works for you.";
const NATIF = "Happy to work around your schedule.";

const PIECES_EN = [
  {
    position: 1,
    kind: "introduction",
    title: "Introduction",
    content: "This book keeps your photos safe with two disks and one habit.",
  },
  {
    position: 2,
    kind: "chapitre",
    title: "Chapter One",
    content: `I keep my photos on two disks. ${CALQUE} It takes five minutes.`,
  },
] as const;

function reproche(quote: string) {
  return {
    kind: "calque" as const,
    quote,
    location: "Chapter One",
    why: "No native speaker writes this in a prospecting email.",
    rewrite: NATIF,
    severity: "majeur" as const,
  };
}

const VERDICT_REFUS = {
  score: 6.3,
  passed: false,
  findings: [reproche(CALQUE), reproche("two disks"), reproche("five minutes")],
  nativeReaderVerdict: "It reads like a translation.",
};

const VERDICT_PASSE = {
  score: 8.9,
  passed: true,
  findings: [reproche(NATIF), reproche("two disks"), reproche("five minutes")],
  nativeReaderVerdict: "It reads like it was written in English.",
};

function harmonisation(before: string, after: string, options: { sansCle?: boolean } = {}) {
  return {
    fixes: [
      {
        ...(options.sansCle === true ? {} : { chapterKey: "Chapter One" }),
        before,
        after,
        reason: "calque" as const,
      },
    ],
    terminologyLocked: [],
    tagIntegrity: { checked: 0, missing: [], added: [] },
    summary: "Le calque relevé par le juge est effacé partout où il apparaît.",
  };
}

/** Les prompts EXACTEMENT tels qu'ils partent — c'est là qu'on lit ce que le juge voit. */
interface Espion {
  jugements: string[];
  corrections: string[];
}

function executeur(
  client: PrismaClient,
  fixtures: Record<string, MockFixture>,
): ExecutorDeps & { gateway: ReturnType<typeof createMockGateway> } {
  return {
    prisma: client,
    gateway: createMockGateway({ fixtures, loadFromDisk: false, sleep: () => Promise.resolve() }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
  };
}

const ETAPE_T4: RunPlanStep = {
  key: "T4:en",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: false,
  humanGate: false,
  locale: "en",
} as RunPlanStep;

async function decor(
  client: PrismaClient,
  titre: string,
  pieces: readonly { position: number; kind: string; title: string; content: string }[] = PIECES_EN,
): Promise<{ runId: string }> {
  const book = await client.book.create({
    data: {
      title: titre,
      personaId: personaId ?? "",
      moldId: moldId ?? "",
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 6_000,
      forcedChapters: 3,
      locales: ["fr", "en"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  const { runId } = await launchRun(client, { bookId: book.id, until: ["S1"] });

  // Les deux sorties dont le juge natif et l'harmonisateur ont besoin pour se compiler :
  // la carte d'identité du livre (S1) et la bible de traduction (T1). Sans elles, la boucle
  // échoue sur une arête manquante et le test croirait avoir éprouvé la boucle.
  for (const [stepKey, output] of [
    ["S1", { title: titre, promise: "Keep your photos safe.", audience: "grand-public" }],
    [
      "T1:en",
      {
        glossary: [{ source: "disque", target: "disk", note: "figé" }],
        styleGuideEn: "Short sentences. Concrete nouns. No corporate filler.",
        culturalSwaps: [],
      },
    ],
  ] as const) {
    await client.stepState.upsert({
      where: { runId_stepKey: { runId, stepKey } },
      update: { status: "done", output: output as never },
      create: { runId, stepKey, status: "done", output: output as never, attempt: 1 },
    });
  }

  for (const piece of pieces) {
    await upsertPiece(
      { prisma: client },
      {
        bookId: book.id,
        locale: "en",
        position: piece.position,
        kind: piece.kind,
        title: piece.title,
        content: piece.content,
        producedBy: "T2-traducteur-chapitre",
        summary: null,
      },
    );
  }
  return { runId };
}

/* ==================================================================== épreuves */

describe("la boucle native — le texte CHANGE entre deux lectures", () => {
  it("un refus déclenche une correction, et le juge suivant lit le texte corrigé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — refus puis passage");

    const espion: Espion = { jugements: [], corrections: [] };
    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": (request: { compiled: string }) => {
        espion.jugements.push(request.compiled);
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      "T3-harmonisateur-en": (request: { compiled: string }) => {
        espion.corrections.push(request.compiled);
        return harmonisation(CALQUE, NATIF);
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    expect(resultat.passed).toBe(true);
    expect(resultat.corrections).toBe(1);

    // LE FAIT QUI COMPTE : la première lecture porte le calque, la seconde ne l'a plus.
    // Sans lui, la boucle serait le bégaiement qu'elle remplace — trois lectures du même
    // texte, chacune payée, aucune ne pouvant faire mieux que la précédente par autre
    // chose que la chance.
    expect(espion.jugements).toHaveLength(2);
    expect(espion.jugements[0]).toContain(CALQUE);
    expect(espion.jugements[1]).not.toContain(CALQUE);
    expect(espion.jugements[1]).toContain(NATIF);

    // Et le correcteur a bien reçu les reproches — pas seulement le manuscrit.
    expect(espion.corrections).toHaveLength(1);
    expect(espion.corrections[0]).toContain(NATIF);

    // Le manuscrit en base est corrigé : c'est lui qui part en fabrication.
    const chapitre = await client.chapter.findFirstOrThrow({
      where: { title: "Chapter One", language: "en" },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(chapitre.currentVersion?.content).toContain(NATIF);
    expect(chapitre.currentVersion?.content).not.toContain(CALQUE);
  }, 120_000);

  /**
   * LA CORRECTION SANS CLÉ DE CHAPITRE.
   *
   * Trouvé en production le 2026-08-12, au premier tour réel de la boucle : nourri des
   * reproches du juge, T3 rend des `before`/`after` justes et OMET `chapterKey`. Le schéma
   * refusait la réponse entière, la relance corrective de la passerelle n'y changeait rien,
   * et l'étape mourait sur `fixes.0.chapterKey : Required` — une correction juste perdue
   * pour une case administrative.
   *
   * La citation est exacte par contrat : c'est elle qui désigne la cible, et le code sait
   * chercher la pièce qui la porte. Ce test tient la porte fermée.
   */
  it("une correction SANS clé de chapitre s'applique quand même — la citation suffit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — correction sans clé");

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      "T3-harmonisateur-en": () => harmonisation(CALQUE, NATIF, { sansCle: true }),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    expect(resultat.passed).toBe(true);
    expect(resultat.corrections).toBe(1);
    const chapitre = await client.chapter.findFirstOrThrow({
      where: { title: "Chapter One", language: "en" },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(chapitre.currentVersion?.content).toContain(NATIF);
  }, 120_000);

  it("un refus qui persiste s'arrête à la borne et demande l'arbitrage — jamais un livre publié en douce", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — refus persistant");

    let lecture = 0;
    let corrige = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return VERDICT_REFUS;
      },
      // Chaque correction doit ancrer sur le texte du tour : elle défait puis refait, ce
      // qui garde le manuscrit modifiable sans jamais le rendre acceptable au juge.
      "T3-harmonisateur-en": () => {
        corrige += 1;
        return corrige === 1 ? harmonisation(CALQUE, NATIF) : harmonisation(NATIF, CALQUE);
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const erreur = await runJugeNatif(deps, runId, runCtx, "en").catch((e: unknown) => e);

    expect(isBookForgeError(erreur)).toBe(true);
    expect(String((erreur as Error).message)).toContain("arbitrage humain");
    // La borne est TENUE des deux côtés : autant de lectures que de corrections + 1, et
    // pas une de plus. Une boucle qui déborde brûle un quota partagé (docs/05 §3).
    expect(corrige).toBe(CORRECTIONS_NATIVES_MAX);
    expect(lecture).toBe(CORRECTIONS_NATIVES_MAX + 1);
    // Chaque verdict est TRACÉ, avec son numéro de tour — l'arbitre humain les relit.
    expect(await client.verdict.count({ where: { runId, judgeKey: "T4-juge-natif" } })).toBe(3);
  }, 120_000);

  /**
   * LA BORNE FIXE COUPAIT LA CORRECTION EN PLEIN TRAVAIL.
   *
   * Trouvé en production le 2026-08-12, sur le run 7. Une fois la bible de traduction
   * corrigée (D-061 amont), le juge natif est passé de 7,0 à 7,2 puis à 8,1 — la première
   * montée franche jamais mesurée sur ce livre, et zéro reproche MAJEUR au dernier tour.
   * La boucle s'est arrêtée là, sur « arbitrage humain requis », parce qu'elle comptait
   * les tours au lieu de regarder la note.
   *
   * La justification écrite du plafond était pourtant conditionnelle : « au-delà, une note
   * QUI NE MONTE PLUS ne signale pas un correcteur qui manque de tours ». Le code ne
   * vérifiait jamais cette condition. Il la vérifie maintenant.
   */
  it("une note qui MONTE franchement gagne un tour de plus, au lieu de partir en arbitrage", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — la note monte");

    const notes = [6.3, 7.2, 7.8];
    let lecture = 0;
    let corrige = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        const note = notes[lecture];
        lecture += 1;
        return note === undefined ? VERDICT_PASSE : { ...VERDICT_REFUS, score: note };
      },
      "T3-harmonisateur-en": () => {
        corrige += 1;
        return corrige % 2 === 1 ? harmonisation(CALQUE, NATIF) : harmonisation(NATIF, CALQUE);
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    // LE FAIT QUI COMPTE : la troisième correction n'existait pas avant — la borne fixe
    // renvoyait le livre à l'humain alors que la note avait gagné 1,5 point en deux tours.
    expect(resultat.passed).toBe(true);
    expect(resultat.corrections).toBe(3);
    expect(lecture).toBe(4);
  }, 120_000);

  /**
   * ET LE PLAFOND TIENT QUAND MÊME.
   *
   * Une note qui monte de peu à chaque tour ne doit pas acheter une boucle infinie : le
   * quota est partagé avec tout ce qui tourne sur la machine (docs/05 §3). Au-delà du
   * plafond dur, l'arbitrage reprend ses droits, même si la courbe montait encore.
   */
  it("une note qui monte sans fin s'arrête au plafond dur — le quota n'est pas infini", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — plafond dur");

    let lecture = 0;
    let corrige = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        // Une montée franche à chaque tour, mais jamais jusqu'au seuil de passage.
        return { ...VERDICT_REFUS, score: 4 + lecture * 0.6 };
      },
      "T3-harmonisateur-en": () => {
        corrige += 1;
        return corrige % 2 === 1 ? harmonisation(CALQUE, NATIF) : harmonisation(NATIF, CALQUE);
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const erreur = await runJugeNatif(deps, runId, runCtx, "en").catch((e: unknown) => e);

    expect(isBookForgeError(erreur)).toBe(true);
    expect(String((erreur as Error).message)).toContain("arbitrage humain");
    expect(corrige).toBe(CORRECTIONS_NATIVES_PLAFOND);
    expect(lecture).toBe(CORRECTIONS_NATIVES_PLAFOND + 1);
  }, 120_000);

  /**
   * LA PHRASE QUI VIT DANS DEUX PIÈCES.
   *
   * Trouvé en production le 2026-08-12, run 7 : « Follow up too often and you stop looking
   * persistent… » apparaît mot pour mot dans le chapitre 3 ET dans « The Book in a
   * Nutshell », la pièce de synthèse dont le métier est justement de reprendre les phrases
   * du livre. La correction a été REFUSÉE comme ambiguë, et l'étape est morte.
   *
   * Le refus se réclamait d'une cible unique. Mais l'harmonisateur n'a pas de cible unique :
   * son métier est d'unifier la terminologie PARTOUT — c'est écrit deux lignes plus haut
   * dans le même fichier. Une phrase présente dans deux pièces demande deux corrections,
   * pas un abandon. L'ambiguïté DANS une pièce, elle, reste refusée : c'est une autre
   * question, et `appliquerEditions` la tient.
   */
  it("une citation présente dans DEUX pièces se corrige dans les deux, au lieu de tuer l'étape", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — citation partagée", [
      ...PIECES_EN,
      {
        position: 3,
        kind: "essentiel",
        title: "The Book in a Nutshell",
        // La pièce de synthèse reprend la phrase du chapitre MOT POUR MOT.
        content: `The short version. ${CALQUE} That is the whole method.`,
      },
    ]);

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      // Aucune clé de chapitre : c'est la citation qui désigne la cible — les deux.
      "T3-harmonisateur-en": () => harmonisation(CALQUE, NATIF, { sansCle: true }),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    expect(resultat.passed).toBe(true);
    expect(resultat.corrections).toBe(1);

    // LE FAIT QUI COMPTE : le calque a disparu des DEUX pièces. En corriger une seule
    // laisserait le résumé démentir le chapitre — et le juge le reverrait au tour suivant.
    for (const titre of ["Chapter One", "The Book in a Nutshell"]) {
      const piece = await client.chapter.findFirstOrThrow({
        where: { title: titre, language: "en" },
        select: { currentVersion: { select: { content: true } } },
      });
      expect(piece.currentVersion?.content).toContain(NATIF);
      expect(piece.currentVersion?.content).not.toContain(CALQUE);
    }
  }, 120_000);

  it("une correction qui n'ancre RIEN s'arrête tout de suite, sans repayer une lecture", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — correction sans prise");

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return VERDICT_REFUS;
      },
      // Une citation absente du manuscrit : le correcteur a travaillé de mémoire.
      "T3-harmonisateur-en": () => harmonisation("a sentence nobody ever wrote", NATIF),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const erreur = await runJugeNatif(deps, runId, runCtx, "en").catch((e: unknown) => e);

    expect(isBookForgeError(erreur)).toBe(true);
    // Une seule lecture payée : le tour suivant aurait relu le même texte pour le même prix.
    expect(lecture).toBe(1);
  }, 120_000);

  it("un verdict ARBITRÉ fait repartir la branche sans rappeler le juge (ADR-9)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — arbitrage relu");

    await client.verdict.create({
      data: {
        runId,
        judgeKey: "T4-juge-natif",
        language: "en",
        targetType: "manuscript",
        targetId: "manuscrit:en",
        loop: 3,
        score: 6.3,
        charges: [],
        passed: false,
        humanOverride: true,
      },
    });

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return VERDICT_REFUS;
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    expect(resultat.passed).toBe(true);
    expect(resultat.arbitrated).toBe(true);
    // La décision humaine est LUE, pas re-soumise au juge qui l'a provoquée.
    expect(lecture).toBe(0);
  }, 120_000);
});
