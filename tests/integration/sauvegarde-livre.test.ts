/**
 * LA SAUVEGARDE AUTOMATIQUE ET L'ENVELOPPE DE DÉPENSE contre une vraie base (tâche 3.2-b, D-194).
 * Tests écrits AVANT le code. Aucun appel payant, aucun réseau : le dépôt est en mémoire, mais
 * le dump, l'archive, la restauration et la garde d'argent sont les vrais.
 *
 * Le dump passe par `docker compose exec` quand le contrôle complet le permet ; sinon (poste sans
 * Docker) par un `pg_dump`/`psql` de la machine, vers la même base de test. Sans l'un ni l'autre,
 * chaque test est IGNORÉ avec sa raison : la porte de `gate.yml` exige qu'il ne le soit pas.
 *
 * Prouvé : coupure après l'appel + restauration + plafond toujours respecté ; deux coupures de
 * suite = deux provisions ; sauvegarde pendant une écriture = restauration cohérente ; dernière
 * archive abîmée = la précédente ; envoi coupé = aucune ancienne supprimée ; quatrième dépôt =
 * trois restent plus la finale ; l'attente d'une sauvegarde se fait hors transaction.
 */
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { ErreurGarde, nanoVersDecimal, type GardeDepense } from "@bookforge/llm";
import { createPaths, errorMessage, type BookForgePaths } from "@bookforge/shared";
import {
  DepotMemoire,
  executer,
  runSeeds,
  type BackupOptions,
  type PrismaClient,
  type RunCommand,
} from "@bookforge/db";
import {
  createTestClient,
  dbPackageRoot,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
  testDatabaseUrl,
} from "@bookforge/db/testing";
import {
  ajouterProvisions,
  creerGardeDepense,
  depenseIncertaine,
  depenseTotaleNano,
} from "../../apps/worker/src/garde-depense";
import {
  ENVELOPPE_SAUVEGARDE_NANO,
  creerSauvegardeLivre,
  lireReprise,
  livreDejaCommence,
  sortiesDeReprise,
  type SauvegardeLivre,
} from "../../scripts/lib/ecrire-livre";

const REPO_ROOT = resolve(dbPackageRoot(), "..", "..");
const COMMIT = "a".repeat(40);
const D = 1_000_000_000n;

let prisma: PrismaClient | undefined;
let paths: BookForgePaths | undefined;
let racine: string | undefined;
let execDump: RunCommand | undefined;
let indisponible: string | undefined;
let compteur = 0;
let personaId = "";
let moldId = "";

/** Un `pg_dump`/`psql` de la machine à la place de `docker compose exec` (poste sans Docker). */
function execHote(url: string): RunCommand {
  const u = new URL(url);
  const reseau = ["--host", u.hostname, "--port", u.port || "5432"];
  return (commande, args, options) => {
    if (commande !== "docker") return executer(commande, args, options);
    const i = args.findIndex((a) => a === "pg_dump" || a === "psql");
    return executer(args[i]!, [...reseau, ...args.slice(i + 1)], options);
  };
}

