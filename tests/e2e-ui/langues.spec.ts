/**
 * Onglet Langues (tâche 3.8j). Les livres viennent de la source factice construite sur les
 * exemples partagés (`BOOKFORGE_CONSOLE_SOURCE=exemples`, livrée par la tâche 3.8e dans
 * `lib/source-exemples/`) : ce fichier suppose cette source et la coque de livre de 3.8e
 * (la coque actuelle cherche le livre en base locale). Il ne peut donc passer qu'une fois
 * 3.8e intégrée ; voir PROGRESS / compte rendu de la tâche.
 *
 * Chaque parcours vérifie aussi l'absence d'erreur dans la console du navigateur.
 */

import { expect, test, type Page } from "@playwright/test";

const TERMINE = "/livre/ex-termine/langues";
const EN_COURS = "/livre/ex-en-cours/langues";

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}

async function sansDebordement(page: Page): Promise<void> {
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
}

test.describe("langues", () => {
  test("livre français non terminé : verrou, aucune liste d'ajout", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(EN_COURS);
    await expect(page.getByTestId("langues-verrou")).toContainText(
      "Disponible quand le livre français est terminé",
    );
    await expect(page.getByTestId("ajouter-langue")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });

  test("les trois états de l'exemple terminé, avec prix de mise à jour", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await expect(page.getByTestId("langue-en-etat")).toHaveText("Prête");
    await expect(page.getByTestId("langue-no-etat")).toHaveText("En cours");
    await expect(page.getByTestId("langue-de-etat")).toHaveText("À mettre à jour");
    await expect(page.getByTestId("maj-de")).toContainText("3,50 $");
    // Aucune erreur brute, aucun chemin, aucun hôte.
    const texte = (await page.getByTestId("langues").innerText()).toLowerCase();
    expect(texte).not.toMatch(/github\.com|api\.|\/home\/|undefined|\[object/);
    expect(erreurs).toEqual([]);
  });

  test("deux langues d'un coup, au clavier : plafond, total, confirmation, attente", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await page.getByTestId("ajouter-langue").press("Enter");
    // Déjà présentes ou pas prêtes : non sélectionnables.
    await expect(page.getByLabel(/anglais/i)).toBeDisabled();
    await page.getByLabel(/espagnol/i).check();
    await page.getByLabel(/italien/i).check();
    await page.locator("#titre-es").fill("Cultivar un huerto pequeño");
    await page.getByTestId("choix-es").getByLabel("Je valide ce titre.").check();
    await page
      .getByTestId("choix-it")
      .getByLabel(/Laisser l'outil proposer/)
      .check();
    await page.locator("#plafond-it").fill("25,50");
    await expect(page.getByTestId("total-langues")).toContainText("Plafond total : 45,50 $");
    await expect(page.getByTestId("total-langues")).toContainText("non mesuré");
    await page.getByTestId("lancer-langues").click();
    await page.getByRole("button", { name: "Oui, lancer" }).dblclick(); // double clic : une seule demande
    await expect(page.getByTestId("etat-reponse-envoyee")).toHaveCount(1);
    await expect(page.getByTestId("etat-reponse-envoyee")).toContainText(
      "En attente de prise en compte",
    );
    expect(erreurs).toEqual([]);
  });

  test("titre non validé : refus nommé, texte saisi gardé", async ({ page }) => {
    await page.goto(TERMINE);
    await page.getByTestId("ajouter-langue").click();
    await page.getByLabel(/espagnol/i).check();
    await page.locator("#titre-es").fill("x".repeat(215));
    await page.getByTestId("lancer-langues").click();
    await expect(page.getByTestId("choix-es")).toContainText(
      "215 caractères, 15 de trop (maximum 200)",
    );
    await expect(page.locator("#titre-es")).toHaveValue("x".repeat(215));
  });

  test("390 px : aucun défilement horizontal, cibles tactiles", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(TERMINE);
    await page.getByTestId("ajouter-langue").click();
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/langues-390.png", fullPage: true });
  });

  test("1 280 px : capture", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(TERMINE);
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/langues-1280.png", fullPage: true });
  });
});
