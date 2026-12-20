/**
 * LES SCHÉMAS DE LA CHAÎNE « clarte-1 », contre une VRAIE base (6.2-B2, D-197).
 *
 * Prouvés ici : I2 sur son chemin dédié (consigne en code, sortie schéma ou refus), rendu par
 * le modèle de 6.2-A à la place de Mermaid, trois refus = retrait (texte et asset en UNE
 * transaction, sans balise ni phrase orpheline), passage modifié = rejugé, passage identique =
 * aucun appel, coupure au milieu du retrait puis reprise, ancienne chaîne toujours en Mermaid.
 *
 * Aucun appel payant : passerelle simulée. Sans base joignable chaque test s'arrête par
 * `ctx.skip` et apparaît IGNORÉ ; la porte `gate.yml` exige qu'il ne le soit pas.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage, resetRuntimeCache, type RunPlanStep } from "@bookforge/shared";
import type { LlmGateway } from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { createMockGateway, createPrismaJournal } from "@bookforge/llm";
import { fermerControle, closeRenderBrowser, PoliceNonChargeeError } from "@bookforge/visuals";
import { driveRun } from "../drive";
import { buildContext, executeStep, type ExecutorDeps } from "../execute";
import { planDesVisuels, resolveVariables } from "../context";
import { launchRun } from "../run";
import {
  ecrireFichiersDepuisPng,
  ecrireFichiersDepuisSvg,
  runControleSchemas,
  runChartRender,
  runCoverJudge,
  runJ11Control,
  runVisualRender,
} from "../visuals";
import {
  empreintePassage,
  figKeysEcartees,
  figKeysRetirees,
  passageDeLaFigure,
  retirerSchemaDuLivre,
} from "./schemas-livre";
import { figKeysAttendues, imagesPourEpub } from "../fabrication";

const log = createLogger({ name: "clarte-schemas-integration", level: "error" });
const ICI = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(ICI, "..", "..", "..", "..", "packages", "llm", "fixtures", "clarte-1");
const lire = (nom: string): unknown => JSON.parse(readFileSync(join(FIXTURES, nom), "utf8"));
const TEMPLATES = new Map(loadTemplates().map((t) => [t.key, t]));
const REGLE = "schema-regle-3-2-1";
const CYCLE = "schema-cycle-de-restauration";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let home: string;
let homePrecedent: string | undefined;

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

interface Appel {
  promptKey: string;
  stepKey: string;
  compiled: string;
}
type Reponse =
  { ok: true; data: unknown } | { ok: false; failure: { kind: string; message: string } };

/** Passerelle simulée : `repondre` décide, tous les appels sont notés. */
function passerelle(repondre: (appel: Appel, n: number) => Reponse): {
  gateway: LlmGateway;
  appels: Appel[];
} {
  const appels: Appel[] = [];
  const gateway = {
    run: async (req: { promptKey: string; compiled: string; meta: { stepKey: string } }) => {
      const appel = { promptKey: req.promptKey, stepKey: req.meta.stepKey, compiled: req.compiled };
      appels.push(appel);
      return repondre(appel, appels.length);
    },
  };
  return { gateway: gateway as unknown as LlmGateway, appels };
}

/** Un livre `clarte-1` mené jusqu'à I1 inclus : chapitres écrits, A5 et charte (I1) rendus. */
async function livrePret(
  client: PrismaClient,
  titre: string,
  trimFormat?: string,
  ancienneChaine = false,
): Promise<{
  runId: string;
  bookId: string;
  deps: ExecutorDeps;
  etape: (k: string) => RunPlanStep;
}> {
  const persona = await client.authorPersona.findFirstOrThrow({ select: { id: true } });
  const mold = await client.mold.findFirstOrThrow({
    where: { key: "guide" },
    select: { id: true },
  });
  const livre = await client.book.create({
    data: {
      title: titre,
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
      ...(trimFormat === undefined ? {} : { trimFormat }),
      launchBrief: {
        version: 1,
        sujet: "Sauvegarder ses fichiers",
        lecteur: "Quelqu'un qui ne sait pas par où commencer",
        promesse: "Savoir en une soirée si ses fichiers sont vraiment protégés",
        style: { cle: "direct" },
        histoires: [],
        faits: [],
        mode: "api",
        nomAuteur: "Plume",
        biographie: { texte: "Une biographie.", versionFiche: "v1" },
        ...(ancienneChaine ? {} : { chaine: "clarte-1" }),
      },
    },
    select: { id: true },
  });
  const lance = await launchRun(client, { bookId: livre.id });
  const journal = createPrismaJournal(client, () => {});
  const mock = createMockGateway({
    journal,
    sleep: async () => {},
    fixtures: ancienneChaine
      ? {}
      : {
          "A4-briefs-chapitres": lire("A4-clarte-complet.json") as never,
          "J13-buzz": lire("J13-clarte-sans-e10.json") as never,
        },
  });
  const deps: ExecutorDeps = { prisma: client, gateway: mock, templates: TEMPLATES, log };
  const res = await driveRun(deps, lance.runId, {
    maxSteps: 400,
    stopBefore: (pas) => pas.key.startsWith("I2:") || pas.key.startsWith("I3:"),
  });
  if (res.failed.length > 0) throw new Error(`mise en place : ${JSON.stringify(res.failed)}`);
  const etape = (k: string): RunPlanStep => {
    const s = lance.plan.steps.find((x) => x.key === k);
    if (s === undefined) throw new Error(`étape absente du plan : ${k}`);
    return s;
  };
  return { runId: lance.runId, bookId: livre.id, deps, etape };
}

const contenuDuChapitre = async (client: PrismaClient, bookId: string, position: number) =>
  (
    await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position },
      select: { currentVersion: { select: { content: true } } },
    })
  ).currentVersion?.content ?? "";

beforeAll(async () => {
  if (!(await ensureTestDatabase())) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    home = mkdtempSync(join(tmpdir(), "bookforge-clarte-schemas-"));
    homePrecedent = process.env["BOOKFORGE_HOME"];
    process.env["BOOKFORGE_HOME"] = home;
    resetRuntimeCache();
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma, { onWarning: () => {} });
  } catch (erreur) {
    socleErreur = `socle de test indisponible : ${errorMessage(erreur)}`;
  }
}, 300_000);

afterAll(async () => {
  await fermerControle();
  await closeRenderBrowser();
  await prisma?.$disconnect();
  if (homePrecedent === undefined) delete process.env["BOOKFORGE_HOME"];
  else process.env["BOOKFORGE_HOME"] = homePrecedent;
  resetRuntimeCache();
  if (home !== undefined) rmSync(home, { recursive: true, force: true });
});

/** Un verdict de J11 : accepté ou refusé, pour la figure demandée. */
const verdict = (figKey: string, accepte: boolean): unknown => ({
  ...(lire(accepte ? "J11-clarte-accepte.json" : "J11-clarte-refus.json") as object),
  figKey,
});

describe("I2 en clarte-1 : consigne en code, schéma ou refus", () => {
  it("la demande porte la consigne du schéma, la zone du format réel, et la sortie est un schéma", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livrePret(client, "Livre I2");
    const { gateway, appels } = passerelle(() => ({
      ok: true,
      data: lire("I2-clarte-regle.json"),
    }));
    const issue = await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    expect(issue.status).toBe("done");
    expect(appels).toHaveLength(1);
    expect(appels[0]?.promptKey).toBe("I2-concepteur-schema");
    expect(appels[0]?.compiled).toContain("## Message unique");
    expect(appels[0]?.compiled).toContain("## Refus");
    expect(appels[0]?.compiled).not.toMatch(/mermaid/i);
    expect(appels[0]?.compiled).toMatch(/colonne de \d+(?:[.,]\d+)? mm/);
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(etat.status).toBe("done");
    expect(etat.inputHash).toMatch(/^[0-9a-f]{64}$/);
    // Idempotence : mêmes entrées, aucun nouvel appel.
    const encore = await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    expect(encore.reused).toBe(true);
    expect(appels).toHaveLength(1);
  }, 60_000);

  it("une sortie au vrai format Mermaid (ancienne chaîne) est refusée : le chemin dédié n'accepte que schéma ou refus", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre I2 mermaid");
    const mermaid = JSON.parse(
      readFileSync(
        join(FIXTURES, "..", "livre-dor", "I2-concepteur-schema@I2-visuel-1.json"),
        "utf8",
      ),
    );
    // C'est bien du Mermaid (et pas un schéma du modèle de 6.2-A) : la preuve que le test teste.
    expect(typeof mermaid.mermaid).toBe("string");
    expect(mermaid.mermaid).toMatch(/^flowchart/);
    expect(mermaid.schema).toBeUndefined();
    const { gateway, appels } = passerelle(() => ({ ok: true, data: mermaid }));
    const issue = await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    expect(appels).toHaveLength(1);
    expect(issue.status).not.toBe("done");
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(etat.status).not.toBe("done");
    expect(await client.asset.count({ where: { bookId, figKey: REGLE } })).toBe(0);
  }, 60_000);

  it("sans l'option, I2 reste le gabarit Mermaid : demande, sortie et rendu sont du Mermaid", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre ancien", undefined, true);
    const { gateway, appels } = passerelle(() => ({
      ok: true,
      data: JSON.parse(
        readFileSync(
          join(FIXTURES, "..", "livre-dor", "I2-concepteur-schema@I2-visuel-1.json"),
          "utf8",
        ),
      ),
    }));
    const issue = await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    expect(issue.status).toBe("done");
    expect(appels[0]?.compiled).not.toContain("## Message unique");
    // La demande du gabarit d'origine parle de Mermaid ; la sortie acceptée est du Mermaid.
    expect(appels[0]?.compiled).toMatch(/mermaid/i);
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(JSON.stringify(etat.output)).toContain("flowchart");
    // Le rendu pose un asset Mermaid, jamais « modele ».
    const { ctx: c } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    await runVisualRender(deps, runId, c, 1);
    const asset = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    expect(asset.source).toBe("mermaid");
    expect(asset.sourceCode).toMatch(/^flowchart/);
  }, 120_000);
});

