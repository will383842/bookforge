/**
 * L'onglet Schémas d'un livre de la console (tâche 3.8g), sur les exemples partagés.
 *
 * Le test lance SON serveur (comme `coque.spec.ts`) à partir de la build de la suite, avec la
 * source factice `BOOKFORGE_CONSOLE_SOURCE=exemples` (autorisée en production seulement avec
 * `BOOKFORGE_E2E=1`) et un dossier de console jetable. Aucun réseau, aucun jeton.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { termine } from "../../packages/shared/src/console/exemples";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_PORT_SCHEMAS ?? "4800";
const URL_BASE = `http://127.0.0.1:${PORT}`;
const LIVRE = "ex-termine";
const SCHEMA = "sch-001";

let serveur: ChildProcess | undefined;
let dossier = "";

test.beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "bf-e2e-schemas-"));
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
    if (Date.now() > fin) throw new Error("Le serveur des schémas n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});

test.afterAll(() => {
  serveur?.kill();
  if (dossier !== "")
    rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** Les erreurs de la console du navigateur : chaque parcours doit finir sans aucune. */
function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(`console: ${m.text()}`);
  });
  return erreurs;
}

test("la page répond pour un livre de la console", async ({ page }) => {
  const reponse = await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  expect(reponse?.status(), "le gabarit de livre doit savoir lire un livre de la console").toBe(
    200,
  );
  await expect(page.getByTestId("grille-schemas")).toBeVisible();
});

test("vignettes affichées par <img>, jamais insérées dans la page", async ({ page }) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  const image = page.getByTestId(`image-${SCHEMA}`);
  await expect(image).toBeVisible();
  expect(await image.evaluate((n) => n.tagName)).toBe("IMG");
  await expect(image).toHaveAttribute("src", new RegExp(`${SCHEMA}$`));
  // Le dessin du schéma (viewBox 400×260) ne figure pas dans le DOM de la page.
  await expect(page.locator('main svg[viewBox="0 0 400 260"]')).toHaveCount(0);
  await expect(page.getByTestId(`schema-${SCHEMA}`)).toContainText("Prêt");
  await page.screenshot({ path: test.info().outputPath("schemas-1280.png") });
  expect(erreurs).toEqual([]);
});

test("agrandissement : souris, clavier, Échap", async ({ page }) => {
  const erreurs = surveillerConsole(page);
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await page.getByTestId(`agrandir-${SCHEMA}`).focus();
  await page.keyboard.press("Enter");
  const fenetre = page.getByTestId("schema-agrandi");
  await expect(fenetre).toBeVisible();
  await expect(fenetre.getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fenetre).toBeHidden();
  await page.getByTestId(`agrandir-${SCHEMA}`).click();
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole("button", { name: "Fermer" }).click();
  await expect(fenetre).toBeHidden();
  expect(erreurs).toEqual([]);
});

test("vue noir et blanc : bascule annoncée et image sans couleur", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  const bascule = page.getByTestId("bascule-noir-blanc");
  await expect(bascule).toHaveAttribute("aria-pressed", "false");
  await bascule.click();
  await expect(bascule).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId(`image-${SCHEMA}`)).toHaveCSS("filter", /grayscale\(1\)/);
  await bascule.click();
  await expect(page.getByTestId(`image-${SCHEMA}`)).toHaveCSS("filter", "none");
});

/** Les commandes que la source factice a reçues (route d'essai, mode exemples seulement). */
async function commandesRecues(page: Page): Promise<Array<Record<string, unknown>>> {
  const r = await page.request.get(`${URL_BASE}/livre/${LIVRE}/schemas/exemple-commandes`);
  expect(r.status()).toBe(200);
  return ((await r.json()) as { commandes: Array<Record<string, unknown>> }).commandes;
}

/** Pose l'issue que le moteur aurait écrite dans l'état du livre. */
async function poserIssue(
  page: Page,
  id: string,
  resultat: "acceptee" | "refusee",
  raison: string | null,
): Promise<void> {
  const r = await page.request.post(`${URL_BASE}/livre/${LIVRE}/schemas/exemple-commandes`, {
    data: { id, resultat, raison },
    // Le proxy du studio refuse tout POST sans `Origin` exact.
    headers: { origin: URL_BASE },
  });
  expect(r.status()).toBe(200);
}

const SCHEMA_ETAT = termine.schemas.find((s) => s.id === SCHEMA)!;

