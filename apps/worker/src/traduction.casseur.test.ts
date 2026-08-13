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
import {
  createLogger,
  errorMessage,
  isBookForgeError,
  type BookForgeError,
  type RunPlanStep,
} from "@bookforge/shared";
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
import {
  CORRECTIONS_NATIVES_MAX,
  CORRECTIONS_NATIVES_PLAFOND,
  encoreUnTour,
  runJugeNatif,
  termesContestes,
} from "./traduction";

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
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });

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
      where: { bookId, title: "Chapter One", language: "en" },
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
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });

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
      where: { bookId, title: "Chapter One", language: "en" },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(chapitre.currentVersion?.content).toContain(NATIF);
  }, 120_000);

  it("un refus qui persiste s'arrête à la borne et demande l'arbitrage — jamais un livre publié en douce", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — refus persistant");
    await client.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });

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
    // « Jamais un livre publié en douce » — mais jamais non plus un livre DÉCLARÉ EN PANNE
    // pour un désaccord de goût (D-083). Le run est gelé, l'étape rejouable après arbitrage.
    expect((erreur as BookForgeError).code).toBe("ARBITRATION_REQUIRED");
    expect((await client.pipelineRun.findUniqueOrThrow({ where: { id: runId } })).status).toBe(
      "paused_user",
    );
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
    // Le run est EN COURS : c'est la seule condition dans laquelle cette boucle s'exécute,
    // et `mettreEnPauseSiEnCours` refuse — à raison — de réveiller un run annulé.
    await client.pipelineRun.update({ where: { id: runId }, data: { status: "running" } });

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

    /**
     * ET C'EST UN GEL, PAS UN ÉCHEC (D-083).
     *
     * Cette épreuve s'arrêtait au message. Le message disait « arbitrage humain requis »
     * depuis toujours — pendant que le code levait `LLM_OUTPUT_INVALID`, une erreur
     * ordinaire, qui mettait le run en `failed`. L'anglais n'était donc jamais fabriqué, et
     * l'écran annonçait une panne là où le produit voulait poser une question. Le libellé
     * était juste, le mécanisme absent, et le test regardait le libellé.
     *
     * `ARBITRATION_REQUIRED` est le code que le moteur distingue d'un échec : l'étape
     * redevient `pending` et la reprise relit le verdict arbitré. Le vérifier ICI, avec le
     * statut du run, est le seul moyen d'empêcher la régression.
     */
    expect((erreur as BookForgeError).code).toBe("ARBITRATION_REQUIRED");
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { status: true, pausedReason: true },
    });
    expect(run.status).toBe("paused_user");
    expect(run.pausedReason).toContain("Arbitrage humain requis");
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
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    for (const titre of ["Chapter One", "The Book in a Nutshell"]) {
      const piece = await client.chapter.findFirstOrThrow({
        where: { bookId, title: titre, language: "en" },
        select: { currentVersion: { select: { content: true } } },
      });
      expect(piece.currentVersion?.content).toContain(NATIF);
      expect(piece.currentVersion?.content).not.toContain(CALQUE);
    }
  }, 120_000);

  /**
   * LE TERME QUE PERSONNE N'AVAIT LE DROIT DE CHANGER.
   *
   * Run 7, trois refus de suite : le juge natif déclare « the move » (pour « la fiche »)
   * incompréhensible — « un natif comprend une manœuvre, pas une unité de méthode » — et
   * l'harmonisateur répond, mot pour mot dans sa réponse réelle : « Locked term kept
   * everywhere, including the one instance a native-reader pass found unintelligible ; the
   * surrounding clause was rewritten, the term itself was not touched. »
   *
   * Il obéissait. T1 fige le glossaire à l'aveugle, T2 et T3 ont interdiction d'y toucher,
   * T4 refuse en boucle : le livre était verrouillé dans un cul-de-sac par construction, et
   * aucune boucle de correction, si longue soit-elle, ne pouvait en sortir.
   *
   * Un terme que le juge natif CITE devient donc ré-arbitrable — et le renommage est
   * mécanique, sur toutes les pièces à la fois, parce qu'un terme figé à moitié est pire que
   * le terme fautif : deux mots pour un concept, ce que la bible existe pour interdire.
   */
  it("un terme ré-arbitré est renommé PARTOUT et la bible suit — sinon le livre reste bloqué", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — terme ré-arbitré", [
      {
        position: 1,
        kind: "introduction",
        title: "Introduction",
        content: "Everything is built around {{lexique:disk}}: one disk, one habit.",
      },
      {
        position: 2,
        kind: "chapitre",
        title: "Chapter One",
        content: `A {{lexique:disk}} holds your photos. ${CALQUE} The disk never travels.`,
      },
    ]);

    // La bible telle que T1 l'a écrite en base : c'est cette ligne que l'arbitrage doit
    // faire bouger, pas une nouvelle ligne posée à côté de l'ancienne. Le livre est repris
    // du RUN : plusieurs épreuves de ce fichier créent un « Chapter One », et une recherche
    // par titre seul désignerait celui d'une autre.
    const livre = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    await client.glossaryEntry.create({
      data: {
        bookId: livre.bookId,
        language: "en",
        term: "disk",
        definition: "Equivalent of the French term « disque ».",
        approved: false,
        firstChapter: 1,
      },
    });

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      "T3-harmonisateur-en": () => ({
        ...harmonisation(CALQUE, NATIF),
        // L'arbitrage : le terme figé par T1 (« disk ») est remplacé. Le code doit le
        // propager, T3 n'a pas à écrire trente corrections ancrées pour un renommage.
        terminologyLocked: [{ source: "disque", target: "drive", note: "« disk » ne se dit pas" }],
      }),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");
    expect(resultat.passed).toBe(true);

    // LE FAIT QUI COMPTE : plus une seule occurrence de l'ancien terme, ni en balise ni en
    // clair, dans AUCUNE pièce — et la bible porte le nouveau terme.
    const pieces = await client.chapter.findMany({
      where: { bookId: livre.bookId, language: "en" },
      select: { title: true, currentVersion: { select: { content: true } } },
    });
    for (const piece of pieces) {
      const contenu = piece.currentVersion?.content ?? "";
      expect(contenu).not.toContain("{{lexique:disk}}");
      expect(contenu).not.toMatch(/\bdisk\b/);
    }
    expect(
      pieces.some((p) => (p.currentVersion?.content ?? "").includes("{{lexique:drive}}")),
    ).toBe(true);
    const bible = await client.glossaryEntry.findMany({
      where: { bookId: livre.bookId, language: "en" },
      select: { term: true },
    });
    expect(bible.map((e) => e.term)).toContain("drive");

    // Et la SORTIE DE T1 suit : c'est elle qui alimente `translationBible` dans tous les
    // gabarits. Périmée, elle montrerait à l'harmonisateur un glossaire qui contredit le
    // manuscrit — il « corrigerait » la dérive en restaurant le terme que le juge refuse.
    const t1 = await client.stepState.findFirstOrThrow({
      where: { runId, stepKey: "T1:en" },
      select: { output: true },
    });
    const paires = (t1.output as { glossary: { source: string; target: string }[] }).glossary;
    expect(paires.find((p) => p.source === "disque")?.target).toBe("drive");
  }, 120_000);

  /**
   * QUI DÉCIDE QU'UN TERME EST CONTESTÉ.
   *
   * La règle 11 laissait l'harmonisateur en juger. Mesuré sur le run 7, sa réponse réelle :
   * « Judge called "the move" strange-sounding […] but never states the term is
   * incomprehensible, industrial, or unusable as a common noun, nor offers a replacement.
   * Below the rule-11 bar for reopening a locked term. » Il exigeait du juge les mots exacts
   * de la règle — et gardait le terme que le juge venait de refuser.
   *
   * L'appréciation lui est retirée : le code croise les citations du juge avec les termes de
   * la bible et lui remet la liste. Le modèle choisit le meilleur remplacement, ce qu'il sait
   * faire ; il ne décide plus s'il a le droit de le faire, ce qu'il faisait mal.
   */
  it("le prompt de correction NOMME les termes que le juge a cités — l'harmonisateur n'en juge plus", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — termes contestés nommés", [
      {
        position: 1,
        kind: "chapitre",
        title: "Chapter One",
        content: `A {{lexique:disk}} holds your photos. ${CALQUE} The disk never travels.`,
      },
    ]);

    const espion: Espion = { jugements: [], corrections: [] };
    let lecture = 0;
    const deps = executeur(client, {
      // Le juge refuse TANT QU'aucune correction n'a eu lieu : une doublure qui compte ses
      // appels se ferait piéger par la relance corrective de la passerelle.
      "T4-juge-natif": () => {
        lecture += 1;
        return espion.corrections.length === 0
          ? {
              ...VERDICT_REFUS,
              // Le juge cite le terme figé SANS employer les mots de la règle : ni
              // « incompréhensible », ni « industriel », et sans proposer de remplacement.
              findings: [
                {
                  kind: "calque" as const,
                  quote: "A {{lexique:disk}} holds your photos.",
                  location: "Chapter One",
                  why: "Nobody says disk here; it sounds like hardware.",
                  rewrite: "A drive holds your photos.",
                  severity: "majeur" as const,
                },
                reproche(CALQUE),
                reproche("The disk never travels."),
              ],
            }
          : VERDICT_PASSE;
      },
      "T3-harmonisateur-en": (request: { compiled: string }) => {
        espion.corrections.push(request.compiled);
        return harmonisation(CALQUE, NATIF);
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    await runJugeNatif(deps, runId, runCtx, "en");
    expect(lecture).toBeGreaterThanOrEqual(2);

    // LE FAIT QUI COMPTE : le prompt de correction porte le terme contesté, nommé, avec sa
    // source française — l'harmonisateur n'a plus à deviner s'il a le droit d'y toucher.
    expect(espion.corrections).toHaveLength(1);
    expect(espion.corrections[0]).toContain("TERMES CONTESTÉS");
    expect(espion.corrections[0]).toContain("disk");
    expect(espion.corrections[0]).toContain("disque");
  }, 120_000);

  /**
   * LE DERNIER REFUS N'ÉTAIT JAMAIS CORRIGÉ.
   *
   * La boucle finit sur un JUGEMENT : juger, corriger, juger, corriger, juger, stop. Les
   * reproches du dernier tour ne partaient donc jamais en correction — et sur le run 7,
   * c'est exactement au dernier tour que le juge écrivait « on annonce un nom et on livre
   * une paraphrase » à propos d'un terme figé. Le correctif existait, mécanique, à portée :
   * personne n'allait le chercher.
   *
   * Une note qui stagne pendant qu'un correctif mécanique reste sur la table ne mesure pas
   * un désaccord de fond — seulement un tour qui manque.
   */
  it("un refus qui NOMME un terme figé achète un tour, même sans gain de note", () => {
    // Sans terme contesté : la note doit monter pour acheter le tour (D-061).
    expect(encoreUnTour(3, 0.1)).toBe(false);
    expect(encoreUnTour(3, 0.6)).toBe(true);

    // Avec un terme contesté : le tour est dû, la note n'a pas à le justifier.
    expect(encoreUnTour(3, 0.1, 1)).toBe(true);
    expect(encoreUnTour(3, -1, 2)).toBe(true);

    // Le plafond dur ne cède à rien, pas même à dix termes contestés : le quota est partagé.
    expect(encoreUnTour(CORRECTIONS_NATIVES_PLAFOND + 1, 2, 10)).toBe(false);
  });

  it("un terme cité par le juge est repéré par le code, même sans les mots de la règle", () => {
    const glossaire = [
      { source: "la fiche", target: "the move" },
      { source: "la relance", target: "the follow-up" },
    ];
    const charges = [
      { quote: "Everything fits inside {{lexique:the move}}: the situation, the prompt.", why: "" },
      { quote: "Send it.", why: "Rien à redire." },
    ];

    const trouves = termesContestes(glossaire, charges);
    expect(trouves.map((t) => t.target)).toEqual(["the move"]);
    // Le terme non cité n'est PAS rouvert : la bible reste figée contre la dérive.
    expect(trouves.map((t) => t.target)).not.toContain("the follow-up");

    // AUX FRONTIÈRES DE MOT. Sans cela « disk » se reconnaissait dans « two disks » et un
    // reproche qui ne parle pas du terme rouvrait quand même la bible — mesuré en cassant
    // le test de la borne, qui s'est mis à tourner jusqu'au plafond pour rien.
    expect(
      termesContestes(
        [{ source: "disque", target: "disk" }],
        [{ quote: "I keep my photos on two disks.", why: "" }],
      ),
    ).toEqual([]);
  });

  /**
   * UN TERME NE SE RÉ-ARBITRE QU'UNE FOIS.
   *
   * Le premier run réel de l'arbitrage a débloqué les deux termes qui tenaient le livre —
   * et en a fait ballotter un troisième : « votre matière » est passé par raw material →
   * source material → real material → raw material → stuff en quatre tours, et la bible a
   * fini avec ONZE entrées pour dix concepts. Deux mots pour un concept, c'est exactement ce
   * que la bible existe pour interdire : le remède devenait la maladie.
   *
   * Une chance de corriger, puis c'est figé. Si le juge insiste encore, ce n'est plus un
   * terme mal choisi, c'est un désaccord de fond — et il revient à l'humain.
   */
  it("un terme déjà ré-arbitré ne rouvre plus, même si le juge insiste", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — un seul arbitrage", [
      {
        position: 1,
        kind: "chapitre",
        title: "Chapter One",
        content: `A {{lexique:disk}} holds your photos. ${CALQUE} The disk never travels.`,
      },
    ]);

    const espion: Espion = { jugements: [], corrections: [] };
    // Le juge refuse toujours, en citant le terme courant quel qu'il soit.
    const deps = executeur(client, {
      "T4-juge-natif": () => ({
        ...VERDICT_REFUS,
        findings: [
          reproche("A {{lexique:disk}} holds your photos."),
          reproche("A {{lexique:drive}} holds your photos."),
          reproche(CALQUE),
        ],
      }),
      "T3-harmonisateur-en": (request: { compiled: string }) => {
        espion.corrections.push(request.compiled);
        // Il propose un nouveau mot à CHAQUE tour : c'est le ballottage qu'on interdit.
        const cible = espion.corrections.length === 1 ? "drive" : "platter";
        return {
          ...harmonisation(CALQUE, NATIF),
          terminologyLocked: [{ source: "disque", target: cible, note: "arbitrage" }],
        };
      },
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    await runJugeNatif(deps, runId, runCtx, "en").catch(() => undefined);

    // LE FAIT QUI COMPTE : le second arbitrage n'a pas pris. Le terme s'est arrêté sur le
    // premier remplacement, et la bible porte UNE entrée pour ce concept, pas deux.
    // La requête est bornée au LIVRE DE CE RUN : plusieurs épreuves du fichier créent un
    // « Chapter One », et une recherche par titre seul lirait celui d'une autre.
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    const piece = await client.chapter.findFirstOrThrow({
      where: { bookId, title: "Chapter One", language: "en" },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(piece.currentVersion?.content).toContain("{{lexique:drive}}");
    expect(piece.currentVersion?.content).not.toContain("{{lexique:platter}}");

    const bible = await client.glossaryEntry.findMany({
      where: { bookId, language: "en" },
      select: { term: true },
    });
    expect(bible.map((e) => e.term)).not.toContain("platter");
  }, 120_000);

  /**
   * DEUX CONCEPTS POUSSÉS VERS LE MÊME MOT.
   *
   * Tué en production le 2026-08-12 : « Unique constraint failed on the fields:
   * (bookId, language, term) ». Le renommage vérifiait d'abord si le nouveau terme existait,
   * puis renommait — et la vérification ne couvrait pas tous les cas de collision (doublon
   * hérité d'un cycle antérieur, aller-retour, deux sources vers la même cible).
   *
   * Les collisions ne sont plus énumérées, elles sont rendues impossibles : toute autre ligne
   * portant déjà le nouveau terme est effacée avant le renommage. La bible garde une entrée
   * par concept — ce pour quoi elle existe — et l'étape ne peut plus mourir là-dessus.
   */
  it("deux termes ré-arbitrés vers le MÊME mot ne cassent pas la bible", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — collision de termes", [
      {
        position: 1,
        kind: "chapitre",
        title: "Chapter One",
        content: `A {{lexique:disk}} and a {{lexique:platter}} both hold photos. ${CALQUE}`,
      },
    ]);
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });
    // La bible de départ porte les deux concepts, et T1 les déclare tous les deux.
    for (const terme of ["disk", "platter"]) {
      await client.glossaryEntry.create({
        data: { bookId, language: "en", term: terme, definition: "figé", firstChapter: 1 },
      });
    }
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "T1:en" } },
      data: {
        output: {
          glossary: [
            { source: "disque", target: "disk", note: "figé" },
            { source: "plateau", target: "platter", note: "figé" },
          ],
          styleGuideEn: "Short sentences.",
          culturalSwaps: [],
        } as never,
      },
    });

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      // Les DEUX concepts sont poussés vers le même mot anglais.
      "T3-harmonisateur-en": () => ({
        ...harmonisation(CALQUE, NATIF),
        terminologyLocked: [
          { source: "disque", target: "drive", note: "arbitrage" },
          { source: "plateau", target: "drive", note: "arbitrage" },
        ],
      }),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    await runJugeNatif(deps, runId, runCtx, "en");

    // LE FAIT QUI COMPTE : l'étape survit, et la bible porte UNE entrée « drive », pas deux.
    const bible = await client.glossaryEntry.findMany({
      where: { bookId, language: "en" },
      select: { term: true },
    });
    expect(bible.filter((e) => e.term === "drive")).toHaveLength(1);
    expect(bible.map((e) => e.term)).not.toContain("platter");
  }, 120_000);

  /**
   * TRENTE ET UNE CORRECTIONS JETÉES POUR DEUX ÉTIQUETTES.
   *
   * Tué en production le 2026-08-12 : T3 rend 31 corrections, dont 29 rangées sous un motif
   * valide et DEUX sous « rythme », absent de l'énumération. Le schéma a rejeté la réponse
   * entière, la relance n'a pas rattrapé, la boucle est morte.
   *
   * Le motif sert à COMPTER les familles de dérive. Il ne décide de rien, ne s'applique à
   * rien, et personne ne le lit à l'exécution. Un compteur ne vaut pas qu'on jette le travail
   * qu'il compte : un motif hors liste retombe sur `autre`, et la correction s'applique.
   */
  it("une correction au motif INVENTÉ ou ABSENT s'applique quand même — l'étiquette ne décide de rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId } = await decor(client, "Boucle native — motif hors liste");
    const { bookId } = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId },
      select: { bookId: true },
    });

    let lecture = 0;
    const deps = executeur(client, {
      "T4-juge-natif": () => {
        lecture += 1;
        return lecture === 1 ? VERDICT_REFUS : VERDICT_PASSE;
      },
      "T3-harmonisateur-en": () => ({
        ...harmonisation(CALQUE, NATIF),
        fixes: [
          // Le motif du juge natif, recopié tel quel : absent de l'énumération de T3.
          { chapterKey: "Chapter One", before: CALQUE, after: NATIF, reason: "rythme" },
          // Et le cas voisin : pas de motif du tout. `.catch` le rattrape aussi.
          { chapterKey: "Chapter One", before: "five minutes", after: "a few minutes" },
        ],
      }),
    } as Record<string, MockFixture>);

    const { ctx: runCtx } = await buildContext(deps, runId, ETAPE_T4);
    const resultat = await runJugeNatif(deps, runId, runCtx, "en");

    // LE FAIT QUI COMPTE : les deux corrections ont MORDU sur le texte.
    expect(resultat.passed).toBe(true);
    const piece = await client.chapter.findFirstOrThrow({
      where: { bookId, title: "Chapter One", language: "en" },
      select: { currentVersion: { select: { content: true } } },
    });
    expect(piece.currentVersion?.content).toContain(NATIF);
    expect(piece.currentVersion?.content).not.toContain(CALQUE);
    expect(piece.currentVersion?.content).toContain("a few minutes");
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