function sonde(commande: string, args: string[]): boolean {
  try {
    return spawnSync(commande, args, { stdio: "ignore", timeout: 20_000 }).status === 0;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  const url = testDatabaseUrl();
  if (!url) {
    indisponible = "aucune base de test configurée (TEST_DATABASE_URL / DATABASE_URL).";
    return;
  }
  if (!(await ensureTestDatabase())) {
    indisponible = "base de test injoignable (docker compose up -d)";
    return;
  }
  try {
    migrateTestDatabase();
    prisma = createTestClient();
    await resetTestDatabase(prisma);
    await runSeeds(prisma, { onWarning: () => {} });
    personaId = (await prisma.authorPersona.findFirstOrThrow()).id;
    moldId = (await prisma.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
  } catch (erreur) {
    indisponible = `socle de test indisponible : ${errorMessage(erreur)}`;
    prisma = undefined;
    return;
  }
  const docker = sonde("docker", ["compose", "exec", "-T", "postgres", "true"]);
  if (docker) execDump = executer;
  else if (sonde("pg_dump", ["--version"]) && sonde("psql", ["--version"]))
    execDump = execHote(url);
  else indisponible = "ni « docker compose » ni pg_dump/psql : pas de dump possible.";
  racine = await mkdtemp(join(tmpdir(), "bookforge-sauvegarde-livre-"));
  paths = createPaths(racine);
  paths.ensureBaseDirs();
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
  if (racine) await rm(racine, { recursive: true, force: true });
});

function pret(ctx: TestContext): { db: PrismaClient; options: BackupOptions } {
  if (indisponible !== undefined) ctx.skip(indisponible);
  const url = testDatabaseUrl();
  if (!prisma || !paths || !url || !execDump) throw new Error("socle non monté");
  return { db: prisma, options: { paths, databaseUrl: url, repoRoot: REPO_ROOT, exec: execDump } };
}

/**
 * Un livre dans une base propre : l'archive d'un livre exige que la base ne contienne que lui.
 * Chaque test repart donc d'une base vidée puis réensemencée.
 */
async function livreEtRun(db: PrismaClient, plafond: string | null = "10.00") {
  await resetTestDatabase(db);
  await runSeeds(db, { onWarning: () => {} });
  personaId = (await db.authorPersona.findFirstOrThrow()).id;
  moldId = (await db.mold.findUniqueOrThrow({ where: { key: "guide" } })).id;
  compteur += 1;
  const book = await db.book.create({
    data: {
      id: `livre-sauvegarde-${compteur}`,
      title: `Livre sauvegarde n°${compteur}`,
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
      launchBrief: { mode: "api" },
    },
  });
  const run = await db.pipelineRun.create({
    data: {
      bookId: book.id,
      kind: "full",
      scope: {},
      plan: { steps: [] },
      status: "running",
      ...(plafond === null ? {} : { maxCostUsd: plafond }),
    },
  });
  return { livre: book.id, runId: run.id };
}

/** Un « appel payé » : réserve puis solde. Rend ce qui a été réellement dépensé. */
async function payer(garde: GardeDepense, runId: string, reserve: bigint, cout: bigint) {
  const id = await garde.reserver({
    runId,
    stepKey: "E3:chapitre:1",
    promptKey: "E3-test",
    compte: "A",
    model: "claude-sonnet-5-5",
    montantMax: reserve,
  });
  await garde.solder(id, {
    cout,
    jetons: {
      inputTokens: 1,
      outputTokens: 1,
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
    } as never,
    recherchesWeb: 0,
    dureeMs: 1,
  });
  return cout;
}

/** La machine est perdue : plus aucune donnée dans la base (le dépôt, lui, survit). */
async function perdreLaMachine(db: PrismaClient): Promise<void> {
  await resetTestDatabase(db);
}

function glue(
  db: PrismaClient,
  options: BackupOptions,
  livre: string,
  passage: number,
  depot: DepotMemoire,
  extra: Partial<Parameters<typeof creerSauvegardeLivre>[0]> = {},
): SauvegardeLivre & { notees: bigint[] } {
  const notees: bigint[] = [];
  const s = creerSauvegardeLivre({
    prisma: db,
    livre,
    passage,
    commit: COMMIT,
    depot,
    options,
    paiement: async () => "api",
    noterSauvegarde: (n) => notees.push(n),
    attendre: async () => {},
    ...extra,
  });
  return Object.assign(s, { notees });
}

describe("sauvegarde automatique : coupure, restauration, plafond", () => {
  it("coupure APRÈS l'appel : la restauration ne perd pas de plafond (la provision couvre la dépense perdue)", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "10.00");
    const depot = new DepotMemoire();

    // Passage 1 : livre tout neuf → Release et première sauvegarde AVANT le premier appel.
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect((await depot.lister(livre)).length).toBe(1);
    expect(depot.ouvertures(livre)).toHaveLength(1);
    const garde1 = creerGardeDepense(db, { bookId: livre });
    const reellementDepense = await payer(garde1, runId, 3n * D, 3n * D);

    // La machine meurt AVANT toute nouvelle sauvegarde : les 3 $ ne sont plus nulle part.
    await perdreLaMachine(db);

    // Passage 2 : reprise.
    const p2 = glue(db, options, livre, 2, depot);
    const reprise = await p2.reprendre({ dejaCommence: true });
    expect(reprise.provisions).toBe(1);
    // La base restaurée ignore les 3 $ mais porte la provision : le connu couvre le réel.
    const connu = await depenseTotaleNano(db, livre);
    expect(connu).toBe(ENVELOPPE_SAUVEGARDE_NANO);
    expect(connu >= reellementDepense).toBe(true);
    expect(await depenseIncertaine(db, livre)).toBe(ENVELOPPE_SAUVEGARDE_NANO);

    // Le plafond (10 $) tient : 6 $ connus + 5 $ = refus ; 6 $ connus + 3 $ = passe.
    const garde2 = creerGardeDepense(db, { bookId: livre });
    const refus = await garde2
      .reserver({
        runId,
        stepKey: "E3:chapitre:2",
        promptKey: "E3-test",
        compte: "A",
        model: "claude-sonnet-5-5",
        montantMax: 5n * D,
      })
      .catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(ErreurGarde);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    await expect(payer(garde2, runId, 3n * D, 3n * D)).resolves.toBe(3n * D);
  }, 240_000);

  it("deux coupures de suite = deux provisions, jamais deux fois la même", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir(); // passage 1 : ouvre, puis meurt
    await perdreLaMachine(db);

    const p2 = glue(db, options, livre, 2, depot);
    expect((await p2.reprendre({ dejaCommence: true })).provisions).toBe(1);
    await p2.ouvrir(); // passage 2 : ouvre, puis meurt aussi
    await perdreLaMachine(db);

    const p3 = glue(db, options, livre, 3, depot);
    expect((await p3.reprendre({ dejaCommence: true })).provisions).toBe(1);
    // Deux ouvertures non fermées de suite : deux provisions de 6 $ dans la base.
    expect(await depenseIncertaine(db, livre)).toBe(2n * ENVELOPPE_SAUVEGARDE_NANO);
    const lignes = await db.llmCall.count({ where: { outcome: "provision" } });
    expect(lignes).toBe(2);
  }, 300_000);

  it("une provision n'est ajoutée qu'une fois par ouverture", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const ouvertures = [
      { sauvegarde: "sauvegarde-x-2026-12-19T100000-p1.tar.gz", passage: 1, fermee: false },
    ];
    expect(await ajouterProvisions(db, livre, ouvertures)).toBe(1);
    expect(await ajouterProvisions(db, livre, ouvertures)).toBe(0);
    const ligne = await db.llmCall.findFirstOrThrow({ where: { outcome: "provision", runId } });
    expect(ligne.costUsd).toBeNull();
    expect(ligne.reservedUsd?.toString()).toBe("6");
    expect(ligne.request).toBe("");
  });

  it("un passage qui finit proprement ferme son ouverture : plus de provision", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect(await p1.sauvegarderFin({ finale: false, propre: true })).toBe(true);
    expect((await depot.listerOuvertures(livre)).every((o) => o.fermee)).toBe(true);
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    expect((await p2.reprendre({ dejaCommence: true })).provisions).toBe(0);
  }, 240_000);

  it("une fin NON propre (appel en vol) ne ferme rien : si la fin est illisible, la provision revient", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect(await p1.sauvegarderFin({ finale: false, propre: false })).toBe(true);
    expect((await depot.listerOuvertures(livre)).some((o) => !o.fermee)).toBe(true);
  }, 240_000);

  it("dernière archive abîmée = la précédente est utilisée, et son ouverture est provisionnée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir(); // B1 + ouverture (B1, 1)
    expect(await p1.sauvegarderFin({ finale: false, propre: false })).toBe(true); // B2, non fermée
    const [recente, ancienne] = await depot.lister(livre);
    expect(ancienne).toBeDefined();

    // B2 est abîmée au téléchargement.
    const abimee = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "telecharger") {
          return async (l: string, nom: string, dest: string) => {
            if (nom === recente!.nom) return writeFile(dest, "pas une archive");
            return cible.telecharger(l, nom, dest);
          };
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, abimee);
    const reprise = await p2.reprendre({ dejaCommence: true });
    expect(reprise.nom).toBe(ancienne!.nom);
    expect(reprise.avertissements.length).toBeGreaterThan(0);
    // Les ouvertures (B1, 1) et (B2, 1) sont sur des archives présentes, de la restaurée à la plus
    // récente : une provision chacune (PR 63, 2e passage, point 3).
    expect(reprise.provisions).toBe(2);
  }, 300_000);

  it("aucune archive valide alors que le livre a commencé : arrêt, jamais un départ de zéro", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir();
    await perdreLaMachine(db);
    depot.pannes.corrompreTelechargement = true;
    await expect(
      glue(db, options, livre, 2, depot).reprendre({ dejaCommence: true }),
    ).rejects.toThrow();
  }, 240_000);

  it("forfait : rien ne se paie, donc aucune provision", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot, { paiement: async () => "forfait" }).ouvrir();
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot, { paiement: async () => "forfait" });
    expect((await p2.reprendre({ dejaCommence: true })).provisions).toBe(0);
  }, 240_000);
});

