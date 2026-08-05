/**
 * LA SCÈNE des tests d'interface (docs/16 §1 : « E2E UI (Playwright) »).
 *
 * Elle pose en base un livre COMPLET — manuscrit, faits, visuels, verdicts, édition,
 * exports, couverture, run en pause quota — parce que les six exigences de docs/14 §3 ne
 * se vérifient que sur du contenu réel : une page vide passe tous les tests d'affichage et
 * n'en prouve aucun.
 *
 * Deux garde-fous, hérités des incidents des lots précédents :
 *
 * 1. La base est celle de `@bookforge/db/testing`, avec l'étiquette de suite `ui`. Elle ne
 *    peut structurellement pas être la base de travail : `testDatabaseUrl` refuse de rendre
 *    un nom qui ne contient pas « test » ou qui égale celui de la base de travail.
 * 2. Rien n'est écrit sous la vraie racine de données. Ces tests ne fabriquent aucun
 *    fichier : ils lisent ce que la base raconte.
 */

import { runSeeds, type PrismaClient } from "@bookforge/db";
import { runPlanSchema } from "@bookforge/shared";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "@bookforge/db/testing";

/** Le livre de la scène — celui que les tests ouvrent, lisent et valident. */
export const LIVRE = {
  titre: "Sauvegarder ses fichiers, et le prouver",
  sousTitre: "Une méthode vérifiable en trois soirées",
} as const;

/** Un second livre, en pause quota : il porte la bannière de reprise (exigence UX 3). */
export const LIVRE_EN_PAUSE = {
  titre: "Chiffrer ses disques sans se piéger",
} as const;

export interface Scene {
  bookId: string;
  editionId: string;
  runId: string;
  runEnPauseId: string;
  bookEnPauseId: string;
}

/**
 * Un client sur la base de la scène, pour les tests qui doivent VÉRIFIER l'effet d'une
 * action côté serveur — typiquement : une commande posée en file plutôt qu'exécutée.
 *
 * L'étiquette de suite est réaffirmée ici. La configuration Playwright la pose déjà, mais
 * un test qui se fierait à l'ordre de chargement des modules pour viser la bonne base
 * finirait un jour par lire la mauvaise, et personne ne saurait pourquoi.
 */
export function clientDeScene(): PrismaClient {
  process.env.BOOKFORGE_TEST_SUITE = "ui";
  return createTestClient();
}

/** Prépare la base de la suite UI : création, migrations, table rase, référentiels. */
export async function preparerBase(): Promise<PrismaClient> {
  if (testDatabaseUrl() === undefined) {
    throw new Error(
      "Aucune base de test configurée (TEST_DATABASE_URL / DATABASE_URL) : les tests d'interface ne peuvent pas être verts sans base.",
    );
  }
  if (!(await ensureTestDatabase())) {
    throw new Error("La base de test n'a pas pu être créée — PostgreSQL est-il démarré ?");
  }
  migrateTestDatabase();
  const client = createTestClient();
  await resetTestDatabase(client);
  await runSeeds(client, { onWarning: () => {} });
  return client;
}

const PIVOT_INTRO = `# Pourquoi ce livre existe

Vous avez déjà perdu un fichier. Pas un fichier sans importance : celui qui portait
trois semaines de travail, ou les photos d'une année. Et vous vous êtes juré de faire
quelque chose. Ce livre est ce quelque chose.

{{aretenir}}
Une sauvegarde qu'on n'a jamais restaurée n'est pas une sauvegarde : c'est une
intention.
{{/aretenir}}

Nous allons construire, en trois soirées, un dispositif que vous saurez vérifier.
`;

const PIVOT_CHAPITRE_FORT = `# La règle des trois copies

Trois copies, deux supports, une hors les murs. La formule est connue ; ce qui l'est
moins, c'est ce qu'elle coûte réellement à mettre en place chez soi.

{{fig:schema-321}}

Le premier support est celui que vous utilisez tous les jours. Le deuxième dort à côté.
Le troisième est ailleurs — et c'est le seul qui vous sauvera d'un dégât des eaux.
`;

const PIVOT_CHAPITRE_FAIBLE = `# Choisir son support

Il existe plusieurs supports. Chacun a ses avantages et ses inconvénients. Il convient
donc de choisir avec soin en fonction de ses besoins propres et de son budget.

{{fig:graphe-couts}}

Nous verrons dans le prochain chapitre comment mettre tout cela en pratique.
`;

