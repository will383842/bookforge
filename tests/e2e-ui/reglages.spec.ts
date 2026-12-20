/**
 * L'écran « Réglages » (tâche 3.8i), sur un serveur DÉDIÉ : dossier jetable, source factice.
 * Aucun test sauté : le serveur est démarré ici et le dossier est supprimé à la fin.
 */
import { expect, test, type Page } from "@playwright/test";
import { demarrerServeurDedie, surveillerErreurs, type ServeurDedie } from "./serveur-dedie";

let serveur: ServeurDedie;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  serveur = await demarrerServeurDedie(4797);
});
test.afterAll(() => serveur.arreter());

const plafond = (p: Page) => p.getByLabel(/Plafond par défaut/);
const enregistrer = (p: Page) => p.getByRole("button", { name: "Enregistrer" });
const retour = (p: Page) => p.getByTestId("retour-reglages");

async function ouvrir(page: Page): Promise<void> {
  await page.goto(`${serveur.url}/reglages`);
  await expect(page.getByRole("heading", { level: 1, name: "Réglages" })).toBeVisible();
  // Ce qui est tapé avant l'hydratation serait perdu.
  await page.waitForLoadState("networkidle");
}

test("enregistre, relit, « Actuellement » suit, plafond faux refusé, aucun champ de clé", async ({
  page,
}) => {
  const erreurs = surveillerErreurs(page);
  await ouvrir(page);
  await expect(page.getByTestId("commande-connexion")).toContainText("connexion:github");
  await expect(page.getByLabel(/clé|jeton|token/i)).toHaveCount(0);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  // L'e-mail d'alerte n'est lu par aucun code : toujours annoncé « pas encore branché ».
  await expect(page.getByTestId("pas-branche")).toContainText("pas encore branché");
  await expect(page.getByTestId("pas-branche")).toContainText("brouillon déjà commencé");

  for (const mauvais of ["12,5x", "1e3", "0x10"]) {
    await plafond(page).fill(mauvais);
    await enregistrer(page).click();
    await expect(retour(page)).toContainText("plafond");
  }

  await plafond(page).fill("45,50");
  await page.getByLabel("Taille du papier par défaut").selectOption("6x9");
  await enregistrer(page).click();
  await expect(retour(page)).toContainText("enregistrés");
  // Point 6 : l'écran suit l'enregistrement, sans recharger.
  await expect(page.getByTestId("plafond-actuel")).toContainText("45,50 $");
  await page.reload();
  await expect(plafond(page)).toHaveValue("45,5");
  await expect(page.getByLabel("Taille du papier par défaut")).toHaveValue("6x9");

  expect(await page.content()).not.toMatch(/ghp_|github_pat_|sk-ant-/);
  await page.getByRole("button", { name: "Tester" }).click();
  await expect(page.getByTestId("etat-connexion")).not.toContainText("non fait");
  await expect(page.getByTestId("etat-connexion")).not.toContainText(/https?:|\/|\\/);
  expect(erreurs).toEqual([]);
});

test("un collage de 250 caractères n'est pas coupé : le champ et le dépassement sont nommés", async ({
  page,
}) => {
  await ouvrir(page);
  const long = "x".repeat(250);
  await page.getByLabel(/Nom saisi/).fill(long);
  await expect(page.getByLabel(/Nom saisi/)).toHaveValue(long);
  await enregistrer(page).click();
  await expect(retour(page)).toContainText(/nom saisi.*250.*200.*50 de trop/i);
});

