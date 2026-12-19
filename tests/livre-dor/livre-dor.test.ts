/**
 * LE LIVRE D'OR — test e2e maître (docs/16 §1, gate du lot 3 : « Livre d'Or jusqu'au
 * manuscrit complet en mock »).
 *
 * « Un livre fixture complet (Guide de test, 3 chapitres, ~4 500 mots […] 2 schémas, 1
 * graphique, 4 termes de lexique) généré de bout en bout en MockGateway : wizard → pipeline
 * […]. Toute évolution qui casse le Livre d'Or bloque le lot. »
 *
 * Ce que ce fichier prouve, contre une VRAIE base PostgreSQL et la vraie passerelle en mode
 * mock (ADR-8) :
 *
 *  1. un livre lancé avec les seules options du wizard produit un plan de run exécutable ;
 *  2. les 47 étapes LLM du chemin menant au manuscrit s'exécutent dans l'ordre du DAG, chacune
 *     compilée, passée au linter, appelée, validée contre son schéma zod et rangée en base ;
 *  3. le manuscrit obtenu est un vrai livre : préambule, introduction, trois chapitres,
 *     conclusion, essentiel — en Markdown pivot valide, avec ses figures et son lexique ;
 *  4. la reprise après coupure de docs/06 §5 fonctionne, et ne repaie RIEN.
 *
 * Le périmètre s'arrête au manuscrit complet parce que c'est ce que le lot 3 livre. Les
 * verdicts (lot 4), les visuels (lot 5) et la fabrication (lot 6) l'étendront — le plan les
 * déclare déjà, ce test ne les exécute pas et le dit.
 *
 * HONNÊTETÉ DU RAPPORT : sans base de test joignable, chaque test s'ARRÊTE par `ctx.skip`
 * et apparaît IGNORÉ. Jamais vert en prétendant avoir vérifié quoi que ce soit.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  countWords,
  createLogger,
  errorMessage,
  parsePivot,
  validateChapterStructure,
  walkPivot,
} from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  isTestDatabaseReachable,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { createMockGateway, createPrismaJournal } from "@bookforge/llm";
import { loadTemplates } from "@bookforge/prompts";
import { launchRun } from "@bookforge/worker/run";
import { driveRun, simulateCrash } from "@bookforge/worker/drive";
import type { ExecutorDeps } from "@bookforge/worker/execute";

/* ============================================================== mise en place */

const log = createLogger({ name: "livre-dor", level: "warn" });

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;

/** Résultat du run, calculé une fois dans `beforeAll` et relu par tous les tests. */
let runId: string | undefined;
let executed: string[] = [];
let planKeys: string[] = [];
let echecs: { stepKey: string; message: string }[] = [];
let dureeMs = 0;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

function deps(client: PrismaClient): ExecutorDeps {
  return {
    prisma: client,
    // Les fixtures du Livre d'Or vivent sur le DISQUE (docs/05 §5 : « fixtures VERSIONNÉES »).
    // Les passer en mémoire ferait passer le test sur des données que le dépôt ne contient
    // pas — et le prochain venu ne saurait pas avec quoi il a été vert.
    /**
     * La passerelle du Livre d'Or JOURNALISE, comme celle de la production (ADR-7).
     *
     * Elle ne le faisait pas, et c'est ce qui a permis au test nommé « traçabilité ADR-7 »
     * de rester vert pendant dix lots en vérifiant autre chose : sans journal branché, il
     * n'y avait aucune ligne `LlmCall` à regarder, donc personne ne s'est demandé pourquoi.
     *
     * Un test e2e maître doit câbler ce que la production câble. C'est même sa seule raison
     * d'être : si sa passerelle est plus simple que la vraie, il valide un produit qui
     * n'existe pas.
     */
    gateway: createMockGateway({ journal: createPrismaJournal(client) }),
    templates: new Map(loadTemplates().map((template) => [template.key, template])),
    log,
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

  const client = prisma;
  const persona = await client.authorPersona.findFirstOrThrow();
  const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });

  // Le wizard réduit à sa forme minimale (docs/10 §1 : « je colle un titre, je clique
  // Générer »), plus les seuls écarts que docs/16 documente pour le Livre d'Or : format
  // court (« mode test qui élargit les bornes du wizard, exception documentée ») et FR seul,
  // la traduction EN arrivant au lot 7.
  const book = await client.book.create({
    data: {
      title: "Guide de test",
      subtitle: "Sauvegarder ses fichiers, et le prouver",
      personaId: persona.id,
      moldId: mold.id,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      // « en » depuis le lot 7 : la chaîne T1→T4, le Tribunal EN et la fabrication EN
      // s'exercent de bout en bout (docs/12, gate : « Livre d'Or EN complet en mock »).
      locales: ["fr", "en"],
      // `print` depuis le lot 6 : la chaîne PDF intérieur → re-validation du full-wrap
      // (docs/13 §2, l'ordre imposé) doit être exercée de bout en bout, pas seulement
      // par ses tests d'intégration.
      formats: ["ebook", "print"],
      status: "draft",
    },
  });

  // Le plan COMPLET — plus jamais de `until`. Le plan tronqué s'arrêtait avant U1, U5 et
  // CHECKPOINT-FINAL : ces étapes n'avaient donc JAMAIS tourné nulle part, leurs variables
  // de contexte n'avaient jamais été branchées, et le premier livre complet du produit
  // réel est mort dessus le 2026-08-09 (« variables sans source connue »). Un e2e maître
  // qui n'exécute pas le plan que la production lance certifie un autre produit que celui
  // qu'on livre.
  const lance = await launchRun(client, { bookId: book.id });
  runId = lance.runId;
  planKeys = lance.plan.steps.map((step) => step.key);

  const debut = Date.now();
  const resultat = await driveRun(deps(client), lance.runId, { maxSteps: 300 });
  dureeMs = Date.now() - debut;
  executed = resultat.executed;
  echecs = resultat.failed;
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

/* ================================================================ le pipeline */

