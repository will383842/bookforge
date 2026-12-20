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
import { lireScene } from "./scene";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT_SANS_BASE = process.env.BOOKFORGE_E2E_PORT_SANS_BASE ?? "4793";
const URL_SANS_BASE = `http://127.0.0.1:${PORT_SANS_BASE}`;

/**
 * Un VRAI débordement : la page défile en largeur, OU un élément dépasse le bord droit de la
 * fenêtre sans être dans un conteneur qui défile lui-même (tableau, bloc préformaté). Le
 * masquage `overflow-x: clip` sur html/body aurait fait passer la première mesure : la
 * seconde regarde chaque élément, et la CSS n'a plus le droit de masquer.
 */
async function sansDebordement(page: Page, route: string): Promise<void> {
  await page.goto(route);
  const mesure = await page.evaluate(() => {
    const racine = document.documentElement;
    const largeur = racine.clientWidth;
    const defile = (el: Element): boolean => {
      const { overflowX } = getComputedStyle(el);
      return overflowX === "auto" || overflowX === "scroll";
    };
    const debordants: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= largeur + 1) continue;
      let parent = el.parentElement;
      let contenu = false;
      while (parent !== null && parent !== document.body) {
        if (defile(parent)) {
          contenu = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!contenu && getComputedStyle(el).position !== "fixed") {
        debordants.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)}`);
      }
    }
    return {
      ecart: racine.scrollWidth - largeur,
      masque: getComputedStyle(racine).overflowX !== "visible",
      debordants: debordants.slice(0, 5),
    };
  });
  expect(mesure.ecart, `défilement horizontal sur ${route}`).toBeLessThanOrEqual(0);
  expect(mesure.masque, `débordement masqué sur ${route}`).toBe(false);
  expect(mesure.debordants, `éléments qui débordent sur ${route}`).toEqual([]);
}

function routesDuLivre(bookId: string): string[] {
  const base = `/livre/${bookId}`;
  return [
    base,
    ...["visuels", "couverture", "faits", "prompts", "qualite", "traduction", "exports"].map(
      (segment) => `${base}/${segment}`,
    ),
    `${base}/editions`,
    `${base}/mises-a-jour`,
    `${base}/checkpoint`,
  ];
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
    await expect(menu.getByTestId("lien-styles")).toHaveText("Styles");
    await expect(menu.getByTestId("lien-auteurs")).toHaveText("Auteurs");
    await expect(menu.getByTestId("lien-depenses")).toHaveText("Dépenses");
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
    for (const route of [
      "/",
      "/nouveau",
      "/styles",
      "/auteurs",
      "/depenses",
      "/reglages",
      "/personas",
    ]) {
      await sansDebordement(page, route);
    }
  });

  test("aucun défilement horizontal sur les pages d'un livre", async ({ page }) => {
    for (const route of routesDuLivre(lireScene().bookId)) await sansDebordement(page, route);
  });

  test("à l'ouverture le focus entre dans le menu et le contenu derrière est inatteignable", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("bouton-menu").click();
    await expect(page.getByTestId("menu").locator(":focus")).toHaveCount(1);
    await expect(page.locator("#contenu")).toHaveAttribute("inert", "");
    // Tabuler longtemps ne sort jamais vers le contenu derrière.
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    const dansLeContenu = await page.evaluate(
      () => document.getElementById("contenu")?.contains(document.activeElement) ?? false,
    );
    expect(dansLeContenu).toBe(false);
    await page.keyboard.press("Escape");
    await expect(page.locator("#contenu")).not.toHaveAttribute("inert", "");
  });

  test("le focus du bandeau mobile est visible", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("bouton-menu").focus();
    const contour = await page
      .getByTestId("bouton-menu")
      .evaluate((el) => getComputedStyle(el).outlineColor);
    expect(contour).not.toBe("rgb(42, 37, 32)"); // le mocha du fond : invisible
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
    await expect(menu.locator(":focus")).toHaveCount(1);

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

  test("aucun défilement horizontal en grand écran, coque et pages d'un livre", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    for (const route of ["/", "/nouveau", "/reglages", ...routesDuLivre(lireScene().bookId)]) {
      await sansDebordement(page, route);
    }
  });

  test("chaque lien du menu répond", async ({ page, request }) => {
    await page.goto("/reglages");
    const liens = await page
      .getByTestId("navigation-principale")
      .locator("a")
      .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    expect(liens.length).toBeGreaterThanOrEqual(5);
    for (const href of liens) {
      expect(href, "href absent ou mal formé").toMatch(/^\/[a-z0-9/-]*$/);
      const reponse = await request.get(href!);
      expect(reponse.status(), `lien ${href}`).toBeLessThan(400);
    }
  });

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
