/**
 * LIRE (tâche 3.8f). Deux familles de parcours :
 *
 * - l'ancien livre de la scène (identifiant de la base locale) : la page délègue, sans rien
 *   mélanger avec un livre GitHub ;
 * - un livre GitHub, lu par la source factice des exemples partagés
 *   (`BOOKFORGE_CONSOLE_SOURCE=exemples`, livrée par 3.8e). Tant que cette source n'est pas
 *   dans la branche, la page du livre répond 404 : ces parcours sont alors NON EXÉCUTÉS
 *   (état « skipped » visible au rapport), jamais « réussis ».
 *
 * Chaque parcours vérifie aussi qu'aucune erreur n'arrive dans la console du navigateur.
 */

import { expect, test, type Page } from "@playwright/test";
import { lireScene } from "./scene";

const scene = lireScene();
const LIVRE_GITHUB = "ex-termine";

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(`console: ${m.text()}`);
  });
  return erreurs;
}

async function sansDebordement(page: Page): Promise<void> {
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart, "défilement horizontal").toBeLessThanOrEqual(0);
}

test.describe("Lire : ancien livre", () => {
  test("délègue à l'atelier de l'ancien livre, sans erreur, sans débordement à 390 px", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    for (const largeur of [1280, 390]) {
      await page.setViewportSize({ width: largeur, height: 800 });
      await page.goto(`/livre/${scene.bookId}/lire`);
      await expect(page.getByText("Cet ancien livre se lit dans son atelier")).toBeVisible();
      await expect(page.getByTestId("texte-chapitre")).toHaveCount(0);
      await sansDebordement(page);
    }
    expect(erreurs).toEqual([]);
  });
});

test.describe("Lire : livre GitHub (source des exemples)", () => {
  test.beforeEach(async ({ page }) => {
    const r = await page.request.get(`/livre/${LIVRE_GITHUB}/lire`);
    test.skip(
      r.status() === 404,
      "Source factice des exemples (3.8e) absente de la branche : parcours non exécuté.",
    );
  });

  test("sommaire, chapitre suivant et précédent, sans erreur, 1 280 et 390 px", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/livre/${LIVRE_GITHUB}/lire`);
    await expect(page.getByTestId("sommaire").getByRole("link")).toHaveCount(3);
    await expect(page.getByTestId("texte-chapitre")).toBeVisible();
    await page.getByTestId("chapitre-suivant").click();
    await expect(page).toHaveURL(/chapitre=1/);
    await page.getByTestId("chapitre-precedent").click();
    await expect(page).toHaveURL(/chapitre=0/);
    await page.screenshot({ path: "test-results/lire-1280.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 800 });
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/lire-390.png", fullPage: true });
    expect(erreurs).toEqual([]);
  });

  test("sélection au clavier : Tab puis Entrée choisit le paragraphe, un commentaire part en attente", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/${LIVRE_GITHUB}/lire`);
    const premier = page.locator("[data-passage]").first();
    await premier.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("passage-choisi")).toContainText("Passage choisi");
    await page.getByTestId("commenter-passage").click();
    await page.getByLabel("Ta remarque sur ce passage").fill("Plus simple, s'il te plaît.");
    await page.getByTestId("envoyer").click();
    // Jamais « c'est fait » : seulement l'attente, ou le refus avec sa raison.
    await expect(
      page.getByText(/En attente de prise en compte|refus|Le texte a changé/i).first(),
    ).toBeVisible();
    await expect(page.getByTestId("demande-acceptee")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });
});