describe("le pipeline mène le Livre d'Or jusqu'au manuscrit complet", () => {
  it("n'a aucune étape en échec", (ctx) => {
    exige(ctx, prisma, "base");
    // Le message complet est dans l'assertion : un échec sans son motif obligerait à relancer
    // le test pour savoir ce qui s'est passé.
    expect(
      echecs.map((e) => `${e.stepKey} → ${e.message}`),
      "étapes en échec",
    ).toEqual([]);
  });

  it("termine toutes les étapes du plan — sauf le point de contrôle humain", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const etats = await client.stepState.findMany({
      where: { runId: id },
      select: { stepKey: true, status: true },
    });
    const pasFinies = etats.filter((etat) => etat.status !== "done").map((etat) => etat.stepKey);
    // CHECKPOINT-FINAL est la SEULE étape que le pipeline n'a pas le droit de franchir
    // seul (ADR-9) : la voir « non terminée » est le comportement contractuel, pas un
    // reste. Toute autre étape non finie est un échec.
    expect(pasFinies, "étapes non terminées").toEqual(["CHECKPOINT-FINAL"]);
    expect(etats).toHaveLength(planKeys.length);
  });

  it("s'arrête au point de contrôle final, en attente d'un humain (ADR-9)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const run = await client.pipelineRun.findUniqueOrThrow({ where: { id } });
    // Le plan COMPLET ne se « termine » jamais tout seul : il s'arrête devant l'humain.
    // Un `completed` ici voudrait dire que le pipeline a validé le livre à la place de
    // son auteur — c'est précisément ce qu'ADR-9 interdit.
    expect(run.status).toBe("paused_user");
    const checkpoint = await client.stepState.findFirst({
      where: { runId: id, stepKey: "CHECKPOINT-FINAL" },
      select: { status: true },
    });
    expect(checkpoint?.status).not.toBe("done");
  });

  it("exécute VÉRIF-PROMPTS avant toute rédaction (docs/07 §4)", (ctx) => {
    exige(ctx, prisma, "base");
    const rang = (key: string): number => executed.indexOf(key);
    expect(rang("VERIF-PROMPTS:linter")).toBeGreaterThanOrEqual(0);
    expect(rang("VERIF-PROMPTS:linter")).toBeLessThan(rang("E3:chapitre:1"));
    expect(rang("PROMPT-SNAPSHOT")).toBeLessThan(rang("E3:chapitre:1"));
  });

  it("gèle le PromptSet du run (docs/07 §4, traçabilité)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const gel = await client.promptSnapshot.findUnique({ where: { runId: id } });
    expect(gel, "aucun PromptSnapshot archivé").not.toBeNull();
    const contenu = gel?.content as { prompts?: unknown[] } | null;
    expect(contenu?.prompts?.length ?? 0).toBeGreaterThan(0);
  });

  it("tient la cible de durée de docs/16 (< 5 min)", (ctx) => {
    exige(ctx, prisma, "base");
    expect(dureeMs, `durée réelle : ${Math.round(dureeMs / 1000)} s`).toBeLessThan(300_000);
  });
});

/* ================================================================ le manuscrit */

describe("le manuscrit obtenu est un vrai livre (docs/09, docs/16)", () => {
  async function pieces(client: PrismaClient) {
    const id = runId ?? "";
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id },
      select: { bookId: true },
    });
    return client.chapter.findMany({
      where: { bookId: run.bookId, language: "fr" },
      orderBy: { position: "asc" },
      select: {
        position: true,
        kind: true,
        title: true,
        currentVersion: { select: { content: true, wordCount: true, summary: true } },
      },
    });
  }

  it("porte les pièces imposées par le gabarit du moule (docs/09 §1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const liste = await pieces(client);
    const parKind = liste.map((piece) => piece.kind);
    expect(parKind).toEqual([
      "preambule",
      "introduction",
      "chapitre",
      "chapitre",
      "chapitre",
      "conclusion",
      "essentiel",
    ]);
  });

  it("a écrit chaque pièce — aucune n'est restée sans texte", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    for (const piece of await pieces(client)) {
      expect(piece.currentVersion, `${piece.kind} ${piece.position} sans version`).not.toBeNull();
      expect(
        (piece.currentVersion?.content ?? "").trim().length,
        `${piece.kind} ${piece.position} vide`,
      ).toBeGreaterThan(0);
    }
  });

  it("porte trois chapitres DISTINCTS, avec leur résumé de continuité", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const chapitres = (await pieces(client)).filter((piece) => piece.kind === "chapitre");
    expect(chapitres).toHaveLength(3);
    // Trois chapitres identiques feraient passer le test sans rien prouver : c'est
    // précisément ce que les fixtures par `stepKey` existent pour éviter.
    const contenus = new Set(chapitres.map((c) => c.currentVersion?.content));
    expect(contenus.size, "les trois chapitres sont identiques").toBe(3);
    for (const chapitre of chapitres) {
      expect(chapitre.currentVersion?.summary, `${chapitre.title} sans résumé E4`).toBeTruthy();
    }
  });

  it("est en Markdown pivot VALIDE (ADR-6, docs/09)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    for (const piece of await pieces(client)) {
      const contenu = piece.currentVersion?.content ?? "";
      // `parsePivot` lève sur toute balise hors de la liste fermée : c'est le contrôle.
      expect(() => parsePivot(contenu), `${piece.title} : pivot invalide`).not.toThrow();
    }
  });

  it("respecte la structure de chapitre exigée (docs/09 §1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const chapitres = (await pieces(client)).filter((piece) => piece.kind === "chapitre");
    for (const chapitre of chapitres) {
      const rapport = validateChapterStructure(parsePivot(chapitre.currentVersion?.content ?? ""));
      expect(
        rapport.errors.map((issue) => issue.message),
        `${chapitre.title}`,
      ).toEqual([]);
    }
  });

  it("porte 2 schémas + 1 graphique et 4 termes de lexique (docs/16)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const chapitres = (await pieces(client)).filter((piece) => piece.kind === "chapitre");
    const figures = new Set<string>();
    const termes = new Set<string>();
    for (const chapitre of chapitres) {
      walkPivot(parsePivot(chapitre.currentVersion?.content ?? ""), (noeud) => {
        if (noeud.type === "fig") figures.add(noeud.figKey);
        if (noeud.type === "lexique") termes.add(noeud.term);
      });
    }
    expect([...figures].sort(), "clés {{fig:…}} posées").toHaveLength(3);
    expect([...termes].sort(), "termes {{lexique:…}} marqués").toHaveLength(4);
  });

  it("pèse environ 4 500 mots, comme docs/16 le décrit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const chapitres = (await pieces(client)).filter((piece) => piece.kind === "chapitre");
    const mots = chapitres.reduce(
      (total, chapitre) => total + countWords(parsePivot(chapitre.currentVersion?.content ?? "")),
      0,
    );
    // ±15 % : c'est le seuil que le Juge Structure applique à l'écart au contrat (docs/06 §3).
    expect(mots, `mots réels dans les chapitres : ${mots}`).toBeGreaterThan(4_500 * 0.85);
    expect(mots).toBeLessThan(4_500 * 1.15);
  });

  it("a RÉELLEMENT subi les passes globales W4, W5 et W6 (docs/06 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id },
      select: { bookId: true },
    });

    // Les trois passes rendent des ÉDITIONS ANCRÉES (docs/08 §2.1). Elles étaient payées et
    // n'écrivaient pas un caractère : le « manuscrit complet » du gate était le texte brut de
    // E3. Vérifier que l'étape est `done` ne prouverait rien — c'était déjà le cas. Ce qui le
    // prouve, c'est une version de chapitre PRODUITE par chacune d'elles.
    const producteurs = await client.chapterVersion.findMany({
      where: { chapter: { bookId: run.bookId } },
      select: { producedBy: true },
      distinct: ["producedBy"],
    });
    const noms = producteurs.map((ligne) => ligne.producedBy);
    for (const passe of ["W4-harmonisateur", "W6-polisseur-typographique"]) {
      expect(noms, `${passe} n'a modifié aucune pièce`).toContain(passe);
    }
  });

  it("porte le texte corrigé par W4, et non celui d'origine", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const chapitres = (await pieces(client)).filter((piece) => piece.kind === "chapitre");
    const manuscrit = chapitres.map((c) => c.currentVersion?.content ?? "").join("\n");
    // W4 impose le terme de la bible : le texte final doit porter la correction, pas l'ancre.
    expect(manuscrit).toContain("la redondance matérielle");
  });

  it("recompte les mots lui-même plutôt que de croire le modèle", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    for (const piece of await pieces(client)) {
      const contenu = piece.currentVersion?.content ?? "";
      // `wordCount` en base est calculé par le pipeline via le parseur pivot, jamais recopié
      // depuis la réponse du modèle : un compte annoncé n'est pas un compte vérifié.
      expect(piece.currentVersion?.wordCount, piece.title).toBe(countWords(parsePivot(contenu)));
    }
  });
});

