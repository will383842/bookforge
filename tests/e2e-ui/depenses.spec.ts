/**
 * L'écran « Dépenses » (tâche 3.8i), sur un serveur DÉDIÉ : source factice, dossier jetable.
 * Aucun test sauté : le serveur est démarré ici, jamais déclaré par l'environnement.
 */
import { expect, test } from "@playwright/test";
import { demarrerServeurDedie, surveillerErreurs, type ServeurDedie } from "./serveur-dedie";

const lire = (t: string): number => {
  const m = t.replace(/\u202f|\u00a0|\s/g, "").match(/(\d+)(?:,(\d\d))?\$/);
  return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : NaN;
};
const plat = (t: string | null): string => (t ?? "").replace(/[\u202f\u00a0\s]+/g, " ").trim();

test.describe("tous les livres sont lus", () => {
  let serveur: ServeurDedie;
  test.beforeAll(async () => {
    serveur = await demarrerServeurDedie(4795);
  });
  test.afterAll(() => serveur.arreter());

  test("total = somme des livres, mois « non mesuré », plafond par langue, aucune erreur", async ({
    page,
  }) => {
    const erreurs = surveillerErreurs(page);
    await page.goto(`${serveur.url}/depenses`);
    await expect(page.getByRole("heading", { level: 1, name: "Dépenses" })).toBeVisible();
    await expect(page.getByTestId("par-mois")).toContainText("non mesuré");
    const total = lire((await page.getByTestId("total").textContent()) ?? "");
    const lignes = await page.getByTestId("par-livre").locator("> li > div").allTextContents();
    expect(lignes.reduce((s, l) => s + lire(l.split("sur")[0]!), 0)).toBe(total);
    await expect(page.getByTestId("total-incomplet")).toHaveCount(0);
    // Le livre terminé : l'anglais est à 15 $ sur 20 $, le français à 44 $ sur 60 $.
    expect(plat(await page.getByTestId("plafond-ex-termine-en").textContent())).toContain(
      "15 $ sur 20 $",
    );
    expect(plat(await page.getByTestId("plafond-ex-termine-fr").textContent())).toContain(
      "44 $ sur 60 $",
    );
    expect(erreurs).toEqual([]);
  });

  test("390 px : pas de défilement horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`${serveur.url}/depenses`);
    await expect(page.getByTestId("total")).toBeVisible();
    const ecart = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(ecart).toBeLessThanOrEqual(0);
  });
});

test.describe("un livre est illisible", () => {
  let serveur: ServeurDedie;
  test.beforeAll(async () => {
    serveur = await demarrerServeurDedie(4796, { BOOKFORGE_EXEMPLES_NON_LUS: "ex-casse" });
  });
  test.afterAll(() => serveur.arreter());

  test("le total n'est pas présenté comme complet et le livre manquant est nommé", async ({
    page,
  }) => {
    const erreurs = surveillerErreurs(page);
    await page.goto(`${serveur.url}/depenses`);
    await expect(page.getByTestId("total-incomplet")).toBeVisible();
    await expect(page.getByText("Total au moins")).toBeVisible();
    await expect(page.getByTestId("livres-manquants")).toContainText("ex-casse");
    expect(erreurs).toEqual([]);
  });
});
