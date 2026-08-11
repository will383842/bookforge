/**
 * RELECTURE ADVERSARIALE — LES PERSISTEURS DE TRADUCTION (docs/17 §5, rôle « casseur », lot 7).
 *
 * Trois persisteurs, trois promesses :
 *
 * - **T2** : « la pièce traduite entre en base APRÈS la vérification mécanique post-T2 —
 *   balises et figKeys préservés à l'identique » (docs/12 §1.2) et « le titre EN arrive en
 *   première ligne `# …` » (D-031). On attaque la vérification sur ses angles morts (balise
 *   perdue au milieu, ordre inversé, lexique dupliqué) et le titre sur ses deux bords
 *   (absent, nu).
 * - **T3** : corrections « ANCRÉES (citation exacte) — la même mécanique d'éditions que
 *   W4/W6 ». Sauf que W4/W6 (edits.ts) REFUSENT une ancre ambiguë et que T3 fait un
 *   `String.replace` maison ; et que T3 peut détruire une balise sans qu'aucune
 *   re-vérification n'existe derrière lui.
 * - **T1** : « chaque paire source→target devient une GlossaryEntry langue cible,
 *   idempotente ». On vérifie ce que l'idempotence AVALE en silence : deux concepts vers
 *   le même terme, et la paire vide.
 *
 * HONNÊTETÉ DU RAPPORT (docs/16 §1) : sans PostgreSQL joignable, chaque test s'arrête par
 * `ctx.skip(raison)`. Les défauts trouvés sont marqués `DÉFAUT TROUVÉ` — ils échouent
 * volontairement, c'est leur rôle.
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
import { persistStepOutput } from "./persist";
import type { PieceEcrite } from "./context";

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
    locale: "en",
    ...(chapterIndex === undefined ? {} : { chapterIndex }),
  } as RunPlanStep;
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
      locales: ["fr", "en"],
      formats: ["ebook"],
      status: "draft",
    },
  });
  return book.id;
}

function piece(
  position: number,
  kind: string,
  title: string,
  content: string,
  summary: string | null = null,
): PieceEcrite {
  return { position, kind, title, content, wordCount: content.split(/\s+/).length, summary };
}

/** La pièce source FR de référence : quatre balises, dans un ordre connu. */
const SOURCE_FR = piece(
  2,
  "chapitre",
  "Chapitre 1 — Les deux disques",
  "Je garde mes photos sur deux disques. {{fig:schema-regle-3-2-1}}\n\n" +
    "{{aretenir}}Trois copies, deux supports, une copie hors site.{{/aretenir}}\n\n" +
    "Le {{lexique:chiffrement}} protège la copie distante, la {{lexique:sauvegarde}} " +
    "vous protège du reste.",
);

/** Une source SANS balise, pour isoler les attaques sur le titre. */
const SOURCE_FR_NUE = piece(
  3,
  "chapitre",
  "Chapitre 2 — La copie distante",
  "La copie distante dort ailleurs, et c'est ce qui la rend précieuse.",
);

async function persisteT2(
  client: PrismaClient,
  bookId: string,
  source: PieceEcrite,
  chapterIndex: number,
  contenu: string,
  titre = "Chapter One — The Two Disks",
): Promise<unknown> {
  return persistStepOutput({
    prisma: client,
    runId: "run-casseur-lot7",
    bookId,
    step: etape(`T2:en:chapitre:${chapterIndex}`, chapterIndex),
    template: gabarit("T2-traducteur-chapitre"),
    output: { title: titre, content: contenu },
    locale: "en",
    pieces: [],
    chapterCount: 3,
    piecesSource: [source],
  });
}

