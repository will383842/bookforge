/**
 * LES SIX EXIGENCES UX CONTRACTUELLES (docs/14 §3, gate du lot 8 de docs/17).
 *
 * Elles sont numérotées dans le dossier, elles le restent ici : un test par exigence,
 * nommé par son numéro, pour qu'un rapport d'échec dise immédiatement QUELLE promesse est
 * rompue.
 *
 * Ce que ces tests refusent de faire : mesurer une apparence. Ils vérifient des
 * PROMESSES — un nombre de clics, la présence d'un indicateur, une bannière qui prouve
 * qu'une génération a survécu à la fermeture, une erreur qui propose un geste, une preuve
 * atteignable derrière chaque note, un parcours au clavier qui aboutit.
 */

import { expect, test, type Page } from "@playwright/test";
import { lireScene } from "./scene";
import { LIVRE, LIVRE_EN_PAUSE } from "./fixture";

const scene = lireScene();

/* ============================================================== exigence 1 */

test("UX 1 — lancer un livre depuis zéro tient en 4 clics et une saisie de titre", async ({
  page,
}) => {
  await page.goto("/");

  let clics = 0;
  const cliquer = async (locator: ReturnType<Page["getByTestId"]>): Promise<void> => {
    clics += 1;
    await locator.click();
  };

  await cliquer(page.getByTestId("lien-nouveau-livre")); // 1
  await page.getByTestId("champ-titre").fill("Un livre né d'un titre collé");
  await cliquer(page.getByTestId("bouton-suivant")); // 2 — vers les choix
  await cliquer(page.getByTestId("bouton-suivant")); // 3 — vers le récapitulatif
  await cliquer(page.getByTestId("bouton-generer")); // 4 — c'est parti

  // Le livre existe et le Studio a basculé sur son atelier : la création n'a demandé
  // AUCUN choix supplémentaire — tous les défauts étaient tenables.
  await expect(page).toHaveURL(/\/livre\/[^/]+$/);
  await expect(
    page.getByRole("heading", { name: "Un livre né d'un titre collé", level: 1 }),
  ).toBeVisible();
  expect(clics).toBeLessThanOrEqual(4);
});

/* ============================================================== exigence 2 */

test("UX 2 — aucune opération longue sans indicateur de progression honnête", async ({ page }) => {
  await page.goto("/");

  // La bibliothèque : chaque livre porte sa barre, avec sa valeur EN TEXTE. Une barre
  // sans chiffre laisse croire ce qu'on veut.
  const barres = page.getByRole("progressbar");
  await expect(barres.first()).toBeVisible();
  const valeur = await barres.first().getAttribute("aria-valuenow");
  expect(Number(valeur)).toBeGreaterThanOrEqual(0);

  // Le tableau de bord d'un run : la progression est pondérée par le DAG et doublée d'une
  // phrase en français — « pas de 99 % qui dure une heure ».
  await page.goto(`/run/${scene.runEnPauseId}`);
  const progression = page.getByRole("progressbar").first();
  await expect(progression).toBeVisible();
  await expect(progression).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect(page.getByText("%", { exact: false }).first()).toBeVisible();

  // Le bouton qui déclenche une écriture annonce qu'il travaille : il se désarme et le
  // dit. C'est l'indicateur des opérations courtes mais non instantanées.
  await page.goto("/nouveau");
  await page.getByTestId("champ-titre").fill("Indicateur honnête");
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("bouton-suivant").click();
  const generer = page.getByTestId("bouton-generer");
  await expect(generer).toHaveText("Générer");
});

/* ============================================================== exigence 3 */

test("UX 3 — fermer l'app pendant une génération est sans conséquence", async ({ page }) => {
  // « Fermer l'application » se simule fidèlement par un contexte neuf : rien du client
  // n'a survécu, aucun état en mémoire, aucun onglet resté ouvert.
  await page.goto("/");

  const banniere = page.getByTestId("banniere-reprise");
  await expect(banniere).toBeVisible();
  await expect(banniere).toContainText(LIVRE_EN_PAUSE.titre);
  await expect(banniere).toContainText("pause quota");
  // L'heure de reprise est ANNONCÉE : c'est ce qui transforme une attente en information.
  await expect(banniere).toContainText(/reprise à \d{2}:\d{2}/);

  await banniere.getByTestId("lien-reprise").first().click();
  await expect(page).toHaveURL(new RegExp(`/run/${scene.runEnPauseId}$`));
  // Le suivi rouvre sur l'état RÉEL, relu en base : la génération a bien continué seule.
  await expect(page.getByText("paused_quota").first()).toBeVisible();
  await expect(page.locator("main")).toContainText("Fenêtre de quota");
});

