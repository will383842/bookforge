/**
 * PURGE DES BASES DE TEST ENTRE DEUX EXÉCUTIONS (DT-50, et plus que DT-50).
 *
 * Chaque fichier d'intégration vide déjà SA base dans son `beforeAll` : l'état ne fuit pas
 * d'un fichier à l'autre. Il fuit d'une EXÉCUTION à l'autre — une base laissée dans un état
 * particulier par un run précédent est encore là au suivant, et les tests qui interrogent la
 * base par autre chose qu'une clé de leur propre run deviennent dépendants de l'histoire de
 * la machine. Trois défaillances intermittentes ont été observées le 2026-08-12 sur cette
 * cause, dont une qui m'a fait accuser à tort un correctif sans rapport.
 *
 * **Ces épreuves travaillent sur un BAC À SABLE, jamais sur les bases vivantes.** La
 * première version appelait `purgeTestDatabases()` telle quelle : elle vidait les bases des
 * autres travailleurs PENDANT qu'ils s'en servaient, et quatre fichiers sans rapport sont
 * tombés sur « Livre introuvable » — un livre créé deux lignes plus haut. Une épreuve de
 * l'outil qui efface ne peut pas s'exercer sur ce qui est en cours d'utilisation.
 *
 * Ce code EFFACE des bases de données. Ses garde-fous comptent donc plus que sa fonction, et
 * c'est ce que ce fichier éprouve en priorité : jamais la base de travail, jamais une base
 * dont le nom ne dit pas qu'elle est de test, jamais celle d'une autre suite.
 */

import { afterAll, beforeAll, describe, expect, it, type TestContext } from "vitest";
import { createPrismaClient, type PrismaClient } from "./client";
import {
  ensureTestDatabase,
  migrateTestDatabase,
  purgeTestDatabases,
  testDatabaseUrl,
} from "./testing";
import { runSeeds } from "./seed";

let socleErreur: string | undefined;
/** URL du bac à sable, hors du chemin de toute autre suite ou travailleur. */
let bacUrl: string | undefined;
let bacNom: string | undefined;

function exige(ctx: TestContext, valeur: string | undefined): string {
  if (valeur === undefined) {
    ctx.skip(socleErreur ?? "base de test indisponible");
    throw new Error("inatteignable");
  }
  return valeur;
}

/** Ouvre un client d'administration sur la base « postgres » du même serveur. */
function admin(): PrismaClient {
  const url = new URL(bacUrl!);
  url.pathname = "/postgres";
  return createPrismaClient({ url: url.toString() });
}

/** L'environnement que voit la purge quand elle vise le bac à sable, et lui seul. */
function envDuBac(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    TEST_DATABASE_URL: bacUrl,
    VITEST_POOL_ID: "",
    BOOKFORGE_TEST_SUITE: "",
  };
}

