/**
 * Mes livres (3.8e) : cartes, filtres, phrase d'état, dépense, langues faites, carte d'erreur
 * d'un livre illisible, entrée « Anciens livres ».
 *
 * Le test lance SON serveur (comme `coque.spec.ts`) sur la build déjà faite, avec la source
 * d'exemples (`BOOKFORGE_CONSOLE_SOURCE=exemples`, autorisée en production par
 * `BOOKFORGE_E2E=1`) et sans base de données : il ne touche jamais à la scène.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { EXEMPLES } from "../../packages/shared/src/console/exemples";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_PORT_MES_LIVRES ?? "4795";
const URL_SERVEUR = `http://127.0.0.1:${PORT}`;
const NB_ILLISIBLES = 1;
const NB_LIVRES = EXEMPLES.length + 1; // les exemples + « Écrire sans se disperser »

let serveur: ChildProcess | undefined;

test.beforeAll(async () => {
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
      // Groupe de processus propre : on arrête pnpm ET le serveur Next qu'il a lancé.
      detached: true,
      env: {
        ...process.env,
        NODE_ENV: "production",
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
      },
    },
  );
  const fin = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(URL_SERVEUR)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur d'exemples n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});
test.afterAll(() => {
  if (serveur?.pid !== undefined) {
    try {
      process.kill(-serveur.pid);
    } catch {
      serveur.kill();
    }
  }
});

/** Toute erreur de console ou de page fait échouer le parcours. */
function surveiller(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    // L'icône du navigateur (favicon) n'existe pas encore dans la coque : hors du périmètre de 3.8e.
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/favicon.ico"))
      erreurs.push(`${r.status()} ${r.url()}`);
  });
  return erreurs;
}

test.use({ baseURL: URL_SERVEUR, viewport: { width: 1280, height: 800 } });

test("chaque exemple partagé s'affiche avec son titre, sa phrase d'état et sa dépense", async ({
  page,
}) => {
  const erreurs = surveiller(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Mes livres" })).toBeVisible();
  await expect(page.getByTestId("grille-livres").locator("> li")).toHaveCount(
    NB_LIVRES + NB_ILLISIBLES,
  );
  for (const e of EXEMPLES) {
    const carte = page.getByTestId(`carte-${e.id}`);
    await expect(carte, e.id).toBeVisible();
    await expect(carte).toContainText(e.titre);
    await expect(carte).toContainText(e.phraseEtat);
    await expect(page.getByTestId(`depense-${e.id}`)).not.toHaveText(/^0 \$/);
  }
  expect(erreurs).toEqual([]);
});

test("un livre illisible montre une carte d'erreur, les autres restent", async ({ page }) => {
  await page.goto("/");
  const erreur = page.getByTestId("carte-erreur-ex-illisible");
  await expect(erreur).toBeVisible();
  await expect(erreur).toContainText("Ce livre n'a pas pu être lu cette fois-ci");
  await expect(erreur.getByRole("button", { name: "Réessayer" })).toBeVisible();
  // Aucun détail technique : ni chemin, ni hôte, ni message de bibliothèque.
  await expect(erreur).not.toContainText(/github\.com|https?:|\/|undefined|Error/i);
  await expect(page.getByTestId("carte-ex-termine")).toBeVisible();
});

test("un livre illisible est dit aussi sous un filtre, avec « Réessayer » au clavier", async ({
  page,
}) => {
  const erreurs = surveiller(page);
  await page.goto("/?filtre=termines");
  const avis = page.getByTestId("avis-illisibles");
  await expect(avis).toBeVisible();
  await expect(avis).toContainText("1 livre n'a pas pu être lu cette fois-ci");
  await expect(avis).not.toContainText(/github\.com|https?:|undefined|Error/i);
  const bouton = avis.getByRole("button", { name: "Réessayer" });
  await bouton.focus();
  await expect(bouton).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(avis).toBeVisible();
  expect(erreurs).toEqual([]);
});

test("390 px : l'avis de livre illisible ne fait pas défiler à l'horizontale", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByTestId("avis-illisibles")).toBeVisible();
  const deborde = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(deborde).toBe(false);
});

test("les filtres rangent chaque livre une fois et comptent juste", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("filtre-toutes")).toContainText(String(NB_LIVRES));
  await page.getByTestId("filtre-a_toi_de_jouer").click();
  await expect(page).toHaveURL(/filtre=a_toi_de_jouer/);
  // Trois accords + le livre dont le texte change.
  await expect(page.getByTestId("grille-livres").locator("> li")).toHaveCount(4);
  await expect(page.getByTestId("filtre-a_toi_de_jouer")).toHaveAttribute("aria-current", "page");
  await page.getByTestId("filtre-termines").click();
  await expect(page.getByTestId("carte-ex-termine")).toBeVisible();
  await expect(page.getByTestId("carte-ex-en-cours")).toHaveCount(0);
  await page.getByTestId("filtre-anciens").click();
  await expect(page.getByTestId("carte-ex-ancien")).toBeVisible();
});

test("un livre terminé montre ses langues faites ; « Ajouter une langue » mène à l'onglet Langues", async ({
  page,
}) => {
  await page.goto("/");
  const langues = page.getByTestId("langues-ex-termine");
  await expect(langues).toContainText("FR");
  await expect(langues).toContainText("EN");
  // Norvégien en cours, allemand à mettre à jour : pas « faits ».
  await expect(langues).not.toContainText("NO");
  await expect(langues).not.toContainText("DE");
  // L'onglet Langues existe (3.8j) : le lien est là et mène à lui, jamais factice.
  await expect(
    page.getByTestId("carte-ex-termine").getByRole("link", { name: /Ajouter une langue/ }),
  ).toHaveAttribute("href", "/livre/ex-termine/langues");
  // Un livre non terminé ne le propose pas.
  await expect(page.getByTestId("carte-ex-en-cours").getByText("Ajouter une langue")).toHaveCount(
    0,
  );
});

test("« Anciens livres » mène à l'ancienne liste, sans mélanger les nouveaux livres", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("entree-anciens-livres").click();
  await expect(page).toHaveURL(/vue=anciens/);
  await expect(page.getByTestId("retour-mes-livres")).toBeVisible();
  await expect(page.getByTestId("carte-ex-termine")).toHaveCount(0);
  // La base est éteinte ici : message simple en français, la coque reste.
  await expect(page.getByTestId("bandeau-erreur")).toContainText("base de données");
  await expect(page.getByTestId("navigation-principale")).toBeVisible();
});

test("au clavier : on atteint une carte et on l'ouvre avec Entrée", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("lien-ex-en-cours").focus();
  await expect(page.getByTestId("lien-ex-en-cours")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/livre\/ex-en-cours\/suivi$/);
});

test.describe("téléphone, 390 px", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("aucun défilement horizontal, filtres et cartes lisibles", async ({ page }) => {
    for (const route of ["/", "/?filtre=a_toi_de_jouer", "/?vue=anciens"]) {
      await page.goto(route);
      const ecart = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(ecart, route).toBeLessThanOrEqual(0);
    }
    await page.goto("/");
    await page.screenshot({ path: "test-results/mes-livres-390.png", fullPage: true });
  });
});

test("capture à 1 280 px", async ({ page }) => {
  await page.goto("/");
  await page.screenshot({ path: "test-results/mes-livres-1280.png", fullPage: true });
});
