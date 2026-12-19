/**
 * L'écran « Réglages » (tâche 3.8i). Le serveur doit avoir BOOKFORGE_CONSOLE_DIR vers un
 * dossier jetable : sinon SAUTÉ avec sa raison (le test écrirait dans les vraies données).
 */
import { expect, test } from "@playwright/test";

test.skip(
  (process.env.BOOKFORGE_CONSOLE_DIR ?? "") === "",
  "BOOKFORGE_CONSOLE_DIR n'est pas posé : le test écrirait dans le vrai dossier de données.",
);

test("enregistre, relit, refuse un plafond faux, aucun champ de clé, aucun secret", async ({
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
  await page.goto("/reglages");
  await expect(page.getByRole("heading", { level: 1, name: "Réglages" })).toBeVisible();

  // Aucun champ pour coller une clé : la commande du terminal est indiquée.
  await expect(page.getByTestId("commande-connexion")).toContainText("connexion:github");
  await expect(page.getByLabel(/clé|jeton|token/i)).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);

  await page.getByLabel(/Plafond par défaut/).fill("12,5x");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByTestId("retour-reglages")).toContainText("plafond");

  await page.getByLabel(/Plafond par défaut/).fill("45,50");
  await page.getByLabel("Taille du papier par défaut").selectOption("15,24 x 22,86 cm");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByTestId("retour-reglages")).toContainText("enregistrés");
  await page.reload();
  await expect(page.getByLabel(/Plafond par défaut/)).toHaveValue("45,5");
  await expect(page.getByLabel("Taille du papier par défaut")).toHaveValue("15,24 x 22,86 cm");

  const html = await page.content();
  expect(html).not.toMatch(/ghp_|github_pat_|sk-ant-/);

  // Tester : sans clé, une phrase française, jamais une erreur brute.
  await page.getByRole("button", { name: "Tester" }).click();
  await expect(page.getByTestId("etat-connexion")).not.toContainText("non fait");
  await expect(page.getByTestId("etat-connexion")).not.toContainText(/https?:|\/|\\/);
  expect(erreurs).toEqual([]);
});

test("390 px : pas de défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/reglages");
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
});
