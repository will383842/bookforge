/**
 * LES ANCIENS PARCOURS DU LOT 9, FERMÉS PAR 3.8k (D-178).
 *
 * Le menu « Mettre à jour » (lancer une mise à jour, re-fabriquer, resynchroniser), le rappel
 * programmé et la création de personas / profils de narration écrivaient en base. Les anciens
 * livres sont désormais en LECTURE SEULE : ces écrans n'ont plus de geste, et ces tests
 * prouvent le REFUS — plus de formulaire, et le nombre de lignes de chaque table inchangé.
 * Le refus de chaque action côté serveur est prouvé par `anciens-fermes.test.ts`.
 *
 * Remplacent : « le menu propose les sept types », « périmètre vide refusé », « motif absent
 * refusé », « lancer une mise à jour de chapitre », « la re-fabrication part sans motif »,
 * « resynchroniser refuse le français », « régler un rythme de rappel », « le rappel à
 * l'échéance propose le run adapté », et les trois créations de personas / narrations.
 */

import { expect, test } from "@playwright/test";
import { lireScene } from "./scene";
import { clientDeScene } from "./fixture";

const scene = lireScene();

async function compter(): Promise<Record<string, number>> {
  const prisma = clientDeScene();
  try {
    const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
    );
    const comptes: Record<string, number> = {};
    for (const { tablename } of tables) {
      const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*)::bigint AS n FROM "${tablename.replace(/"/g, '""')}"`,
      );
      comptes[tablename] = Number(r[0]?.n ?? 0);
    }
    return comptes;
  } finally {
    await prisma.$disconnect();
  }
}

test("mise à jour — l'onglet se lit, mais ne propose plus aucun lancement ni rappel", async ({
  page,
}) => {
  const avant = await compter();
  await page.goto(`/livre/${scene.bookId}/mises-a-jour`);
  await expect(page.getByRole("heading", { name: "Mettre à jour", level: 1 })).toBeVisible();
  await expect(page.getByTestId("menu-mises-a-jour")).toHaveCount(0);
  await expect(page.getByTestId("champ-rappel")).toHaveCount(0);
  await expect(page.getByTestId("enregistrer-rappel")).toHaveCount(0);
  await expect(page.getByTestId(/^type-/)).toHaveCount(0);
  await expect(page.locator("form button[type=submit]")).toHaveCount(0);
  expect(await compter()).toEqual(avant);
});

test("rappel — la liste des anciens livres ne propose plus de run adapté", async ({ page }) => {
  const avant = await compter();
  await page.goto("/anciens");
  await expect(page.getByTestId("grille-livres")).toBeVisible();
  await expect(page.getByTestId(/^bouton-maj-/)).toHaveCount(0);
  await expect(page.getByTestId(/^badge-maj-/)).toHaveCount(0);
  expect(await compter()).toEqual(avant);
});

/* =========================================== personas & narrateurs */

test("personas — l'écran montre les fiches du référentiel", async ({ page }) => {
  await page.goto("/personas");

  await expect(page.getByRole("heading", { name: /Personas/, level: 1 })).toBeVisible();
  // Le persona d'exemple des seeds (docs/03 §3), avec son guide de style RELU par son schéma
  // miroir : une carte vide passerait un test de présence, pas celui-ci.
  const camille = page.getByTestId("persona-Camille Roy");
  await expect(camille).toBeVisible();
  await expect(camille).toContainText("Chaleureux et direct");
  await expect(camille).toContainText("il est important de noter");

  // Les cinq profils de narration des seeds, avec leurs mécaniques.
  await expect(page.getByTestId("cartes-narrations").locator("> li")).toHaveCount(5);
  await expect(page.getByTestId("narration-Fable à deux mentors")).toContainText(
    "deux mentors qui ne sont pas d'accord",
  );
});

test("personas — créer un persona ou un profil de narration n'est plus possible", async ({
  page,
}) => {
  const avant = await compter();
  await page.goto("/personas");
  await expect(page.getByTestId("creation-persona")).toHaveCount(0);
  await expect(page.getByTestId("creer-narration")).toHaveCount(0);
  await expect(page.getByTestId("champ-pen-name")).toHaveCount(0);
  await expect(page.locator("form button[type=submit]")).toHaveCount(0);
  expect(await compter()).toEqual(avant);
});