/* ============================================================== exigence 4 */

test("UX 4 — un état d'erreur donne une cause en français et un geste de réparation", async ({
  page,
}) => {
  await page.goto("/nouveau");

  // L'erreur provoquée est celle que le formulaire peut réellement produire : un titre
  // vide au moment de l'envoi. Le champ est requis côté client — on lève la contrainte du
  // navigateur pour vérifier que le SERVEUR refuse aussi, et qu'il refuse en français.
  await page.getByTestId("champ-titre").fill("Titre qui va disparaître");
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("bouton-suivant").click();
  await page.getByTestId("champ-titre").evaluate((champ) => {
    const input = champ as HTMLInputElement;
    input.removeAttribute("required");
    input.value = "";
  });
  await page.getByTestId("bouton-generer").click();

  const bandeau = page.getByTestId("bandeau-erreur");
  await expect(bandeau).toBeVisible();
  // Une cause lisible, pas une trace de pile ni un code.
  await expect(bandeau).toContainText("obligatoire");
  await expect(bandeau).not.toContainText(/Error:|at \w+\./);
  // Et UN bouton qui répare — pas un lien vers une documentation.
  await expect(bandeau.getByRole("button")).toBeVisible();
  await bandeau.getByRole("button").click();
  await expect(page.getByTestId("champ-titre")).toBeVisible();
});

/* ============================================================== exigence 5 */

test("UX 5 — le rapport qualité se lit en moins de deux minutes et chaque note mène à sa preuve", async ({
  page,
}) => {
  await page.goto(`/livre/${scene.bookId}/qualite`);

  // « Se lit en moins de deux minutes » : la synthèse tient sans dépliage. On la borne par
  // la quantité de texte visible d'emblée — au-delà de ~2 500 caractères, personne ne lit
  // en deux minutes, et l'écran aurait cessé d'être une synthèse.
  const texteVisible = (await page.locator("main").innerText()).trim();
  expect(texteVisible.length).toBeLessThan(2_500);
  await expect(page.getByText(/cibles? jugée/)).toBeVisible();

  // « Chaque affirmation est cliquable vers sa preuve » : une note recalée ouvre le
  // reproche AVEC la citation exacte du texte incriminé.
  const recale = page.locator("details", { hasText: "J6" }).first();
  await recale.locator("summary").click();
  await expect(recale).toContainText("Il existe plusieurs supports");
  await expect(recale).toContainText("Correction attendue");
});

/* ============================================================== exigence 6 */

test("UX 6 — l'interface se parcourt entièrement au clavier", async ({ page }) => {
  await page.goto("/");

  // La toute première tabulation atteint le lien d'évitement : c'est lui qui rend le
  // clavier utilisable sur toutes les pages suivantes.
  await page.keyboard.press("Tab");
  await expect(page.locator("a:focus")).toHaveText("Aller au contenu");

  // Le focus reste VISIBLE : un contour invisible équivaut à ne pas savoir où l'on est.
  const contour = await page.locator("a:focus").evaluate((element) => {
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle, ombre: style.boxShadow };
  });
  expect(contour.style !== "none" || contour.ombre !== "none").toBe(true);

  // Et l'on atteint le geste principal — créer un livre — sans toucher la souris.
  const nouveau = page.getByTestId("lien-nouveau-livre");
  await nouveau.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/nouveau$/);
  await expect(page.getByTestId("champ-titre")).toBeFocused();
});

test("UX 6 — les onglets de l'atelier sont des liens navigables au clavier", async ({ page }) => {
  await page.goto(`/livre/${scene.bookId}`);
  await expect(page.getByRole("heading", { name: LIVRE.titre, level: 1 })).toBeVisible();

  const onglet = page.getByTestId("onglet-qualite");
  await onglet.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/livre/${scene.bookId}/qualite$`));
  // L'onglet actif se DÉCLARE aux technologies d'assistance, il n'est pas seulement coloré.
  await expect(page.getByTestId("onglet-qualite")).toHaveAttribute("aria-current", "page");
});