async function chapitreEn(client: PrismaClient, bookId: string, position: number) {
  return client.chapter.findUnique({
    where: { bookId_language_position: { bookId, language: "en", position } },
    include: { currentVersion: true },
  });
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

/* ============================== T2 : la vérification post-T2 (docs/12 §1.2) */

describe("vérification post-T2 — balise perdue, ajoutée, traduite, déplacée", () => {
  it("nomme le BON écart quand une balise disparaît au MILIEU (les index se décalent)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 balise perdue au milieu");
    // L'{{aretenir}} (balise n°2 sur 4) disparaît : tout ce qui suit se décale d'un cran.
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "The {{lexique:encryption}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.";
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur, "la balise perdue n'a pas été refusée").toBeInstanceOf(BookForgeError);
    const message = String((erreur as BookForgeError).message);
    // Le message doit désigner l'écart de COMPTE et la PREMIÈRE balise fautive — c'est
    // l'« aretenir » attendu en n°2, pas un reproche décalé sur la fin de la liste.
    expect(message).toContain("4 balise(s) dans la source, 3 dans la traduction");
    expect(message).toContain("aretenir");
    // Rien ne doit être entré en base : la vérification précède l'écriture.
    expect(await chapitreEn(client, bookId, 2)).toBeNull();
  }, 120_000);

  it("refuse une balise AJOUTÉE en fin de traduction", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 balise ajoutée");
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "The {{lexique:encryption}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.\n\n{{action}}Do it today.{{/action}}";
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur, "la balise surnuméraire n'a pas été refusée").toBeInstanceOf(BookForgeError);
    expect(String((erreur as BookForgeError).message)).toContain("5 dans la traduction");
  }, 120_000);

  it("refuse une figKey TRADUITE en citant l'attendue et la trouvée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 figKey traduite");
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:diagram-rule-3-2-1}}\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "The {{lexique:encryption}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.";
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur, "la figKey traduite n'a pas été refusée").toBeInstanceOf(BookForgeError);
    const message = String((erreur as BookForgeError).message);
    expect(message).toContain("schema-regle-3-2-1");
    expect(message).toContain("diagram-rule-3-2-1");
  }, 120_000);

  it("refuse des balises identiques mais dans l'ORDRE INVERSÉ", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 ordre inversé");
    // Mêmes quatre balises, mais l'« À retenir » passe DEVANT la figure : le sens du
    // chapitre a bougé, et la comparaison position par position doit le voir.
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "The {{lexique:encryption}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.";
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur, "l'ordre inversé n'a pas été refusé").toBeInstanceOf(BookForgeError);
    expect(String((erreur as BookForgeError).message)).toContain("balise n°1");
  }, 120_000);

  it("DÉFAUT TROUVÉ : un lexique DUPLIQUÉ — deux concepts fusionnés en un — passe la vérification", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 lexique dupliqué");
    // La source marque DEUX concepts distincts : {{lexique:chiffrement}} et
    // {{lexique:sauvegarde}}. La traduction rend DEUX FOIS {{lexique:backup}} : le concept
    // « chiffrement » a disparu du glossaire vivant du livre EN. persist.ts:599-609 ne
    // compare la VALEUR que pour `kind === "fig"` — pour un lexique, changer la valeur est
    // voulu (le terme se traduit), mais rien ne vérifie que deux termes sources DISTINCTS
    // restent deux termes cibles distincts. La fusion est silencieuse : la pièce entre en
    // base, et le lien mort ne sera découvert par personne (validateChapterStructure ne
    // tourne que pour E3, jamais pour T2).
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "The {{lexique:backup}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.";
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur, "deux lexiques sources distincts fusionnés en un seul terme EN").toBeInstanceOf(
      BookForgeError,
    );
  }, 120_000);

  it("échoue BRUYAMMENT (jamais en silence) sur un lexique VIDÉ `{{lexique:}}`", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 lexique vidé");
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "The {{lexique:}} protects the remote copy, and {{lexique:backup}} protects you.";
    // Le parseur pivot refuse une balise inline sans valeur : l'inventaire de la traduction
    // LÈVE (PIVOT_SYNTAX) avant toute écriture. Bruyant, jamais persisté — tenu.
    const erreur = await persisteT2(client, bookId, SOURCE_FR, 1, traduction).catch(
      (error: unknown) => error,
    );
    expect(erreur).toBeInstanceOf(BookForgeError);
    expect(await chapitreEn(client, bookId, 2)).toBeNull();
  }, 120_000);
});

/* ====================================== T2 : le titre EN en première ligne (D-031) */

