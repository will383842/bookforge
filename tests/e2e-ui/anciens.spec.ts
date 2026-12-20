/**
 * 3.8k — Anciens livres en lecture seule (D-178). Serveur DÉDIÉ sur le port 4803, relancé pour
 * chaque situation : base éteinte, base vide, ancien livre complet.
 *
 * Preuves : l'écran répond dans les trois cas ; l'ancien lancement est fermé (plus de bouton,
 * ancien formulaire redirigé) ; un export déjà produit se télécharge ; et le NOMBRE DE LIGNES
 * de chaque table est identique avant et après tout le parcours en lecture. Seules exceptions
 * (D-178) : arrêter, mettre en pause, restaurer et l'import de couverture.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import {
  createTestClient,
  ensureTestDatabase,
  migrateTestDatabase,
  testDatabaseUrl,
} from "@bookforge/db/testing";
import type { PrismaClient } from "@bookforge/db";
import { lireScene, PORT_WS_TESTS } from "./scene";
import { clientDeScene } from "./fixture";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_ANCIENS ?? "4803";
const URL_SERVEUR = `http://127.0.0.1:${PORT}`;
const scene = lireScene();

let serveur: ChildProcess | undefined;

async function demarrer(env: Record<string, string>): Promise<void> {
  serveur = spawn(
    "pnpm",
    [
      "--filter",
      "@bookforge/studio",
      "exec",
      "next",
      "start",
      "--port",
      PORT,
      "--hostname",
      "127.0.0.1",
    ],
    {
      cwd: RACINE,
      stdio: "ignore",
      detached: true,
      env: {
        ...process.env,
        NODE_ENV: "production",
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        REDIS_URL: "redis://127.0.0.1:1",
        BOOKFORGE_WS_PORT: PORT_WS_TESTS,
        ...env,
      },
    },
  );
  const fin = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(URL_SERVEUR)).status > 0) return;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur des anciens livres n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function arreter(): Promise<void> {
  if (serveur?.pid !== undefined) {
    try {
      process.kill(-serveur.pid);
    } catch {
      serveur.kill();
    }
  }
  serveur = undefined;
  await new Promise((r) => setTimeout(r, 1000));
}

function surveiller(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}

/** Nombre de lignes de CHAQUE table du schéma public. */
async function compter(prisma: PrismaClient): Promise<Record<string, number>> {
  const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  );
  const comptes: Record<string, number> = {};
  for (const { tablename } of tables) {
    const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
      `SELECT count(*)::bigint AS n FROM "${tablename.replace(/"/g, '""')}"`,
    );
    comptes[tablename] = Number(r[0]?.n ?? 0);
  }
  return comptes;
}

test.use({ baseURL: URL_SERVEUR, viewport: { width: 1280, height: 800 } });

