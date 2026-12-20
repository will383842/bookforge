/**
 * `creerLivre` : la fonction commune de création d'un livre (3.3-b b1, D-203 §3).
 * Sans base joignable : chaque test est IGNORÉ par `ctx.skip`, jamais vert par absence.
 */
import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { errorMessage } from "@bookforge/shared";
import { runSeeds, type PrismaClient } from "@bookforge/db";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  resetTestDatabase,
} from "@bookforge/db/testing";
import { launchRun } from "../../../apps/worker/src/run";
import {
  creerLivre,
  entreeDepuisLancement,
  optionsDepuisLancement,
  RefusCreation,
} from "./creer-livre";
import { briefDepuisLancer } from "./lancer";

let prisma: PrismaClient | undefined;
let socleErreur: string | undefined;

function exige(ctx: TestContext): PrismaClient {
  if (prisma === undefined) {
    ctx.skip(socleErreur ?? "base indisponible");
    throw new Error("inatteignable");
  }
  return prisma;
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
    prisma = undefined;
  }
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
});

const bio = { texte: "Camille écrit des guides pratiques.", versionFiche: 7 };

const lancer = (surcharge: Record<string, unknown> = {}) => ({
  version: 1,
  id: "cmd-creer-001",
  livre: "livre-creer-001",
  type: "lancer",
  titre: "Dormir mieux, pas plus",
  sousTitre: null,
  auteur: "Camille Exemple",
  sujet: "Retrouver un sommeil réparateur sans médicament",
  lecteur: "Des adultes fatigués, curieux, sans connaissance médicale",
  typeLivre: "guide",
  style: "conversation",
  histoires: ["Une nuit de février où tout a changé."],
  longueurVisee: 40000,
  formatPapier: "6x9",
  paiement: "credits_api",
  plafondCentimes: 6000,
  ...surcharge,
});

function preparer(surcharge: Record<string, unknown> = {}) {
  const r = briefDepuisLancer(lancer(surcharge), { biographie: bio });
  if (!r.ok) throw new Error(r.erreurs.join(" "));
  return r;
}

describe("creerLivre", () => {
  it("pose le livre sous l'identifiant de la console, le titre intact et la chaîne clarte-1", async (ctx) => {
    const db = exige(ctx);
    const r = preparer({ livre: "livre-ok-001", titre: "  Dormir mieux, pas plus  " });
    const cree = await db.$transaction((tx) =>
      creerLivre(tx, {
        bookId: "livre-ok-001",
        ...entreeDepuisLancement(r.options),
        brief: r.brief,
        auteur: "Camille Exemple",
      }),
    );
    expect(cree.livre).toBe("livre-ok-001");
    const livre = await db.book.findUniqueOrThrow({ where: { id: "livre-ok-001" } });
    expect(livre.title).toBe("Dormir mieux, pas plus");
    expect(livre.checkpointToc).toBe(true);
    expect(livre.bookType).toBe("guide");
    expect(livre.trimFormat).toBe("6x9");
    expect(livre.status).toBe("draft");
    const brief = livre.launchBrief as { chaine?: string; mode?: string; nomAuteur?: string };
    expect(brief.chaine).toBe("clarte-1");
    expect(brief.mode).toBe("api");
    expect(brief.nomAuteur).toBe("Camille Exemple");
  });

  it("ni la commande ni briefDepuisLancer ne portent la chaîne", () => {
    const r = preparer();
    expect((r.brief as { chaine?: string }).chaine).toBeUndefined();
  });

  it("le persona se choisit par son nom de plume, sinon le premier", async (ctx) => {
    const db = exige(ctx);
    const noms = await db.authorPersona.findMany({ where: { deletedAt: null } });
    const voulu = noms[noms.length - 1];
    if (voulu === undefined) throw new Error("aucun persona semé");
    const a = preparer({ livre: "livre-persona-a" });
    const choisi = await db.$transaction((tx) =>
      creerLivre(tx, {
        bookId: "livre-persona-a",
        options: optionsDepuisLancement(a.options),
        brief: a.brief,
        auteur: voulu.penName,
      }),
    );
    expect(choisi.persona.id).toBe(voulu.id);
    const b = preparer({ livre: "livre-persona-b" });
    const defaut = await db.$transaction((tx) =>
      creerLivre(tx, {
        bookId: "livre-persona-b",
        options: optionsDepuisLancement(b.options),
        brief: b.brief,
        auteur: "Un auteur que la base ne connaît pas",
      }),
    );
    const premier = await db.authorPersona.findFirstOrThrow({
      where: { deletedAt: null },
      orderBy: { penName: "asc" },
    });
    expect(defaut.persona.id).toBe(premier.id);
  });

  it("promesse chiffrée fausse : refus clair, aucun livre, titre jamais corrigé", async (ctx) => {
    const db = exige(ctx);
    const r = preparer({
      livre: "livre-promesse",
      titre: "47 méthodes pour dormir",
      longueurVisee: 20000,
    });
    await expect(
      db.$transaction((tx) =>
        creerLivre(tx, {
          bookId: "livre-promesse",
          options: optionsDepuisLancement(r.options),
          brief: r.brief,
          auteur: "Camille Exemple",
        }),
      ),
    ).rejects.toBeInstanceOf(RefusCreation);
    expect(await db.book.count({ where: { id: "livre-promesse" } })).toBe(0);
  });

  it("moule inconnu : refus, aucun livre", async (ctx) => {
    const db = exige(ctx);
    const r = preparer({ livre: "livre-moule" });
    await expect(
      db.$transaction((tx) =>
        creerLivre(tx, {
          bookId: "livre-moule",
          options: { ...optionsDepuisLancement(r.options), mold: "moule-qui-n-existe-pas" },
          brief: r.brief,
          auteur: "Camille Exemple",
        }),
      ),
    ).rejects.toBeInstanceOf(RefusCreation);
    expect(await db.book.count({ where: { id: "livre-moule" } })).toBe(0);
  });

  it("un livre créé par lancer a un plan avec les étapes de clarte-1", async (ctx) => {
    const db = exige(ctx);
    const r = preparer({ livre: "livre-clarte" });
    await db.$transaction((tx) =>
      creerLivre(tx, {
        bookId: "livre-clarte",
        options: optionsDepuisLancement(r.options),
        brief: r.brief,
        auteur: "Camille Exemple",
      }),
    );
    const lance = await launchRun(db, {
      bookId: "livre-clarte",
      kind: "full",
      maxCostUsd: "60.00",
    });
    const cles = lance.plan.steps.map((s) => s.key);
    // Un livre sans la chaîne n'a aucune étape de clarté : la comparaison est avec un livre ancien.
    const sansChaine = preparer({ livre: "livre-sans-chaine" });
    await db.$transaction((tx) =>
      creerLivre(tx, {
        bookId: "livre-sans-chaine",
        options: optionsDepuisLancement(sansChaine.options),
        auteur: "Camille Exemple",
      }),
    );
    const sans = await launchRun(db, { bookId: "livre-sans-chaine", kind: "full" });
    const clesSans = sans.plan.steps.map((s) => s.key);
    // clarte-1 retire les étapes E8 et E10 ; la chaîne d'avant les garde.
    expect(cles).not.toContain("E8");
    expect(cles).not.toContain("E10");
    expect(clesSans).toContain("E8");
    expect(clesSans).toContain("E10");
  });
});