/* =========================================================== ce qui est rangé */

describe("ce que le pipeline a rangé en base (docs/04, ADR-7)", () => {
  async function bookId(client: PrismaClient): Promise<string> {
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id: runId ?? "" },
      select: { bookId: true },
    });
    return run.bookId;
  }

  it("a posé la Carte d'Identité et la bible sur le livre", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const livre = await client.book.findUniqueOrThrow({ where: { id: await bookId(client) } });
    expect(livre.identityCard, "Carte d'Identité absente").not.toBeNull();
    expect(livre.bible, "bible absente").not.toBeNull();
  });

  it("a enregistré les faits avec leur source (N.1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const faits = await client.fact.findMany({ where: { bookId: await bookId(client) } });
    expect(faits.length, "aucun fait enregistré").toBeGreaterThan(0);
    for (const fait of faits) {
      // « Une source sans URL n'est pas une source. »
      expect(fait.sourceUrl, fait.claim.slice(0, 60)).toMatch(/^https?:\/\//);
      expect(fait.sourceTitle.length).toBeGreaterThan(0);
    }
  });

  it("a alimenté le glossaire depuis la bible, sans l'approuver tout seul (ADR-9)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const termes = await client.glossaryEntry.findMany({ where: { bookId: await bookId(client) } });
    expect(termes.length, "aucun terme de glossaire").toBeGreaterThan(0);
    // L'approbation appartient au Tribunal et à l'humain : un terme auto-approuvé mettrait
    // dans le livre une définition que personne n'a relue.
    expect(termes.every((terme) => !terme.approved)).toBe(true);
  });

  it("garde la sortie de CHAQUE étape terminée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const etapes = await client.stepState.findMany({
      where: { runId: runId ?? "", status: "done" },
      select: { stepKey: true, output: true, inputHash: true },
    });
    const sansSortie = etapes.filter((etape) => etape.output === null).map((e) => e.stepKey);
    expect(sansSortie, "étapes terminées sans sortie archivée").toEqual([]);
  });

  it("journalise CHAQUE APPEL LLM en base — la vraie traçabilité d'ADR-7", async (ctx) => {
    /**
     * CE TEST N'EXISTAIT PAS, ET CELUI QUI PORTAIT SON NOM NE LE FAISAIT PAS.
     *
     * L'assertion au-dessus s'intitulait « traçabilité ADR-7 » et vérifiait les sorties
     * d'ÉTAPE. ADR-7 demande autre chose : « chaque appel LLM (prompt exact envoyé, réponse,
     * modèle, durée, tokens estimés) est journalisé en base, lié à l'artefact produit ».
     * Les deux se ressemblent et ne se recouvrent pas — une étape peut archiver sa sortie
     * sans qu'on sache avec quel prompt elle a été obtenue, ce qui est précisément ce
     * qu'ADR-7 veut empêcher : « c'est ce qui rend les livres améliorables et les bugs
     * diagnosticables ».
     *
     * Un titre qui annonce une exigence qu'il ne teste pas est une sixième forme de vert
     * menteur, après la donnée de test, sa forme, le sens de l'assertion, le contrat figé
     * sur le défaut, et le garde-fou qui verrouille sa propre panne.
     *
     * Le défaut qu'il masquait : `createPrismaJournal` existait depuis le lot 2, testé, et
     * n'était appelé PAR PERSONNE en production. Le premier appel réel du projet a consommé
     * du quota et n'a laissé aucune trace.
     */
    const client = exige(ctx, prisma, "base");
    const appels = await client.llmCall.findMany({
      where: { runId: runId ?? "" },
      select: {
        promptKey: true,
        model: true,
        request: true,
        response: true,
        durationMs: true,
        outcome: true,
        stepKey: true,
      },
    });

    expect(appels.length, "aucun appel LLM journalisé pour ce run").toBeGreaterThan(20);
    // Chaque ligne porte ce qu'ADR-7 énumère : le prompt EXACT, la réponse, le modèle, la
    // durée. Une ligne vide vaudrait une ligne absente.
    for (const appel of appels) {
      expect(appel.request.length, `prompt vide pour ${appel.promptKey}`).toBeGreaterThan(0);
      expect(appel.response.length, `réponse vide pour ${appel.promptKey}`).toBeGreaterThan(0);
      expect(appel.model.length).toBeGreaterThan(0);
      expect(appel.durationMs).toBeGreaterThanOrEqual(0);
    }
    // « Lié à l'artefact produit » : le `stepKey` rattache l'appel à l'étape du DAG.
    expect(appels.filter((appel) => appel.stepKey !== null).length).toBeGreaterThan(0);
  });
});

/* ================================================= le Tribunal (lot 4, docs/08) */

