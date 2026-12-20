/**
 * 4a.3-B (D-195), contre une VRAIE base, passerelle simulée.
 *
 * 1. Le raccordement de `alignerChaine` (`loadRunPlanAndOptions`) : le plan figé l'emporte sur le
 *    bref relu, dans les deux sens. Retirer l'appel fait rougir ces tests.
 * 2. Le raccordement du second argument de `briefValide` (`buildContext`) : en `clarte-1`, un bref
 *    illisible arrête le livre. Retirer l'argument fait rougir ces tests.
 * 3. Un livre simulé `clarte-1` au style « d'après un livre » : la recette du profil part dans
 *    A1, A3, A4, E2, E3 et E5 ; AUCUNE demande ne contient le titre ni l'auteur du livre modèle,
 *    ni une source d'analyse du profil.
 *
 * Aucun appel payant. Sans base joignable, chaque test s'arrête par `ctx.skip` et apparaît IGNORÉ ;
 * la porte `gate.yml` exige qu'il ne le soit pas.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import {
  createLogger,
  errorMessage,
  isBookForgeError,
  narrationMechanicsSchema,
  type RunPlanStep,
} from "@bookforge/shared";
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
import { buildContext, type ExecutorDeps } from "../execute";
import { launchRun } from "../run";
import { chercherInspirations } from "./inspiration";

const log = createLogger({ name: "clarte-recette-integration", level: "error" });
const ICI = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(ICI, "..", "..", "..", "..", "packages", "llm", "fixtures", "clarte-1");
const lire = (nom: string): unknown => JSON.parse(readFileSync(join(FIXTURES, nom), "utf8"));
const TEMPLATES = new Map(loadTemplates().map((t) => [t.key, t]));

// Livre modèle INVENTÉ pour le test : aucun vrai titre, aucun vrai auteur.
const TITRE_MODELE = "Le Phare Immobile";
const AUTEUR_MODELE = "Odile Marchetin";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;
let personaId = "";
let moldId = "";

function exige<T>(ctx: TestContext, valeur: T | undefined, quoi: string): T {
  if (socleErreur !== undefined) ctx.skip(socleErreur);
  if (valeur === undefined) ctx.skip(`${quoi} indisponible`);
  return valeur as T;
}

const BREF = {
  version: 1,
  sujet: "Sauvegarder ses fichiers",
  lecteur: "Quelqu'un qui ne sait pas par où commencer",
  promesse: "Savoir en une soirée si ses fichiers sont vraiment protégés",
  style: { cle: "dialogue" },
  histoires: [],
  faits: [],
  mode: "api",
  nomAuteur: "Plume",
  biographie: { texte: "Une biographie.", versionFiche: "v1" },
};

async function livre(client: PrismaClient, titre: string, brief: object | null): Promise<string> {
  const book = await client.book.create({
    data: {
      title: titre,
      personaId,
      moldId,
      audience: "grand-public",
      sliders: { technicite: 40, ton: 55, densite: 50, humour: 25 },
      brand: "aucune",
      targetWords: 5_000,
      forcedChapters: 3,
      locales: ["fr"],
      formats: ["ebook"],
      status: "draft",
      ...(brief === null ? {} : { launchBrief: brief }),
    },
    select: { id: true },
  });
  return book.id;
}

const ETAPE: RunPlanStep = {
  key: "A4",
  dependsOn: [],
  cost: 1,
  queue: "llm",
  mechanical: false,
  humanGate: false,
};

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
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findFirstOrThrow({ where: { key: "guide" } })).id;
  } catch (error) {
    socleErreur = `socle de test indisponible : ${errorMessage(error)}`;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

describe("alignerChaine est branché dans buildContext (PR 51, point 8)", () => {
  it("livre d'avant (plan avec E8/E10) dont le bref reçoit « clarte-1 » : l'ancienne chaîne gagne", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "Livre d'avant", null);
    const { runId, plan } = await launchRun(client, { bookId });
    expect(plan.steps.map((s) => s.key)).toContain("E8");
    await client.book.update({
      where: { id: bookId },
      data: { launchBrief: { ...BREF, chaine: "clarte-1" } },
    });
    const deps: ExecutorDeps = {
      prisma: client,
      gateway: createMockGateway({ sleep: async () => {} }),
      templates: TEMPLATES,
      log,
    };
    const { ctx: contexte } = await buildContext(deps, runId, ETAPE);
    expect(contexte.options.chaine).toBeUndefined();
  });

  it("livre « clarte-1 » (plan sans E8/E10) dont le bref perd l'option : le plan gagne", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "Livre de clarté", { ...BREF, chaine: "clarte-1" });
    const { runId, plan } = await launchRun(client, { bookId });
    expect(plan.steps.map((s) => s.key)).not.toContain("E8");
    await client.book.update({ where: { id: bookId }, data: { launchBrief: { ...BREF } } });
    const deps: ExecutorDeps = {
      prisma: client,
      gateway: createMockGateway({ sleep: async () => {} }),
      templates: TEMPLATES,
      log,
    };
    const { ctx: contexte } = await buildContext(deps, runId, ETAPE);
    expect(contexte.options.chaine).toBe("clarte-1");
  });
});

describe("briefValide reçoit l'option dans buildContext (PR 51, point 7)", () => {
  it("clarte-1 + bref illisible : buildContext lève CONFIG_INVALID", async (ctx) => {
    const client = exige(ctx, prisma, "base");
    const bookId = await livre(client, "Livre au bref abîmé", { ...BREF, chaine: "clarte-1" });
    const { runId } = await launchRun(client, { bookId });
    await client.book.update({
      where: { id: bookId },
      data: { launchBrief: { ...BREF, chaine: "clarte-1", sujet: 42 } },
    });
    const deps: ExecutorDeps = {
      prisma: client,
      gateway: createMockGateway({ sleep: async () => {} }),
      templates: TEMPLATES,
      log,
    };
    let erreur: unknown;
    try {
      await buildContext(deps, runId, ETAPE);
    } catch (e) {
      erreur = e;
    }
    expect(isBookForgeError(erreur)).toBe(true);
    if (isBookForgeError(erreur)) expect(erreur.code).toBe("CONFIG_INVALID");
  });
});

describe.each(["Fable à deux mentors", "Frontal provocateur"])(
  "livre simulé « clarte-1 », style d'après un livre, profil « %s » : la recette part, aucun nom ne part",
  (nomProfil) => {
    let narrationDuProfil = "";
    let ouvertureDuProfil = "";
    let moteurDuProfil = "";
    let sourcesDuProfil: string[] = [];
    const demandes: { stepKey: string; promptKey: string; compiled: string }[] = [];
    let echecs: { stepKey: string; message: string }[] = [];
    let executees: string[] = [];

    beforeAll(async () => {
      if (prisma === undefined) return;
      const client = prisma;
      const profil = await client.narrationProfile.findFirstOrThrow({ where: { name: nomProfil } });
      const meca = narrationMechanicsSchema.parse(profil.mechanics);
      narrationDuProfil = profil.id;
      ouvertureDuProfil = meca.recette?.ouverture ?? "";
      moteurDuProfil = meca.recette?.moteur ?? "";
      sourcesDuProfil = meca.analysisSources;
      const bookId = await livre(client, "Guide de la recette", {
        ...BREF,
        chaine: "clarte-1",
        style: { cle: "dialogue", livreModele: { titre: TITRE_MODELE, auteur: AUTEUR_MODELE } },
      });
      await client.book.update({ where: { id: bookId }, data: { narrationId: narrationDuProfil } });
      const { runId } = await launchRun(client, { bookId });
      const complet = createMockGateway({
        journal: createPrismaJournal(client, () => {}),
        sleep: async () => {},
        fixtures: {
          "A4-briefs-chapitres": lire("A4-clarte-complet.json") as never,
          "J13-buzz": lire("J13-clarte-sans-e10.json") as never,
          // 6.2-B2 (D-197) : les schémas sont dessinés et jugés AVANT l'assemblage ; le livre
          // ne passe le manuscrit qu'en traversant I1 à I5, comme dans chaine.integration.test.
          "I2-concepteur-schema@I2-visuel-1": lire("I2-clarte-regle.json") as never,
          "I2-concepteur-schema@I2-visuel-2": lire("I2-clarte-cycle.json") as never,
          "I5-juge-visuel@J11-schema-regle-3-2-1-essai-1": lire("J11-clarte-accepte.json") as never,
          "I5-juge-visuel@J11-schema-cycle-de-restauration-essai-1": {
            ...(lire("J11-clarte-accepte.json") as object),
            figKey: "schema-cycle-de-restauration",
          } as never,
        },
      });
      const gateway: LlmGateway = {
        async run<T>(request: LlmRequest): Promise<LlmResult<T>> {
          demandes.push({
            stepKey: request.meta.stepKey ?? "",
            promptKey: request.promptKey,
            compiled: request.compiled,
          });
          return complet.run<T>(request);
        },
      };
      const deps: ExecutorDeps = { prisma: client, gateway, templates: TEMPLATES, log };
      const resultat = await driveRun(deps, runId, {
        maxSteps: 400,
        stopBefore: (pas) => pas.key === "I6",
      });
      executees = resultat.executed;
      echecs = resultat.failed;
    }, 300_000);

    it("aucune étape en échec, le livre va au manuscrit complet", (ctx) => {
      exige(ctx, prisma, "base");
      expect(echecs.map((e) => `${e.stepKey} → ${e.message}`)).toEqual([]);
      expect(executees).toContain("MANUSCRIT-COMPLET");
    });

    it("la recette du profil part dans A1, A3, A4, E2, E3 et E5", (ctx) => {
      exige(ctx, prisma, "base");
      expect(ouvertureDuProfil).not.toBe("");
      for (const promptKey of [
        "A1-architecte",
        "A3-bible-du-livre",
        "A4-briefs-chapitres",
        "E2-ouverture-chapitre",
        "E3-redacteur-chapitre",
        "E5-intro-magistrale",
      ]) {
        const liste = demandes.filter((d) => d.promptKey === promptKey);
        expect(liste.length, promptKey).toBeGreaterThan(0);
        for (const d of liste) {
          // E3 ne reçoit pas le champ « Ouverture » (PR 62, point 5) : on y cherche le moteur.
          const marque = promptKey === "E3-redacteur-chapitre" ? moteurDuProfil : ouvertureDuProfil;
          expect(d.compiled, `${d.stepKey} : recette`).toContain(marque);
        }
      }
    });

    it("aucune demande ne contient le titre ni l'auteur du livre modèle, ni une source d'analyse", (ctx) => {
      exige(ctx, prisma, "base");
      expect(demandes.length).toBeGreaterThan(20);
      const noms = [TITRE_MODELE, AUTEUR_MODELE, ...sourcesDuProfil];
      const verdict = chercherInspirations(
        demandes.map((d) => ({ ou: d.stepKey, texte: d.compiled })),
        noms,
      );
      expect(verdict.trouves).toEqual([]);
      expect(verdict.etat).toBe("reussi");
    });

    it("aucune demande ne dépasse la borne de son gabarit", (ctx) => {
      exige(ctx, prisma, "base");
      const trop = demandes.filter((d) => {
        const max = TEMPLATES.get(d.promptKey)?.maxChars;
        return max !== undefined && d.compiled.length > max;
      });
      expect(trop.map((d) => `${d.stepKey} ${d.compiled.length}`)).toEqual([]);
    });
  },
);