describe("titre EN — le contrat `# …` de D-031 et ses deux bords", () => {
  it("cas nominal : titre extrait, corps sans la ligne de titre, position et kind de la SOURCE", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 titre nominal");
    const traduction =
      "# Chapter One — The Two Disks\n\n" +
      "I keep my photos on two disks. {{fig:schema-regle-3-2-1}}\n\n" +
      "{{aretenir}}Three copies, two media, one off-site.{{/aretenir}}\n\n" +
      "The {{lexique:encryption}} protects the remote copy, and {{lexique:backup}} " +
      "protects you from everything else.";
    await persisteT2(client, bookId, SOURCE_FR, 1, traduction);
    const chapitre = await chapitreEn(client, bookId, 2);
    // Le titre vient du CHAMP `title` ; l'en-tête qui le répète est retiré du corps pour ne
    // pas s'imprimer deux fois sous le titre de chapitre.
    expect(chapitre?.title).toBe("Chapter One — The Two Disks");
    expect(chapitre?.kind).toBe("chapitre");
    expect(chapitre?.currentVersion?.content.startsWith("# ")).toBe(false);
    expect(chapitre?.currentVersion?.content).toContain("I keep my photos on two disks.");
    // Le résumé EN est null : c'est documenté par persist.ts — et c'est ce qui vide
    // `previousSummariesEn` de toute substance (voir context-traduction.casseur).
    expect(chapitre?.currentVersion?.summary).toBeNull();
  }, 120_000);

  /**
   * LE REPLI SUR LE TITRE FRANÇAIS EST MORT — et le casseur avait prévenu.
   *
   * D-031 §1 tranchait : « Sans titre `#`, le titre FRANÇAIS est conservé — visible, jamais
   * silencieux », le pari étant qu'un titre français dans un sommaire anglais saute aux yeux
   * au checkpoint humain. Le commentaire de ce test gardait la réserve : « aucune
   * vérification MÉCANIQUE ne signale ce repli […] ; "visible" repose entièrement sur l'œil
   * de l'humain. »
   *
   * Le run 7 a réglé le débat le 2026-08-12 : le livre anglais est allé jusqu'à la
   * fabrication avec ses SEPT titres en français, sans que rien ne le dise. Le titre est
   * désormais un CHAMP de la sortie de T2 ; son absence est une sortie invalide, pas un
   * repli.
   */
  it("sans titre rendu, la sortie est REFUSÉE — plus de repli silencieux sur le français", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 titre absent");
    const erreur = await persistStepOutput({
      prisma: client,
      runId: "run-casseur-lot7",
      bookId,
      step: etape("T2:en:chapitre:2", 2),
      template: gabarit("T2-traducteur-chapitre"),
      output: { content: "The remote copy sleeps elsewhere, and that is what makes it precious." },
      locale: "en",
      pieces: [],
      chapterCount: 3,
      piecesSource: [SOURCE_FR_NUE],
    }).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(BookForgeError);
    expect(String((erreur as Error).message)).toContain("title");
    // Et rien n'a été écrit : une pièce à moitié posée serait pire qu'une étape en échec.
    expect(await chapitreEn(client, bookId, 3)).toBeNull();
  }, 120_000);

  /**
   * Un en-tête qui NE répète PAS le titre appartient au texte. L'ancienne règle retirait
   * toute première ligne commençant par `#` : une pièce qui ouvre sur un intertitre y
   * perdait sa première ligne, silencieusement. Comparer au titre rendu distingue les deux.
   */
  it("un `# …` qui ne répète pas le titre reste DANS le corps", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 en-tête distinct");
    await persisteT2(
      client,
      bookId,
      SOURCE_FR_NUE,
      2,
      "# Where the copy sleeps\n\nThe remote copy sleeps elsewhere.",
      "Chapter Two — The Remote Copy",
    );
    const chapitre = await chapitreEn(client, bookId, 3);
    expect(chapitre?.title).toBe("Chapter Two — The Remote Copy");
    expect(chapitre?.currentVersion?.content).toContain("# Where the copy sleeps");
  }, 120_000);

  /**
   * Le run 7 a vu le modèle nommer l'introduction ET la conclusion « Material First » —
   * deux pièces homonymes dans le même livre. Ce n'est pas qu'un sommaire laid : les
   * corrections ancrées de T3 désignent leur pièce par son TITRE, et deux homonymes rendent
   * chaque correction ambiguë. Les pièces structurelles portent donc un libellé fixe, comme
   * côté français.
   */
  it("une pièce STRUCTURELLE porte son libellé fixe, pas le titre inventé par le modèle", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 pièce structurelle");
    const source = piece(1, "introduction", "Introduction", "L'introduction française.");
    await persistStepOutput({
      prisma: client,
      runId: "run-casseur-lot7",
      bookId,
      step: etape("T2:en:piece:introduction"),
      template: gabarit("T2-traducteur-chapitre"),
      output: { title: "Material First", content: "The English introduction." },
      locale: "en",
      pieces: [],
      chapterCount: 3,
      piecesSource: [source],
    });
    const chapitre = await chapitreEn(client, bookId, 1);
    expect(chapitre?.title).toBe("Introduction");
  }, 120_000);

  it("DÉFAUT TROUVÉ : un `#` nu en première ligne VOLE la première phrase du corps comme titre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T2 dièse nu");
    // `#` seul sur la première ligne : la regex `/^#\s+(.+)\n+/` de persist.ts:621 laisse
    // `\s+` avaler les sauts de ligne, `(.+)` capture alors la PREMIÈRE PHRASE DU CORPS,
    // qui devient le titre — et est RETIRÉE du texte. Le chapitre publié perd sa première
    // phrase, sans erreur, sans trace.
    await persisteT2(
      client,
      bookId,
      SOURCE_FR_NUE,
      2,
      "#\n\nThe remote copy never sleeps.\nCheck it monthly, without fail.",
    );
    const chapitre = await chapitreEn(client, bookId, 3);
    expect(
      chapitre?.currentVersion?.content,
      `la première phrase du corps a été promue titre (« ${chapitre?.title ?? ""} ») et retirée du texte`,
    ).toContain("The remote copy never sleeps.");
  }, 120_000);
});