describe("rendu d'un schéma en clarte-1", () => {
  it("le modèle de 6.2-A remplace Mermaid : asset « modele », fichiers écrits, jamais le gabarit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre rendu");
    const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    const { ctx: contexte } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    const r = await runVisualRender(deps, runId, contexte, 1);
    expect(r.sansObjet).toBe(false);
    const asset = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    expect(asset.type).toBe("schema");
    expect(asset.source).toBe("modele");
    expect(asset.approved).toBe(false);
    expect(existsSync(asset.filePath)).toBe(true);
    expect(JSON.parse(asset.sourceCode ?? "{}").figKey).toBe(REGLE);
  }, 120_000);

  it("un refus d'I2 retire la figure du texte, sans asset", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre refus I2");
    const { gateway } = passerelle(() => ({
      ok: true,
      data: { figKey: REGLE, refus: "Le passage est déjà clair sans schéma." },
    }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    const { ctx: contexte } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    const r = await runVisualRender(deps, runId, contexte, 1);
    expect(r.sansObjet).toBe(true);
    expect(await contenuDuChapitre(client, bookId, 3)).not.toContain(`{{fig:${REGLE}}}`);
    expect(await client.asset.count({ where: { bookId, figKey: REGLE } })).toBe(0);
  }, 120_000);
});

describe("trois refus = retrait : texte sans balise ni orpheline, image absente de la fabrication", () => {
  it("J11 refuse trois fois : nouvelle version du chapitre, asset écarté, autres balises intactes", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre retrait");
    // Les deux schémas sont dessinés ; seul « règle » sera refusé.
    for (const [n, fixture] of [
      [1, "I2-clarte-regle.json"],
      [2, "I2-clarte-cycle.json"],
    ] as const) {
      const { gateway } = passerelle(() => ({ ok: true, data: lire(fixture) }));
      await executeStep({ ...deps, gateway }, runId, etape(`I2:visuel:${n}`));
      const { ctx: c } = await buildContext(deps, runId, etape(`RENDU:visuel:${n}`));
      await runVisualRender(deps, runId, c, n);
    }
    const versionsAvant = await client.chapterVersion.count({ where: { chapter: { bookId } } });
    const { gateway, appels } = passerelle((appel) => {
      if (appel.promptKey === "I2-concepteur-schema")
        return { ok: true, data: lire("I2-clarte-regle.json") };
      const refuse = appel.stepKey.includes(REGLE);
      return { ok: true, data: verdict(refuse ? REGLE : CYCLE, !refuse) };
    });
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway }, runId, c5)) as { retires?: string[] };
    expect(r.retires).toEqual([REGLE]);
    const texte = await contenuDuChapitre(client, bookId, 3);
    expect(texte).not.toContain(`{{fig:${REGLE}}}`);
    expect(texte).not.toMatch(/\n{3,}/);
    // Le schéma gardé garde sa balise (chapitre 4 : cycle de restauration).
    expect(await contenuDuChapitre(client, bookId, 4)).toContain(`{{fig:${CYCLE}}}`);
    const regle = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    expect(regle.type).toBe("schema_ecarte");
    expect(regle.approved).toBe(false);
    expect(regle.source).not.toBe("svg_template");
    const cycle = await client.asset.findFirstOrThrow({ where: { bookId, figKey: CYCLE } });
    expect(cycle.approved).toBe(true);
    expect(await figKeysEcartees(client, bookId)).toEqual([REGLE]);
    // « Fabriqué sans l'image » : l'EPUB ne reçoit que le schéma gardé, la validation n'attend plus
    // la figure retirée (sinon elle bloquerait un livre pourtant complet).
    const { ctx: cf } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const epub = await imagesPourEpub({ ...deps, gateway }, cf);
    expect(epub.images.map((i) => i.figKey)).toEqual([CYCLE]);
    const retirees = await figKeysRetirees(client, bookId, cf.outputs);
    expect(retirees).toEqual([REGLE]);
    const attendues = figKeysAttendues(planDesVisuels(cf), retirees);
    expect(attendues).toContain(CYCLE);
    expect(attendues).not.toContain(REGLE);
    // Aucun gabarit de secours : ni asset « svg_template », ni verdict de repli.
    expect(await client.asset.count({ where: { bookId, source: "svg_template" } })).toBe(0);
    expect(await client.chapterVersion.count({ where: { chapter: { bookId } } })).toBe(
      versionsAvant + 1,
    );
    // Trois jugements, pas un de plus, et jamais le gabarit de secours.
    expect(
      appels.filter((a) => a.promptKey === "I5-juge-visuel" && a.stepKey.includes(REGLE)),
    ).toHaveLength(3);
  }, 180_000);

  it("le retrait rejoué ne change rien ; une coupure au milieu ne laisse rien à moitié, la reprise aboutit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre coupure");
    const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    const { ctx: c } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    await runVisualRender(deps, runId, c, 1);
    const avant = await contenuDuChapitre(client, bookId, 3);
    const versions = () => client.chapterVersion.count({ where: { chapter: { bookId } } });
    const n0 = await versions();

    // Coupure : la mise à jour de l'asset échoue APRÈS l'écriture du texte, dans la même transaction.
    const coupe = new Proxy(client, {
      get(cible, prop, recepteur) {
        if (prop !== "$transaction") return Reflect.get(cible, prop, recepteur);
        return (fn: (tx: PrismaClient) => Promise<unknown>) =>
          cible.$transaction(async (tx) =>
            fn(
              new Proxy(tx as PrismaClient, {
                get(t, p, r) {
                  if (p === "asset")
                    return {
                      ...t.asset,
                      findMany: t.asset.findMany.bind(t.asset),
                      update: async () => {
                        throw new Error("coupure simulée");
                      },
                    };
                  return Reflect.get(t, p, r);
                },
              }),
            ),
          );
      },
    }) as PrismaClient;
    await expect(
      retirerSchemaDuLivre(coupe, { bookId, figKey: REGLE, raison: "test" }),
    ).rejects.toThrow(/coupure/);
    expect(await contenuDuChapitre(client, bookId, 3)).toBe(avant);
    expect(await versions()).toBe(n0);
    expect((await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).type).toBe(
      "schema",
    );

    // Reprise : tout aboutit, une seule version de plus.
    const r1 = await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(r1.versionCreee).toBe(true);
    expect(r1.assetEcarte).toBe(true);
    expect(await versions()).toBe(n0 + 1);
    // Rejeu : aucun effet.
    const apres = await contenuDuChapitre(client, bookId, 3);
    const r2 = await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(r2.versionCreee).toBe(false);
    expect(await versions()).toBe(n0 + 1);
    expect(await contenuDuChapitre(client, bookId, 3)).toBe(apres);
  }, 120_000);
});

