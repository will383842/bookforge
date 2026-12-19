/**
 * L'ÉCRAN AMAZON (console, tâche 3.8h).
 *
 * Ce que ce fichier prouve de bout en bout : l'onglet existe, un ANCIEN livre (identifiant
 * `cuid`, base locale) garde ses anciens écrans et n'est jamais mélangé avec la fiche d'un
 * livre GitHub, aucune erreur dans la console du navigateur, 390 px sans défilement
 * horizontal, clavier.
 *
 * Ce qu'il ne prouve PAS encore : la fiche d'un livre GitHub. `app/livre/[id]/layout.tsx`
 * (tâche 3.8e) lit encore la base locale et refuse un identifiant GitHub, et la source
 * factice `lib/source-exemples/` (3.8e) n'est pas livrée. Tant que ce n'est pas branché,
 * la copie au caractère près, le contrôle du lien, la limite « à confirmer » et les états
 * vides sont prouvés par les tests de logique (`lib/amazon-console/*.test.ts`) ; le test
 * de parcours de la fiche est à ajouter à ce fichier dès que 3.8e est fusionnée
 * (voir la description de la PR 3.8h).
 */

import { expect, test, type Page } from "@playwright/test";
import { lireScene } from "./scene";

const scene = lireScene();

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}

test.describe("amazon — ancien livre", () => {
  test("garde ses anciens écrans, avec le chemin vers Exports et Éditions", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/livre/${scene.bookId}/amazon`);
    await expect(
      page.getByRole("heading", { name: "Cet ancien livre garde ses anciens écrans" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Voir les exports" })).toHaveAttribute(
      "href",
      `/livre/${scene.bookId}/exports`,
    );
    await expect(page.getByRole("link", { name: "Voir les éditions" })).toHaveAttribute(
      "href",
      `/livre/${scene.bookId}/editions`,
    );
    // Pas de formulaire ni de bouton factice : rien à copier pour un ancien livre.
    await expect(page.getByTestId("bloc-publie")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Copier/ })).toHaveCount(0);
    expect(erreurs, "erreurs dans la console du navigateur").toEqual([]);
  });

  test("l'onglet Amazon est dans la barre des onglets du livre", async ({ page }) => {
    await page.goto(`/livre/${scene.bookId}/amazon`);
    await expect(page.getByRole("link", { name: "Amazon", exact: true }).first()).toBeVisible();
  });

  test("les liens se parcourent au clavier", async ({ page }) => {
    await page.goto(`/livre/${scene.bookId}/amazon`);
    const exports = page.getByRole("link", { name: "Voir les exports" });
    await exports.focus();
    await expect(exports).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Voir les éditions" })).toBeFocused();
  });

  test.describe("téléphone, 390 px", () => {
    test.use({ viewport: { width: 390, height: 800 } });
    test("aucun défilement horizontal", async ({ page }) => {
      const erreurs = surveillerConsole(page);
      await page.goto(`/livre/${scene.bookId}/amazon`);
      await expect(
        page.getByRole("heading", { name: "Cet ancien livre garde ses anciens écrans" }),
      ).toBeVisible();
      const ecart = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(ecart).toBeLessThanOrEqual(0);
      expect(erreurs).toEqual([]);
    });
  });
});