test("console arrêtée : le formulaire reste, la saisie aussi, et un message le dit", async ({
  page,
}) => {
  await ouvrir(page);
  await page.route("**/reglages", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await plafond(page).fill("33");
  await enregistrer(page).click();
  await expect(retour(page)).toContainText("Pas enregistré. Ton texte est toujours là");
  await expect(page.getByTestId("formulaire-reglages")).toBeVisible();
  await expect(plafond(page)).toHaveValue("33");
  // La panne passée, un nouvel essai marche.
  await page.unroute("**/reglages");
  await enregistrer(page).click();
  await expect(retour(page)).toContainText("enregistrés");
});

test("deux onglets : le conflit dit la vérité, la saisie reste, « Garder ma saisie » puis enregistrer", async ({
  browser,
}) => {
  const ctx = await browser.newContext();
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  await ouvrir(a);
  await ouvrir(b);
  await plafond(a).fill("50");
  await enregistrer(a).click();
  await expect(retour(a)).toContainText("enregistrés");

  await plafond(b).fill("77");
  await enregistrer(b).click();
  await expect(retour(b)).toContainText("ont changé ailleurs");
  await expect(retour(b)).not.toContainText(/recharge/i);
  await expect(plafond(b)).toHaveValue("77");
  await expect(b.getByRole("button", { name: "Garder ma saisie" })).toBeVisible();
  await expect(b.getByRole("button", { name: "Voir l'autre version" })).toBeVisible();

  await b.getByRole("button", { name: "Garder ma saisie" }).click();
  await expect(plafond(b)).toHaveValue("77");
  await enregistrer(b).click();
  await expect(retour(b)).toContainText("enregistrés");
  await b.reload();
  await expect(plafond(b)).toHaveValue("77");

  // « Voir l'autre version » : les champs prennent la valeur enregistrée ailleurs.
  await plafond(a).fill("12");
  await enregistrer(a).click();
  await expect(retour(a)).toContainText("ont changé ailleurs");
  await a.getByRole("button", { name: "Voir l'autre version" }).click();
  await expect(plafond(a)).toHaveValue("77");
  await expect(a.getByTestId("plafond-actuel")).toContainText("77 $");
  await ctx.close();
});

test("auteur archivé : gardé, signalé, et un changement de plafond seul ne l'efface pas", async ({
  page,
}) => {
  const nom = `Camille Essai ${Date.now()}`;
  await page.goto(`${serveur.url}/auteurs`);
  await page.getByRole("link", { name: "Nouvel auteur" }).first().click();
  await page.getByLabel(/Nom sur les livres/).fill(nom);
  await page.getByRole("button", { name: "Ajouter cet auteur" }).click();
  await expect(page.getByRole("heading", { level: 1, name: nom })).toBeVisible();

  await ouvrir(page);
  await page.getByLabel("Auteur par défaut").selectOption({ label: nom });
  await enregistrer(page).click();
  await expect(retour(page)).toContainText("enregistrés");

  await page.goto(`${serveur.url}/auteurs`);
  await page.getByRole("link", { name: nom }).first().click();
  await page.getByRole("button", { name: "Archiver cet auteur" }).click();
  await page.getByRole("button", { name: "Oui, archiver" }).click();
  await expect(page.getByText("Cette fiche est archivée.")).toBeVisible();

  await ouvrir(page);
  await expect(page.getByTestId("avertissement-auteur")).toContainText("archivé");
  await expect(page.getByLabel("Auteur par défaut")).toHaveValue(/.+/);
  await expect(page.getByLabel("Auteur par défaut").locator("option:checked")).toContainText(
    "(archivé)",
  );
  await plafond(page).fill("41");
  await enregistrer(page).click();
  await expect(retour(page)).toContainText("enregistrés");
  await page.reload();
  await expect(page.getByLabel("Auteur par défaut").locator("option:checked")).toContainText(nom);
});

test("390 px : pas de défilement horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await ouvrir(page);
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
});

test("format poche 11 × 18 cm : proposé, choisi au clavier, enregistré, relu, 390 px", async ({
  page,
}) => {
  const erreurs = surveillerErreurs(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await ouvrir(page);
  const papier = page.getByLabel("Taille du papier par défaut");
  await expect(papier.locator("option", { hasText: "11 × 18 cm" })).toHaveCount(1);
  await papier.focus();
  await papier.selectOption("4.33x7.09");
  await enregistrer(page).focus();
  await page.keyboard.press("Enter");
  await expect(retour(page)).toContainText("enregistrés");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("Taille du papier par défaut")).toHaveValue("4.33x7.09");
  const deborde = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(deborde).toBe(false);
  expect(erreurs).toEqual([]);
});