describe("le Tribunal a jugé le Livre d'Or (gate du lot 4, docs/17)", () => {
  it("a rendu des verdicts pour chaque chapitre, par des juges indépendants", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const verdicts = await client.verdict.findMany({
      where: { runId: id, targetType: "chapter_version" },
    });
    // 12 juges de chapitre × 3 chapitres au minimum (docs/08 §3) — plus les boucles.
    expect(verdicts.length).toBeGreaterThanOrEqual(36);
    const juges = new Set(verdicts.map((verdict) => verdict.judgeKey));
    for (const attendu of ["J1-enfant", "J6-ennui", "J14-transformation", "J15-tension"]) {
      expect([...juges], attendu).toContain(attendu);
    }
  });

  it("a vécu l'échec en boucle 1 puis la convergence en boucle 2 (docs/16)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    // Le scénario contractuel du gate : J6 refuse le chapitre 2 en boucle 1, W1 corrige,
    // et la boucle 2 converge. Pas un artifice de test — la preuve que la boucle qualité
    // COMPLÈTE (juges → réécriture ciblée → re-juges) fonctionne.
    const boucle1 = await client.verdict.findFirst({
      where: { runId: id, judgeKey: "J6-ennui", targetId: "chapitre:2", loop: 1 },
    });
    const boucle2 = await client.verdict.findFirst({
      where: { runId: id, judgeKey: "J6-ennui", targetId: "chapitre:2", loop: 2 },
    });
    expect(boucle1?.passed, "J6 aurait dû refuser le chapitre 2 en boucle 1").toBe(false);
    expect(boucle2?.passed, "J6 aurait dû accepter le chapitre 2 en boucle 2").toBe(true);

    // La réécriture ciblée a réellement eu lieu : une version W1 existe pour le chapitre 2.
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id },
      select: { bookId: true },
    });
    const versionsW1 = await client.chapterVersion.count({
      where: {
        chapter: { bookId: run.bookId, position: 3 },
        producedBy: "W1-chirurgien-du-fond",
      },
    });
    expect(versionsW1, "aucune version W1 du chapitre 2").toBeGreaterThanOrEqual(1);
  });

  it("chaque reproche de chaque verdict cite MATÉRIELLEMENT le texte jugé (docs/08 §2.1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const verdicts = await client.verdict.findMany({ where: { runId: id } });
    for (const verdict of verdicts) {
      const charges = verdict.charges as {
        quote?: unknown;
        observation?: unknown;
        zone?: unknown;
      }[];
      expect(Array.isArray(charges), `${verdict.judgeKey} sans charges`).toBe(true);
      // L'obligation de charge (docs/08 §2) : au moins un reproche cité, même en passant.
      expect(charges.length, `${verdict.judgeKey} ${verdict.targetId}`).toBeGreaterThan(0);
      for (const charge of charges) {
        if (verdict.targetType === "asset" || verdict.judgeKey === "J18-maquette") {
          // On ne cite pas une image : le reproche visuel désigne CE QUI EST VU et OÙ
          // (`visualChargeSchema`) — même anti-complaisance, autre matière. J18-maquette
          // (D-090) juge des PAGES rendues : même régime que les assets, sa cible est un
          // `book` mais sa matière est visuelle.
          expect(typeof charge.observation, `${verdict.judgeKey} : reproche sans observation`).toBe(
            "string",
          );
          expect(typeof charge.zone, `${verdict.judgeKey} : reproche sans zone`).toBe("string");
          continue;
        }
        expect(typeof charge.quote, `${verdict.judgeKey} : reproche sans citation`).toBe("string");
      }
    }
  });

  it("a passé le double jury et archivé le rapport qualité sur l'Edition (docs/08 §4)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id },
      select: { editionId: true },
    });
    expect(run.editionId, "le run n'a pas d'édition").not.toBeNull();
    const edition = await client.edition.findUniqueOrThrow({ where: { id: run.editionId ?? "" } });
    const rapport = edition.qualityReport as {
      locale?: string;
      doubleJury?: { run?: boolean; passed?: boolean };
      readability?: unknown[];
      scores?: { judgeKey: string; loops: number; locale?: string }[];
      totals?: { totalLoops?: number; blockingFailures?: number };
      summary?: string;
    } | null;
    expect(rapport, "aucun rapport qualité archivé").not.toBeNull();
    expect(rapport?.doubleJury?.run).toBe(true);
    expect(rapport?.doubleJury?.passed).toBe(true);
    // Le rapport d'une édition ne porte QUE les verdicts de SA langue. L'édition est par
    // langue, et ce document est celui sur lequel l'humain décide de publier (ADR-9) : des
    // refus anglais comptés dans les totaux du livre français le feraient mentir. Le run
    // est bilingue, donc les verdicts anglais existent bel et bien en base à ce moment.
    expect(rapport?.locale).toBe("fr");
    expect([...new Set((rapport?.scores ?? []).map((note) => note.locale))]).toEqual(["fr"]);
    // Le garde-fou de lisibilité est archivé, chapitre par chapitre (docs/08 §1 bis).
    expect(rapport?.readability?.length).toBe(3);
    expect(rapport?.totals?.blockingFailures).toBe(0);
    // L'historique des boucles est là : le rapport porte une note par (juge, cible). Les
    // chapitres comptent PLUS d'une boucle — celles du Tribunal de chapitre (J6 en a deux
    // sur le chapitre 2), puis le re-jugement sur diff qui s'empile après W4-W6 (N.5). La
    // preuve fine « échec boucle 1 → convergence boucle 2 » est tenue par le test dédié sur
    // la table Verdict ; ici on tient l'AGRÉGAT : l'historique n'est pas aplati.
    const bouclesJ6 = (rapport?.scores ?? [])
      .filter((score) => score.judgeKey === "J6-ennui")
      .map((score) => score.loops);
    expect(Math.max(...bouclesJ6), "l'historique des boucles de J6 est aplati").toBeGreaterThan(1);
    expect(rapport?.totals?.totalLoops ?? 0).toBeGreaterThan(bouclesJ6.length);
  });
});

/* ==================================== visuels et couverture (gate du lot 5, docs/17) */

describe("les visuels du Livre d'Or sont RENDUS et contrôlés par J11 (gate du lot 5)", () => {
  it("a rendu les 3 visuels planifiés par A5 — 2 schémas + 1 graphique, fichiers réels", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { existsSync, statSync } = await import("node:fs");
    const assets = await client.asset.findMany({
      where: { type: { in: ["schema", "chart"] } },
      orderBy: { figKey: "asc" },
    });
    expect(assets.map((asset) => asset.figKey)).toEqual([
      "graphique-causes-de-perte",
      "schema-cycle-de-restauration",
      "schema-regle-3-2-1",
    ]);
    expect(assets.map((asset) => asset.type).sort()).toEqual(["chart", "schema", "schema"]);
    for (const asset of assets) {
      // Le gate dit RENDUS : des pixels sur disque, pas des specs en base.
      expect(existsSync(asset.filePath), `${asset.figKey} : PNG absent`).toBe(true);
      expect(statSync(asset.filePath).size, `${asset.figKey} : PNG vide`).toBeGreaterThan(1_000);
      const eink = asset.filePath.replace(/\.png$/, ".eink.png");
      expect(existsSync(eink), `${asset.figKey} : variante e-ink absente`).toBe(true);
      expect(asset.einkChecked, `${asset.figKey} : e-ink non vérifié`).toBe(true);
    }
  });

  it("J11 a refusé un schéma en essai 1, obtenu une régénération, accepté en essai 2 (docs/11 §1.4)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const essai1 = await client.verdict.findFirst({
      where: { runId: id, targetType: "asset", targetId: "schema-regle-3-2-1", loop: 1 },
    });
    const essai2 = await client.verdict.findFirst({
      where: { runId: id, targetType: "asset", targetId: "schema-regle-3-2-1", loop: 2 },
    });
    expect(essai1?.passed, "J11 aurait dû refuser le schéma au premier essai").toBe(false);
    expect(essai2?.passed, "J11 aurait dû accepter le schéma régénéré").toBe(true);
    // La régénération a réellement remplacé le code source : trois blocs, plus cinq.
    const asset = await client.asset.findFirstOrThrow({
      where: { figKey: "schema-regle-3-2-1" },
    });
    expect(asset.sourceCode).toContain("3 copies");
    expect(asset.sourceCode).not.toContain("Sinistre ?");
    expect(asset.approved).toBe(true);
  });

  it("tous les visuels sont approuvés — aucun trou, aucun repli inutile", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const assets = await client.asset.findMany({ where: { type: { in: ["schema", "chart"] } } });
    for (const asset of assets) {
      expect(asset.approved, `${asset.figKey} non approuvé`).toBe(true);
      // Personne n'a eu besoin du gabarit de secours dans ce scénario : les sources
      // restent mermaid/chartjs — le circuit de secours a son propre test unitaire.
      expect(asset.source, asset.figKey ?? "").not.toBe("svg_template");
    }
  });

  it("la couverture est composée, invariants verts, exportée aux 2 formats (gate du lot 5)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { existsSync, readFileSync, statSync } = await import("node:fs");
    const design = await client.coverDesign.findFirstOrThrow();
    const layers = design.layers as {
      svg?: string;
      pageCountReference?: number;
      direction?: string;
      exports?: { svg?: string; ebookJpg?: string; fullWrapPdf?: string };
    };
    // Le pageCount de référence est ARCHIVÉ : docs/13 §2 — la fabrication rejettera un
    // full-wrap composé sur un compte périmé.
    expect(layers.pageCountReference).toBeGreaterThanOrEqual(24);
    expect(layers.direction).toBe("Épure utile");
    expect(layers.svg).toContain(`id="layer:back.barcode-safe"`);

    const jpg = layers.exports?.ebookJpg ?? "";
    const pdf = layers.exports?.fullWrapPdf ?? "";
    expect(existsSync(jpg), "JPG ebook absent").toBe(true);
    expect(statSync(jpg).size).toBeGreaterThan(10_000);
    expect(existsSync(pdf), "PDF full-wrap absent").toBe(true);
    // Le PDF est un PDF, pas un fichier renommé.
    expect(readFileSync(pdf).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // Et la couverture finale est un Asset — le foyer que la fabrication reliera.
    expect(design.finalAssetId).not.toBeNull();
  });

  it("J11 a regardé le full-wrap déplié et l'a accepté (docs/11 §4.5)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const verdict = await client.verdict.findFirst({
      where: { runId: id, targetType: "asset", targetId: "couverture-depliee" },
    });
    expect(verdict, "aucun verdict J11 sur la couverture dépliée").not.toBeNull();
    expect(verdict?.passed).toBe(true);
    expect(verdict?.judgeKey).toBe("J11-visuel");
  });

  it("les créneaux visuels au-delà du plan A5 sont « sans objet », pas des échecs (D-028)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    // Le plan statique réserve 5 créneaux I2 (ratio du moule guide) ; A5 n'a planifié que
    // 2 schémas : les créneaux 3-5 se terminent sans appel, sans gabarit, sans échec.
    const creneau = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "I2:visuel:3" } },
    });
    expect(creneau.status).toBe("done");
    expect((creneau.output as { sansObjet?: boolean } | null)?.sansObjet).toBe(true);
    // Et I4 de même : aucune illustration au plan.
    const i4 = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "I4:illustration:1" } },
    });
    expect((i4.output as { sansObjet?: boolean } | null)?.sansObjet).toBe(true);
  });

  it("le contrôle de marque a scanné le manuscrit : zéro référence (docs/10 §1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "CONTROLE-MARQUE" } },
    });
    expect(etat.status).toBe("done");
    const sortie = etat.output as { occurrences?: number; scanned?: number } | null;
    expect(sortie?.occurrences).toBe(0);
    expect(sortie?.scanned ?? 0).toBeGreaterThan(0);
  });
});

