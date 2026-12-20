/** L'écran « Styles d'écriture » (tâche 3.8i) : sans base ni réseau. */
import { expect, test } from "@playwright/test";
import { NOMS_STYLES } from "./noms-styles";

test("cartes de styles : exemple court, aucun bouton « livre modèle », pas d'erreur console", async ({
  page,
}) => {
  const erreurs: string[] = [];
  page.on(
    "console",
    (m) =>
      m.type() === "error" && !/^Failed to load resource/.test(m.text()) && erreurs.push(m.text()),
  );
  // Les ressources en échec sont jugées par leur adresse : l'icône d'onglet seule est tolérée.
  page.on(
    "response",
    (r) =>
      r.status() >= 400 &&
      !r.url().includes("/favicon") &&
      erreurs.push(`${r.status()} ${new URL(r.url()).pathname}`),
  );
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.goto("/styles");
  await expect(page.getByRole("heading", { level: 1, name: /Styles d'écriture/ })).toBeVisible();
  const cartes = page.getByTestId("cartes-styles").getByRole("listitem");
  await expect(cartes).toHaveCount(5);
  await expect(page.getByText("Exemple écrit pour l'outil").first()).toBeVisible();
  // Mêmes noms que l'assistant « Nouveau livre », dans le même ordre.
  await expect(cartes.getByRole("heading", { level: 2 })).toHaveText(NOMS_STYLES);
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