describe("CONTROLE-SCHEMAS : seuls les passages modifiés sont rejugés", () => {
  it("passage identique = aucun appel ; passage modifié = rejugé ; la liste vit dans la sortie", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre contrôle");
    const { gateway: g2 } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    await executeStep({ ...deps, gateway: g2 }, runId, etape("I2:visuel:1"));
    const { ctx: cr } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    await runVisualRender(deps, runId, cr, 1);
    const accepte = passerelle(() => ({ ok: true, data: verdict(REGLE, true) }));
    const { ctx: c5 } = await buildContext(
      { ...deps, gateway: accepte.gateway },
      runId,
      etape("I5"),
    );
    const sortieI5 = (await runJ11Control({ ...deps, gateway: accepte.gateway }, runId, c5)) as {
      passages?: Record<string, string>;
    };
    expect(Object.keys(sortieI5.passages ?? {})).toContain(REGLE);
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "I5" } },
      data: { status: "done", output: sortieI5 as never },
    });

    // 1. Le passage n'a pas changé : aucun appel payé.
    const muet = passerelle(() => {
      throw new Error("aucun appel attendu");
    });
    const { ctx: cc } = await buildContext(
      { ...deps, gateway: muet.gateway },
      runId,
      etape("CONTROLE-SCHEMAS"),
    );
    const out1 = (await runControleSchemas({ ...deps, gateway: muet.gateway }, runId, cc)) as {
      rejuges: string[];
    };
    expect(muet.appels).toHaveLength(0);
    expect(out1.rejuges).toEqual([]);

    // 2. Le passage change (W4-W6, assemblage…) : le schéma est rejugé, avec le nouveau passage.
    const chap = await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position: 3 },
      select: { id: true, currentVersion: true },
    });
    const cur = chap.currentVersion!;
    const neuf = await client.chapterVersion.create({
      data: {
        chapterId: chap.id,
        number: cur.number + 1,
        content: cur.content.replace(
          "La règle est volontairement grossière",
          "La règle est volontairement simple, et ce mot change tout",
        ),
        wordCount: cur.wordCount,
        producedBy: "W4",
        diffFromId: cur.id,
      },
    });
    await client.chapter.update({ where: { id: chap.id }, data: { currentVersionId: neuf.id } });
    const juge = passerelle(() => ({ ok: true, data: verdict(REGLE, true) }));
    const { ctx: cd } = await buildContext(
      { ...deps, gateway: juge.gateway },
      runId,
      etape("CONTROLE-SCHEMAS"),
    );
    const out2 = (await runControleSchemas({ ...deps, gateway: juge.gateway }, runId, cd)) as {
      rejuges: string[];
    };
    expect(out2.rejuges).toEqual([REGLE]);
    expect(juge.appels.length).toBeGreaterThan(0);
    // Le juge a reçu le NOUVEAU passage.
    expect(juge.appels[0]?.compiled).toContain("ce mot change tout");

    // 3. (PR 61 finitions, point 7) Le contrôle rejoué relit SA PROPRE empreinte, pas seulement
    // celle d'I5 : le passage a changé depuis I5 mais a déjà été rejugé ici, donc aucun appel.
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "CONTROLE-SCHEMAS" } },
      data: { status: "done", output: out2 as never },
    });
    const muet2 = passerelle(() => {
      throw new Error("aucun appel attendu");
    });
    const { ctx: ce } = await buildContext(
      { ...deps, gateway: muet2.gateway },
      runId,
      etape("CONTROLE-SCHEMAS"),
    );
    const out3 = (await runControleSchemas({ ...deps, gateway: muet2.gateway }, runId, ce)) as {
      rejuges: string[];
    };
    expect(out3.rejuges).toEqual([]);
    expect(muet2.appels).toHaveLength(0);
  }, 180_000);
});

describe("le format du livre", () => {
  it("un livre au poche reçoit une zone plus étroite que le 6×9 dans la consigne de I2", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const largeur = async (format: string): Promise<number> => {
      const { runId, deps, etape } = await livrePret(client, `Livre ${format}`, format);
      const { gateway, appels } = passerelle(() => ({
        ok: true,
        data: lire("I2-clarte-regle.json"),
      }));
      await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
      return Number(
        /colonne de (\d+(?:[.,]\d+)?) mm/.exec(appels[0]?.compiled ?? "")?.[1]?.replace(",", "."),
      );
    };
    expect(await largeur("4.33x7.09")).toBeLessThan(await largeur("6x9"));
  }, 180_000);
});

/** Le livre `clarte-1` avec le schéma « règle » dessiné (non approuvé), prêt pour le juge. */
async function livreAvecRegle(client: PrismaClient, titre: string) {
  const base = await livrePret(client, titre);
  const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
  await executeStep({ ...base.deps, gateway }, base.runId, base.etape("I2:visuel:1"));
  const { ctx: c } = await buildContext(base.deps, base.runId, base.etape("RENDU:visuel:1"));
  await runVisualRender(base.deps, base.runId, c, 1);
  const asset = await client.asset.findFirstOrThrow({
    where: { bookId: base.bookId, figKey: REGLE },
  });
  return { ...base, asset };
}

const semerVerdict = (
  client: PrismaClient,
  runId: string,
  cible: string,
  loop: number,
  passed: boolean,
) =>
  client.verdict.create({
    data: {
      runId,
      judgeKey: "J11-visuel",
      language: "fr",
      targetType: "asset",
      targetId: cible,
      loop,
      score: passed ? 90 : 40,
      charges: passed ? [] : [{ correction: "Raccourcir les étiquettes." }],
      passed,
    },
  });

describe("reprise du juge d'image (PR 61, point 1)", () => {
  it("un verdict « passed » déjà en base = approuvé sans appel, même au 3e essai", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre reprise passed");
    await semerVerdict(client, runId, REGLE, 1, false);
    await semerVerdict(client, runId, REGLE, 2, false);
    await semerVerdict(client, runId, REGLE, 3, true);
    const muet = passerelle(() => {
      throw new Error("aucun appel attendu");
    });
    const { ctx: c5 } = await buildContext({ ...deps, gateway: muet.gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway: muet.gateway }, runId, c5)) as {
      retires?: string[];
    };
    expect(muet.appels).toHaveLength(0);
    expect(r.retires).toEqual([]);
    const asset = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    expect(asset.approved).toBe(true);
    expect(asset.type).toBe("schema");
  }, 180_000);

  it("une coupure entre un refus et la régénération reprend à la régénération, sans rejuger", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre reprise refus");
    await semerVerdict(client, runId, REGLE, 1, false);
    const { gateway, appels } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: verdict(REGLE, true) },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    await runJ11Control({ ...deps, gateway }, runId, c5);
    expect(appels.map((a) => a.promptKey)).toEqual(["I2-concepteur-schema", "I5-juge-visuel"]);
    expect(appels[0]?.stepKey).toMatch(/:regen:.*:1$/);
    expect(appels[1]?.stepKey).toBe(`J11:${REGLE}:essai:2`);
    const verdicts = await client.verdict.findMany({
      where: { runId, targetId: REGLE },
      orderBy: { loop: "asc" },
    });
    expect(verdicts.map((v) => [v.loop, v.passed])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(
      (await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).approved,
    ).toBe(true);
  }, 180_000);

  it("deux refus déjà rendus : un seul jugement de plus, puis le retrait (jamais un refus de plus compté)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre reprise deux");
    await semerVerdict(client, runId, REGLE, 1, false);
    await semerVerdict(client, runId, REGLE, 2, false);
    const { gateway, appels } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: verdict(REGLE, false) },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway }, runId, c5)) as { retires?: string[] };
    expect(appels.filter((a) => a.promptKey === "I5-juge-visuel")).toHaveLength(1);
    expect(appels.filter((a) => a.promptKey === "I2-concepteur-schema")).toHaveLength(1);
    expect(r.retires).toEqual([REGLE]);
    expect(await client.verdict.count({ where: { runId, targetId: REGLE } })).toBe(3);
    expect((await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).type).toBe(
      "schema_ecarte",
    );
  }, 180_000);

  it("une régénération déjà payée est relue, pas repayée (clé distincte par essai)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre reprise payée");
    await semerVerdict(client, runId, REGLE, 1, false);
    const premiere = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: verdict(REGLE, true) },
    );
    const { ctx: c5 } = await buildContext(
      { ...deps, gateway: premiere.gateway },
      runId,
      etape("I5"),
    );
    await runJ11Control({ ...deps, gateway: premiere.gateway }, runId, c5);
    const regen = premiere.appels[0] as Appel;
    // La régénération a été payée (journal), puis le programme s'arrête avant le jugement 2.
    await client.llmCall.create({
      data: {
        runId,
        stepKey: regen.stepKey,
        promptKey: regen.promptKey,
        model: "simule",
        request: regen.compiled,
        response: JSON.stringify(lire("I2-clarte-regle.json")),
        durationMs: 1,
        outcome: "ok",
      },
    });
    await client.verdict.deleteMany({ where: { runId, targetId: REGLE, loop: 2 } });
    await client.asset.updateMany({ where: { bookId, figKey: REGLE }, data: { approved: false } });
    const seconde = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: verdict(REGLE, true) },
    );
    const reprise = { ...deps, gateway: seconde.gateway, reutiliserReponses: true };
    const { ctx: c5b } = await buildContext(reprise, runId, etape("I5"));
    await runJ11Control(reprise, runId, c5b);
    expect(seconde.appels.filter((a) => a.promptKey === "I2-concepteur-schema")).toHaveLength(0);
    expect(seconde.appels.filter((a) => a.promptKey === "I5-juge-visuel")).toHaveLength(1);
  }, 240_000);
});

