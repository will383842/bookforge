/**
 * L'onglet Couverture d'un livre de la console (tâche 3.8g), sur les exemples partagés.
 * Serveur propre, source factice, dossier de console jetable (voir `schemas.spec.ts`).
 * Les images sont FABRIQUÉES ici : aucune vraie couverture.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { DEMANDE_EXEMPLE } from "../../apps/studio/src/lib/couverture-console/exemples-ecran";
import { faussePng, fauxJpeg } from "../../apps/studio/src/lib/couverture-console/images-test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_PORT_COUVERTURE ?? "4795";
const URL_BASE = `http://127.0.0.1:${PORT}`;
const PAGE = `${URL_BASE}/livre/ex-termine/couverture`;

let serveur: ChildProcess | undefined;
let dossier = "";

test.beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "bf-e2e-couv-"));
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
      shell: process.platform === "win32",
      env: {
        ...process.env,
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        BOOKFORGE_CONSOLE_DIR: dossier,
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
      },
    },
  );
  const fin = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(URL_BASE)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur de la couverture n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});

test.afterAll(() => {
  serveur?.kill();
  if (dossier !== "") rmSync(dossier, { recursive: true, force: true });
});

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(`console: ${m.text()}`);
  });
  return erreurs;
}

async function deposer(page: Page, nom: string, mimeType: string, buffer: Buffer): Promise<void> {
  await page.getByTestId("champ-image").setInputFiles({ name: nom, mimeType, buffer });
  await page.getByTestId("deposer-image").click();
}

test("la page répond pour un livre de la console, avec ses trois blocs", async ({ page }) => {
  const reponse = await page.goto(PAGE);
  expect(reponse?.status(), "le gabarit de livre doit savoir lire un livre de la console").toBe(
    200,
  );
  await expect(page.getByTestId("bloc-demande")).toBeVisible();
  await expect(page.getByTestId("bloc-depot")).toBeVisible();
  await expect(page.getByTestId("bloc-vues")).toBeVisible();
});

test("la demande se copie exactement, dimensions comprises", async ({ page, context }) => {
  const erreurs = surveillerConsole(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: URL_BASE });
  await page.goto(PAGE);
  await expect(page.getByTestId("cotes-demandees")).toContainText("3900 × 2850 px");
  await page.getByTestId("copier-demande").click();
  await expect(page.getByRole("status").filter({ hasText: "Demande copiée." })).toBeVisible();
  const copie = await page.evaluate(() => navigator.clipboard.readText());
  expect(copie).toBe(DEMANDE_EXEMPLE);
  expect(erreurs).toEqual([]);
});

test("un faux PNG est refusé sur ses premiers octets, avec la raison", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(
    page,
    "couverture.png",
    "image/png",
    Buffer.from("<html>pas une image</html>".repeat(40)),
  );
  await expect(page.getByTestId("image-refusee")).toContainText("ni un JPEG ni un PNG");
  await expect(page.getByTestId("image-gardee")).toHaveCount(0);
});

test("image trop petite : cotes et minimum dits", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(page, "petite.png", "image/png", faussePng(800, 600));
  await expect(page.getByTestId("image-refusee")).toContainText("800 px de large, minimum 1200 px");
});

test("mauvaise proportion : cotes reçues et attendues", async ({ page }) => {
  await page.goto(PAGE);
  await deposer(page, "carre.jpg", "image/jpeg", fauxJpeg(3900, 3900));
  const refus = page.getByTestId("image-refusee");
  await expect(refus).toContainText("3900 × 3900");
  await expect(refus).toContainText("3900 × 2850");
});

test("12 Mo acceptés : gardée sur ce PC, envoi non branché, vues face et dépliée", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PAGE);
  await deposer(page, "couverture.png", "image/png", faussePng(3900, 2850, 12 * 1024 * 1024));
  await expect(page.getByTestId("image-gardee")).toContainText(
    "Image gardée sur ce PC. L'envoi au livre n'est pas encore branché.",
  );
  await page.reload();
  await page.getByTestId("vue-depliee").click();
  await expect(page.getByTestId("image-depliee")).toBeVisible();
  await page.getByTestId("vue-face").click();
  await expect(page.getByTestId("image-face")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("couverture-1280.png") });
  expect(erreurs.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test("vues au clavier : les onglets se suivent à Tab et s'activent à Entrée", async ({ page }) => {
  await page.goto(PAGE);
  await page.getByTestId("vue-face").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("vue-depliee")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("vue-depliee")).toHaveAttribute("aria-selected", "true");
});

test("390 px : aucun défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(PAGE);
  await expect(page.getByTestId("bloc-demande")).toBeVisible();
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("couverture-390.png") });
});

test("livre sans demande : message simple", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/ex-brouillon/couverture`);
  await expect(page.getByText("La demande n'est pas encore écrite")).toBeVisible();
});