test("« À refaire » : remarque obligatoire, UNE commande au bon contenu malgré un double clic", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  const avant = (await commandesRecues(page)).length;
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await page.getByTestId(`refaire-${SCHEMA}`).click();
  // Sans remarque, le formulaire ne part pas.
  await page.getByTestId(`envoyer-${SCHEMA}`).click();
  await expect(page.getByTestId(`attente-${SCHEMA}`)).toHaveCount(0);
  expect((await commandesRecues(page)).length).toBe(avant);

  await page.getByTestId(`remarque-${SCHEMA}`).fill("Les mois sont illisibles « en été ».");
  await page.getByTestId(`envoyer-${SCHEMA}`).dblclick();
  const carte = page.getByTestId(`schema-${SCHEMA}`);
  // Une seule issue acceptée : l'attente de prise en compte, jamais « c'est fait ».
  await expect(page.getByTestId(`attente-${SCHEMA}`)).toContainText(
    "En attente de prise en compte",
  );
  const texte = (await carte.innerText()).toLowerCase();
  expect(texte).not.toMatch(/c'est fait|terminé !|econn|fetch|undefined|https?:\/\//);

  const recues = (await commandesRecues(page)).slice(avant);
  expect(recues).toHaveLength(1);
  expect(recues[0]).toMatchObject({
    type: "refaire_schema",
    livre: LIVRE,
    schema: SCHEMA,
    remarque: "Les mois sont illisibles « en été ».",
    empreinte: SCHEMA_ETAT.empreinte,
  });
  expect(erreurs.filter((e) => !/status of 4|status of 5|Failed to load resource/.test(e))).toEqual(
    [],
  );
});

test("suivi : un refus du moteur est montré avec sa raison, la remarque reste gardée", async ({
  page,
}) => {
  const avant = (await commandesRecues(page)).length;
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await page.getByTestId(`refaire-${SCHEMA}`).click();
  await page.getByTestId(`remarque-${SCHEMA}`).fill("Les flèches se croisent.");
  await page.getByTestId(`envoyer-${SCHEMA}`).click();
  await expect(page.getByTestId(`attente-${SCHEMA}`)).toBeVisible();
  const { id } = (await commandesRecues(page)).slice(avant)[0] as { id: string };
  await poserIssue(page, id, "refusee", "Ce schéma a déjà été refait aujourd'hui.");
  await expect(page.getByTestId(`refusee-${SCHEMA}`)).toContainText(
    "Ce schéma a déjà été refait aujourd'hui.",
    { timeout: 20_000 },
  );
  await expect(page.getByTestId(`attente-${SCHEMA}`)).toHaveCount(0);
  // Après rechargement, la remarque est toujours là (jamais effacée par un refus).
  await page.reload();
  await expect(page.getByTestId(`remarque-${SCHEMA}`)).toHaveValue("Les flèches se croisent.");
});

test("suivi : une demande acceptée est annoncée, la remarque gardée est effacée", async ({
  page,
}) => {
  const avant = (await commandesRecues(page)).length;
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await page.getByTestId(`refaire-${SCHEMA}`).click();
  await page.getByTestId(`remarque-${SCHEMA}`).fill("Les couleurs se confondent.");
  await page.getByTestId(`envoyer-${SCHEMA}`).click();
  await expect(page.getByTestId(`attente-${SCHEMA}`)).toBeVisible();
  const { id } = (await commandesRecues(page)).slice(avant)[0] as { id: string };
  await poserIssue(page, id, "acceptee", null);
  await expect(page.getByTestId(`acceptee-${SCHEMA}`)).toContainText("pris ta demande en compte", {
    timeout: 20_000,
  });
  await page.reload();
  await expect(page.getByTestId(`refaire-${SCHEMA}`)).toBeVisible();
  await expect(page.getByTestId(`remarque-${SCHEMA}`)).toHaveCount(0);
});

test("saisie restaurée après rechargement de la page", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await page.getByTestId(`refaire-${SCHEMA}`).click();
  await page.getByTestId(`remarque-${SCHEMA}`).fill("Texte à garder.");
  await page.reload();
  await expect(page.getByTestId(`remarque-${SCHEMA}`)).toHaveValue("Texte à garder.");
  await page.getByTestId(`remarque-${SCHEMA}`).fill("");
});

test("390 px : aucun défilement horizontal, cibles de 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${URL_BASE}/livre/${LIVRE}/schemas`);
  await expect(page.getByTestId("grille-schemas")).toBeVisible();
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
  const boite = await page.getByTestId("bascule-noir-blanc").boundingBox();
  expect(boite?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: test.info().outputPath("schemas-390.png") });
});

test("livre sans schéma : état vide, une phrase", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/ex-brouillon/schemas`);
  await expect(page.getByText("Ce livre n'a pas de schéma pour l'instant")).toBeVisible();
});

test("livre inconnu : message simple, pas d'erreur brute", async ({ page }) => {
  await page.goto(`${URL_BASE}/livre/ex-inconnu/schemas`);
  const corps = (await page.locator("body").innerText()).toLowerCase();
  expect(corps).not.toMatch(/stack|econn|undefined|\/home\/|node_modules/);
});