describe("régénération impossible : elle compte un essai, retrait après trois seulement (PR 61, 2e passage, point 3)", () => {
  const impossible = () => {
    const brut = JSON.parse(JSON.stringify(lire("I2-clarte-regle.json")));
    brut.schema.etapes[0].titre.texte =
      "Un titre bien trop long pour tenir dans la colonne. ".repeat(12);
    return brut;
  };
  const autreCle = () => ({ ...(lire("I2-clarte-regle.json") as object), figKey: "autre-cle" });

  it("un dessin impossible, puis un bon dessin accepté : rien n'est retiré", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre regen impossible");
    await semerVerdict(client, runId, REGLE, 1, false);
    const regens = [impossible, () => lire("I2-clarte-regle.json")];
    let r = 0;
    const { gateway, appels } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: regens[r++]!() }
        : { ok: true, data: verdict(REGLE, true) },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const res = (await runJ11Control({ ...deps, gateway }, runId, c5)) as { retires?: string[] };
    expect(res.retires).toEqual([]);
    expect(appels.filter((a) => a.promptKey === "I2-concepteur-schema")).toHaveLength(2);
    const asset = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    expect(asset.type).toBe("schema");
    expect(asset.approved).toBe(true);
  }, 240_000);

  it("trois essais impossibles de suite : retrait, et le compte survit à la coupure", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre regen trois");
    await semerVerdict(client, runId, REGLE, 1, false);
    const mauvais = [autreCle, impossible];
    let m = 0;
    const { gateway, appels } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: mauvais[m++]!() }
        : { ok: true, data: verdict(REGLE, true) },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const res = (await runJ11Control({ ...deps, gateway }, runId, c5)) as { retires?: string[] };
    // Verdict 1 (semé) + deux essais impossibles = trois essais : retrait.
    expect(appels.filter((a) => a.promptKey === "I2-concepteur-schema")).toHaveLength(2);
    expect(appels.filter((a) => a.promptKey === "I5-juge-visuel")).toHaveLength(0);
    expect(res.retires).toEqual([REGLE]);
    expect(await client.verdict.count({ where: { runId, targetId: REGLE } })).toBe(3);
    expect((await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).type).toBe(
      "schema_ecarte",
    );
  }, 240_000);
});

describe("reprise après « replier-sur-gabarit » et verdict ambigu (PR 61, 2e passage, points 6 et 8)", () => {
  it("point 6 : le repli du juge est noté au verdict ; une reprise juste après retire sans régénérer ni repayer", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre reprise repli");
    const repli = { ...(verdict(REGLE, false) as object), decision: "replier-sur-gabarit" };
    // Le tour réel : le juge demande le repli, le verdict stocké le garde en mémoire.
    const premier = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: repli },
    );
    const { ctx: c5 } = await buildContext(
      { ...deps, gateway: premier.gateway },
      runId,
      etape("I5"),
    );
    await runJ11Control({ ...deps, gateway: premier.gateway }, runId, c5);
    // Coupure juste après le verdict : l'asset est remis comme avant le retrait.
    await client.asset.updateMany({
      where: { bookId, figKey: REGLE },
      data: { type: "schema", approved: false },
    });
    const muet = passerelle(() => {
      throw new Error("aucun appel attendu : ni régénération ni jugement");
    });
    const { ctx: c5b } = await buildContext({ ...deps, gateway: muet.gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway: muet.gateway }, runId, c5b)) as {
      retires?: string[];
    };
    expect(muet.appels).toHaveLength(0);
    expect(r.retires).toEqual([REGLE]);
  }, 240_000);

  it("point 8 : « passed » sans la décision « accepter » est refusé, au moment comme à la reprise", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre verdict ambigu");
    const ambigu = { ...(verdict(REGLE, true) as object), passed: true, decision: "regenerer" };
    const { gateway } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: ambigu },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway }, runId, c5)) as { retires?: string[] };
    // Au moment : jamais approuvé, retiré après trois essais.
    expect(r.retires).toEqual([REGLE]);
    const verdicts = await client.verdict.findMany({ where: { runId, targetId: REGLE } });
    expect(verdicts.length).toBe(3);
    // À la reprise : le verdict stocké dit la même chose que sur le moment.
    expect(verdicts.every((v) => v.passed === false)).toBe(true);
    expect(
      (await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).approved,
    ).toBe(false);
  }, 240_000);
});

describe("empreinte après les retraits (PR 61, 2e passage, point 7)", () => {
  it("l'empreinte d'un schéma gardé est calculée sur le texte APRÈS les retraits : pas de rejugement inutile", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre empreinte");
    for (const [n, fixture] of [
      [1, "I2-clarte-regle.json"],
      [2, "I2-clarte-cycle.json"],
    ] as const) {
      const { gateway } = passerelle(() => ({ ok: true, data: lire(fixture) }));
      await executeStep({ ...deps, gateway }, runId, etape(`I2:visuel:${n}`));
      const { ctx: c } = await buildContext(deps, runId, etape(`RENDU:visuel:${n}`));
      await runVisualRender(deps, runId, c, n);
    }
    // La balise de « règle » se retrouve juste avant celle du cycle, dans le chapitre du cycle.
    const chap = await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position: 4 },
      select: { id: true, currentVersion: true },
    });
    const cur = chap.currentVersion!;
    const v = await client.chapterVersion.create({
      data: {
        chapterId: chap.id,
        number: cur.number + 9,
        content: cur.content.replace(
          `{{fig:${CYCLE}}}`,
          `{{fig:${CYCLE}}}\n\nVoir le schéma ci-dessous.\n\n{{fig:${REGLE}}}\n\nUn mot.`,
        ),
        wordCount: cur.wordCount,
        producedBy: "test",
        diffFromId: cur.id,
      },
    });
    await client.chapter.update({ where: { id: chap.id }, data: { currentVersionId: v.id } });
    const { gateway } = passerelle((appel) => {
      if (appel.promptKey === "I2-concepteur-schema")
        return { ok: true, data: lire("I2-clarte-regle.json") };
      const refuse = appel.stepKey.includes(REGLE);
      return { ok: true, data: verdict(refuse ? REGLE : CYCLE, !refuse) };
    });
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway }, runId, c5)) as {
      passages?: Record<string, string>;
    };
    const final = await contenuDuChapitre(client, bookId, 4);
    expect(final).not.toContain(`{{fig:${REGLE}}}`);
    expect(r.passages?.[CYCLE]).toBe(empreintePassage(passageDeLaFigure(final, CYCLE)));
  }, 300_000);
});

describe("une figure écartée ne revient pas (PR 61, point 2)", () => {
  /** Le livre avec « règle » rendue puis retirée (trois refus), message retenu. */
  async function livreAvecRegleEcartee(client: PrismaClient, titre: string) {
    const base = await livreAvecRegle(client, titre);
    const { bookId, runId, deps, etape } = base;
    const refus = passerelle((a) =>
      a.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: verdict(REGLE, false) },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway: refus.gateway }, runId, etape("I5"));
    await runJ11Control({ ...deps, gateway: refus.gateway }, runId, c5);
    expect((await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).type).toBe(
      "schema_ecarte",
    );
    return base;
  }

  it("chapterVisuals ne propose plus la figure écartée (update-chapter, new-edition-full)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livreAvecRegleEcartee(client, "Livre écarté E3");
    const { ctx: c } = await buildContext(deps, runId, etape("E3:chapitre:2"));
    const propose = resolveVariables(["chapterVisuals"], c)["chapterVisuals"] ?? "";
    expect(propose).not.toContain(REGLE);
    // Le schéma gardé d'un autre chapitre reste proposé.
    const { ctx: c4 } = await buildContext(deps, runId, etape("E3:chapitre:3"));
    expect(resolveVariables(["chapterVisuals"], c4)["chapterVisuals"] ?? "").toContain(CYCLE);
    // A5 reprend la clé pour un schéma réellement nouveau (autre message) : il repart comme neuf.
    const a5 = c.outputs.get("A5") as { visuals: { figKey: string; singleMessage: string }[] };
    const neuf = {
      ...a5,
      visuals: a5.visuals.map((v) =>
        v.figKey === REGLE
          ? { ...v, singleMessage: "Un tout autre message, sur un autre sujet." }
          : v,
      ),
    };
    const outputs = new Map(c.outputs);
    outputs.set("A5", neuf);
    expect(
      resolveVariables(["chapterVisuals"], { ...c, outputs })["chapterVisuals"] ?? "",
    ).toContain(REGLE);
  }, 180_000);

  it("une balise remise par un rédacteur est retirée au rendu, sans nouvel appel payé (I2 ne repaie pas)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegleEcartee(
      client,
      "Livre écarté rendu",
    );
    // Un rédacteur remet la balise malgré tout.
    const chap = await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position: 3 },
      select: { id: true, currentVersion: true },
    });
    const cur = chap.currentVersion!;
    const neuf = await client.chapterVersion.create({
      data: {
        chapterId: chap.id,
        number: cur.number + 5,
        content: `${cur.content}\n\n{{fig:${REGLE}}}\n`,
        wordCount: cur.wordCount,
        producedBy: "E3",
        diffFromId: cur.id,
      },
    });
    await client.chapter.update({ where: { id: chap.id }, data: { currentVersionId: neuf.id } });
    const muet = passerelle(() => {
      throw new Error("aucun appel attendu");
    });
    const issue = await executeStep(
      { ...deps, gateway: muet.gateway },
      runId,
      etape("I2:visuel:1"),
    );
    expect(issue.status).toBe("done");
    expect(muet.appels).toHaveLength(0);
    const { ctx: c } = await buildContext(
      { ...deps, gateway: muet.gateway },
      runId,
      etape("RENDU:visuel:1"),
    );
    const r = await runVisualRender({ ...deps, gateway: muet.gateway }, runId, c, 1);
    expect(r.sansObjet).toBe(true);
    expect(await contenuDuChapitre(client, bookId, 3)).not.toContain(`{{fig:${REGLE}}}`);
  }, 180_000);
});