beforeAll(async () => {
  const vivante = testDatabaseUrl();
  if (!vivante) {
    socleErreur = "base de test injoignable (docker compose up -d)";
    return;
  }
  // `_bacasable` porte « test » par sa racine : le garde-fou de nommage reste satisfait.
  const racine = new URL(
    testDatabaseUrl({ ...process.env, VITEST_POOL_ID: "", BOOKFORGE_TEST_SUITE: "" })!,
  ).pathname.replace(/^\//, "");
  bacNom = `${racine}_bacasable`;
  const url = new URL(vivante);
  url.pathname = `/${bacNom}`;
  bacUrl = url.toString();

  // On monte le bac avec les helpers ordinaires, en leur désignant le bac le temps du montage.
  const avant = process.env.TEST_DATABASE_URL;
  const avantPool = process.env.VITEST_POOL_ID;
  const avantSuite = process.env.BOOKFORGE_TEST_SUITE;
  process.env.TEST_DATABASE_URL = bacUrl;
  process.env.VITEST_POOL_ID = "";
  process.env.BOOKFORGE_TEST_SUITE = "";
  try {
    if (!(await ensureTestDatabase())) {
      socleErreur = "bac à sable impossible à créer";
      bacUrl = undefined;
      return;
    }
    migrateTestDatabase();
  } catch (error) {
    socleErreur = `bac à sable indisponible : ${String(error)}`;
    bacUrl = undefined;
  } finally {
    process.env.TEST_DATABASE_URL = avant;
    process.env.VITEST_POOL_ID = avantPool;
    process.env.BOOKFORGE_TEST_SUITE = avantSuite;
  }
}, 240_000);

afterAll(async () => {
  if (bacNom === undefined || bacUrl === undefined) return;
  const client = admin();
  try {
    await client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${bacNom}"`);
  } catch {
    /* le bac survit : sans effet, il sera repris tel quel à la prochaine exécution */
  } finally {
    await client.$disconnect();
  }
});

describe("les garde-fous de la purge — ce qu'elle REFUSE d'effacer", () => {
  it("REFUSE la base de travail, même si on la lui désigne comme base de test", async () => {
    // Le pire scénario possible : un `.env` où `TEST_DATABASE_URL` pointe, par copie
    // malheureuse, sur la base qui contient les livres de Will. `testDatabaseUrl` rend déjà
    // `undefined` dans ce cas ; la purge doit alors ne RIEN faire, pas se rabattre ailleurs.
    const resultat = await purgeTestDatabases({
      DATABASE_URL: "postgresql://u:p@localhost:5432/bookforge",
      TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/bookforge",
    });
    expect(resultat.purgees).toEqual([]);
    expect(resultat.motif).toMatch(/aucune base de test/i);
  });

  it("REFUSE une base dont le nom ne contient pas « test »", async () => {
    const resultat = await purgeTestDatabases({
      DATABASE_URL: "postgresql://u:p@localhost:5432/production",
      TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/production",
    });
    expect(resultat.purgees).toEqual([]);
  });

  it("ne fait rien, sans lever, quand aucune base n'est configurée", async () => {
    const resultat = await purgeTestDatabases({ DATABASE_URL: "", TEST_DATABASE_URL: "" });
    expect(resultat.purgees).toEqual([]);
  });

  it("n'emporte JAMAIS les bases d'une autre suite, ni ne les REGARDE", async (ctx) => {
    exige(ctx, bacUrl);
    // Le suffixe de suite existe pour qu'on puisse lancer le Livre d'Or pendant que la suite
    // principale tourne. Une purge qui ratisserait tout le serveur détruirait exactement
    // l'isolation qu'il apporte — au milieu d'une exécution voisine.
    const voisine = `${bacNom}_livredor_w1`;
    const client = admin();
    try {
      try {
        await client.$executeRawUnsafe(`CREATE DATABASE "${voisine}"`);
      } catch {
        /* déjà là */
      }
      const resultat = await purgeTestDatabases(envDuBac());
      // Ni purgée, ni même écartée : le motif SQL ne la ramène pas du tout.
      expect(resultat.purgees).not.toContain(voisine);
      expect(resultat.ignorees).not.toContain(voisine);
    } finally {
      await client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${voisine}"`);
      await client.$disconnect();
    }
  }, 120_000);
});

describe("la purge elle-même", () => {
  it("VIDE les tables d'une base laissée pleine par une exécution précédente", async (ctx) => {
    exige(ctx, bacUrl);
    const bac = createPrismaClient({ url: bacUrl! });
    try {
      await runSeeds(bac);
      await bac.book.create({
        data: {
          title: "Vestige d'une exécution précédente",
          subtitle: "à effacer",
          audience: "grand-public",
          sliders: { technicite: 50, ton: 50, densite: 50, humour: 20 },
          status: "draft",
          persona: { connect: { id: (await bac.authorPersona.findFirstOrThrow()).id } },
          mold: { connect: { id: (await bac.mold.findFirstOrThrow()).id } },
        },
      });
      expect(await bac.book.count()).toBeGreaterThan(0);

      const resultat = await purgeTestDatabases(envDuBac());
      expect(resultat.purgees).toContain(bacNom);

      // LE FAIT QUI COMPTE : la base est vide, référentiels compris — chaque fichier rejoue
      // ses seeds, ce qui vérifie leur idempotence au passage.
      expect(await bac.book.count()).toBe(0);
      expect(await bac.mold.count()).toBe(0);
    } finally {
      await bac.$disconnect();
    }
  }, 120_000);

  it("ne bronche pas sur une base de test EXISTANTE mais jamais migrée", async (ctx) => {
    exige(ctx, bacUrl);
    // Un travailleur d'une exécution passée, resté sur le serveur sans jamais être migré.
    const vierge = `${bacNom}_w999`;
    const client = admin();
    try {
      try {
        await client.$executeRawUnsafe(`CREATE DATABASE "${vierge}"`);
      } catch {
        /* déjà là : c'est le cas voulu */
      }
      // Une base sans table doit être IGNORÉE, pas faire échouer la purge de toutes les
      // autres — sinon un vestige suffirait à rendre chaque exécution rouge au démarrage.
      const resultat = await purgeTestDatabases(envDuBac());
      expect(resultat.purgees).toContain(bacNom);
      expect(resultat.ignorees).toContain(vierge);
    } finally {
      await client.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${vierge}"`);
      await client.$disconnect();
    }
  }, 120_000);
});