/* ========================== T3 : les corrections ancrées, sans re-vérification */

describe("T3-harmonisateur-en — l'ancre exacte et ce qu'elle n'attrape pas", () => {
  const pieceEn = (content: string): PieceEcrite => piece(2, "chapitre", "Chapter One", content);

  async function persisteT3(
    client: PrismaClient,
    bookId: string,
    pieces: readonly PieceEcrite[],
    fixes: unknown[],
  ): Promise<unknown> {
    return persistStepOutput({
      prisma: client,
      runId: "run-casseur-lot7",
      bookId,
      step: etape("T3:en"),
      template: gabarit("T3-harmonisateur-en"),
      output: { fixes },
      locale: "en",
      pieces,
      chapterCount: 3,
    });
  }

  it("DÉFAUT TROUVÉ : un `before` présent DEUX FOIS est remplacé une seule fois, en silence", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T3 ancre ambiguë");
    // La doctrine du projet est écrite dans edits.ts (W4/W6, docs/08 §2.1) : « Ancre
    // AMBIGUË (plusieurs occurrences) ⇒ refusée aussi. Remplacer la première serait un
    // choix arbitraire fait à la place de l'auteur. » T3 — persist.ts:645-688 — n'utilise
    // PAS cette mécanique : `piece.content.includes(...)` puis `content.replace(...)`,
    // qui ne remplace que la PREMIÈRE occurrence. Pour un HARMONISATEUR, dont la mission
    // est précisément d'unifier une terminologie PARTOUT, c'est le pire des replis : la
    // moitié du chapitre dit « safe copy », l'autre « backup copy », et l'étape se dit
    // faite. Attendu : le refus d'edits.ts, ou un remplacement de TOUTES les occurrences.
    const contenu = "A safe copy is a copy you can lose. Keep a safe copy far away.";
    const erreur = await persisteT3(
      client,
      bookId,
      [pieceEn(contenu)],
      [{ chapterKey: "Chapter One", before: "safe copy", after: "backup copy" }],
    ).catch((error: unknown) => error);
    expect(erreur, "l'ancre ambiguë (2 occurrences) a été appliquée arbitrairement").toBeInstanceOf(
      BookForgeError,
    );
  }, 120_000);

  it("CORRIGÉ (B2) : un fix qui SUPPRIME une balise est REFUSÉ — l'inventaire est recompté après T3", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T3 balise détruite");
    // La sentinelle d'origine a prouvé qu'un fix dont le `before` chevauche une balise la
    // détruisait sans un mot — la figure devenait muette dans l'EPUB EN. T3 recompte
    // désormais l'inventaire APRÈS application, pièce par pièce : T3 tourne après T2, la
    // vérification post-T2 ne dit rien de ce que T3 vient de faire.
    const contenu = "See the rule. {{fig:schema-regle-3-2-1}} It never fails you.";
    await expect(
      persisteT3(
        client,
        bookId,
        [pieceEn(contenu)],
        [
          {
            chapterKey: "Chapter One",
            before: "{{fig:schema-regle-3-2-1}}",
            after: "the diagram above",
          },
        ],
      ),
    ).rejects.toThrow(/détruit ou déplacé une balise/);
    // Et rien n'est entré en base : la pièce garde sa balise.
    const chapitre = await chapitreEn(client, bookId, 2);
    expect(chapitre?.currentVersion?.content ?? contenu).toContain("{{fig:schema-regle-3-2-1}}");
  }, 120_000);

  it("PIÈGE DOCUMENTÉ : un `chapterKey` numérique désigne la POSITION — « 3 » vise le chapitre 2", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T3 position chaîne");
    // persist.ts:658-661 : `String(candidate.position) === fix.chapterKey`. Or les
    // chapitres commencent à la position 2 (docs/04) : un modèle qui écrit « 3 » en
    // pensant « chapitre 3 » touche en réalité le CHAPITRE 2. L'ancre exacte limite la
    // casse (le texte doit exister dans la pièce touchée), mais le même passage peut
    // exister dans deux chapitres. resoudrePiece (edits.ts) accepte « chapitre-3 » pour
    // lever l'ambiguïté ; T3 ne l'utilise pas. Comportement épinglé tel quel.
    const pieces = [
      piece(2, "chapitre", "Chapter One", "Keep it on a local drive."),
      piece(3, "chapitre", "Chapter Two", "Store it in cloud storage."),
    ];
    await persisteT3(client, bookId, pieces, [
      { chapterKey: "3", before: "cloud storage", after: "off-site storage" },
    ]);
    const position3 = await chapitreEn(client, bookId, 3);
    expect(position3?.title).toBe("Chapter Two");
    expect(position3?.currentVersion?.content).toContain("off-site storage");
    // Le chapitre à la position 2 n'a pas été touché (aucune version EN créée).
    expect(await chapitreEn(client, bookId, 2)).toBeNull();
  }, 120_000);

  it("refuse un `before` INTROUVABLE en nommant la pièce (docs/12 §1.4) — tenu", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T3 ancre introuvable");
    const erreur = await persisteT3(
      client,
      bookId,
      [pieceEn("Nothing to see here.")],
      [{ chapterKey: "Chapter One", before: "a passage that was never written", after: "x" }],
    ).catch((error: unknown) => error);
    expect(erreur).toBeInstanceOf(BookForgeError);
    expect(String((erreur as BookForgeError).message)).toContain("Chapter One");
  }, 120_000);
});