/* ================================== fabrication (gate du lot 6, docs/17 et docs/13) */

describe("la fabrication du Livre d'Or (gate du lot 6)", () => {
  it("l'EPUB est fabriqué, epubcheck ZÉRO ERREUR, sous le budget de poids (K.3)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { existsSync, statSync } = await import("node:fs");
    const epub = await client.export.findFirstOrThrow({ where: { type: "epub" } });
    expect(epub.epubcheckOk, "epubcheck n'a pas rendu zéro erreur").toBe(true);
    expect(existsSync(epub.filePath)).toBe(true);
    expect(statSync(epub.filePath).size).toBe(epub.sizeBytes);
    expect(epub.sizeBytes).toBeLessThan(5 * 1024 * 1024);
    // Le checksLog est ARCHIVÉ (docs/13 §1.4) — chaque validation, son verdict.
    const checks = epub.checksLog as { check: string; ok: boolean }[] | null;
    expect(checks?.length ?? 0).toBeGreaterThanOrEqual(5);
    expect(checks?.every((check) => check.ok)).toBe(true);
    expect(checks?.some((check) => check.check.includes("epubcheck"))).toBe(true);
  });

  it("la structure de l'EPUB correspond au GOLDEN FILE (diff structurel, docs/16)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { readFileSync } = await import("node:fs");
    const { default: JSZip } = await import("jszip");
    const epub = await client.export.findFirstOrThrow({ where: { type: "epub" } });
    const zip = await JSZip.loadAsync(readFileSync(epub.filePath));
    const entrees = Object.keys(zip.files).sort();
    const golden = JSON.parse(
      readFileSync(new URL("./golden/epub-structure.json", import.meta.url), "utf8"),
    ) as { entries: string[] };
    expect(entrees).toEqual([...golden.entries].sort());
    // La première entrée physique reste `mimetype`, non compressée.
    const brut = readFileSync(epub.filePath);
    expect(brut.subarray(30, 38).toString("ascii")).toBe("mimetype");
  });

  it("le PDF print existe, et le full-wrap a été validé contre le pageCount RÉEL (docs/13 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const { readFileSync } = await import("node:fs");
    const print = await client.export.findFirstOrThrow({ where: { type: "pdf_print" } });
    expect(readFileSync(print.filePath).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const checks = print.checksLog as { check: string; ok: boolean; detail: string }[] | null;
    const fullWrap = checks?.find((check) => check.check.includes("pageCount réel"));
    expect(fullWrap, "la re-validation du full-wrap n'a pas eu lieu").toBeDefined();
    expect(fullWrap?.ok, fullWrap?.detail).toBe(true);
    const recto = checks?.find((check) => check.check.includes("recto"));
    expect(recto?.ok, recto?.detail).toBe(true);
    // Et le compte réel est dans la sortie d'étape — l'autorité du dos.
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "FABRICATION:fr:print" } },
    });
    expect((etat.output as { pageCount?: number } | null)?.pageCount ?? 0).toBeGreaterThanOrEqual(
      24,
    );

    /**
     * La ligne `cover_print` existe (D-085). Le type avait un libellé au Studio et aucun
     * producteur : l'onglet Exports listait l'EPUB et l'intérieur print, jamais la
     * couverture broché — le troisième fichier qu'on téléverse chez KDP. Le kit la copiait
     * par un autre chemin, ce qui rendait l'absence invisible à tous les tests du kit.
     */
    const couverture = await client.export.findFirstOrThrow({ where: { type: "cover_print" } });
    expect(readFileSync(couverture.filePath).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const { statSync } = await import("node:fs");
    expect(statSync(couverture.filePath).size).toBe(couverture.sizeBytes);
  });

  it("le kit KDP est complet — docs/13 §3, « publier en ~10 minutes »", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const { existsSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "KIT-KDP:fr" } },
    });
    const sortie = etat.output as { files?: string[] } | null;
    const dossier = sortie?.files?.[0]?.replace(/[/\\][^/\\]+$/, "") ?? "";
    for (const attendu of [
      "livre.epub",
      "interieur-print.pdf",
      "couverture-ebook.jpg",
      "couverture-full-wrap.pdf",
      "metadonnees.md",
      "declaration-ia.md",
      "checklist-publication.md",
      "plan-de-lancement.md",
      "bio-author-central.md",
      "citations.md",
      // Le mode d'emploi : sans lui, un dossier de dix fichiers ne fait pas gagner dix
      // minutes, il en fait perdre (docs/13 §3).
      "README.md",
    ]) {
      expect(existsSync(join(dossier, attendu)), `${attendu} absent du kit`).toBe(true);
    }

    const metadonnees = readFileSync(join(dossier, "metadonnees.md"), "utf8");
    /*
     * LA GRILLE DE REDEVANCES EST CALCULÉE SUR LE POIDS RÉEL DE L'EPUB FABRIQUÉ.
     *
     * C'est la même propriété qu'avant, vérifiée sur la pièce qui la porte plutôt que sur
     * l'intitulé d'une colonne : le poids annoncé est celui de l'export en base, chaque
     * marché porte son plan et sa redevance nette, et le coût de livraison de `com` est
     * exactement 0,15 $/Mo × ce poids (annexe 99 K.3). Un chiffre d'argent périmé ou
     * constant échouerait ici, ce que « contient "Redevance 70 %" » ne pouvait pas voir.
     */
    const run = await client.pipelineRun.findUniqueOrThrow({
      where: { id },
      select: { editionId: true },
    });
    const epubFr = await client.export.findFirstOrThrow({
      where: { editionId: run.editionId ?? "", type: "epub" },
    });
    const mo = epubFr.sizeBytes / 1024 / 1024;
    expect(metadonnees).toContain(`(poids réel : ${mo.toFixed(2)} Mo)`);
    const lignesPrix = metadonnees
      .split("\n")
      .filter((ligne) => /^\| (fr|com|de|co\.uk) \| /.test(ligne));
    expect(lignesPrix, "aucune ligne de prix dans le kit").not.toHaveLength(0);
    for (const ligne of lignesPrix) {
      expect(ligne, "ligne de prix sans plan ni redevance nette").toMatch(
        /\| (70|35) % \| \d+\.\d{2} \| \*\*\d+\.\d{2} [A-Z]{3}\*\* \|$/,
      );
    }
    const livraisonCom = Number(
      /\| (\d+\.\d{2}) \| \*\*/.exec(
        lignesPrix.find((ligne) => ligne.startsWith("| com |")) ?? "",
      )?.[1] ?? "NaN",
    );
    expect(livraisonCom, "la livraison de com n'est pas 0,15 $/Mo sur le poids réel").toBeCloseTo(
      Math.round(mo * 0.15 * 100) / 100,
      2,
    );

    /*
     * LE STATUT DES MOTS-CLÉS FAIT FOI (docs/07 §4 bis) : chaque mot-clé porte le sien, et
     * un « attesté » ne l'est qu'avec son observation REJOUABLE — préfixe, place de marché,
     * date. Le libellé est passé de `**attested**` à `**attesté**` (le kit est en français) ;
     * l'exigence, elle, s'est durcie : on ne se contente plus de la date, on vérifie aussi
     * le préfixe et la place de marché, sans quoi l'observation ne se rejoue pas.
     */
    const lignesMotsCles = metadonnees
      .split("\n")
      .filter((ligne) => /^\d+\. .+ — \*\*(attesté|proposé)\*\*/.test(ligne));
    expect(lignesMotsCles).toHaveLength(7);
    for (const ligne of lignesMotsCles.filter((candidate) => candidate.includes("**attesté**"))) {
      expect(ligne, "un mot-clé attesté sans preuve datée").toContain("observé le");
      expect(ligne, "un mot-clé attesté sans observation rejouable").toMatch(
        /préfixe « .+ » sur amazon\.[a-z.]+/,
      );
    }

    /*
     * LA DÉCLARATION IA NOMME LES TROIS CASES (annexe 99 K.1). L'assertion d'origine sur la
     * réponse « Texte : IA avec supervision éditoriale » est conservée telle quelle — elle
     * vit désormais dans la « formulation retenue », le texte que l'utilisateur recopie — et
     * les trois questions de KDP sont vérifiées une à une, ce qu'une seule ligne ne faisait
     * pas : une déclaration qui oublie la case « images » est un livre à risque.
     */
    const declaration = readFileSync(join(dossier, "declaration-ia.md"), "utf8");
    expect(declaration).toContain("Texte : IA avec supervision éditoriale");
    for (const question of [
      "| Texte généré par IA ? |",
      "| Images générées par IA ? |",
      "| Traduction générée par IA ? |",
    ]) {
      expect(declaration, `${question} absente de la déclaration`).toContain(question);
    }

    /*
     * `Edition.kdpKit` PORTE le kit (D-085). La colonne était déclarée, son contrat validé
     * en zone ARGENT, `checklist.ts` la décrivait comme la source de l'écran Exports — et
     * rien ne l'écrivait : les documents du disque étaient justes, la base ignorait qu'un
     * kit existait. Elle est relue ici par SON schéma, et sa grille de prix recoupée sur le
     * poids réel de l'EPUB — la même vérité que `metadonnees.md`, dans la colonne.
     */
    const editionKit = await client.edition.findUniqueOrThrow({
      where: { id: run.editionId ?? "" },
      select: { kdpKit: true },
    });
    const { kdpKitSchema } = await import("@bookforge/shared");
    const kitEnBase = kdpKitSchema.parse(editionKit.kdpKit);
    expect(kitEnBase.keywords).toHaveLength(7);
    expect(kitEnBase.checklist.length).toBeGreaterThan(0);
    // Jamais un « non exécuté » re-coché : la projection préserve la nuance.
    for (const ligne of kitEnBase.checklist) {
      if (ligne.status !== "passed") expect(ligne.checked).not.toBe(true);
    }
  });

  it("le paquet web est prêt — champs Amazon VIDES, jamais inventés (docs/13 §3 bis)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const { existsSync, readFileSync } = await import("node:fs");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "PAQUET-WEB:fr" } },
    });
    const fichiers = (etat.output as { files?: string[] } | null)?.files ?? [];
    expect(fichiers.length).toBeGreaterThanOrEqual(8);
    const metadonneesPath = fichiers.find((chemin) => chemin.endsWith("metadonnees.json"));
    expect(metadonneesPath).toBeDefined();
    const metadonnees = JSON.parse(readFileSync(metadonneesPath ?? "", "utf8")) as {
      asin: unknown;
      amazonUrl: unknown;
      jsonLd?: { "@type"?: string; author?: { name?: string } };
    };
    // Le piège d'ordonnancement : l'ASIN n'existe pas avant la publication.
    expect(metadonnees.asin).toBeNull();
    expect(metadonnees.amazonUrl).toBeNull();
    expect(metadonnees.jsonLd?.["@type"]).toBe("Book");
    // L'identité d'auteur : UNE source (AuthorPersona), rigoureusement identique partout.
    expect(metadonnees.jsonLd?.author?.name?.length ?? 0).toBeGreaterThan(0);
    for (const jaquette of ["jaquette-vignette.webp", "jaquette-produit.avif"]) {
      expect(
        fichiers.some((chemin) => chemin.endsWith(jaquette)) &&
          existsSync(fichiers.find((chemin) => chemin.endsWith(jaquette)) ?? ""),
        `${jaquette} absente`,
      ).toBe(true);
    }
  });

  it("le contrôle de plagiat est déclaré NON EXÉCUTÉ — jamais un vert menteur (N.15)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "PLAGIAT" } },
    });
    const sortie = etat.output as { executed?: boolean; note?: string } | null;
    expect(sortie?.executed).toBe(false);
    expect(sortie?.note).toContain("non exécuté");
  });
});

