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

import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import { chargesSchema, promptSnapshotContentSchema, runPlanSchema } from "@bookforge/shared";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "@bookforge/db/testing";

/**
 * Le chemin de la couverture finale de la scène. ABSOLU, comme `Asset.filePath` l'est en
 * production, et hors de la racine de données : le test qui s'en sert vérifie la FORME de
 * l'URL rendue, pas que la route serve l'octet — la scène n'écrit aucun fichier (§2
 * ci-dessus), et un fichier réel ne dirait rien de plus sur le défaut visé.
 */
export const CHEMIN_COUVERTURE_FINALE = resolve(
  tmpdir(),
  "bookforge-e2e",
  "assets",
  "couverture-ebook.jpg",
);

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
  /**
   * L'heure de reprise EXACTE posée dans le motif de pause. Le test l'asserte telle
   * quelle : la recalculer de son côté faisait échouer la comparaison une fois sur
   * soixante, quand la minute changeait entre l'écriture de la scène et la lecture de
   * l'écran. Un test qui échoue au passage d'une minute n'apprend rien à personne.
   */
  repriseQuotaIso: string;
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

/**
 * La composition de couverture, dans la forme que la FABRICATION écrit réellement
 * (apps/worker/src/visuals.ts) — pas dans une forme inventée pour le test.
 *
 * La version précédente inventait un champ `quatrieme` que rien n'écrit : la section « 4e
 * de couverture » du point de contrôle était donc pleine en test et vide sur tout livre
 * réel. Deux erreurs qui se confirmaient l'une l'autre, et un test qui certifiait l'absence
 * de la fonctionnalité qu'il prétendait vérifier.
 */
const COMPOSITION_COUVERTURE = {
  svg: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 322.62 235.98'></svg>",
  geometry: {
    widthMm: 322.62,
    heightMm: 235.98,
    pageWidthMm: 156.61,
    spineMm: 9.4,
    bleedMm: 3.175,
    safetyMm: 6.35,
    spineSafetyMm: 1.6,
    safeArea: { xMm: 9.525, yMm: 9.525, widthMm: 303.57, heightMm: 216.93 },
    barcodeZone: { xMm: 15.875, yMm: 190.5, widthMm: 50.8, heightMm: 30.48 },
    spineTextAllowed: true,
  },
  blocks: [{ name: "front.title", panel: "front" }],
  direction: "typographique",
  pageCountReference: 148,
  exports: {
    svg: "exports/1.0-fr/sauvegarder-couverture.svg",
    ebookJpg: "exports/1.0-fr/sauvegarder-couverture.jpg",
    fullWrapPdf: "exports/1.0-fr/sauvegarder-fullwrap.pdf",
  },
};

/**
 * Le TEXTE de 4e de couverture, tel que l'étape I6 le rend (`backCoverCopySchema`). C'est
 * là qu'il vit — la composition ne le porte pas.
 */
const SORTIE_I6 = {
  backCover: {
    category: "Informatique pratique",
    hook: "Vous avez déjà perdu un fichier. Vous n'en perdrez plus.",
    bullets: [
      "Monter un dispositif 3-2-1 en trois soirées",
      "Vérifier une restauration sans y passer le week-end",
      "Savoir quel support acheter, et lequel éviter",
    ],
    pitch:
      "Ce livre construit une sauvegarde que vous saurez vérifier, et vous apprend à en faire la preuve — la seule chose qui distingue une sauvegarde d'une intention.",
    proof: {
      quote: "La méthode la plus honnête que j'aie lue sur le sujet.",
      attribution: "Un lecteur de la première édition",
    },
    bio: "Auteur de guides pratiques sur l'hygiène numérique.",
    footer: "Axion-IA · axion-ia.com",
    wordCount: 92,
  },
};

/**
 * Le jeu de prompts GELÉ, dans la forme de `promptSnapshotContentSchema` (docs/07 §4).
 * Validé à la construction : un test qui écrit une forme que le pipeline ne produit pas
 * teste son propre malentendu.
 */
const SNAPSHOT_PROMPTS = promptSnapshotContentSchema.parse({
  frozenAt: "2026-08-01T09:00:00.000Z",
  prompts: [
    {
      templateKey: "R1-etude-de-marche",
      templateVersion: 1,
      model: "sonnet",
      content: "Tu es analyste de marché. Étudie le paysage éditorial de {{sujet}}…",
    },
    {
      templateKey: "A3-bible-du-livre",
      templateVersion: 1,
      model: "opus",
      content: "Construis la bible du livre à partir de la stratégie retenue…",
    },
    {
      templateKey: "E3-redaction-chapitre",
      templateVersion: 2,
      model: "opus",
      content: "Rédige le chapitre {{numero}} en suivant son brief…",
      editedByUser: true,
    },
    {
      templateKey: "J6-juge-ennui",
      templateVersion: 1,
      model: "sonnet",
      content: "Tu es le Juge Ennui. Cite exactement les passages où l'attention décroche…",
    },
  ],
  verification: { linterPassed: true, judgePassed: true, corrections: [] },
});

