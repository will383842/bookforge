/**
 * L'écran « Dépenses » (tâche 3.8i). Le serveur doit être lancé avec
 * BOOKFORGE_CONSOLE_SOURCE=exemples (+ BOOKFORGE_E2E=1 en production) : sinon le test est
 * SAUTÉ avec sa raison, jamais en silence.
 */
import { expect, test } from "@playwright/test";

test.skip(
  process.env.BOOKFORGE_CONSOLE_SOURCE !== "exemples",
  "BOOKFORGE_CONSOLE_SOURCE=exemples n'est pas posé : la source factice n'est pas active.",
);

test("total égal à la somme des livres, mois « non mesuré », aucune erreur console", async ({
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
  await page.goto("/depenses");
  await expect(page.getByRole("heading", { level: 1, name: "Dépenses" })).toBeVisible();
  await expect(page.getByTestId("par-mois")).toContainText("non mesuré");
  const lire = (t: string): number => {
    const m = t.replace(/\u202f|\u00a0|\s/g, "").match(/([\d]+)(?:,(\d\d))?\$/);
    return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : NaN;
  };
  const total = lire((await page.getByTestId("total").textContent()) ?? "");
  const lignes = await page.getByTestId("par-livre").getByRole("listitem").allTextContents();
  const somme = lignes.reduce((s, l) => s + lire(l.split("sur")[0]!), 0);
  expect(total).toBe(somme);
  await expect(page.getByTestId("total-incomplet")).toHaveCount(0);
  await expect(page.getByTestId("par-compte")).toBeVisible();
  expect(erreurs).toEqual([]);
});

test("390 px : pas de défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/depenses");
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
});