/* ================================ T1 : le glossaire figé et ce qu'il avale */

describe("T1-bible-traduction — le glossaire EN, ses fusions et ses vides", () => {
  async function persisteT1(
    client: PrismaClient,
    bookId: string,
    glossary: unknown[],
  ): Promise<unknown> {
    return persistStepOutput({
      prisma: client,
      runId: "run-casseur-lot7",
      bookId,
      step: etape("T1:en"),
      template: gabarit("T1-bible-traduction"),
      output: { glossary },
      locale: "en",
      pieces: [],
      chapterCount: 3,
    });
  }

  it("CORRIGÉ (B6) : deux concepts français vers le MÊME target sont REFUSÉS, les deux sources nommées", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T1 target dupliqué");
    // docs/12 §1.1 : le glossaire est figé pour qu'« un concept = UN terme ». La
    // sentinelle d'origine a prouvé la fusion silencieuse (upsert par terme, note du
    // second perdue). Le refus arrive désormais AVANT la première écriture, avec les
    // deux concepts français dans le message.
    await expect(
      persisteT1(client, bookId, [
        { source: "sauvegarde", target: "backup", note: "Copy kept elsewhere." },
        { source: "archivage", target: "backup", note: "Long-term storage." },
      ]),
    ).rejects.toThrow(/sauvegarde.*archivage|un concept = UN terme/s);
    const entrees = await client.glossaryEntry.count({ where: { bookId, language: "en" } });
    expect(entrees, "rien ne doit être écrit quand la bible se contredit").toBe(0);
  }, 120_000);

  it("DÉFAUT TROUVÉ : une paire au source et au target VIDES crée une entrée de glossaire vide", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T1 paire vide");
    // persist.ts:561 filtre par `typeof !== "string"` : la chaîne VIDE passe. Le glossaire
    // EN du livre gagne une entrée dont le terme est "" et la définition « Equivalent of
    // the French term «  ». » — une puce vide dans le lexique si elle est un jour
    // approuvée. Une absence traitée comme une valeur : le vice que ce projet traque.
    await persisteT1(client, bookId, [{ source: "", target: "" }]);
    const vides = await client.glossaryEntry.count({
      where: { bookId, language: "en", term: "" },
    });
    expect(vides, "entrée de glossaire au terme vide créée").toBe(0);
  }, 120_000);

  it("re-run : aucune entrée dupliquée, et la définition RESTE celle du premier passage (bible figée)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "T1 idempotence");
    await persisteT1(client, bookId, [
      { source: "sauvegarde", target: "backup", note: "First arbitration note." },
    ]);
    await persisteT1(client, bookId, [
      { source: "sauvegarde", target: "backup", note: "Second, different note." },
    ]);
    const entrees = await client.glossaryEntry.findMany({
      where: { bookId, language: "en", term: "backup" },
    });
    expect(entrees).toHaveLength(1);
    // `update: {}` : la bible est FIGÉE au premier passage — même une note retravaillée
    // par un re-run n'écrase pas l'existante. C'est l'inverse du persisteur A3 (qui met à
    // jour la définition) : divergence assumée ici, épinglée pour la relecture — un vrai
    // re-run T1 (nouvelle sortie de modèle) garde silencieusement les notes d'époque.
    expect(entrees[0]?.definition).toBe("First arbitration note.");
    expect(entrees[0]?.approved).toBe(false);
  }, 120_000);
});