/**
 * Le motif de pause quota, dans la forme BRUTE du service — deux horodatages, celui de
 * l'incident puis celui de la reprise, en anglais. C'est ce que le worker enregistre.
 *
 * L'heure de reprise est calculée à l'exécution, quelques heures dans le futur : la version
 * précédente figeait une date qui est devenue passée, et plus rien ne le voyait.
 */
function motifDePauseQuota(reprise: Date): string {
  const incident = new Date(reprise.getTime() - 5 * 60 * 60_000 - 8 * 60_000);
  return `429 rate_limit_error at ${incident.toISOString()} — usage limit reached, resets at ${reprise.toISOString()}`;
}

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

  /**
   * La couverture FINALE, celle que la bibliothèque affiche en vignette.
   *
   * Elle manquait à la scène, et c'est ce qui a laissé passer D-081 : sans
   * `finalAsset`, `VignetteCouverture` retombait toujours sur sa maquette composée, et la
   * branche qui pose une image n'était jouée par AUCUN test. Son chemin est absolu comme
   * en production (`Asset.filePath` l'est — voir `lib/fichier-servi`), parce que c'est
   * précisément la forme qui cassait.
   */
  const couvertureFinale = await prisma.asset.create({
    data: {
      bookId: livre.id,
      chapterPosition: 0,
      figKey: "couverture-ebook",
      type: "cover",
      source: "svg",
      filePath: CHEMIN_COUVERTURE_FINALE,
      altText: "Couverture de Sauvegarder.",
      approved: true,
      einkChecked: false,
    },
    select: { id: true },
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
            layers: COMPOSITION_COUVERTURE as never,
            chosenBgAssetId: schema.id,
            // La couverture FABRIQUÉE, celle que la bibliothèque affiche (D-081).
            finalAssetId: couvertureFinale.id,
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
        create: plan.steps.map((etape) => ({
          stepKey: etape.key,
          status: "done",
          // L'étape I6 porte sa SORTIE : c'est là que vit le texte de 4e de couverture
          // (docs/11 §4.3), et c'est là que le Studio va le chercher.
          ...(etape.key === "I6" ? { output: SORTIE_I6 as never } : {}),
        })),
      },
      // Le jeu de prompts gelé passe par son schéma miroir : la forme inventée
      // précédemment (`{key, chars}`, `lint.ok`) n'existe nulle part, et l'onglet Prompts
      // affichait donc « voir le rapport » quoi qu'il arrive.
      snapshot: {
        create: { content: SNAPSHOT_PROMPTS as never },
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
        charges: chargesSchema.parse([
          {
            criterion: "Promesse tenue",
            severity: "majeur",
            quote: "Il existe plusieurs supports. Chacun a ses avantages et ses inconvénients.",
            location: "Chapitre « Choisir son support », paragraphe 1",
            explanation:
              "Deux phrases creuses qui n'apprennent rien : le lecteur sait déjà qu'un choix a des avantages.",
            suggestion:
              "Nommer les quatre supports et donner leur coût sur cinq ans, chiffres à l'appui.",
          },
        ]),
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
        charges: chargesSchema.parse([
          {
            criterion: "Chapitre autoportant",
            severity: "important",
            quote: "Nous verrons dans le prochain chapitre comment mettre tout cela en pratique.",
            location: "Chapitre « Choisir son support », dernier paragraphe",
            explanation: "Le chapitre repousse sa promesse au suivant sans rien livrer.",
            suggestion: "Terminer sur une décision applicable : quel support acheter, et pourquoi.",
          },
        ]),
      },
    ],
  });

  // L'heure de reprise est FIXÉE ici, et rendue à l'appelant : c'est la seule valeur que
  // le test et l'écran doivent partager à la seconde près.
  const repriseQuota = new Date(Date.now() + 5 * 60 * 60_000);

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
      // Le message BRUT du service, tel que le worker l'enregistre : il porte d'abord
      // l'heure de l'incident, puis celle de la reprise. C'est la forme qui a fait mentir
      // l'écran — la fixture doit donc l'écrire, pas une phrase française rédigée à la main.
      pausedReason: motifDePauseQuota(repriseQuota),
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
    repriseQuotaIso: repriseQuota.toISOString(),
  };
}