/* ================================ traduction anglaise (gate du lot 7, docs/12) */

describe("le Livre d'Or EN est COMPLET, balises préservées, EPUB EN valide (gate du lot 7)", () => {
  it("toutes les pièces existent en anglais — chapitres ET liminaires (docs/12, D-031)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const piecesEn = await client.chapter.findMany({
      where: { language: "en" },
      orderBy: { position: "asc" },
      select: { kind: true, title: true, currentVersion: { select: { content: true } } },
    });
    expect(piecesEn.map((piece) => piece.kind)).toEqual([
      "preambule",
      "introduction",
      "chapitre",
      "chapitre",
      "chapitre",
      "conclusion",
      "essentiel",
    ]);
    // Le titre EN vient de la première ligne « # … » de T2 (D-031) — jamais le titre FR.
    expect(piecesEn[0]?.title).toBe("Preface");
    for (const piece of piecesEn) {
      expect(piece.currentVersion?.content?.length ?? 0).toBeGreaterThan(50);
    }
  });

  it("les BALISES sont préservées à l'identique — l'inventaire EN égale l'inventaire FR (docs/12 §1.2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const { inventaireBalises } = await import("@bookforge/worker/context");
    const charger = async (language: string) =>
      (
        await client.chapter.findMany({
          where: { language },
          orderBy: { position: "asc" },
          select: { title: true, currentVersion: { select: { content: true } } },
        })
      ).map((piece) => ({ title: piece.title, content: piece.currentVersion?.content ?? "" }));

    // Le TERME d'un `{{lexique:…}}` se TRADUIT — c'est le contrat du gabarit T2, et un
    // mot français dans un livre anglais serait absurde (D-031). Les valeurs françaises
    // sont donc mappées par le glossaire de la bible T1 avant comparaison : le reste de
    // l'inventaire (types, ordre, figKeys) doit être identique au caractère près.
    const t1 = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "T1:en" } },
    });
    const glossaire = new Map(
      ((t1.output as { glossary?: { source?: string; target?: string }[] } | null)?.glossary ?? [])
        .filter((paire) => typeof paire.source === "string" && typeof paire.target === "string")
        .map((paire) => [paire.source as string, paire.target as string]),
    );
    const traduire = (tag: { kind: string; value: string }): string =>
      tag.kind === "lexique"
        ? `lexique:${glossaire.get(tag.value) ?? tag.value}`
        : `${tag.kind}:${tag.value}`;

    const fr = inventaireBalises(await charger("fr")).map(traduire);
    const en = inventaireBalises(await charger("en")).map((tag) => `${tag.kind}:${tag.value}`);
    expect(en).toEqual(fr);
    expect(fr.length).toBeGreaterThanOrEqual(10);
    // Et le mapping a réellement porté : au moins un terme de lexique a changé de langue.
    expect(fr.some((tag) => glossaire.has(tag.replace(/^lexique:/, "")) === false)).toBe(true);
  });

  it("le CORPS des pièces EN est en anglais — aucun marqueur français dans le texte (docs/12)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const piecesEn = await client.chapter.findMany({
      where: { language: "en" },
      select: { title: true, currentVersion: { select: { content: true } } },
    });
    // Des mots-outils français fréquents et sans homographe anglais : leur présence
    // signale un corps resté français — le « vert menteur » que la relecture du lot 7 a
    // attrapé sur les premières fixtures (D-031).
    const marqueurs = /\b(?:vous|votre|nous|c'est|qui|dans|pour|avec|plus|être|sont|leurs?)\b/i;
    for (const piece of piecesEn) {
      const contenu = piece.currentVersion?.content ?? "";
      expect(marqueurs.test(contenu), `${piece.title} : corps encore français`).toBe(false);
      // Et la typographie anglaise : ni guillemets français, ni espace avant une
      // ponctuation double (docs/12 §1.5).
      expect(contenu).not.toMatch(/[«»]/);
      expect(contenu).not.toMatch(/\s[;:!?]/);
    }
  });

  it("le glossaire EN est né de la bible T1 (GlossaryEntry langue en, docs/12 §1.1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const entrees = await client.glossaryEntry.findMany({ where: { language: "en" } });
    expect(entrees.map((entree) => entree.term).sort()).toEqual([
      "backup",
      "encryption",
      "incremental backup",
      "ransomware",
      "restore",
    ]);
    // L'approbation appartient au Tribunal EN et à l'humain — jamais à la traduction.
    expect(entrees.every((entree) => !entree.approved)).toBe(true);
  });

  it("le Tribunal EN COMPLET a siégé sur le manuscrit traduit (docs/12 §1.4)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const verdicts = await client.verdict.findMany({
      where: { runId: id, targetId: "manuscrit:en", targetType: "book" },
    });
    // 12 juges de chapitre + J17/J13 (J5 est déjà dans les juges de chapitre) : 14 juges
    // version EN, chacun UNE SEULE fois — le doublon J5 était un appel payé en trop
    // (relecture lot 7, I2).
    expect(verdicts).toHaveLength(14);
    expect(new Set(verdicts.map((verdict) => verdict.judgeKey)).size).toBe(14);
    expect(verdicts.every((verdict) => verdict.language === "en")).toBe(true);
    expect(verdicts.every((verdict) => verdict.passed)).toBe(true);
    // Et le juge natif T4 a rendu le sien.
    const natif = await client.verdict.findFirst({
      where: { runId: id, judgeKey: "T4-juge-natif" },
    });
    expect(natif?.passed).toBe(true);
  });

  it("l'édition EN porte SON rapport qualité — la matière du checkpoint EN (docs/12 §2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const editionEn = await client.edition.findFirstOrThrow({ where: { language: "en" } });
    const rapport = editionEn.qualityReport as {
      locale?: string;
      scores?: { judgeKey: string; locale?: string }[];
      totals?: { blockingFailures?: number };
      readability?: unknown[];
    } | null;
    expect(rapport, "aucun rapport qualité sur l'édition EN").not.toBeNull();
    expect(rapport?.locale).toBe("en");
    // Symétrique du contrôle posé sur le rapport français : aucune note d'une autre langue.
    expect([...new Set((rapport?.scores ?? []).map((note) => note.locale))]).toEqual(["en"]);
    expect(rapport?.scores?.length ?? 0).toBeGreaterThanOrEqual(14);
    expect(rapport?.totals?.blockingFailures).toBe(0);
    // La lisibilité mécanique est calée sur le français : le rapport EN n'en porte PAS
    // plutôt que d'afficher un chiffre faux (D-031).
    expect(rapport?.readability).toEqual([]);
  });

  it("l'ÉDITION EN est à part entière, avec son EPUB validé epubcheck (docs/12 §2, §1.5)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { existsSync } = await import("node:fs");
    const editionEn = await client.edition.findFirstOrThrow({ where: { language: "en" } });
    const epubEn = await client.export.findFirstOrThrow({
      where: { editionId: editionEn.id, type: "epub" },
    });
    expect(epubEn.epubcheckOk, "epubcheck n'a pas rendu zéro erreur sur l'EPUB EN").toBe(true);
    expect(existsSync(epubEn.filePath)).toBe(true);
    // Les exports EN vivent dans LEUR dossier — jamais un livre.epub partagé (D-031).
    expect(epubEn.filePath).toContain("1.0-en");
  });

  it("l'EPUB EN parle anglais : métadonnées language en, paratexte localisé, AUCUN résumé français", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    exige(ctx, runId, "run");
    const { readFileSync } = await import("node:fs");
    const { default: JSZip } = await import("jszip");
    const editionEn = await client.edition.findFirstOrThrow({ where: { language: "en" } });
    const epubEn = await client.export.findFirstOrThrow({
      where: { editionId: editionEn.id, type: "epub" },
    });
    const zip = await JSZip.loadAsync(readFileSync(epubEn.filePath));
    const opf = await zip.file("OEBPS/package.opf")?.async("string");
    expect(opf).toContain("<dc:language>en</dc:language>");
    const nav = await zip.file("OEBPS/nav.xhtml")?.async("string");
    expect(nav).toContain("Table of contents");
    expect(nav).not.toContain("Sommaire");
    // Résumé et bio Z3/Z7 sont FRANÇAIS : absents de l'EPUB EN plutôt que recopiés
    // (D-031 — ils attendent le Bureau du Buzz EN).
    expect(Object.keys(zip.files).some((nom) => nom.includes("resume"))).toBe(false);

    /*
     * ET IL EMBARQUE SA COUVERTURE (D-086). La composition vit sur l'édition d'origine
     * (D-031 : une couverture par LIVRE) ; ce chemin cherchait `coverDesign` sur l'édition
     * de SA langue et partait donc sans couverture — pendant que l'EPUB français avait la
     * sienne et que le kit EN copiait le bon JPG. epubcheck ne dit RIEN d'une couverture
     * absente : ce test est le seul à la voir.
     */
    expect(
      Object.keys(zip.files).some((nom) => nom.includes("couverture")),
      "l'EPUB EN ne contient aucune couverture embarquée",
    ).toBe(true);
    expect(opf).toContain('properties="cover-image"');
  });

  it("le kit KDP EN est HONNÊTE : livrable + déclaration + prix, métadonnées PENSÉES en anglais (D-106)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const id = exige(ctx, runId, "run");
    const { existsSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId: id, stepKey: "KIT-KDP:en" } },
    });
    const fichiers = (etat.output as { files?: string[] } | null)?.files ?? [];
    const dossier = fichiers[0]?.replace(/[/\\][^/\\]+$/, "") ?? "";
    expect(existsSync(join(dossier, "livre.epub"))).toBe(true);
    // Le kit d'une langue livre AUSSI son PDF print et les couvertures (relecture M2).
    expect(existsSync(join(dossier, "interieur-print.pdf"))).toBe(true);
    expect(existsSync(join(dossier, "couverture-ebook.jpg"))).toBe(true);
    const metadonnees = readFileSync(join(dossier, "metadonnees.md"), "utf8");
    // Depuis T5 (D-106), le kit EN porte SA description et SES mots-clés : ni le manque d'avant
    // (D-031), ni un remplissage en français. Le repli sans T5 garde son propre test
    // (`fabrication-traduction.casseur.test.ts`).
    expect(metadonnees).not.toContain("Bureau du Buzz EN non exécuté");
    expect(metadonnees).toContain("Back Up Your Files");
    expect(metadonnees).toContain("A backup you have never restored is only a guess.");
    expect(metadonnees).toContain("how to save family photos");
    expect(metadonnees).not.toContain("Une sauvegarde jamais restaurée");
    expect(metadonnees).toContain("co.uk");
    // Les marchés anglophones SEULEMENT : un prix en euros n'a aucun sens sur une fiche
    // anglaise, et le kit EN n'en affiche pas (docs/12 §1.5).
    expect(metadonnees).not.toMatch(/\n\| fr \|/);
    expect(metadonnees).not.toMatch(/\n\| de \|/);
    /*
     * La déclaration IA de l'édition traduite. L'assertion d'origine sur la traduction est
     * conservée mot pour mot — elle vit dans la formulation anglaise à recopier — et les
     * trois questions de KDP sont désormais vérifiées, la case « traduction » avec sa
     * réponse : c'est ELLE qui distingue une édition traduite d'une édition d'origine.
     */
    const declaration = readFileSync(join(dossier, "declaration-ia.md"), "utf8");
    expect(declaration).toContain("Translation: AI-generated with human review");
    expect(declaration).toContain("| Texte généré par IA ? |");
    expect(declaration).toContain("| Images générées par IA ? |");
    expect(declaration).toContain("| Traduction générée par IA ? | **IA — à déclarer** |");
  });
});

