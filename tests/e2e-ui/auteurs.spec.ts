/**
 * LA PAGE « AUTEURS » dans le navigateur (tâche 3.8m), SANS base de données : tout vit dans
 * le dépôt local de la console. Aucune donnée réelle : des noms inventés.
 *
 * Le serveur doit être lancé avec `BOOKFORGE_CONSOLE_DIR` vers un dossier jetable : sans
 * cela, ce test écrirait dans le vrai dossier de données de l'utilisateur. Dans ce cas il
 * est SAUTÉ avec une raison écrite (jamais en silence). Voir le compte rendu de la tâche :
 * `playwright.config.ts` n'est pas un fichier de cette tâche.
 */

import { expect, test } from "@playwright/test";

const DOSSIER_JETABLE = process.env.BOOKFORGE_CONSOLE_DIR;
test.skip(
  DOSSIER_JETABLE === undefined || DOSSIER_JETABLE === "",
  "BOOKFORGE_CONSOLE_DIR n'est pas posé : le test écrirait dans le vrai dossier de données.",
);

// Un PNG 1×1 valide (octets fabriqués ici, aucune vraie photo).
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

test("parcours complet : créer, saisir, enregistrement automatique, aperçu, photo, archive", async ({
  page,
}) => {
  const nom = `Camille Essai ${Date.now()}`;
  await page.goto("/auteurs");
  await page.getByRole("link", { name: "Nouvel auteur" }).first().click();
  await page.getByLabel(/Nom sur les livres/).fill(nom);
  await page.getByRole("button", { name: "Ajouter cet auteur" }).click();
  await expect(page.getByRole("heading", { level: 1, name: nom })).toBeVisible();

  // Aperçu vide.
  await expect(page.getByTestId("apercu")).toHaveText("Rien à afficher pour l'instant");

  // Saisie : enregistrement automatique visible, puis aperçu.
  await page
    .getByLabel(/^Mon parcours/)
    .fill("J'ai rangé des fichiers pendant dix ans. Puis j'ai écrit.");
  await expect(page.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "enregistre");
  await expect(page.getByTestId("apercu")).toContainText(
    "J'ai rangé des fichiers pendant dix ans.",
  );

  // Rechargement : la fiche est bien sur le disque.
  await page.reload();
  await expect(page.getByLabel(/^Mon parcours/)).toHaveValue(/dix ans/);

  // Photo : refusée sans la case, refusée si faux JPEG, acceptée sinon.
  await page.getByLabel(/Ajouter une photo/).setInputFiles({
    name: "faux.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("ceci est du texte"),
  });
  await page.getByRole("button", { name: "Enregistrer la photo" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "ma photo" })).toBeVisible();
  await page.getByLabel("C'est bien ma photo").check();
  await page.getByRole("button", { name: "Enregistrer la photo" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "ni un JPEG ni un PNG" })).toBeVisible();
  await page.getByLabel(/Ajouter une photo/).setInputFiles({
    name: "moi.png",
    mimeType: "image/png",
    buffer: PNG_1X1,
  });
  await page.getByRole("button", { name: "Enregistrer la photo" }).click();
  await expect(page.getByRole("img", { name: `Photo de ${nom}` })).toBeVisible();

  // Archivage en deux temps ; la fiche quitte la liste mais n'est pas supprimée.
  await page.getByRole("button", { name: "Archiver cet auteur" }).click();
  await page.getByRole("button", { name: "Oui, archiver" }).click();
  await expect(page.getByText("Cette fiche est archivée.")).toBeVisible();
  await page.goto("/auteurs");
  await expect(page.getByRole("heading", { name: nom })).toHaveCount(0);
  await page.goto("/auteurs?archives=1");
  await expect(page.getByRole("heading", { name: nom })).toBeVisible();
});

test("deux onglets : la version périmée est refusée et le texte saisi reste", async ({
  browser,
}) => {
  const contexte = await browser.newContext();
  const a = await contexte.newPage();
  const nom = `Alex Onglets ${Date.now()}`;
  await a.goto("/auteurs/nouveau");
  await a.getByLabel(/Nom sur les livres/).fill(nom);
  await a.getByRole("button", { name: "Ajouter cet auteur" }).click();
  await expect(a.getByRole("heading", { level: 1, name: nom })).toBeVisible();
  const b = await contexte.newPage();
  await b.goto(a.url());

  await a.getByLabel(/^Mon parcours/).fill("Écrit dans l'onglet A.");
  await expect(a.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "enregistre");

  await b.getByLabel(/^Mon parcours/).fill("Écrit dans l'onglet B.");
  await expect(b.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "conflit");
  await expect(b.getByTestId("message-fiche")).toContainText("modifiée dans un autre onglet");
  await expect(b.getByLabel(/^Mon parcours/)).toHaveValue("Écrit dans l'onglet B.");

  // Le disque a gardé l'onglet A.
  await a.reload();
  await expect(a.getByLabel(/^Mon parcours/)).toHaveValue("Écrit dans l'onglet A.");

  // Geste explicite : enregistrer quand même.
  await b.getByRole("button", { name: "Enregistrer quand même mon texte" }).click();
  await expect(b.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "enregistre");
  await contexte.close();
});

test("« Reprendre mes anciennes fiches » sans base : message simple, rien de cassé", async ({
  page,
}) => {
  await page.goto("/auteurs");
  await page.getByRole("button", { name: "Reprendre mes anciennes fiches" }).click();
  await expect(page.getByRole("status").filter({ hasText: /\S/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("390 px : pas de défilement horizontal, y compris sur une fiche", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/auteurs/nouveau");
  await page.getByLabel(/Nom sur les livres/).fill(`Sam Mobile ${Date.now()}`);
  await page.getByRole("button", { name: "Ajouter cet auteur" }).click();
  await expect(page.getByTestId("statut-sauvegarde")).toBeVisible();
  const adresseFiche = page.url();
  for (const url of ["/auteurs", "/auteurs/nouveau", adresseFiche]) {
    await page.goto(url);
    const debordement = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(debordement, `défilement horizontal sur ${url}`).toBeLessThanOrEqual(0);
  }
});