describe("sauvegarde automatique : dépôt", () => {
  it("livre tout neuf : la marque d'ouverture est posée AVANT l'envoi de la première sauvegarde (PR 63, 2e passage, point 1)", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db);
    const depot = new DepotMemoire();
    const ordre: string[] = [];
    const espion = new Proxy(depot, {
      get(cible, cle, recepteur) {
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        if (typeof v !== "function") return v;
        return (...a: unknown[]) => {
          if (cle === "deposer" || cle === "marquerOuverture") ordre.push(String(cle));
          return (v as (...x: unknown[]) => unknown).apply(cible, a);
        };
      },
    }) as DepotMemoire;
    await glue(db, options, livre, 1, espion).ouvrir();
    expect(ordre).toEqual(["marquerOuverture", "deposer"]);
  }, 240_000);

  it("la marque d'ouverture échoue : l'ouverture échoue, donc aucun appel ne peut partir", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db);
    const depot = new DepotMemoire();
    const casse = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "marquerOuverture") return async () => Promise.reject(new Error("réseau"));
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    await expect(glue(db, options, livre, 1, casse).ouvrir()).rejects.toThrow();
  }, 240_000);

  it("envoi coupé : aucune ancienne sauvegarde n'est supprimée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db);
    const depot = new DepotMemoire();
    const p = glue(db, options, livre, 1, depot);
    await p.ouvrir();
    for (let i = 0; i < 2; i += 1)
      expect(await p.sauvegarderFin({ finale: false, propre: false })).toBe(true);
    const avant = (await depot.lister(livre)).map((s) => s.nom);
    expect(avant).toHaveLength(3);
    depot.pannes.deposer = true;
    expect(await p.sauvegarderFin({ finale: false, propre: false })).toBe(false);
    expect((await depot.lister(livre)).map((s) => s.nom)).toEqual(avant);
  }, 300_000);

  it("quatrième dépôt : trois ordinaires restent, plus la finale, qui n'est jamais supprimée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db);
    const depot = new DepotMemoire();
    const p = glue(db, options, livre, 1, depot);
    await p.ouvrir();
    expect(await p.sauvegarderFin({ finale: true, propre: true })).toBe(true);
    for (let i = 0; i < 3; i += 1)
      expect(await p.sauvegarderFin({ finale: false, propre: false })).toBe(true);
    const liste = await depot.lister(livre);
    expect(liste.filter((s) => !s.finale)).toHaveLength(3);
    expect(liste.filter((s) => s.finale)).toHaveLength(1);
  }, 400_000);

  it("sauvegarde pendant une écriture : la restauration est cohérente (aucune ligne à moitié écrite)", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "1000.00");
    const depot = new DepotMemoire();
    const p = glue(db, options, livre, 1, depot);
    await p.ouvrir();
    const garde = creerGardeDepense(db, { bookId: livre });
    let continuer = true;
    const ecrivain = (async () => {
      while (continuer) await payer(garde, runId, 2n * D, 1n * D);
    })();
    const sauvee = await p.sauvegarderFin({ finale: false, propre: false });
    continuer = false;
    await ecrivain;
    expect(sauvee).toBe(true);
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const lignes = await db.llmCall.findMany({ where: { reservedUsd: { not: null } } });
    for (const l of lignes.filter((x) => x.outcome !== "provision")) {
      // `reservee` = pas de coût ; `soldee` = un coût : jamais l'un sans l'autre.
      expect(l.outcome === "soldee" ? l.costUsd !== null : l.costUsd === null).toBe(true);
    }
  }, 300_000);
});