const GRAPHIQUE = "graphique-causes-de-perte";
const specGraphique = (): unknown => ({
  figKey: GRAPHIQUE,
  chartType: "bar",
  beginAtZero: true,
  datasets: [
    {
      label: "Causes de perte de données",
      unit: "%",
      points: [
        { label: "Panne matérielle", value: 42, factId: "f04" },
        { label: "Erreur humaine", value: 31, factId: "f05" },
        { label: "Logiciel malveillant", value: 13, factId: "f08" },
      ],
    },
  ],
  axes: { xLabel: "Cause", yLabel: "Part des incidents (%)" },
  message: "Les causes silencieuses de perte pèsent plus lourd que la panne visible.",
  altText: "Diagramme en barres des causes de perte de données.",
  caption: "Causes de perte de données.",
  sourceNote: "FactBase du livre, faits f04, f05, f08.",
  factIds: ["f04", "f05", "f08"],
  rationale: "Des parts d'un même tout comparées : des barres.",
});

/** Un livre `clarte-1` dont le graphique est dessiné (I3) puis rendu, l'image prête à être jugée. */
async function livreAvecGraphique(client: PrismaClient, titre: string) {
  const base = await livrePret(client, titre);
  const { gateway } = passerelle(() => ({ ok: true, data: specGraphique() }));
  await executeStep({ ...base.deps, gateway }, base.runId, base.etape("I3:graphique:1"));
  const { ctx: c } = await buildContext(base.deps, base.runId, base.etape("RENDU:graphique:1"));
  await runChartRender(base.deps, base.runId, c, 1);
  const asset = await client.asset.findFirstOrThrow({
    where: { bookId: base.bookId, figKey: GRAPHIQUE },
  });
  return { ...base, asset };
}

describe("un graphique en clarte-1 (PR 61 finitions, points 4 et 7)", () => {
  it("point 4 : une régénération de graphique déjà payée est relue, pas repayée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livreAvecGraphique(client, "Livre graphique repris");
    await semerVerdict(client, runId, GRAPHIQUE, 1, false);
    const reponses = (appel: Appel) =>
      appel.promptKey === "I3-concepteur-graphique" ? specGraphique() : verdict(GRAPHIQUE, true);
    const journalisee = (data: (a: Appel) => unknown) => {
      const appels: Appel[] = [];
      const gateway = {
        run: async (req: { promptKey: string; compiled: string; meta: { stepKey: string } }) => {
          const appel = {
            promptKey: req.promptKey,
            stepKey: req.meta.stepKey,
            compiled: req.compiled,
          };
          appels.push(appel);
          const reponse = data(appel);
          await client.llmCall.create({
            data: {
              runId,
              stepKey: appel.stepKey,
              promptKey: appel.promptKey,
              model: "simule",
              request: appel.compiled,
              response: JSON.stringify(reponse),
              durationMs: 1,
              outcome: "ok",
            },
          });
          return { ok: true, data: reponse };
        },
      };
      return { gateway: gateway as unknown as LlmGateway, appels };
    };
    const premiere = journalisee(reponses);
    const { ctx: c5 } = await buildContext(
      { ...deps, gateway: premiere.gateway },
      runId,
      etape("I5"),
    );
    await runJ11Control({ ...deps, gateway: premiere.gateway }, runId, c5);
    expect(premiere.appels.filter((a) => a.promptKey === "I3-concepteur-graphique")).toHaveLength(
      1,
    );
    // Coupure juste après la régénération payée : le jugement 2 n'a pas eu lieu.
    await client.verdict.deleteMany({ where: { runId, targetId: GRAPHIQUE, loop: 2 } });
    await client.asset.updateMany({ where: { figKey: GRAPHIQUE }, data: { approved: false } });
    const seconde = journalisee(reponses);
    const reprise = { ...deps, gateway: seconde.gateway, reutiliserReponses: true };
    const { ctx: c5b } = await buildContext(reprise, runId, etape("I5"));
    await runJ11Control(reprise, runId, c5b);
    expect(seconde.appels.filter((a) => a.promptKey === "I3-concepteur-graphique")).toHaveLength(0);
  }, 240_000);

  it("point 7 : le rendu d'un graphique retire l'approbation AVANT de remplacer les pixels (coupure juste après l'écriture)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId, asset } = await livreAvecGraphique(
      client,
      "Livre graphique rerendu",
    );
    await client.asset.update({ where: { id: asset.id }, data: { approved: true } });
    // Coupure : la mise à jour de l'asset qui suit l'écriture des fichiers n'a jamais lieu.
    const coupe = {
      ...deps,
      prisma: new Proxy(client, {
        get(cible, propriete, recepteur) {
          if (propriete === "asset") {
            return new Proxy(cible.asset, {
              get(a, p, r) {
                if (p === "update" || p === "create") {
                  return async () => {
                    throw new Error("coupure après l'écriture des fichiers");
                  };
                }
                return Reflect.get(a, p, r);
              },
            });
          }
          return Reflect.get(cible, propriete, recepteur);
        },
      }) as PrismaClient,
    };
    const { ctx: c } = await buildContext(deps, runId, etape("RENDU:graphique:1"));
    await expect(runChartRender(coupe, runId, c, 1)).rejects.toThrow("coupure");
    const apres = await client.asset.findFirstOrThrow({ where: { bookId, figKey: GRAPHIQUE } });
    expect(apres.approved).toBe(false);
  }, 180_000);

  it("point 4 : le retrait d'un graphique s'écrit « Graphique », pas « Schéma »", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecGraphique(client, "Livre graphique retiré");
    await retirerSchemaDuLivre(client, {
      bookId,
      figKey: GRAPHIQUE,
      raison: "le juge de l'image l'a refusé trois fois de suite",
    });
    const evenement = await client.appEvent.findFirstOrThrow({
      where: { scope: `livre:${bookId}` },
      orderBy: { createdAt: "desc" },
    });
    expect(evenement.message).toMatch(/^Graphique « /);
    // Rejoué : plus d'asset actif, mais l'écart garde son nom de graphique.
    await retirerSchemaDuLivre(client, {
      bookId,
      figKey: GRAPHIQUE,
      raison: "le juge de l'image l'a refusé trois fois de suite",
    });
    const tous = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(tous.every((e) => !e.message.startsWith("Schéma"))).toBe(true);
  }, 180_000);
});

/** Passerelle simulée qui écrit son journal comme la vraie (réponses `ok` relisibles). */
function passerelleJournalisee(
  client: PrismaClient,
  runId: string,
  donnees: (appel: Appel, n: number) => unknown,
): { gateway: LlmGateway; appels: Appel[] } {
  const appels: Appel[] = [];
  const gateway = {
    run: async (req: { promptKey: string; compiled: string; meta: { stepKey: string } }) => {
      const appel = { promptKey: req.promptKey, stepKey: req.meta.stepKey, compiled: req.compiled };
      appels.push(appel);
      const reponse = donnees(appel, appels.length);
      await client.llmCall.create({
        data: {
          runId,
          stepKey: appel.stepKey,
          promptKey: appel.promptKey,
          model: "simule",
          request: appel.compiled,
          response: JSON.stringify(reponse),
          durationMs: 1,
          outcome: "ok",
        },
      });
      return { ok: true, data: reponse };
    },
  };
  return { gateway: gateway as unknown as LlmGateway, appels };
}

const specNonSourcee = (): unknown => {
  const spec = specGraphique() as {
    datasets: { points: { factId: string }[] }[];
    factIds: string[];
  };
  // Cohérente (le schéma de sortie l'accepte) mais le fait n'existe pas dans la FactBase.
  spec.datasets[0]!.points[0]!.factId = "f-fantome";
  spec.factIds = ["f-fantome", "f05", "f08"];
  return spec;
};