test.describe("base éteinte", () => {
  test.beforeAll(async () => {
    await demarrer({ DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x" });
  });
  test.afterAll(arreter);

  test("message simple ; le reste de la console marche ; aucune erreur brute", async ({ page }) => {
    const erreurs = surveiller(page);
    await page.goto("/anciens");
    const msg = page.getByTestId("base-eteinte");
    await expect(msg).toBeVisible();
    await expect(msg).toContainText("ne répond pas");
    const texte = await page.locator("body").innerText();
    expect(texte).not.toMatch(
      /ECONNREFUSED|prisma|127\.0\.0\.1|postgresql:|Invalid `|node_modules/i,
    );
    await expect(page.getByTestId("navigation-principale")).toBeVisible();
    // Mes livres (source d'exemples) répond malgré la base éteinte.
    await page.goto("/");
    await expect(page.getByTestId("entree-anciens-livres")).toBeVisible();
    await page.getByTestId("entree-anciens-livres").click();
    await expect(page).toHaveURL(/\/anciens$/);
    await page.goto("/nouveau");
    await expect(page.getByTestId("navigation-principale")).toBeVisible();
    expect(erreurs.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
  });

  test("l'ancien formulaire est fermé : redirigé vers l'assistant", async ({ page }) => {
    await page.goto("/nouveau/ancien");
    await expect(page).toHaveURL(/\/nouveau$/);
  });
});

test.describe("base vide", () => {
  const sauvegarde = process.env.BOOKFORGE_TEST_SUITE;
  let urlVide = "";
  let prisma: PrismaClient | undefined;

  test.beforeAll(async () => {
    // Base à part, migrée et laissée VIDE (aucun seed). L'étiquette de suite change le temps
    // de la préparer, puis est remise : elle est lue dans le processus de tous les tests.
    process.env.BOOKFORGE_TEST_SUITE = "uianciensvide";
    try {
      await ensureTestDatabase();
      migrateTestDatabase();
      urlVide = testDatabaseUrl() ?? "";
      prisma = createTestClient();
    } finally {
      if (sauvegarde === undefined) delete process.env.BOOKFORGE_TEST_SUITE;
      else process.env.BOOKFORGE_TEST_SUITE = sauvegarde;
    }
    expect(urlVide).toContain("uianciensvide");
    await demarrer({ DATABASE_URL: urlVide });
  });
  test.afterAll(async () => {
    await arreter();
    await prisma?.$disconnect();
  });

  test("« Aucun ancien livre », aucune écriture, aucune erreur", async ({ page }) => {
    const erreurs = surveiller(page);
    const avant = await compter(prisma as PrismaClient);
    await page.goto("/anciens");
    await expect(page.getByText("Aucun ancien livre").first()).toBeVisible();
    await expect(page.getByTestId("note-lecture-seule")).toBeVisible();
    await expect(page.getByTestId("base-eteinte")).toHaveCount(0);
    await page.goto("/?vue=anciens");
    await expect(page).toHaveURL(/\/anciens$/);
    expect(erreurs).toEqual([]);
    expect(await compter(prisma as PrismaClient)).toEqual(avant);
  });
});

test.describe("gestes permis sur un ancien livre", () => {
  const racineDonnees = mkdtempSync(join(tmpdir(), "bookforge-anciens-gestes-"));
  const prisma = clientDeScene();

  test.beforeAll(async () => {
    await demarrer({ DATABASE_URL: testDatabaseUrl() ?? "", BOOKFORGE_HOME: racineDonnees });
  });
  test.afterAll(async () => {
    await arreter();
    await prisma.$disconnect();
  });

  test("pause si l'écriture tourne, arrêt aussi en pause, jamais de reprise ; restaurer", async ({
    page,
  }) => {
    const erreurs = surveiller(page);
    const run = await prisma.pipelineRun.findUniqueOrThrow({ where: { id: scene.runId } });
    const livre = await prisma.book.findUniqueOrThrow({ where: { id: scene.bookId } });
    try {
      // En pause : « Arrêter » seul, et il pose bien la commande.
      const arretsEnPause = await prisma.commandQueue.count({ where: { command: "cancel-run" } });
      await prisma.pipelineRun.update({
        where: { id: scene.runId },
        data: { status: "paused_user" },
      });
      await page.goto(`/run/${scene.runId}`);
      await expect(page.getByTestId("bouton-pause")).toHaveCount(0);
      await expect(page.getByTestId("bouton-reprise")).toHaveCount(0);
      await page.getByTestId("bouton-arret").click();
      await page.getByTestId("bouton-arret-confirme").click();
      await expect(page.getByTestId("resultat-commande")).toContainText(/arrêt demandé/i);
      expect(await prisma.commandQueue.count({ where: { command: "cancel-run" } })).toBe(
        arretsEnPause + 1,
      );

      // Écriture terminée : aucun des trois boutons.
      await prisma.pipelineRun.update({
        where: { id: scene.runId },
        data: { status: "cancelled" },
      });
      await page.goto(`/run/${scene.runId}`);
      for (const id of ["bouton-pause", "bouton-arret", "bouton-reprise"]) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }

      // Écriture en cours : « Mettre en pause » et « Arrêter », pas « Reprendre ».
      await prisma.pipelineRun.update({ where: { id: scene.runId }, data: { status: "running" } });
      await page.goto(`/run/${scene.runId}`);
      await expect(page.getByTestId("bouton-pause")).toBeVisible();
      await expect(page.getByTestId("bouton-arret")).toBeVisible();
      await expect(page.getByTestId("bouton-reprise")).toHaveCount(0);

      const reprisesAvant = await prisma.commandQueue.count({ where: { command: "resume-run" } });
      const avant = await prisma.commandQueue.count({ where: { command: "pause-run" } });
      await page.getByTestId("bouton-pause").click();
      await expect(page.getByTestId("resultat-commande")).toContainText(/pause demandée/i);
      expect(await prisma.commandQueue.count({ where: { command: "pause-run" } })).toBe(avant + 1);

      const avantArret = await prisma.commandQueue.count({ where: { command: "cancel-run" } });
      await page.getByTestId("bouton-arret").click();
      await page.getByTestId("bouton-arret-confirme").click();
      await expect(page.getByTestId("resultat-commande")).toContainText(/arrêt demandé/i);
      expect(await prisma.commandQueue.count({ where: { command: "cancel-run" } })).toBe(
        avantArret + 1,
      );
      expect(await prisma.commandQueue.count({ where: { command: "resume-run" } })).toBe(
        reprisesAvant,
      );

      // Livre archivé : l'import de couverture est masqué, et refusé par le serveur même si la
      // page était déjà ouverte avant l'archivage.
      await page.goto(`/livre/${scene.bookId}/couverture`);
      const png = Buffer.alloc(64);
      png.writeUInt32BE(0x89504e47, 0);
      png.writeUInt32BE(3000, 16);
      png.writeUInt32BE(4500, 20);
      await page
        .getByTestId("champ-fond")
        .first()
        .setInputFiles({ name: "fond.png", mimeType: "image/png", buffer: png });
      const imagesAvant = await prisma.asset.count();
      await prisma.book.update({ where: { id: scene.bookId }, data: { deletedAt: new Date() } });
      await page.getByTestId("bouton-importer-fond").first().click();
      await expect(page.getByTestId("erreur-import-fond").first()).toContainText(/archivé/);
      expect(await prisma.asset.count()).toBe(imagesAvant);
      await page.goto(`/livre/${scene.bookId}/couverture`);
      await expect(page.getByTestId("couverture-archivee").first()).toBeVisible();
      await expect(page.getByTestId("champ-fond")).toHaveCount(0);

      // Restaurer un livre archivé : le seul geste de la corbeille.
      await page.goto(`/livre/${scene.bookId}`);
      await page.getByTestId("restaurer-livre").click();
      await expect(page.getByText("Livre restauré.")).toBeVisible();
      expect(
        (await prisma.book.findUniqueOrThrow({ where: { id: scene.bookId } })).deletedAt,
      ).toBeNull();
      // Un livre qui n'est pas archivé n'offre ni « archiver » ni « restaurer ».
      await page.goto(`/livre/${scene.bookId}`);
      await expect(page.getByTestId("restaurer-livre")).toHaveCount(0);
      await expect(page.getByTestId("archiver-livre")).toHaveCount(0);
      expect(erreurs.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
    } finally {
      await prisma.commandQueue.deleteMany({
        where: { command: { in: ["pause-run", "cancel-run"] } },
      });
      await prisma.pipelineRun.update({ where: { id: scene.runId }, data: { status: run.status } });
      await prisma.book.update({
        where: { id: scene.bookId },
        data: { deletedAt: livre.deletedAt },
      });
    }
  });
});

test.describe("ancien livre complet", () => {
  const racineDonnees = mkdtempSync(join(tmpdir(), "bookforge-anciens-"));
  const octets = Buffer.from("%PDF-1.4\n% fichier d'essai déjà exporté\n%%EOF\n");
  const prisma = clientDeScene();

  test.beforeAll(async () => {
    // Un export déjà produit : le fichier existe sous la racine de données du serveur d'essai.
    mkdirSync(join(racineDonnees, "exports", "1.0-fr"), { recursive: true });
    writeFileSync(join(racineDonnees, "exports", "1.0-fr", "sauvegarder-interieur.pdf"), octets);
    await demarrer({
      DATABASE_URL: testDatabaseUrl() ?? "",
      BOOKFORGE_HOME: racineDonnees,
    });
  });
  test.afterAll(async () => {
    await arreter();
    await prisma.$disconnect();
  });

  test("lecture complète, export téléchargeable, aucun bouton d'écriture, lignes identiques", async ({
    page,
  }) => {
    const erreurs = surveiller(page);
    const avant = await compter(prisma);
    expect(Object.values(avant).reduce((a, b) => a + b, 0)).toBeGreaterThan(20);

    // La liste : lecture seule, le livre de la scène est là.
    await page.goto("/anciens");
    await expect(page.getByTestId("note-lecture-seule")).toBeVisible();
    await expect(page.getByTestId("grille-livres")).toContainText("Sauvegarder ses fichiers");

    // Chaque écran de l'ancien livre se lit… et n'offre aucun geste d'écriture.
    for (const onglet of [
      "",
      "/checkpoint",
      "/qualite",
      "/faits",
      "/editions",
      "/mises-a-jour",
      "/exports",
      "/visuels",
    ]) {
      const r = await page.goto(`/livre/${scene.bookId}${onglet}`);
      expect(r?.status(), onglet).toBeLessThan(400);
      await expect(page.getByTestId("navigation-principale")).toBeVisible();
      await expect(page.locator("form button[type=submit]"), onglet).toHaveCount(0);
      await expect(page.locator("textarea, input[type=file]"), onglet).toHaveCount(0);
    }
    const r = await page.goto(`/run/${scene.runId}`);
    expect(r?.status()).toBeLessThan(400);
    await expect(page.locator("form button[type=submit]")).toHaveCount(0);

    // L'ancien formulaire de lancement n'existe plus.
    await page.goto("/nouveau/ancien");
    await expect(page).toHaveURL(/\/nouveau$/);

    // Un fichier déjà exporté reste téléchargeable, octet pour octet.
    await page.goto(`/livre/${scene.bookId}/exports`);
    const lien = page.locator('[data-testid="telecharger-export"][href*="interieur.pdf"]');
    await expect(lien).toBeVisible();
    const [telechargement] = await Promise.all([page.waitForEvent("download"), lien.click()]);
    expect(telechargement.suggestedFilename()).toMatch(/\.pdf$/);
    const href = await lien.getAttribute("href");
    expect(href).not.toBeNull();
    const reponse = await page.request.get(href as string);
    expect(reponse.status()).toBe(200);
    expect(Buffer.from(await reponse.body()).equals(octets)).toBe(true);

    // Aucune erreur de console, et RIEN n'a été écrit dans aucune table.
    expect(erreurs.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
    expect(await compter(prisma)).toEqual(avant);
  });

  test("390 px : pas de défilement horizontal ; captures", async ({ page }) => {
    await page.goto("/anciens");
    await page.screenshot({ path: "test-results/anciens-1280.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/anciens");
    const ecart = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(ecart).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "test-results/anciens-390.png", fullPage: true });
  });
});
