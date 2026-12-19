/** L'écran « Styles d'écriture » (tâche 3.8i) : sans base ni réseau. */
import { expect, test } from "@playwright/test";

test("cartes de styles : exemple court, aucun bouton « livre modèle », pas d'erreur console", async ({
  page,
}) => {
  const erreurs: string[] = [];
  page.on("console", (m) => m.type() === "error" && erreurs.push(m.text()));
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/styles");
  await expect(page.getByRole("heading", { level: 1, name: /Styles d'écriture/ })).toBeVisible();
  const cartes = page.getByTestId("cartes-styles").getByRole("listitem");
  await expect(cartes).toHaveCount(5);
  await expect(page.getByText("Exemple écrit pour l'outil").first()).toBeVisible();
  await expect(page.getByText(/Ajouter un livre modèle/)).toHaveCount(0);
  await expect(page.getByTestId("lien-styles")).toHaveAttribute("aria-current", "page");
  expect(erreurs).toEqual([]);
});

test("390 px : pas de défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/styles");
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
});