describe("graphique régénéré : une réponse jugée mauvaise n'est jamais resservie (PR 61, dernières corrections, point 1)", () => {
  it("chiffre non sourcé puis reprise : la réponse refusée est neutralisée, la reprise fait un NOUVEL appel", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livreAvecGraphique(client, "Livre graphique non sourcé");
    await semerVerdict(client, runId, GRAPHIQUE, 1, false);
    let mauvaise = true;
    const premiere = passerelleJournalisee(client, runId, (a) =>
      a.promptKey === "I3-concepteur-graphique"
        ? mauvaise
          ? specNonSourcee()
          : specGraphique()
        : verdict(GRAPHIQUE, true),
    );
    const reprise1 = { ...deps, gateway: premiere.gateway, reutiliserReponses: true };
    const { ctx: c5 } = await buildContext(reprise1, runId, etape("I5"));
    await expect(runJ11Control(reprise1, runId, c5)).rejects.toThrow(/non sourcés/);
    expect(premiere.appels.filter((a) => a.promptKey === "I3-concepteur-graphique")).toHaveLength(
      1,
    );
    // « Reprendre » : la même demande, le même brief — la réponse mauvaise ne doit pas revenir.
    mauvaise = false;
    const seconde = passerelleJournalisee(client, runId, (a) =>
      a.promptKey === "I3-concepteur-graphique" ? specGraphique() : verdict(GRAPHIQUE, true),
    );
    const reprise2 = { ...deps, gateway: seconde.gateway, reutiliserReponses: true };
    const { ctx: c5b } = await buildContext(reprise2, runId, etape("I5"));
    await runJ11Control(reprise2, runId, c5b);
    expect(seconde.appels.filter((a) => a.promptKey === "I3-concepteur-graphique")).toHaveLength(1);
  }, 240_000);

  it("deux reproches identiques de suite : deux appels I3, la 2e régénération ne relit pas la 1re", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livreAvecGraphique(client, "Livre graphique deux fois");
    const g = passerelleJournalisee(client, runId, (a) =>
      a.promptKey === "I3-concepteur-graphique" ? specGraphique() : verdict(GRAPHIQUE, false),
    );
    const reprise = { ...deps, gateway: g.gateway, reutiliserReponses: true };
    const { ctx: c5 } = await buildContext(reprise, runId, etape("I5"));
    await runJ11Control(reprise, runId, c5);
    const i3 = g.appels.filter((a) => a.promptKey === "I3-concepteur-graphique");
    expect(i3).toHaveLength(2);
    expect(new Set(i3.map((a) => a.stepKey)).size).toBe(2);
  }, 240_000);
});

describe("rendu d'un schéma impossible : trois essais avant le retrait (PR 61 finitions, point 5)", () => {
  it("le dessin refusé au rendu est repris deux fois, retiré seulement au troisième essai", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre rendu impossible");
    const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    const defaut = async () => ({
      ok: false,
      textesMesures: 2,
      problemes: [{ type: "chevauchement" as const, detail: "« a » chevauche « b »" }],
    });
    const statuts: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuts.push(
        (await executeStep({ ...deps, controlerSchema: defaut }, runId, etape("RENDU:visuel:1")))
          .status,
      );
      const garde = (await contenuDuChapitre(client, bookId, 3)).includes(`{{fig:${REGLE}}}`);
      expect(garde).toBe(i < 2);
    }
    expect(statuts).toEqual(["retry", "retry", "done"]);
    expect(await client.asset.count({ where: { bookId, figKey: REGLE, type: "schema" } })).toBe(0);
  }, 180_000);

  it("PR 61, dernières corrections, point 3 : les refus se comptent dans `output`, pas dans `attempt` (des pannes déjà passées ne retirent rien)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre rendu après pannes");
    const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    // Trois tentatives déjà consommées par des PANNES : aucun dessin n'a encore été refusé.
    await client.stepState.update({
      where: { runId_stepKey: { runId, stepKey: "RENDU:visuel:1" } },
      data: { attempt: 3 },
    });
    const defaut = async () => ({
      ok: false,
      textesMesures: 2,
      problemes: [{ type: "chevauchement" as const, detail: "« a » chevauche « b »" }],
    });
    const premier = await executeStep(
      { ...deps, controlerSchema: defaut },
      runId,
      etape("RENDU:visuel:1"),
    );
    expect(premier.status).toBe("retry");
    expect(await contenuDuChapitre(client, bookId, 3)).toContain(`{{fig:${REGLE}}}`);
    const ligne = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "RENDU:visuel:1" } },
    });
    expect((ligne.output as { dessinsRefuses?: number } | null)?.dessinsRefuses).toBe(1);
  }, 180_000);
});

describe("juge de couverture : « passed » sans la décision « accepter » est refusé en clarte-1 (PR 61 finitions, point 6)", () => {
  const i6 = () =>
    JSON.parse(
      readFileSync(
        join(
          ICI,
          "..",
          "..",
          "..",
          "..",
          "packages",
          "llm",
          "fixtures",
          "livre-dor",
          "I6-prompteur-couverture.json",
        ),
        "utf8",
      ),
    ) as unknown;
  const verdictCouverture = (decision: string): unknown => ({
    ...(lire("J11-clarte-accepte.json") as object),
    target: "couverture-depliee",
    figKey: "couverture-depliee",
    charges: [],
    decision,
    ...(decision === "regenerer" ? { regenerationBrief: "Refaire la quatrième." } : {}),
    backCoverCheck: {
      readableIn15s: true,
      hierarchyLevelsVisible: 3,
      barcodeZoneClear: true,
      notes: "Lisible en quinze secondes.",
    },
  });
  let dernierRun = "";
  const juger = async (client: PrismaClient, titre: string, decision: string) => {
    const { runId, deps, etape } = await livrePret(client, titre);
    dernierRun = runId;
    const { ctx: c } = await buildContext(deps, runId, etape("I5"));
    const avecI6 = { ...c, outputs: new Map([...c.outputs, ["I6", i6()]]) };
    const { gateway } = passerelle(() => ({ ok: true, data: verdictCouverture(decision) }));
    return runCoverJudge({ ...deps, gateway }, runId, avecI6);
  };

  it("passed: true avec la décision « regenerer » : la couverture est refusée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await expect(juger(client, "Livre couverture refusée", "regenerer")).rejects.toThrow(
      /J11 refuse le full-wrap/,
    );
  }, 180_000);

  it("PR 61, dernières corrections, point 4 : le verdict enregistré porte la décision EFFECTIVE (passed: false si la couverture est refusée)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await expect(juger(client, "Livre couverture verdict", "regenerer")).rejects.toThrow(
      /J11 refuse le full-wrap/,
    );
    const refuse = await client.verdict.findFirstOrThrow({
      where: { runId: dernierRun, targetId: "couverture-depliee" },
    });
    expect(refuse.passed).toBe(false);
    await juger(client, "Livre couverture verdict ok", "accepter");
    const accepte = await client.verdict.findFirstOrThrow({
      where: { runId: dernierRun, targetId: "couverture-depliee" },
    });
    expect(accepte.passed).toBe(true);
  }, 240_000);

  it("passed: true avec la décision « accepter » : la couverture passe", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    await expect(juger(client, "Livre couverture acceptée", "accepter")).resolves.toMatchObject({
      passed: true,
    });
  }, 180_000);
});