/* ================= éditions sœurs : la course findFirst/create ne duplique pas */

describe("éditions sœurs EN (docs/12 §2) — la contrainte d'unicité couvre la course", () => {
  it("refuse une seconde Edition (livre, langue, versionLabel) identique — le pire cas de la course est BRUYANT", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "éditions sœurs en course");
    // fabrication.ts:106-120 (`editionPourLocale`) fait findFirst PUIS create : deux
    // exécuteurs concurrents sur `FABRICATION:en:*` pourraient passer tous deux par le
    // findFirst nul. Le schéma porte `@@unique([bookId, language, versionLabel])`
    // (schema.prisma:195) : le second create ÉCHOUE en P2002 au lieu de créer une édition
    // EN jumelle — un échec franc qu'un retry résout, jamais deux éditions qui divergent
    // en silence. C'est la garde qui rend la course tolérable ; ce test la verrouille.
    await client.edition.create({
      data: { bookId, language: "en", versionLabel: "1.0", status: "building" },
    });
    await expect(
      client.edition.create({
        data: { bookId, language: "en", versionLabel: "1.0", status: "building" },
      }),
    ).rejects.toThrow();
    expect(
      await client.edition.count({ where: { bookId, language: "en", versionLabel: "1.0" } }),
    ).toBe(1);
  }, 120_000);
});
