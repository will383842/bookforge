/**
 * La coque de la console (tâche 3.8c) : menu à gauche, entrées masquées, téléphone de
 * 390 px sans défilement horizontal, clavier, et coque ouverte SANS base de données.
 *
 * Le test « sans base » lance son propre serveur sur un autre port, avec une `DATABASE_URL`
 * qui ne répond pas, à partir de la build déjà faite par le serveur de la suite. Il ne
 * touche donc jamais à la base de la scène.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT_SANS_BASE = process.env.BOOKFORGE_E2E_PORT_SANS_BASE ?? "4793";
const URL_SANS_BASE = `http://127.0.0.1:${PORT_SANS_BASE}`;

async function sansDebordement(page: Page, route: string): Promise<void> {
  await page.goto(route);
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart, `défilement horizontal sur ${route}`).toBeLessThanOrEqual(0);
}

test.describe("menu de la console", () => {
  test("montre les entrées disponibles, masque celles sans page, marque la section active", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/reglages");
    const menu = page.getByTestId("navigation-principale");
    await expect(menu.getByTestId("lien-livres")).toHaveText("Mes livres");
    await expect(menu.getByTestId("lien-nouveau")).toHaveText("Nouveau livre");
    await expect(menu.getByTestId("lien-reglages")).toHaveText("Réglages");
    // Pages pas encore livrées : absentes du menu, pas grisées.
    for (const cle of ["styles", "auteurs", "depenses"]) {
      await expect(menu.getByTestId(`lien-${cle}`)).toHaveCount(0);
    }
    await expect(menu.getByTestId("lien-reglages")).toHaveAttribute("aria-current", "page");
    await expect(menu.getByTestId("lien-livres")).not.toHaveAttribute("aria-current", "page");
    // Les anciens écrans restent joignables depuis Réglages.
    await expect(menu.getByTestId("lien-ancien-journal")).toBeVisible();
    await expect(menu.getByTestId("lien-ancien-personas")).toBeVisible();
  });

  test("le journal reste joignable et garde Réglages allumé", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/reglages");
    await page.getByTestId("lien-ancien-personas").click();
    await expect(page).toHaveURL(/\/personas$/);
    await expect(page.getByTestId("lien-reglages")).toHaveAttribute("aria-current", "page");
  });
});

test.describe("téléphone, 390 px", () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("aucun défilement horizontal sur les écrans de la coque", async ({ page }) => {
    for (const route of ["/", "/nouveau", "/reglages", "/personas"]) {
      await sansDebordement(page, route);
    }
  });

  test("le menu s'ouvre par un bouton, se ferme à Échap et rend le focus au bouton", async ({
    page,
  }) => {
    await page.goto("/");
    const bouton = page.getByTestId("bouton-menu");
    const menu = page.getByTestId("menu");
    await expect(menu).toBeHidden();
    await expect(bouton).toHaveAttribute("aria-expanded", "false");

    await bouton.click();
    await expect(menu).toBeVisible();
    await expect(bouton).toHaveAttribute("aria-expanded", "true");

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(bouton).toHaveAttribute("aria-expanded", "false");
    await expect(bouton).toBeFocused();
  });

  test("le menu fermé n'est pas atteignable au clavier, ouvert il l'est", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("lien-reglages")).toBeHidden();
    await page.getByTestId("bouton-menu").click();
    await page.getByTestId("lien-reglages").focus();
    await expect(page.getByTestId("lien-reglages")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/reglages$/);
    // La navigation referme le menu.
    await expect(page.getByTestId("menu")).toBeHidden();
  });
});

test.describe("clavier, bureau", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("la première tabulation est le lien d'évitement, puis le menu", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Aller au contenu" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /BookForge/ }).first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("lien-livres")).toBeFocused();
  });

  test("n'appelle aucun service externe et sert les polices de l'application", async ({ page }) => {
    const externes: string[] = [];
    page.on("request", (requete) => {
      const url = requete.url();
      if (!url.startsWith("http://127.0.0.1") && !url.startsWith("data:")) externes.push(url);
    });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    expect(externes).toEqual([]);
    const famille = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(famille.toLowerCase()).toContain("manrope");
  });
});

test.describe("coque ouverte sans PostgreSQL ni Redis", () => {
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
        PORT_SANS_BASE,
        "--hostname",
        "127.0.0.1",
      ],
      {
        cwd: RACINE,
        stdio: "ignore",
        shell: process.platform === "win32",
        env: {
          ...process.env,
          // Un port où rien n'écoute : la base ET le cache sont injoignables.
          DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
          REDIS_URL: "redis://127.0.0.1:1",
        },
      },
    );
    const fin = Date.now() + 60_000;
    for (;;) {
      try {
        const reponse = await fetch(URL_SANS_BASE);
        if (reponse.status > 0) break;
      } catch {
        // le serveur démarre encore
      }
      if (Date.now() > fin) throw new Error("Le serveur sans base n'a pas démarré.");
      await new Promise((resolver) => setTimeout(resolver, 500));
    }
  });

  test.afterAll(() => {
    serveur?.kill();
  });

  test("la coque s'affiche avec un message simple, jamais une page blanche", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const route of ["/", "/nouveau", "/reglages"]) {
      await page.goto(`${URL_SANS_BASE}${route}`);
      await expect(page.getByTestId("navigation-principale")).toBeVisible();
      await expect(page.getByTestId("systeme-probleme")).toContainText("base de données");
      await expect(page.getByTestId("systeme-probleme-compact")).toContainText("Base éteinte");
    }
  });

  test("un écran qui exige la base montre « Réessayer », la coque reste", async ({ page }) => {
    await page.goto(`${URL_SANS_BASE}/livre/inconnu`);
    await expect(page.getByTestId("navigation-principale")).toBeVisible();
    await expect(page.getByTestId("erreur-reessayer")).toBeVisible();
    await expect(page.getByTestId("reessayer")).toBeVisible();
  });
});