describe("dessin impossible trois fois : le schéma est retiré, une panne ne retire rien (PR 61, point 3)", () => {
  /** Le schéma « règle » dont un texte est trop long pour tenir : il ne se dessine jamais. */
  const impossible = () => {
    const brut = JSON.parse(JSON.stringify(lire("I2-clarte-regle.json")));
    brut.schema.etapes[0].titre.texte =
      "Un titre bien trop long pour tenir dans la colonne. ".repeat(12);
    return brut;
  };

  it("trois dessins impossibles : l'étape se termine en refus, le rendu retire la figure, le livre continue", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre dessin impossible");
    const { gateway, appels } = passerelle(() => ({ ok: true, data: impossible() }));
    const issues: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      issues.push((await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"))).status);
    }
    expect(issues).toEqual(["retry", "retry", "done"]);
    expect(appels).toHaveLength(3);
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(etat.status).toBe("done");
    expect(JSON.stringify(etat.output)).toContain("refus");
    const { ctx: c } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    const r = await runVisualRender(deps, runId, c, 1);
    expect(r.sansObjet).toBe(true);
    expect(await contenuDuChapitre(client, bookId, 3)).not.toContain(`{{fig:${REGLE}}}`);
  }, 180_000);

  it("panne, panne, dessin impossible : nouvel essai, pas de retrait ; seuls les dessins refusés comptent, et le compte survit à la reprise (PR 61, 2e passage, point 1)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre panne puis impossible");
    const suite = [
      () => ({ ok: false, failure: { kind: "network_error", message: "réseau coupé" } }),
      () => ({ ok: false, failure: { kind: "network_error", message: "réseau coupé" } }),
      () => ({ ok: true, data: impossible() }),
      () => ({ ok: true, data: impossible() }),
      () => ({ ok: true, data: impossible() }),
    ];
    let n = 0;
    const { gateway } = passerelle(() => suite[n++]!() as never);
    const statuts: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      statuts.push((await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"))).status);
      if (i === 2) {
        // Aucun retrait après le premier dessin impossible, malgré trois essais consommés.
        expect(await contenuDuChapitre(client, bookId, 3)).toContain(`{{fig:${REGLE}}}`);
        const etat = await client.stepState.findUniqueOrThrow({
          where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
        });
        expect(etat.status).toBe("pending");
      }
    }
    expect(statuts).toEqual(["retry", "retry", "retry", "retry", "done"]);
    const fini = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(JSON.stringify(fini.output)).toContain("refus");
  }, 180_000);

  it("une police non chargée est une panne, pas un texte illisible : la mesure lève au lieu de refuser le dessin", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape } = await livrePret(client, "Livre police absente");
    const { gateway } = passerelle(() => ({ ok: true, data: lire("I2-clarte-regle.json") }));
    const issues: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      issues.push(
        (
          await executeStep(
            {
              ...deps,
              gateway,
              controlerSchema: async () => {
                throw new PoliceNonChargeeError("police des schémas non chargée");
              },
            },
            runId,
            etape("I2:visuel:1"),
          )
        ).status,
      );
    }
    expect(issues).toEqual(["retry", "retry", "failed"]);
    const etat = await client.stepState.findUniqueOrThrow({
      where: { runId_stepKey: { runId, stepKey: "I2:visuel:1" } },
    });
    expect(JSON.stringify(etat.output ?? null)).not.toContain("refus");
  }, 180_000);

  /** Une passerelle qui, comme la vraie, écrit chaque réponse payée au journal des appels. */
  const payante = (client: PrismaClient, runId: string, data: unknown) => {
    const appels: Appel[] = [];
    const gateway = {
      run: async (req: { promptKey: string; compiled: string; meta: { stepKey: string } }) => {
        appels.push({
          promptKey: req.promptKey,
          stepKey: req.meta.stepKey,
          compiled: req.compiled,
        });
        await client.llmCall.create({
          data: {
            runId,
            stepKey: req.meta.stepKey,
            promptKey: req.promptKey,
            model: "simule",
            request: req.compiled,
            response: JSON.stringify(data),
            durationMs: 1,
            outcome: "ok",
          },
        });
        return { ok: true, data };
      },
    };
    return { gateway: gateway as unknown as LlmGateway, appels };
  };
  const tomber = async () => {
    throw new PoliceNonChargeeError("police des schémas non chargée");
  };

  for (const pannes of [1, 2]) {
    it(`${pannes} panne(s) de l'outil de mesure, puis un bon dessin : la réponse déjà payée est relue, UN seul appel payé (PR 61 finitions, point 2)`, async (ctx) => {
      const client = exige(ctx, prisma, "base");
      const { runId, deps, etape } = await livrePret(client, `Livre panne de mesure ${pannes}`);
      const { gateway, appels } = payante(client, runId, lire("I2-clarte-regle.json"));
      const statuts: string[] = [];
      for (let i = 0; i < pannes; i += 1) {
        statuts.push(
          (
            await executeStep(
              { ...deps, gateway, reutiliserReponses: true, controlerSchema: tomber },
              runId,
              etape("I2:visuel:1"),
            )
          ).status,
        );
      }
      statuts.push(
        (
          await executeStep(
            { ...deps, gateway, reutiliserReponses: true },
            runId,
            etape("I2:visuel:1"),
          )
        ).status,
      );
      expect(statuts).toEqual([...Array(pannes).fill("retry"), "done"]);
      expect(appels).toHaveLength(1);
      expect(appels[0]?.compiled).not.toContain("TA TENTATIVE PRÉCÉDENTE");
    }, 180_000);
  }

  it("une panne (réseau, quota) n'est PAS un dessin impossible : elle ne retire jamais rien", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(client, "Livre panne");
    const panne = passerelle(() => ({
      ok: false,
      failure: { kind: "network_error", message: "réseau coupé" },
    }));
    const statuts: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuts.push(
        (await executeStep({ ...deps, gateway: panne.gateway }, runId, etape("I2:visuel:1")))
          .status,
      );
    }
    expect(statuts).toEqual(["retry", "retry", "failed"]);
    expect(await contenuDuChapitre(client, bookId, 3)).toContain(`{{fig:${REGLE}}}`);
    expect(await client.asset.count({ where: { bookId, figKey: REGLE } })).toBe(0);
  }, 180_000);
});

describe("retrait prudent et doute au journal du livre (PR 61, points 4 et 5)", () => {
  /** Remplace le texte du chapitre 3 par `contenu` (nouvelle version courante). */
  async function poserTexte(client: PrismaClient, bookId: string, contenu: string) {
    const chap = await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position: 3 },
      select: { id: true, currentVersion: true },
    });
    const cur = chap.currentVersion!;
    const v = await client.chapterVersion.create({
      data: {
        chapterId: chap.id,
        number: cur.number + 9,
        content: contenu,
        wordCount: 20,
        producedBy: "test",
        diffFromId: cur.id,
      },
    });
    await client.chapter.update({ where: { id: chap.id }, data: { currentVersionId: v.id } });
  }

  it("les phrases du rapport restent, le doute est écrit au journal avec le chapitre et le schéma", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecRegle(client, "Livre doute");
    const phrases = [
      "Le courage figure parmi les vertus utiles.",
      "Elle avait le dessin dans la peau depuis l'enfance.",
      "Avec 1.5 heure par jour, le schéma devient une habitude.",
    ];
    await poserTexte(
      client,
      bookId,
      `${phrases.join(" ")}\n\n{{fig:${REGLE}}}\nFigure 1 — Trois gestes.\n\nSuite.`,
    );
    const r = await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(r.renvoiIntrouvable).toBe(true);
    const texte = await contenuDuChapitre(client, bookId, 3);
    for (const p of phrases) expect(texte).toContain(p);
    expect(texte).not.toContain(`{{fig:${REGLE}}}`);
    expect(texte).not.toContain("Figure 1 —");
    const evenements = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(evenements).toHaveLength(1);
    expect(evenements[0]?.data).toMatchObject({
      figKey: REGLE,
      chapitre: 3,
      renvoiIntrouvable: true,
    });
  }, 120_000);

  it("une phrase qui renvoie ET dit autre chose reste, avec un signalement (PR 61, 2e passage, point 2)", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecRegle(client, "Livre renvoi mixte");
    const mixtes = [
      "Regarde le schéma et débranche ton disque avant de continuer.",
      "Regarde le schéma puis note tes trois copies sur une feuille.",
    ];
    for (const phrase of mixtes) {
      await poserTexte(client, bookId, `Début.\n\n${phrase}\n\n{{fig:${REGLE}}}\n\nSuite.`);
      const r = await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
      expect(r.renvoiIntrouvable).toBe(true);
      const texte = await contenuDuChapitre(client, bookId, 3);
      expect(texte).toContain(phrase);
      expect(texte).not.toContain(`{{fig:${REGLE}}}`);
    }
    const e = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(e.length).toBeGreaterThanOrEqual(2);
    expect(e[0]?.data).toMatchObject({ figKey: REGLE, renvoiIntrouvable: true });
  }, 120_000);

  it("balise au milieu d'une phrase : la phrase reste, seule la balise part, c'est signalé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecRegle(client, "Livre balise inline");
    await poserTexte(
      client,
      bookId,
      `Comme le montre le schéma {{fig:${REGLE}}} chaque étape compte.\n\nSuite.`,
    );
    await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(await contenuDuChapitre(client, bookId, 3)).toContain(
      "Comme le montre le schéma chaque étape compte.",
    );
    const e = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(e[0]?.data).toMatchObject({ baliseDansPhrase: true, figKey: REGLE });
  }, 120_000);

  it("un renvoi pur, unique, est retiré avec la balise : aucune ligne orpheline, une trace lisible au journal", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecRegle(client, "Livre renvoi pur");
    await poserTexte(
      client,
      bookId,
      `Début du propos.\n\nVoir le schéma ci-dessous.\n\n{{fig:${REGLE}}}\nFigure 1 — Trois gestes.\n\nSuite.`,
    );
    const r = await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(r.renvoiIntrouvable).toBe(false);
    expect(await contenuDuChapitre(client, bookId, 3)).toBe("Début du propos.\n\nSuite.");
    // Tout retrait laisse une trace lisible, même sans doute (PR 61, 2e passage, point 4).
    const trace = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(trace).toHaveLength(1);
    expect(trace[0]?.message).toContain("retiré du livre");
    expect(trace[0]?.message).toContain("test");
    expect(trace[0]?.data).toMatchObject({
      figKey: REGLE,
      raison: "test",
      renvoiIntrouvable: false,
    });
  }, 120_000);
});