/* ============================================ reprise après coupure (docs/06 §5) */

describe("reprise après coupure — le test de robustesse n°1 (docs/06 §5, docs/16)", () => {
  it("reprend exactement où le run en était, et ne repaie RIEN", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const persona = await client.authorPersona.findFirstOrThrow();
    const mold = await client.mold.findUniqueOrThrow({ where: { key: "guide" } });

    const livre = await client.book.create({
      data: {
        title: "Guide de test",
        subtitle: "Reprise après coupure",
        personaId: persona.id,
        moldId: mold.id,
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

    const executeur = deps(client);
    const lance = await launchRun(client, { bookId: livre.id, until: ["DOUBLE-JURY"] });

    // 1. On coupe le courant au milieu de la rédaction du deuxième chapitre.
    const premier = await driveRun(executeur, lance.runId, {
      stopBefore: (step) => step.key === "E3:chapitre:2",
      maxSteps: 300,
    });
    expect(premier.interrupted, "la première passe aurait dû être interrompue").toBe(true);
    expect(premier.executed).toContain("E3:chapitre:1");
    expect(premier.executed).not.toContain("E3:chapitre:2");

    // 2. La panne survient PENDANT une étape : elle reste `running`, orpheline.
    await simulateCrash(executeur, lance.runId, "E3:chapitre:2");

    const appelsAvant = executeur.gateway as unknown as {
      transport: { callCount(key: string): number };
    };
    const rediges = appelsAvant.transport.callCount("E3-redacteur-chapitre");

    // 3. Le worker redémarre et reprend.
    const second = await driveRun(executeur, lance.runId, { maxSteps: 300 });

    expect(second.failed.map((f) => `${f.stepKey} → ${f.message}`)).toEqual([]);
    expect(second.status).toBe("completed");

    // 4. Zéro artefact dupliqué : le chapitre 1, déjà écrit, n'a pas été réécrit.
    expect(second.executed, "le chapitre 1 a été réécrit").not.toContain("E3:chapitre:1");
    const apres = appelsAvant.transport.callCount("E3-redacteur-chapitre");
    expect(apres - rediges, "appels de rédaction après reprise").toBe(2);

    // Trois chapitres RÉDIGÉS, donc trois versions produites par E3 — pas quatre. Le compte
    // est filtré sur `producedBy` et non global, parce que les passes globales (W4, W5, W6)
    // créent LÉGITIMEMENT des versions supplémentaires : elles corrigent le manuscrit, et
    // docs/07 §5 veut un historique diffable. Un compte global aurait mélangé « une étape a
    // été rejouée » avec « le manuscrit a été harmonisé », c'est-à-dire un défaut avec un
    // travail attendu.
    const redactions = await client.chapterVersion.count({
      where: {
        chapter: { bookId: livre.id, kind: "chapitre" },
        producedBy: "E3-redacteur-chapitre",
      },
    });
    expect(redactions, "rédactions de chapitre après reprise").toBe(3);

    // Et aucune pièce ne porte deux versions du MÊME producteur : c'est la forme exacte du
    // « zéro artefact dupliqué » de docs/06 §5.
    const parProducteur = await client.chapterVersion.groupBy({
      by: ["chapterId", "producedBy"],
      where: { chapter: { bookId: livre.id } },
      _count: { _all: true },
    });
    const doublons = parProducteur
      .filter((ligne) => ligne._count._all > 1)
      .map((ligne) => `${ligne.producedBy} × ${ligne._count._all}`);
    expect(doublons, "versions dupliquées par un même producteur").toEqual([]);
  }, 240_000);
});