const PIVOT_CONCLUSION = `# Ce que vous savez faire maintenant

Vous avez un dispositif, et surtout vous avez une preuve : la dernière restauration que
vous avez faite vous-même. Notez-en la date. Refaites-la dans six mois.
`;

const PIVOT_INTRO_EN = `# Why this book exists

You have already lost a file. Not an unimportant one: the one that held three weeks of
work, or a year of photographs. And you promised yourself you would do something about
it. This book is that something.

{{aretenir}}
A backup you have never restored is not a backup: it is an intention.
{{/aretenir}}
`;

/** Écrit la scène complète et rend les identifiants dont les tests ont besoin. */
export async function semerScene(prisma: PrismaClient): Promise<Scene> {
  const moule = await prisma.mold.findFirstOrThrow({ where: { key: "guide" } });
  const persona = await prisma.authorPersona.findFirstOrThrow({});

  const livre = await prisma.book.create({
    data: {
      title: LIVRE.titre,
      subtitle: LIVRE.sousTitre,
      personaId: persona.id,
      moldId: moule.id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 60, densite: 50, humour: 30 },
      brand: "aucune",
      targetWords: 25_000,
      locales: ["fr", "en"],
      formats: ["ebook", "print"],
      status: "awaiting_review",
    },
    select: { id: true },
  });

  const pieces: {
    position: number;
    kind: string;
    title: string;
    content: string;
    resume: string;
  }[] = [
    {
      position: 1,
      kind: "introduction",
      title: "Pourquoi ce livre existe",
      content: PIVOT_INTRO,
      resume: "Pose la promesse : un dispositif vérifiable en trois soirées.",
    },
    {
      position: 2,
      kind: "chapitre",
      title: "La règle des trois copies",
      content: PIVOT_CHAPITRE_FORT,
      resume: "Détaille la règle 3-2-1 et son coût réel.",
    },
    {
      position: 3,
      kind: "chapitre",
      title: "Choisir son support",
      content: PIVOT_CHAPITRE_FAIBLE,
      resume: "Compare les supports — chapitre le plus faible du livre.",
    },
    {
      position: 4,
      kind: "conclusion",
      title: "Ce que vous savez faire maintenant",
      content: PIVOT_CONCLUSION,
      resume: "Clôt sur la preuve : une restauration datée.",
    },
  ];

  const versionsParPosition = new Map<number, string>();
  for (const piece of pieces) {
    const chapitre = await prisma.chapter.create({
      data: {
        bookId: livre.id,
        language: "fr",
        position: piece.position,
        kind: piece.kind,
        title: piece.title,
      },
      select: { id: true },
    });
    const version = await prisma.chapterVersion.create({
      data: {
        chapterId: chapitre.id,
        number: 1,
        content: piece.content,
        wordCount: piece.content.split(/\s+/u).filter(Boolean).length,
        producedBy: "E3",
        summary: piece.resume,
      },
      select: { id: true },
    });
    await prisma.chapter.update({
      where: { id: chapitre.id },
      data: { currentVersionId: version.id },
    });
    versionsParPosition.set(piece.position, version.id);
  }

  // La version anglaise : une seule pièce suffit à prouver le miroir FR | EN et la
  // conservation des clés de figure — le reste serait de la répétition payée en temps.
  const chapitreEn = await prisma.chapter.create({
    data: {
      bookId: livre.id,
      language: "en",
      position: 1,
      kind: "introduction",
      title: "Why this book exists",
    },
    select: { id: true },
  });
  const versionEn = await prisma.chapterVersion.create({
    data: {
      chapterId: chapitreEn.id,
      number: 1,
      content: PIVOT_INTRO_EN,
      wordCount: PIVOT_INTRO_EN.split(/\s+/u).filter(Boolean).length,
      producedBy: "T2",
    },
    select: { id: true },
  });
  await prisma.chapter.update({
    where: { id: chapitreEn.id },
    data: { currentVersionId: versionEn.id },
  });

  await prisma.fact.createMany({
    data: [
      {
        bookId: livre.id,
        claim:
          "Un disque dur mécanique grand public tombe en panne dans 1,4 % des cas la première année.",
        sourceUrl: "https://www.backblaze.com/blog/backblaze-drive-stats-for-2024/",
        sourceTitle: "Backblaze Drive Stats 2024",
        sourceQuote: "The annualized failure rate for 2024 was 1.4%.",
        sourceDate: "2025-02-11",
        reliability: 5,
        crossChecked: true,
        critical: true,
      },
      {
        bookId: livre.id,
        claim:
          "Le RAID n'est pas une sauvegarde : il ne protège pas de la suppression accidentelle.",
        sourceUrl: "https://www.raid-failure.com/raid-is-not-backup",
        sourceTitle: "RAID is not a backup",
        sourceQuote: "RAID protects against drive failure, not against user error.",
        sourceDate: "2024-09-03",
        reliability: 4,
        crossChecked: false,
        critical: true,
      },
      {
        bookId: livre.id,
        claim: "Les premières bandes magnétiques de sauvegarde datent des années 1950.",
        sourceUrl: "https://www.computerhistory.org/storageengine/magnetic-tape-introduced/",
        sourceTitle: "Computer History Museum — Magnetic tape",
        sourceQuote: "IBM introduced the 726 tape unit in 1952.",
        sourceDate: "2023-05-20",
        reliability: 5,
        crossChecked: true,
        critical: false,
      },
    ],
  });

  const schema = await prisma.asset.create({
    data: {
      bookId: livre.id,
      chapterPosition: 2,
      figKey: "schema-321",
      type: "schema",
      source: "mermaid",
      filePath: "assets/e2e/schema-321.png",
      altText: "Trois copies réparties sur deux supports dont un hors les murs.",
      caption: "La règle 3-2-1 en une image",
      approved: true,
      einkChecked: true,
    },
    select: { id: true },
  });
  await prisma.asset.create({
    data: {
      bookId: livre.id,
      chapterPosition: 3,
      figKey: "graphe-couts",
      type: "chart",
      source: "chartjs",
      filePath: "assets/e2e/graphe-couts.png",
      altText: "Coût sur cinq ans de quatre supports de sauvegarde.",
      approved: false,
      einkChecked: false,
    },
  });

  const edition = await prisma.edition.create({
    data: {
      bookId: livre.id,
      language: "fr",
      versionLabel: "1.0",
      status: "awaiting_review",
      changelog: "Première édition.",
      campaignCode: "SFP-FR-10",
      exports: {
        create: [
          {
            type: "epub",
            filePath: "exports/1.0-fr/sauvegarder.epub",
            sizeBytes: 1_248_576,
            epubcheckOk: true,
          },
          {
            type: "pdf_print",
            filePath: "exports/1.0-fr/sauvegarder-interieur.pdf",
            sizeBytes: 4_194_304,
          },
          {
            type: "cover_print",
            filePath: "exports/1.0-fr/sauvegarder-fullwrap.pdf",
            sizeBytes: 2_097_152,
          },
        ],
      },
      covers: {
        create: [
          {
            layers: {
              direction: "typographique",
              pageCountReference: 148,
              geometry: {
                widthMm: 322.62,
                heightMm: 235.98,
                spineMm: 9.4,
                spineTextAllowed: true,
              },
              quatrieme:
                "Vous avez déjà perdu un fichier. Ce livre construit, en trois soirées, une sauvegarde que vous saurez vérifier — et vous apprend à en faire la preuve.",
              exports: {
                "full-wrap": "exports/1.0-fr/sauvegarder-fullwrap.pdf",
                ebook: "exports/1.0-fr/sauvegarder-couverture.jpg",
              },
            },
            chosenBgAssetId: schema.id,
          },
        ],
      },
    },
    select: { id: true },
  });

  // Le run TERMINÉ du livre validé, avec son plan et ses étapes : c'est lui qui porte les
  // verdicts et le jeu de prompts gelé.
  // Le plan est validé par `runPlanSchema` AVANT d'être écrit : un plan qui ne passe pas
  // le schéma partagé se lit `étapes du plan : 0` dans le tableau de bord, et les tests
  // accuseraient l'interface d'un défaut qui viendrait de la scène.
  const plan = runPlanSchema.parse({
    chapterCount: 2,
    wordsPerChapter: 2_400,
    visualCount: 2,
    manuscriptCompleteKey: "F1",
    steps: [
      { key: "R1", queue: "llm", cost: 1 },
      { key: "A3", queue: "llm", cost: 1, dependsOn: ["R1"] },
      { key: "E3:chapitre:2", queue: "llm", cost: 3, dependsOn: ["A3"], chapterIndex: 2 },
      { key: "E3:chapitre:3", queue: "llm", cost: 3, dependsOn: ["A3"], chapterIndex: 3 },
      {
        key: "J6:chapitre:2:boucle:1",
        queue: "llm",
        cost: 1,
        dependsOn: ["E3:chapitre:2"],
        chapterIndex: 2,
      },
      {
        key: "J6:chapitre:3:boucle:1",
        queue: "llm",
        cost: 1,
        dependsOn: ["E3:chapitre:3"],
        chapterIndex: 3,
      },
      {
        key: "F1",
        queue: "fabrication",
        cost: 2,
        dependsOn: ["J6:chapitre:3:boucle:1"],
        mechanical: true,
      },
    ],
  });

  const run = await prisma.pipelineRun.create({
    data: {
      bookId: livre.id,
      editionId: edition.id,
      kind: "full",
      plan,
      status: "completed",
      steps: {
        create: plan.steps.map((etape) => ({ stepKey: etape.key, status: "done" })),
      },
      snapshot: {
        create: {
          content: {
            prompts: [
              { key: "R1", chars: 2_480 },
              { key: "A3", chars: 3_120 },
              { key: "E3", chars: 5_760 },
              { key: "J6", chars: 1_940 },
            ],
            lint: { ok: true, findings: [] },
          },
        },
      },
    },
    select: { id: true },
  });

  const versionForte = versionsParPosition.get(2);
  const versionFaible = versionsParPosition.get(3);
  if (versionForte === undefined || versionFaible === undefined) {
    throw new Error("Scène incohérente : les versions de chapitre n'ont pas été écrites.");
  }

  await prisma.verdict.createMany({
    data: [
      {
        runId: run.id,
        judgeKey: "J6",
        language: "fr",
        targetType: "chapter_version",
        targetId: versionForte,
        loop: 1,
        score: 9.1,
        passed: true,
        charges: [],
      },
      {
        runId: run.id,
        judgeKey: "J3",
        language: "fr",
        targetType: "chapter_version",
        targetId: versionForte,
        loop: 1,
        score: 8.7,
        passed: true,
        charges: [],
      },
      {
        runId: run.id,
        judgeKey: "J6",
        language: "fr",
        targetType: "chapter_version",
        targetId: versionFaible,
        loop: 1,
        score: 6.2,
        passed: false,
        charges: [
          {
            quote: "Il existe plusieurs supports. Chacun a ses avantages et ses inconvénients.",
            problem:
              "Deux phrases creuses qui n'apprennent rien : le lecteur sait déjà qu'un choix a des avantages.",
            fix: "Nommer les quatre supports et donner leur coût sur cinq ans, chiffres à l'appui.",
          },
        ],
      },
      {
        runId: run.id,
        judgeKey: "J3",
        language: "fr",
        targetType: "chapter_version",
        targetId: versionFaible,
        loop: 1,
        score: 6.8,
        passed: false,
        charges: [
          {
            quote: "Nous verrons dans le prochain chapitre comment mettre tout cela en pratique.",
            problem: "Le chapitre repousse sa promesse au suivant sans rien livrer.",
            fix: "Terminer sur une décision applicable : quel support acheter, et pourquoi.",
          },
        ],
      },
    ],
  });

  // Le SECOND livre, en pause quota : il porte la bannière de reprise (exigence UX 3).
  const livreEnPause = await prisma.book.create({
    data: {
      title: LIVRE_EN_PAUSE.titre,
      personaId: persona.id,
      moldId: moule.id,
      audience: "grand-public",
      sliders: { technicite: 60, ton: 50, densite: 50, humour: 20 },
      brand: "aucune",
      targetWords: 20_000,
      locales: ["fr"],
      formats: ["ebook"],
      status: "generating",
    },
    select: { id: true },
  });
  const runEnPause = await prisma.pipelineRun.create({
    data: {
      bookId: livreEnPause.id,
      kind: "full",
      plan,
      status: "paused_quota",
      pausedReason:
        "Fenêtre de quota Claude Max épuisée — reprise automatique à 2026-08-05T14:30:00Z",
      steps: {
        create: plan.steps.map((etape, rang) => ({
          stepKey: etape.key,
          status: rang < 3 ? "done" : rang === 3 ? "running" : "pending",
        })),
      },
    },
    select: { id: true },
  });

  return {
    bookId: livre.id,
    editionId: edition.id,
    runId: run.id,
    bookEnPauseId: livreEnPause.id,
    runEnPauseId: runEnPause.id,
  };
}
