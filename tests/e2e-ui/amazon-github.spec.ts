/**
 * ÉCRAN AMAZON d'un livre GitHub (3.8h), de bout en bout, avec la source d'exemples
 * (serveur dédié, comme `suivi.spec.ts`) : copie au caractère près, liens refusés, envoi,
 * rechargement, changement de langue, états vides, aucune erreur dans la console.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_AMAZON ?? "4798";
const URL_SERVEUR = `http://127.0.0.1:${PORT}`;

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

const ADRESSE = "/livre/ex-termine/amazon";
const LIEN_OK = "https://www.amazon.fr/Tenir-petit-potager/dp/B0ABCDEFGH";

/** Compte les envois de commande (appels d'action serveur en POST). */
function compterEnvois(page: Page): { n: number } {
  const c = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"] !== undefined) c.n += 1;
  });
  return c;
}

test("la fiche d'un livre GitHub s'affiche, dans l'ordre du formulaire, sans erreur", async ({
  page,
}) => {
  const erreurs = surveiller(page);
  await page.goto(ADRESSE);
  await expect(page.getByRole("heading", { name: "Mettre en vente" })).toBeVisible();
  await expect(page.getByTestId("valeur-titre")).toHaveText("Tenir un petit potager");
  await expect(page.getByTestId("avertissement-publication")).toContainText(
    "BookForge ne publie jamais à ta place",
  );
  // 2 catégories : « 3 au plus », jamais « il en manque ».
  await expect(page.getByTestId("champ-categories")).toContainText("2 catégories sur 3 au plus");
  await expect(page.getByTestId("champ-categories")).not.toContainText("il en manque");
  // Une catégorie avec une virgule reste entière.
  await expect(page.getByTestId("champ-categories")).toContainText("Santé, forme et diététique");
  // La description garde son intertitre, avec un avertissement visible.
  await expect(page.getByTestId("valeur-description")).toContainText("## Extrait");
  await expect(page.getByTestId("avertissement-fiche").first()).toContainText("Extrait");
  expect(erreurs).toEqual([]);
});

test("copier : le presse-papiers contient exactement le texte affiché", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(ADRESSE);
  for (const cle of ["titre", "description", "prix"]) {
    const affiche = await page.getByTestId(`valeur-${cle}`).innerText();
    await page.getByTestId(`copier-${cle}`).click();
    await expect(page.getByTestId(`copier-${cle}`)).toHaveText("Copié");
    const copie = await page.evaluate(() => navigator.clipboard.readText());
    expect(copie, cle).toBe(affiche);
    // La description copiée garde son intertitre : rien n'est coupé.
    if (cle === "description") expect(copie).toContain("## Extrait");
  }
});

test("liens refusés : javascript:, http:, faux domaine, accueil Amazon ; aucun envoi", async ({
  page,
}) => {
  const erreurs = surveiller(page);
  const envois = compterEnvois(page);
  await page.goto(ADRESSE);
  const champ = page.getByTestId("champ-lien");
  await expect(champ).toBeEnabled();
  for (const mauvais of [
    "javascript:alert(1)",
    "http://www.amazon.fr/dp/B0ABCDEFGH",
    "https://amazon.fr.evil.com/dp/B0ABCDEFGH",
    "https://www.amazon.fr/",
  ]) {
    await champ.fill(mauvais);
    await page.getByTestId("envoyer-publie").click();
    await expect(page.getByTestId("erreur-lien"), mauvais).toBeVisible();
  }
  expect(envois.n).toBe(0);
  expect(erreurs).toEqual([]);
});

test("envoi : en attente, résultat retrouvé après rechargement, pas de second envoi", async ({
  page,
}) => {
  const erreurs = surveiller(page);
  const envois = compterEnvois(page);
  await page.goto(ADRESSE);
  await page.getByTestId("champ-lien").fill(LIEN_OK);
  await page.getByTestId("envoyer-publie").dblclick();
  await expect(page.getByTestId("publie-statut")).toContainText("En attente de prise en compte");
  expect(envois.n).toBe(1);
  await page.reload();
  // Après F5 : le lien envoyé et son état sont là, le formulaire n'est pas rouvert.
  await expect(page.getByTestId("publie-dernier-envoi")).toContainText(LIEN_OK);
  // La source d'exemples traite la commande à la lecture suivante : l'issue doit s'afficher.
  await expect(page.getByTestId("publie-statut")).toContainText(
    "Prise en compte : ta publication est notée",
  );
  await expect(page.getByTestId("champ-lien")).toHaveCount(0);
  expect(envois.n).toBe(1);
  expect(erreurs).toEqual([]);
});

test("changer de langue : le formulaire repart vide et actif, avec une autre intention", async ({
  page,
}) => {
  await page.goto(ADRESSE);
  await page.getByTestId("champ-lien").fill(LIEN_OK);
  await page.getByTestId("envoyer-publie").click();
  await expect(page.getByTestId("publie-statut")).toBeVisible();
  await page.getByTestId("langue-en").click();
  await expect(page).toHaveURL(/langue=en/);
  const champ = page.getByTestId("champ-lien");
  await expect(champ).toBeVisible();
  await expect(champ).toHaveValue("");
  await expect(champ).toBeEnabled();
  await expect(page.getByTestId("publie-dernier-envoi")).toHaveCount(0);
});

test("fiche illisible d'une langue : message en français, rien de technique", async ({ page }) => {
  await page.goto(`${ADRESSE}?langue=de`);
  await expect(page.getByTestId("amazon-fiche-illisible")).toContainText("La fiche n'a pas pu");
  await expect(page.locator("body")).not.toContainText(/github\.com|api\./i);
});

test("livre pas terminé : état vide, aucun bouton de copie", async ({ page }) => {
  await page.goto("/livre/ex-en-cours/amazon");
  await expect(
    page.getByText("La fiche Amazon se prépare quand le livre est terminé"),
  ).toBeVisible();
  await expect(page.locator('[data-testid^="copier-"]')).toHaveCount(0);
});

test.describe("téléphone, 390 px", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("aucun défilement horizontal", async ({ page }) => {
    const erreurs = surveiller(page);
    await page.goto(ADRESSE);
    await expect(page.getByTestId("valeur-titre")).toBeVisible();
    const ecart = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(ecart).toBeLessThanOrEqual(0);
    expect(erreurs).toEqual([]);
  });
});