describe("autres langues : le retrait ôte la balise et la légende partout (PR 61, point 7)", () => {
  it("balise et légende ôtées en anglais aussi ; la phrase de renvoi n'y est pas cherchée, elle est signalée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { bookId } = await livreAvecRegle(client, "Livre deux langues");
    const fr = await client.chapter.findFirstOrThrow({
      where: { bookId, language: "fr", position: 3 },
      select: { id: true },
    });
    const anglais = await client.chapter.create({
      data: {
        bookId,
        language: "en",
        sourceChapterId: fr.id,
        position: 3,
        kind: "chapitre",
        title: "Chapter",
      },
    });
    const v = await client.chapterVersion.create({
      data: {
        chapterId: anglais.id,
        number: 1,
        content: `Start.\n\nSee the diagram below.\n\n{{fig:${REGLE}}}\nFigure 1 — Three gestures.\n\nNext.`,
        wordCount: 8,
        producedBy: "T2",
      },
    });
    await client.chapter.update({ where: { id: anglais.id }, data: { currentVersionId: v.id } });
    await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    const texteEn =
      (
        await client.chapter.findFirstOrThrow({
          where: { bookId, language: "en", position: 3 },
          select: { currentVersion: { select: { content: true } } },
        })
      ).currentVersion?.content ?? "";
    expect(texteEn).not.toContain(`{{fig:${REGLE}}}`);
    expect(texteEn).not.toContain("Figure 1 —");
    // La phrase de renvoi n'est cherchée qu'en français : ici elle reste, et c'est signalé.
    expect(texteEn).toContain("See the diagram below.");
    const evenements = await client.appEvent.findMany({ where: { scope: `livre:${bookId}` } });
    expect(evenements.some((e) => JSON.stringify(e.data).includes('"langue":"en"'))).toBe(true);
    // Rejeu : rien de plus.
    const avant = await client.chapterVersion.count({ where: { chapter: { bookId } } });
    await retirerSchemaDuLivre(client, { bookId, figKey: REGLE, raison: "test" });
    expect(await client.chapterVersion.count({ where: { chapter: { bookId } } })).toBe(avant);
  }, 120_000);
});

describe("solidité des fichiers d'un schéma (PR 61, point 9)", () => {
  const svg = (couleur: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="${couleur}"/></svg>`;

  it.each(["../evil", "a/b", "a\\b", "", "x".repeat(65), "é", "a b", "."])(
    "la clé %j est refusée AVANT toute écriture de fichier",
    async (cle) => {
      let hook = false;
      await expect(
        ecrireFichiersDepuisSvg("livre-test-cle", cle, svg("red"), async () => {
          hook = true;
        }),
      ).rejects.toThrow(/figKey|clé/i);
      expect(hook).toBe(false);
    },
    30_000,
  );

  it("les clés existantes (minuscules, chiffres, tirets) et les `_` passent", async () => {
    for (const cle of ["schema-regle-3-2-1", "ok_cle-1", "A1", "x".repeat(64)]) {
      const f = await ecrireFichiersDepuisSvg("livre-test-cle", cle, svg("blue"));
      expect(existsSync(f.pngPath)).toBe(true);
    }
  }, 60_000);

  it("nom temporaire puis renommage, APRÈS que l'approbation est retirée", async () => {
    const premier = await ecrireFichiersDepuisSvg("livre-test-ordre", "fig-ordre", svg("red"));
    const ancien = readFileSync(premier.pngPath);
    let vuAuMomentDuHook: Buffer | undefined;
    let temporairesVus: string[] = [];
    const second = await ecrireFichiersDepuisSvg(
      "livre-test-ordre",
      "fig-ordre",
      svg("lime"),
      async () => {
        // L'ancienne image est encore en place : rien n'a été écrasé avant le hook.
        vuAuMomentDuHook = readFileSync(premier.pngPath);
        temporairesVus = readdirSync(dirname(premier.pngPath)).filter((n) => n.includes(".tmp-"));
      },
    );
    expect(vuAuMomentDuHook?.equals(ancien)).toBe(true);
    expect(temporairesVus.length).toBeGreaterThan(0);
    expect(readFileSync(second.pngPath).equals(ancien)).toBe(false);
    // Aucun fichier temporaire ne traîne après le renommage.
    expect(readdirSync(dirname(second.pngPath)).filter((n) => n.includes(".tmp-"))).toEqual([]);
  }, 60_000);
});

describe("solidité des fichiers d'un graphique (PR 61, 2e passage, point 5)", () => {
  const svg = (couleur: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="${couleur}"/></svg>`;

  it("un graphique est écrit sous un nom temporaire, puis renommé APRÈS le retrait de l'approbation", async () => {
    const base = await ecrireFichiersDepuisSvg(
      "livre-test-graphique",
      "base-graphique",
      svg("red"),
    );
    const rouge = readFileSync(base.pngPath);
    const vert = readFileSync(
      (await ecrireFichiersDepuisSvg("livre-test-graphique", "autre-graphique", svg("lime")))
        .pngPath,
    );
    // L'« ancien » graphique est déjà en place sous sa clé.
    const premier = await ecrireFichiersDepuisPng("livre-test-graphique", "fig-graphique", rouge);
    const ancien = readFileSync(premier.pngPath);
    let vu: Buffer | undefined;
    let temporaires: string[] = [];
    const second = await ecrireFichiersDepuisPng(
      "livre-test-graphique",
      "fig-graphique",
      vert,
      async () => {
        vu = readFileSync(premier.pngPath);
        temporaires = readdirSync(dirname(premier.pngPath)).filter((n) => n.includes(".tmp-"));
      },
    );
    expect(vu?.equals(ancien)).toBe(true);
    expect(temporaires.length).toBeGreaterThan(0);
    expect(readFileSync(second.pngPath).equals(ancien)).toBe(false);
    expect(readdirSync(dirname(second.pngPath)).filter((n) => n.includes(".tmp-"))).toEqual([]);
  }, 60_000);

  it("une clé de graphique dangereuse est refusée avant toute écriture", async () => {
    let hook = false;
    await expect(
      ecrireFichiersDepuisPng("livre-test-graphique", "../evil", Buffer.from("x"), async () => {
        hook = true;
      }),
    ).rejects.toThrow(/figKey|clé/i);
    expect(hook).toBe(false);
  }, 30_000);
});

describe("jamais de gabarit de secours en clarte-1 (PR 61, point 10)", () => {
  it("un juge qui demande « replier-sur-gabarit » retire la figure : replierSurGabarit n'est jamais appelé", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livreAvecRegle(client, "Livre sans gabarit");
    const repli = { ...(verdict(REGLE, false) as object), decision: "replier-sur-gabarit" };
    const { gateway } = passerelle((appel) =>
      appel.promptKey === "I2-concepteur-schema"
        ? { ok: true, data: lire("I2-clarte-regle.json") }
        : { ok: true, data: repli },
    );
    const { ctx: c5 } = await buildContext({ ...deps, gateway }, runId, etape("I5"));
    const r = (await runJ11Control({ ...deps, gateway }, runId, c5)) as {
      retires?: string[];
      fallbacks?: number;
    };
    expect(r.retires).toEqual([REGLE]);
    expect(r.fallbacks ?? 0).toBe(0);
    expect(await client.asset.count({ where: { bookId, source: "svg_template" } })).toBe(0);
    expect((await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } })).type).toBe(
      "schema_ecarte",
    );
    expect(await contenuDuChapitre(client, bookId, 3)).not.toContain(`{{fig:${REGLE}}}`);
  }, 180_000);
});

describe("le format du livre : taille imprimée (PR 61, point 10)", () => {
  it("au poche, le schéma RENDU garde des textes imprimés d'au moins 8 pt, dans la colonne annoncée", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const { runId, deps, etape, bookId } = await livrePret(
      client,
      "Livre poche rendu",
      "4.33x7.09",
    );
    const { gateway, appels } = passerelle(() => ({
      ok: true,
      data: lire("I2-clarte-regle.json"),
    }));
    await executeStep({ ...deps, gateway }, runId, etape("I2:visuel:1"));
    const largeur = Number(
      /colonne de (\d+(?:[.,]\d+)?) mm/.exec(appels[0]?.compiled ?? "")?.[1]?.replace(",", "."),
    );
    const { ctx: c } = await buildContext(deps, runId, etape("RENDU:visuel:1"));
    await runVisualRender(deps, runId, c, 1);
    const asset = await client.asset.findFirstOrThrow({ where: { bookId, figKey: REGLE } });
    const svg = readFileSync(asset.filePath.replace(/\.png$/, ".svg"), "utf8");
    const boite = /viewBox="0 0 ([\d.]+) ([\d.]+)" width="([\d.]+)mm"/.exec(svg);
    expect(boite).not.toBeNull();
    const echelle = Number(boite?.[3]) / Number(boite?.[1]);
    expect(Number(boite?.[3])).toBeLessThanOrEqual(largeur + 0.05);
    const tailles = [...svg.matchAll(/font-size="([\d.]+)"/g)].map((m) => Number(m[1]) * echelle);
    expect(tailles.length).toBeGreaterThan(0);
    for (const t of tailles) expect(t).toBeGreaterThanOrEqual(8 * (25.4 / 72) - 0.01);
  }, 180_000);
});