describe("enveloppe de dépense : 6 $ depuis la dernière sauvegarde vérifiée", () => {
  const demande = (runId: string, montantMax: bigint) => ({
    runId,
    stepKey: "E3:chapitre:1",
    promptKey: "E3-test",
    compte: "A",
    model: "claude-sonnet-5-5",
    montantMax,
  });

  it("au-delà de 6 $, la garde demande une sauvegarde, attend HORS transaction, puis continue", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    let demandes = 0;
    let verrouLibre = false;
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: {
        demander: async () => {
          demandes += 1;
          // Pendant l'attente, le verrou du livre doit être LIBRE (sinon tout le livre se bloque).
          await db.$transaction(
            async (tx) => {
              await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${livre} FOR UPDATE NOWAIT`;
              verrouLibre = true;
            },
            { timeout: 5_000 },
          );
          garde.noterSauvegarde(await depenseTotaleNano(db, livre));
          return true;
        },
      },
    });
    garde.noterSauvegarde(0n);
    await payer(garde, runId, 4n * D, 4n * D);
    expect(demandes).toBe(0);
    // 4 $ depuis la sauvegarde + 3 $ = 7 $ > 6 $ : sauvegarde d'abord.
    await payer(garde, runId, 3n * D, 3n * D);
    expect(demandes).toBe(1);
    expect(verrouLibre).toBe(true);
    expect(await depenseTotaleNano(db, livre)).toBe(7n * D);
  });

  it("sauvegarde impossible : aucun appel, aucune réserve écrite (`reserve_impossible`)", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: { demander: async () => false },
    });
    garde.noterSauvegarde(0n);
    await payer(garde, runId, 4n * D, 4n * D);
    const refus = await garde.reserver(demande(runId, 3n * D)).catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(ErreurGarde);
    expect((refus as ErreurGarde).motifGarde).toBe("reserve_impossible");
    expect(garde.dernierRefus).toBe("reserve_impossible");
    expect(await depenseTotaleNano(db, livre)).toBe(4n * D);
  });

  it("une seule réserve plus grande que l'enveloppe passe, après UNE sauvegarde faite avant l'appel (PR 63, point 7)", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    let demandes = 0;
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: {
        demander: async () => {
          demandes += 1;
          return true;
        },
      },
    });
    garde.noterSauvegarde(0n);
    await expect(garde.reserver(demande(runId, 8n * D))).resolves.toEqual(expect.any(String));
    expect(demandes).toBe(1);
  });

  it("le plafond du run passe avant l'enveloppe : plafond atteint = refus `plafond`, sans sauvegarde", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "5.00");
    let demandes = 0;
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: {
        demander: async () => {
          demandes += 1;
          return true;
        },
      },
    });
    garde.noterSauvegarde(0n);
    const refus = await garde.reserver(demande(runId, 7n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
    expect(demandes).toBe(0);
  });

  it("une provision compte dans le plafond, comme une réserve", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "10.00");
    await db.llmCall.create({
      data: {
        runId,
        promptKey: "provision",
        model: "provision",
        request: "",
        response: "",
        durationMs: 0,
        mode: "api",
        outcome: "provision",
        reservedUsd: nanoVersDecimal(ENVELOPPE_SAUVEGARDE_NANO),
      },
    });
    expect(await depenseTotaleNano(db, livre)).toBe(ENVELOPPE_SAUVEGARDE_NANO);
    const garde = creerGardeDepense(db, { bookId: livre });
    const refus = await garde.reserver(demande(runId, 5n * D)).catch((e: unknown) => e);
    expect((refus as ErreurGarde).motifGarde).toBe("plafond");
  });
});

/**
 * PR 63, point 1 : CHAQUE sauvegarde porte sa marque d'ouverture. Avant, une seule marque était
 * posée (sur l'archive de départ) : après une coupure survenue APRÈS une sauvegarde périodique ou
 * celle de l'enveloppe, la marque était « plus ancienne que l'archive restaurée » et la dépense
 * perdue n'était pas provisionnée (jusqu'à 6 $ oubliés). Chaque test montre la dépense RÉELLE et la
 * dépense CONNUE après la coupure.
 */
describe("PR 63 point 1 : une marque d'ouverture sur chaque sauvegarde", () => {
  it("coupure APRÈS une sauvegarde périodique : la dépense connue couvre la dépense réelle", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    const garde = creerGardeDepense(db, { bookId: livre });
    let reel = await payer(garde, runId, 3n * D, 3n * D);
    expect(await p1.sauvegardeur.demander()).toBe(true); // sauvegarde périodique : connaît 3 $
    reel += await payer(garde, runId, 2n * D, 2n * D); // 2 $ de plus, jamais sauvegardés
    expect(reel).toBe(5n * D);

    await perdreLaMachine(db); // coupure
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const connue = await depenseTotaleNano(db, livre);
    // L'archive restaurée connaît 3 $ ; la provision couvre ce qui a pu être dépensé depuis.
    expect(connue).toBe(3n * D + ENVELOPPE_SAUVEGARDE_NANO);
    expect(connue >= reel).toBe(true);
  }, 300_000);

  it("coupure APRÈS la sauvegarde de l'enveloppe : la dépense connue couvre la dépense réelle", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const lien: { garde?: ReturnType<typeof creerGardeDepense> } = {};
    const p1 = glue(db, options, livre, 1, depot, {
      noterSauvegarde: (n) => lien.garde?.noterSauvegarde(n),
    });
    const garde = (lien.garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: { demander: () => p1.sauvegardeur.demander() },
    }));
    await p1.ouvrir();
    let reel = await payer(garde, runId, 4n * D, 4n * D);
    // 4 $ + 3 $ > 6 $ : la garde sauvegarde d'abord (l'archive connaît 4 $), puis l'appel part.
    reel += await payer(garde, runId, 3n * D, 3n * D);
    expect(reel).toBe(7n * D);
    expect((await depot.lister(livre)).length).toBe(2); // départ + enveloppe

    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const connue = await depenseTotaleNano(db, livre);
    expect(connue).toBe(4n * D + ENVELOPPE_SAUVEGARDE_NANO);
    expect(connue >= reel).toBe(true);
  }, 300_000);

  it("marque impossible = sauvegarde en échec, rien envoyé, et la restauration couvre la dépense réelle", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    let marques = 0;
    const casse = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "marquerOuverture") {
          return async (...a: [string, string, number]) => {
            marques += 1;
            if (marques > 1) throw new Error("réseau");
            return cible.marquerOuverture(...a);
          };
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    const p1 = glue(db, options, livre, 1, casse);
    await p1.ouvrir();
    const avant = p1.notees.length;
    const garde = creerGardeDepense(db, { bookId: livre });
    let reel = await payer(garde, runId, 3n * D, 3n * D);
    expect(await p1.sauvegardeur.demander()).toBe(false);
    expect(p1.notees.length).toBe(avant);
    expect((await depot.lister(livre)).length).toBe(1); // pas d'envoi sans marque
    reel += await payer(garde, runId, 2n * D, 2n * D);

    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const connue = await depenseTotaleNano(db, livre);
    expect(connue >= reel).toBe(true);
  }, 300_000);

  it("la fin propre ferme TOUTES les marques du passage", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect(await p1.sauvegardeur.demander()).toBe(true);
    expect((await depot.listerOuvertures(livre)).filter((o) => !o.fermee).length).toBe(2);
    expect(await p1.sauvegarderFin({ finale: false, propre: true })).toBe(true);
    expect((await depot.listerOuvertures(livre)).every((o) => o.fermee)).toBe(true);
  }, 240_000);

  it("archive récente illisible : une provision par archive présente et marquée, de la restaurée (comprise) à la plus récente", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect(await p1.sauvegardeur.demander()).toBe(true);
    expect(await p1.sauvegardeur.demander()).toBe(true);
    const [recente] = await depot.lister(livre);
    const abimee = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "telecharger") {
          return async (l: string, nom: string, dest: string) =>
            nom === recente!.nom
              ? writeFile(dest, "pas une archive")
              : cible.telecharger(l, nom, dest);
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, abimee);
    // Retour de S3 (illisible) à S2 : les marques de S2 et de S3 valent DEUX provisions.
    expect((await p2.reprendre({ dejaCommence: true })).provisions).toBe(2);
    expect(await depenseIncertaine(db, livre)).toBe(2n * ENVELOPPE_SAUVEGARDE_NANO);
  }, 300_000);
});

/**
 * PR 63, point 2 : la reprise transmet la BONNE archive. L'étape « Reprendre » dépose parfois une
 * archive de plus (S2, qui porte les provisions) mais disait « S1 » à l'étape d'écriture. Test en
 * deux processus : le premier écrit ses sorties (`sortiesDeReprise`), le second les relit comme
 * `livre.yml` les lui passe (`REPRISE`, `COMMIT_LIVRE`, `lireReprise`).
 */
describe("PR 63 point 2 : la reprise transmet la bonne archive", () => {
  /** Ce que l'étape « Reprendre » écrit dans GITHUB_OUTPUT, relu comme le fait l'étape suivante. */
  function relire(sorties: string) {
    const env: Record<string, string> = {};
    for (const ligne of sorties.split("\n")) {
      const i = ligne.indexOf("=");
      if (i > 0) env[ligne.slice(0, i).toUpperCase()] = ligne.slice(i + 1);
    }
    const r = lireReprise(env);
    if (!r.ok) throw new Error(r.raison);
    return r;
  }

  it("deux coupures de suite : l'archive transmise est la plus récente, la provision est comptée à chaque coupure", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();

    // Passage 1 : ouvre, dépense 3 $, la machine meurt.
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    let reel = await payer(creerGardeDepense(db, { bookId: livre }), runId, 3n * D, 3n * D);
    await perdreLaMachine(db);

    // Passage 2, processus « reprendre » : restaure S1, provisionne, dépose S2.
    const reprise2 = glue(db, options, livre, 2, depot);
    const r2 = await reprise2.reprendre({ dejaCommence: true });
    expect(r2.provisions).toBe(1);
    const recente2 = (await depot.lister(livre))[0]!.nom;
    expect(recente2).not.toBe(r2.nom); // S2 existe et n'est pas S1
    const lue2 = relire(sortiesDeReprise(r2, reprise2.commitDuLivre(), reprise2.derniere));
    expect(lue2.derniere).toBe(recente2);

    // Passage 2, processus « écrire » : repart de ce que la reprise a transmis, dépense 2 $, meurt.
    const ecrire2 = glue(db, options, livre, 2, depot, {
      derniere: lue2.derniere,
      commitEnregistre: lue2.commitLivre,
    });
    await ecrire2.ouvrir();
    reel += await payer(creerGardeDepense(db, { bookId: livre }), runId, 2n * D, 2n * D);
    await perdreLaMachine(db);

    // Passage 3 : la provision de la coupure 1 est dans S2 ; celle de la coupure 2 s'y ajoute.
    const reprise3 = glue(db, options, livre, 3, depot);
    const r3 = await reprise3.reprendre({ dejaCommence: true });
    expect(r3.provisions).toBe(1);
    const lue3 = relire(sortiesDeReprise(r3, reprise3.commitDuLivre(), reprise3.derniere));
    expect(lue3.derniere).toBe((await depot.lister(livre))[0]!.nom);
    // Dépense réelle : 5 $ (3 + 2). Connue : deux provisions de 6 $ (une par coupure).
    const connue = await depenseTotaleNano(db, livre);
    expect(reel).toBe(5n * D);
    expect(connue).toBe(2n * ENVELOPPE_SAUVEGARDE_NANO);
    expect(connue >= reel).toBe(true);
  }, 400_000);
});

describe("PR 63 point 3 : un refus conservé est dans l'archive", () => {
  it("ouvrir({ etatNouveau }) dépose une archive fraîche, même si la dernière est déjà marquée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect((await depot.lister(livre)).length).toBe(1);
    // Le refus d'une demande est écrit dans la ligne de file : l'archive doit le contenir.
    await p1.ouvrir({ etatNouveau: true });
    expect((await depot.lister(livre)).length).toBe(2);
    await p1.ouvrir(); // sans état nouveau : rien de plus
    expect((await depot.lister(livre)).length).toBe(2);
  }, 240_000);
});

/**
 * PR 63, point 7 : une réserve UNIQUE de plus de 6 $ est sauvegardée APRÈS son écriture et AVANT
 * l'appel : l'archive la connaît. Sans cela, une seule grosse réserve passait sans archive et une
 * coupure ensuite oubliait toute la dépense au-delà de la provision de 6 $.
 */
describe("PR 63 point 7 : une grosse réserve unique est sauvegardée avant l'appel", () => {
  function monter(db: PrismaClient, options: BackupOptions, livre: string, depot: DepotMemoire) {
    const lien: { garde?: ReturnType<typeof creerGardeDepense> } = {};
    const p1 = glue(db, options, livre, 1, depot, {
      noterSauvegarde: (n) => lien.garde?.noterSauvegarde(n),
    });
    const garde = (lien.garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: { demander: () => p1.sauvegardeur.demander() },
    }));
    return { p1, garde };
  }

  it("coupure après une réserve unique de 8 $ : la dépense connue couvre la dépense réelle", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const { p1, garde } = monter(db, options, livre, depot);
    await p1.ouvrir();
    const archivesAvant = (await depot.lister(livre)).length;
    const reel = await payer(garde, runId, 8n * D, 8n * D);
    // Une archive de plus, déposée entre la réserve et l'appel.
    expect((await depot.lister(livre)).length).toBe(archivesAvant + 1);

    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const connue = await depenseTotaleNano(db, livre);
    // L'archive connaît la réserve de 8 $ ; la provision de 6 $ s'y ajoute.
    expect(reel).toBe(8n * D);
    expect(connue).toBe(8n * D + ENVELOPPE_SAUVEGARDE_NANO);
    expect(connue >= reel).toBe(true);
  }, 300_000);

  it("sauvegarde impossible : la réserve est rendue, aucun appel, rien de dépensé", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: { demander: async () => false },
    });
    garde.noterSauvegarde(0n);
    const refus = await garde
      .reserver({
        runId,
        stepKey: "E3:chapitre:1",
        promptKey: "E3-test",
        compte: "A",
        model: "claude-sonnet-5-5",
        montantMax: 8n * D,
      })
      .catch((e: unknown) => e);
    expect(refus).toBeInstanceOf(ErreurGarde);
    expect((refus as ErreurGarde).motifGarde).toBe("reserve_impossible");
    expect(await depenseTotaleNano(db, livre)).toBe(0n);
  });

  it("une réserve de 6 $ ou moins ne déclenche aucune sauvegarde", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    let demandes = 0;
    const garde = creerGardeDepense(db, {
      bookId: livre,
      sauvegarde: {
        demander: async () => {
          demandes += 1;
          return true;
        },
      },
    });
    garde.noterSauvegarde(0n);
    await payer(garde, runId, 6n * D, 6n * D);
    expect(demandes).toBe(0);
  });
});

describe("PR 63 point 8 : une ancienne archive non effacée n'est qu'un avertissement", () => {
  it("la suppression échoue : la sauvegarde qui vient de réussir reste réussie", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const casse = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "supprimer") return async () => Promise.reject(new Error("réseau"));
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    const avertissements: string[] = [];
    const p1 = glue(db, options, livre, 1, casse, { avertir: (m) => avertissements.push(m) });
    await p1.ouvrir();
    for (let i = 0; i < 3; i += 1) expect(await p1.sauvegardeur.demander()).toBe(true);
    // Quatre archives ordinaires : la plus ancienne devait partir, la suppression a échoué.
    expect((await depot.lister(livre)).length).toBe(4);
    expect(avertissements.some((m) => /ancienne/i.test(m))).toBe(true);
    expect(avertissements.join(" ")).not.toContain("réseau");
    expect(p1.sauvegardeur.echecsDeSuite).toBe(0);
    expect(p1.notees.length).toBe(4);
  }, 300_000);
});

describe("PR 63 point 9 : « livre déjà commencé » se lit dans la base ou les archives", () => {
  it("un livre sans dépense ni archive est neuf, même après le passage 1", async (ctx) => {
    const { db } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    expect(await livreDejaCommence(db, livre, { passage: 1, archives: 0 })).toBe(false);
    // Un passage de relais (2 et plus) a forcément un passé : sans archive, la reprise s'arrête.
    expect(await livreDejaCommence(db, livre, { passage: 2, archives: 0 })).toBe(true);
  });

  it("une dépense dans la base : le livre est commencé, même au passage 1", async (ctx) => {
    const { db } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    await payer(creerGardeDepense(db, { bookId: livre }), runId, 1n * D, 1n * D);
    expect(await livreDejaCommence(db, livre, { passage: 1, archives: 0 })).toBe(true);
  });

  it("une archive : le livre est commencé", async (ctx) => {
    const { db } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    expect(await livreDejaCommence(db, livre, { passage: 1, archives: 1 })).toBe(true);
  });

  it("passage 1, dépense dans la base, aucune archive : la reprise s'arrête, jamais « livre tout neuf »", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    await payer(creerGardeDepense(db, { bookId: livre }), runId, 1n * D, 1n * D);
    const depot = new DepotMemoire();
    // Sans `dejaCommence` : lu dans la base et les archives, comme le fait le script.
    await expect(glue(db, options, livre, 1, depot).reprendre({})).rejects.toThrow();
  }, 240_000);
});

/**
 * PR 63, deuxième passage, point 1 : la marque est posée AVANT l'envoi de l'archive. Principe :
 * après une coupure, l'argent connu n'est jamais inférieur à l'argent dépensé. Chaque test va
 * JUSQU'À la restauration et compare l'argent réel à l'argent connu.
 */
describe("PR 63 (2e passage) point 1 : la marque précède l'envoi", () => {
  type Pannes = {
    /** `deposer` réussit, puis la machine « meurt » avant la fin de la sauvegarde. */
    mortApresEnvoi?: () => boolean;
    /** La marque d'ouverture est refusée (compte les appels, refuse selon la fonction). */
    marqueRefusee?: (appel: number) => boolean;
    /** Le retéléchargement de contrôle échoue. */
    relectureImpossible?: () => boolean;
  };
  function avecPannes(depot: DepotMemoire, pannes: Pannes): DepotMemoire {
    let marques = 0;
    return new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "marquerOuverture") {
          return async (...a: [string, string, number]) => {
            marques += 1;
            if (pannes.marqueRefusee?.(marques)) throw new Error("réseau (marque)");
            return cible.marquerOuverture(...a);
          };
        }
        if (cle === "deposer") {
          return async (...a: Parameters<DepotMemoire["deposer"]>) => {
            const r = await cible.deposer(...a);
            if (pannes.mortApresEnvoi?.()) throw new Error("la machine meurt");
            return r;
          };
        }
        if (cle === "telecharger") {
          return async (l: string, nom: string, dest: string) => {
            if (pannes.relectureImpossible?.()) throw new Error("réseau (relecture)");
            return cible.telecharger(l, nom, dest);
          };
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
  }

  /** Ouvre, dépense 3 $, tente une sauvegarde (en panne), dépense 2 $, perd la machine, reprend. */
  async function scenario(db: PrismaClient, options: BackupOptions, pannes: Pannes) {
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    let actif = false;
    const casse = avecPannes(depot, {
      mortApresEnvoi: () => actif && (pannes.mortApresEnvoi?.() ?? false),
      marqueRefusee: (n) => actif && (pannes.marqueRefusee?.(n) ?? false),
      relectureImpossible: () => actif && (pannes.relectureImpossible?.() ?? false),
    });
    const p1 = glue(db, options, livre, 1, casse);
    await p1.ouvrir();
    const garde = creerGardeDepense(db, { bookId: livre });
    let reel = await payer(garde, runId, 3n * D, 3n * D);
    actif = true;
    const reussie = await p1.sauvegardeur.demander();
    actif = false;
    reel += await payer(garde, runId, 2n * D, 2n * D);
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    const connue = await depenseTotaleNano(db, livre);
    return { reel, connue, reussie, depot, livre };
  }

  it("la machine meurt entre l'envoi et la fin : l'archive restaurable porte sa marque", async (ctx) => {
    const { db, options } = pret(ctx);
    const r = await scenario(db, options, { mortApresEnvoi: () => true });
    expect(r.reussie).toBe(false);
    expect(r.reel).toBe(5n * D);
    expect(r.connue >= r.reel).toBe(true);
  }, 300_000);

  it("la marque est refusée une fois : la sauvegarde échoue, et la reprise couvre la dépense", async (ctx) => {
    const { db, options } = pret(ctx);
    const r = await scenario(db, options, { marqueRefusee: () => true });
    expect(r.reussie).toBe(false);
    expect(r.reel).toBe(5n * D);
    expect(r.connue >= r.reel).toBe(true);
  }, 300_000);

  it("la relecture est impossible une fois : l'archive envoyée est marquée, la reprise couvre la dépense", async (ctx) => {
    const { db, options } = pret(ctx);
    let une = true;
    const r = await scenario(db, options, {
      relectureImpossible: () => {
        const v = une;
        une = false;
        return v;
      },
    });
    expect(r.reussie).toBe(false);
    expect(r.reel).toBe(5n * D);
    expect(r.connue >= r.reel).toBe(true);
  }, 300_000);

  it("une marque sans archive reste ignorée : l'envoi échoue après la marque, aucune provision en trop", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const sansEnvoi = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "deposer") return async () => Promise.reject(new Error("envoi coupé"));
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    // Départ normal (sur le dépôt sain), puis une sauvegarde dont l'envoi échoue après sa marque.
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    await p1.sauvegarderFin({ finale: false, propre: true }); // ferme toutes les marques
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, sansEnvoi);
    await p2.reprendre({ dejaCommence: true });
    expect(await p2.sauvegardeur.demander()).toBe(false);
    expect((await depot.listerOuvertures(livre)).some((o) => o.passage === 2 && !o.fermee)).toBe(
      true,
    );
    await perdreLaMachine(db);
    const p3 = glue(db, options, livre, 3, depot);
    // La marque du passage 2 vise une archive absente : elle est ignorée.
    expect((await p3.reprendre({ dejaCommence: true })).provisions).toBe(0);
  }, 300_000);
});

/**
 * PR 63, deuxième passage, point 2 : la base de l'enveloppe n'est jamais plus haute que ce que
 * l'archive contient. Un appel soldé entre la mesure et la copie de la base ferait noter 5 $ pour
 * une archive qui n'en contient que 1 $ : l'enveloppe croirait avoir 4 $ de moins à rattraper.
 */
describe("PR 63 (2e passage) point 2 : la base de l'enveloppe suit le plus petit des deux montants", () => {
  it("réserve de 5 $ soldée à 1 $ pendant la copie : la base notée est 1 $, ce que l'archive contient", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const garde = creerGardeDepense(db, { bookId: livre });
    let aSolder: string | null = null;
    let soldee = false;
    const exec: RunCommand = async (commande, args, o) => {
      if (aSolder !== null && !soldee && args.includes("pg_dump")) {
        soldee = true; // l'appel est soldé APRÈS la mesure, AVANT la copie
        await garde.solder(aSolder, {
          cout: 1n * D,
          jetons: {
            inputTokens: 1,
            outputTokens: 1,
            cacheCreationTokens: 0,
            cacheReadTokens: 0,
          } as never,
          recherchesWeb: 0,
          dureeMs: 1,
        });
      }
      return options.exec!(commande, args, o);
    };
    const p1 = glue(db, options, livre, 1, depot, {
      options: { ...options, exec },
    });
    await p1.ouvrir();
    aSolder = await garde.reserver({
      runId,
      stepKey: "E3:chapitre:1",
      promptKey: "E3-test",
      compte: "A",
      model: "claude-sonnet-5-5",
      montantMax: 5n * D,
    });
    expect(await p1.sauvegardeur.demander()).toBe(true);
    expect(soldee).toBe(true);
    const notee = p1.notees.at(-1)!;
    // Ce que l'archive contient vraiment (forfait : aucune provision ajoutée à la restauration).
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot, { paiement: async () => "forfait" });
    await p2.reprendre({ dejaCommence: true });
    const contenu = await depenseTotaleNano(db, livre);
    expect(contenu).toBe(1n * D);
    expect(notee <= contenu).toBe(true);
  }, 300_000);
});

/**
 * PR 63, deuxième passage, point 4 : une reprise qui ne lance AUCUN appel payant ferme ses marques,
 * même si elle sort sans fin « propre » ; sinon dix reprises vides épuisent 60 $ fictifs. La preuve
 * est le compteur de la garde (réservations faites par ce processus) ; dans le doute, la marque
 * reste ouverte.
 */
describe("PR 63 (2e passage) point 4 : reprise sans aucun appel payant", () => {
  it("cinq reprises vides après une coupure = une seule provision", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    await payer(creerGardeDepense(db, { bookId: livre }), runId, 3n * D, 3n * D);
    await perdreLaMachine(db); // coupure

    for (let n = 2; n <= 6; n += 1) {
      // Étape « Reprendre », puis étape « Écrire » qui sort sans fin propre et sans appel.
      const rep = glue(db, options, livre, n, depot);
      await rep.reprendre({ dejaCommence: true });
      const gardeVide = creerGardeDepense(db, { bookId: livre });
      const ecr = glue(db, options, livre, n, depot, {
        derniere: rep.derniere,
        commitEnregistre: rep.commitDuLivre(),
        appelsLances: () => gardeVide.appelsLances(),
      });
      await ecr.ouvrir();
      expect(await ecr.sauvegarderFin({ finale: false, propre: false })).toBe(true);
      await perdreLaMachine(db); // le job suivant repart d'une base vide
    }
    const dernier = glue(db, options, livre, 7, depot);
    await dernier.reprendre({ dejaCommence: true });
    expect(await depenseIncertaine(db, livre)).toBe(ENVELOPPE_SAUVEGARDE_NANO);
    // Dépense réelle 3 $ (perdue avec la coupure), connue : la provision unique de 6 $.
    expect(await depenseTotaleNano(db, livre)).toBe(ENVELOPPE_SAUVEGARDE_NANO);
  }, 600_000);

  it("un appel lancé : les marques restent ouvertes, la coupure suivante est provisionnée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const garde = creerGardeDepense(db, { bookId: livre });
    const p1 = glue(db, options, livre, 1, depot, { appelsLances: () => garde.appelsLances() });
    await p1.ouvrir();
    const reel = await payer(garde, runId, 3n * D, 3n * D);
    expect(await p1.sauvegarderFin({ finale: false, propre: false })).toBe(true);
    expect((await depot.listerOuvertures(livre)).some((o) => !o.fermee)).toBe(true);
    await perdreLaMachine(db);
    const p2 = glue(db, options, livre, 2, depot);
    await p2.reprendre({ dejaCommence: true });
    expect((await depenseTotaleNano(db, livre)) >= reel).toBe(true);
    expect(await depenseIncertaine(db, livre)).toBeGreaterThan(0n);
  }, 300_000);

  it("compteur inconnu : dans le doute, les marques restent ouvertes", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    expect(await p1.sauvegarderFin({ finale: false, propre: false })).toBe(true);
    expect((await depot.listerOuvertures(livre)).some((o) => !o.fermee)).toBe(true);
  }, 240_000);
});

describe("PR 63, finitions M1 : les provisions ne s'empilent pas quand l'écriture sort avant `ouvrir`", () => {
  it("5 $ réels, une coupure, puis 11 relances sorties avant `ouvrir` : les provisions restent constantes", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    const reel = await payer(creerGardeDepense(db, { bookId: livre }), runId, 5n * D, 5n * D);
    await perdreLaMachine(db);

    for (let passage = 2; passage <= 12; passage += 1) {
      const reprise = glue(db, options, livre, passage, depot);
      const r = await reprise.reprendre({ dejaCommence: true });
      // La première relance provisionne la coupure (6 $) ; les 10 suivantes n'ajoutent rien.
      expect(r.provisions).toBe(passage === 2 ? 1 : 0);
      const connue = await depenseTotaleNano(db, livre);
      expect(connue).toBe(ENVELOPPE_SAUVEGARDE_NANO);
      expect(connue >= reel).toBe(true);
      await perdreLaMachine(db); // l'écriture sort avant `ouvrir`, la machine est perdue
    }
  }, 900_000);

  it("relances avec le MÊME numéro de passage : les provisions ne s'empilent pas non plus", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir();
    await payer(creerGardeDepense(db, { bookId: livre }), runId, 5n * D, 5n * D);
    await perdreLaMachine(db);
    for (let i = 0; i < 4; i += 1) {
      await glue(db, options, livre, 2, depot).reprendre({ dejaCommence: true });
      expect(await depenseTotaleNano(db, livre)).toBe(ENVELOPPE_SAUVEGARDE_NANO);
      await perdreLaMachine(db);
    }
  }, 600_000);

  it("une relance qui écrit puis est coupée reste couverte (fermer les marques de la reprise ne retire rien)", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir();
    let reel = await payer(creerGardeDepense(db, { bookId: livre }), runId, 5n * D, 5n * D);
    await perdreLaMachine(db);

    // Deux relances sorties avant `ouvrir`.
    for (const passage of [2, 3]) {
      await glue(db, options, livre, passage, depot).reprendre({ dejaCommence: true });
      await perdreLaMachine(db);
    }
    // Une relance qui va jusqu'au bout de `ouvrir`, dépense 4 $, et est coupée.
    const reprise = glue(db, options, livre, 4, depot);
    await reprise.reprendre({ dejaCommence: true });
    const ecrire = glue(db, options, livre, 4, depot, {
      derniere: reprise.derniere,
      commitEnregistre: reprise.commitDuLivre(),
    });
    await ecrire.ouvrir();
    reel += await payer(creerGardeDepense(db, { bookId: livre }), runId, 4n * D, 4n * D);
    await perdreLaMachine(db);

    const suite = glue(db, options, livre, 5, depot);
    expect((await suite.reprendre({ dejaCommence: true })).provisions).toBe(1);
    const connue = await depenseTotaleNano(db, livre);
    expect(connue).toBe(2n * ENVELOPPE_SAUVEGARDE_NANO);
    expect(connue >= reel).toBe(true);
  }, 600_000);

  it("`ouvrir` dépose une archive fraîche et marquée après une reprise dont la marque a été fermée (même processus)", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir();
    await perdreLaMachine(db);
    const g = glue(db, options, livre, 2, depot);
    await g.reprendre({ dejaCommence: true });
    const avant = (await depot.lister(livre)).length;
    await g.ouvrir();
    expect((await depot.lister(livre)).length).toBe(avant + 1);
    const recente = (await depot.lister(livre))[0]!.nom;
    const marque = (await depot.listerOuvertures(livre)).find(
      (o) => o.sauvegarde === recente && o.passage === 2,
    );
    expect(marque?.fermee).toBe(false);
  }, 300_000);
});

describe("PR 63, finitions point 4 : reprise à vide, jamais de marque fermée sans preuve", () => {
  function espion(depot: DepotMemoire, regle: { echecDepot: boolean; mortApres: boolean }) {
    const fermetures: string[] = [];
    const proxy = new Proxy(depot, {
      get(cible, cle, recepteur) {
        if (cle === "fermerOuverture") {
          return async (...a: [string, string, number]) => {
            fermetures.push(a[1]);
            return cible.fermerOuverture(...a);
          };
        }
        if (cle === "deposer") {
          return async (...a: Parameters<DepotMemoire["deposer"]>) => {
            if (regle.echecDepot) throw new Error("envoi coupé");
            const r = await cible.deposer(...a);
            if (regle.mortApres) throw new Error("la machine meurt");
            return r;
          };
        }
        const v = Reflect.get(cible, cle, recepteur) as unknown;
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(cible) : v;
      },
    }) as DepotMemoire;
    return { proxy, fermetures };
  }

  async function coupure(ctx: TestContext) {
    const { db, options } = pret(ctx);
    const { livre, runId } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    await glue(db, options, livre, 1, depot).ouvrir();
    await payer(creerGardeDepense(db, { bookId: livre }), runId, 5n * D, 5n * D);
    await perdreLaMachine(db);
    return { db, options, livre, depot };
  }

  it("la sauvegarde des provisions échoue : aucune marque n'est fermée", async (ctx) => {
    const { db, options, livre, depot } = await coupure(ctx);
    const regle = { echecDepot: true, mortApres: false };
    const { proxy, fermetures } = espion(depot, regle);
    const r = await glue(db, options, livre, 2, proxy).reprendre({ dejaCommence: true });
    expect(r.provisions).toBe(1);
    expect(fermetures).toEqual([]);
    expect((await depot.listerOuvertures(livre)).every((o) => !o.fermee)).toBe(true);
  }, 300_000);

  it("l'envoi réussit mais le processus meurt avant la confirmation : la marque reste ouverte", async (ctx) => {
    const { db, options, livre, depot } = await coupure(ctx);
    const { proxy, fermetures } = espion(depot, { echecDepot: false, mortApres: true });
    await glue(db, options, livre, 2, proxy).reprendre({ dejaCommence: true });
    expect(fermetures).toEqual([]);
    expect((await depot.listerOuvertures(livre)).some((o) => !o.fermee)).toBe(true);
  }, 300_000);

  it("reprise sans provision (livre déjà fermé proprement) : aucune fermeture n'est tentée", async (ctx) => {
    const { db, options } = pret(ctx);
    const { livre } = await livreEtRun(db, "100.00");
    const depot = new DepotMemoire();
    const p1 = glue(db, options, livre, 1, depot);
    await p1.ouvrir();
    await p1.sauvegarderFin({ finale: false, propre: true });
    await perdreLaMachine(db);
    const { proxy, fermetures } = espion(depot, { echecDepot: false, mortApres: false });
    const r = await glue(db, options, livre, 2, proxy).reprendre({ dejaCommence: true });
    expect(r.provisions).toBe(0);
    expect(fermetures).toEqual([]);
  }, 300_000);
});
