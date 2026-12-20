/**
 * LA CHAÎNE « clarte-1 » DE BOUT EN BOUT, en simulé (4a.4-B, D-187).
 *
 * Contre une VRAIE base : l'option est écrite dans le bref du livre, relue par `optionsFromBook`
 * à chaque étape, le plan n'a ni E8 ni E10, le bloc de consignes part dans A4, E2, E3 et les
 * passes, la fiche absente est refusée puis reprise avec rappel d'échec, Z5 se compile sans E10,
 * et le livre va jusqu'au manuscrit complet sans qu'aucune demande dépasse la borne de son
 * gabarit.
 *
 * Aucun appel payant : passerelle simulée. Sans base joignable, chaque test s'arrête par
 * `ctx.skip` et apparaît IGNORÉ ; la porte `gate.yml` exige qu'il ne le soit pas.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createLogger, errorMessage } from "@bookforge/shared";
import {
  createMockGateway,
  createPrismaJournal,
  type LlmGateway,
  type LlmRequest,
  type LlmResult,
} from "@bookforge/llm";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { loadTemplates } from "@bookforge/prompts";
import { driveRun } from "../drive";
import type { ExecutorDeps } from "../execute";
import { launchRun, optionsFromBook } from "../run";

const log = createLogger({ name: "clarte-chaine-integration", level: "error" });
const ICI = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(ICI, "..", "..", "..", "..", "packages", "llm", "fixtures", "clarte-1");
const lire = (nom: string): unknown => JSON.parse(readFileSync(join(FIXTURES, nom), "utf8"));
const TEMPLATES = new Map(loadTemplates().map((t) => [t.key, t]));

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let runId: string | undefined;
let bookId: string | undefined;
let echecs: { stepKey: string; message: string }[] = [];
let executees: string[] = [];
let planCles: string[] = [];
const demandes: { stepKey: string; promptKey: string; compiled: string }[] = [];
let appelsA4 = 0;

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
    await runSeeds(prisma, { onWarning: () => {} });
    const persona = await prisma.authorPersona.findFirstOrThrow({ select: { id: true } });
    const mold = await prisma.mold.findFirstOrThrow({
      where: { key: "guide" },
      select: { id: true },
    });
    const livre = await prisma.book.create({
      data: {
        title: "Guide de clarté",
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
          chaine: "clarte-1",
        },
      },
      select: { id: true },
    });
    bookId = livre.id;
    const lance = await launchRun(prisma, { bookId: livre.id });
    runId = lance.runId;
    planCles = lance.plan.steps.map((s) => s.key);

    const client = prisma;
    const journal = createPrismaJournal(client, () => {});
    const sansFiche = createMockGateway({
      journal,
      sleep: async () => {},
      fixtures: { "A4-briefs-chapitres": lire("A4-clarte-sans-fiche.json") as never },
    });
    const complet = createMockGateway({
      journal,
      sleep: async () => {},
      fixtures: {
        "A4-briefs-chapitres": lire("A4-clarte-complet.json") as never,
        // Sans E10, la phrase-choc que le juge cite d'ordinaire n'est plus dans le texte.
        "J13-buzz": lire("J13-clarte-sans-e10.json") as never,
        // 6.2-B2 : les schémas sortent du modèle de 6.2-A (et non plus de Mermaid), le juge
        // d'image les accepte.
        "I2-concepteur-schema@I2-visuel-1": lire("I2-clarte-regle.json") as never,
        "I2-concepteur-schema@I2-visuel-2": lire("I2-clarte-cycle.json") as never,
        "I5-juge-visuel@J11-schema-regle-3-2-1-essai-1": lire("J11-clarte-accepte.json") as never,
        "I5-juge-visuel@J11-schema-cycle-de-restauration-essai-1": {
          ...(lire("J11-clarte-accepte.json") as object),
          figKey: "schema-cycle-de-restauration",
        } as never,
        // Les cinq juges de chapitre de la chaîne (5.2-B) : verdicts de jeu d'essai.
        "L12-clarte": lire("L12-clarte.json") as never,
        "H-harmonie": lire("H-harmonie.json") as never,
        "X-exactitude": lire("X-exactitude.json") as never,
        "V-voix": lire("V-voix.json") as never,
        "L-lecteur": lire("L-lecteur.json") as never,
      },
    });
    const gateway: LlmGateway = {
      async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
        demandes.push({
          stepKey: request.meta.stepKey ?? "",
          promptKey: request.promptKey,
          compiled: request.compiled,
        });
        if (request.promptKey === "A4-briefs-chapitres") {
          appelsA4 += 1;
          // Première réponse : sans aucune fiche. Elle doit être refusée, puis reprise.
          return (appelsA4 === 1 ? sansFiche : complet).run<T>(request);
        }
        return complet.run<T>(request);
      },
    };
    const deps: ExecutorDeps = { prisma: client, gateway, templates: TEMPLATES, log };
    // Le périmètre est le manuscrit complet (gate du lot 3). En `clarte-1` les schémas sont
    // dessinés et jugés AVANT l'assemblage (6.2-B2) : le livre ne passe donc le manuscrit qu'en
    // traversant I1 à I5. La couverture (I6) et la fabrication ont leurs propres tests.
    const resultat = await driveRun(deps, lance.runId, {
      maxSteps: 400,
      stopBefore: (pas) => pas.key === "I6",
    });
    executees = resultat.executed;
    echecs = resultat.failed;
  } catch (erreur) {
    socleErreur = `socle de test indisponible : ${errorMessage(erreur)}`;
  }
}, 300_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("clarte-1 : l'option traverse la base", () => {
  it("le bref porte l'option et optionsFromBook la relit", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const livre = await client.book.findUniqueOrThrow({
      where: { id: exige(ctx, bookId, "livre") },
      include: { mold: true },
    });
    expect(optionsFromBook(livre).chaine).toBe("clarte-1");
  });

  it("le plan archivé n'a ni E8 ni E10", (ctx) => {
    exige(ctx, prisma, "base");
    expect(planCles).not.toContain("E8");
    expect(planCles).not.toContain("E10");
    expect(planCles).toContain("Z5");
  });
});

describe("clarte-1 : fiche refusée, reprise, puis le livre va au bout", () => {
  it("aucune étape en échec", (ctx) => {
    exige(ctx, prisma, "base");
    expect(echecs.map((e) => `${e.stepKey} → ${e.message}`)).toEqual([]);
  });

  it("la première réponse d'A4, sans fiche, est refusée ; la reprise la cite et repart", (ctx) => {
    exige(ctx, prisma, "base");
    const appels = demandes.filter((d) => d.promptKey === "A4-briefs-chapitres");
    expect(appels.length).toBe(2);
    expect(appels[0]?.compiled).not.toContain("TA TENTATIVE PRÉCÉDENTE A ÉTÉ REFUSÉE");
    expect(appels[1]?.compiled).toContain("TA TENTATIVE PRÉCÉDENTE A ÉTÉ REFUSÉE");
    expect(appels[1]?.compiled).toContain("la fiche de clarté est absente");
  });

  it("le bloc de consignes part dans A4, E2 et E3 de chaque chapitre", (ctx) => {
    exige(ctx, prisma, "base");
    for (const promptKey of [
      "A4-briefs-chapitres",
      "E2-ouverture-chapitre",
      "E3-redacteur-chapitre",
    ]) {
      const liste = demandes.filter((d) => d.promptKey === promptKey);
      expect(liste.length, promptKey).toBeGreaterThan(0);
      for (const d of liste) expect(d.compiled, d.stepKey).toContain("CONSIGNES DE CE LIVRE");
    }
    const e3 = demandes.find((d) => d.stepKey === "E3:chapitre:1");
    expect(e3?.compiled).toContain("Pourquoi mes fichiers peuvent-ils disparaître");
  });

  it("E8 et E10 ne tournent pas ; Z5 se compile sans liste de phrases-choc", (ctx) => {
    exige(ctx, prisma, "base");
    expect(executees).not.toContain("E8");
    expect(executees).not.toContain("E10");
    const z5 = demandes.find((d) => d.stepKey === "Z5");
    expect(z5).toBeDefined();
    expect(z5?.compiled).toContain("aucune liste fournie : choisis les phrases dans le texte");
  });

  it("le livre va jusqu'au manuscrit complet", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    expect(executees).toContain("MANUSCRIT-COMPLET");
    expect(executees).toContain("DOUBLE-JURY");
    // 6.2-B2 : les schémas sont jugés avant l'assemblage, puis contrôlés après le double jury.
    expect(executees.indexOf("I5")).toBeLessThan(executees.indexOf("ASSEMBLAGE"));
    expect(executees.indexOf("DOUBLE-JURY")).toBeLessThan(executees.indexOf("CONTROLE-SCHEMAS"));
    const etats = await client.stepState.findMany({
      where: {
        runId: exige(ctx, runId, "run"),
        stepKey: { in: ["MANUSCRIT-COMPLET", "W6", "Z5"] },
      },
      select: { status: true },
    });
    expect(etats.map((e) => e.status)).toEqual(["done", "done", "done"]);
  });

  it("aucune demande ne dépasse la borne de son gabarit", (ctx) => {
    exige(ctx, prisma, "base");
    const trop = demandes.filter((d) => {
      const max = TEMPLATES.get(d.promptKey)?.maxChars;
      return max !== undefined && d.compiled.length > max;
    });
    expect(trop.map((d) => `${d.stepKey} ${d.compiled.length}`)).toEqual([]);
  });
});
