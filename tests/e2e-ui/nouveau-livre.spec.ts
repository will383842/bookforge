/**
 * L'ASSISTANT « NOUVEAU LIVRE » dans le navigateur (tâche 3.8d), SANS base de données.
 *
 * Le test lance son propre serveur (build de production déjà faite par le serveur de la
 * suite) sur un autre port, avec un dossier de console JETABLE et une base injoignable : il
 * n'écrit jamais dans le vrai dossier de données et ne touche pas à la base de la scène.
 * Aucun appel payant, aucune clé, aucune donnée réelle : un livre inventé.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_PORT_NOUVEAU ?? "4794";
const URL_BASE = `http://127.0.0.1:${PORT}`;
const CAPTURES = process.env.BOOKFORGE_E2E_CAPTURES;

let serveur: ChildProcess | undefined;
let dossier = "";

test.beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), "nouveau-e2e-"));
  serveur = spawn(
    "pnpm",
    [
      "--filter",
      "@bookforge/studio",
      "exec",
      "next",
      "start",
      "--port",
      PORT,
      "--hostname",
      "127.0.0.1",
    ],
    {
      cwd: RACINE,
      stdio: "ignore",
      shell: process.platform === "win32",
      // Son propre groupe de processus : `pnpm` lance `next`, et tuer seulement `pnpm`
      // laisserait un serveur orphelin sur le port.
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        BOOKFORGE_CONSOLE_DIR: dossier,
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
      },
    },
  );
  const fin = Date.now() + 60_000;
  for (;;) {
    try {
      if ((await fetch(URL_BASE)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur de l'assistant n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});

test.afterAll(() => {
  arreterServeur(serveur);
  if (dossier !== "") rmSync(dossier, { recursive: true, force: true });
});

function arreterServeur(enfant: ChildProcess | undefined): void {
  if (enfant === undefined || enfant.pid === undefined) return;
  try {
    if (process.platform === "win32") enfant.kill();
    else process.kill(-enfant.pid, "SIGTERM");
  } catch {
    // déjà arrêté
  }
}

/** Aucune erreur dans la console du navigateur pendant tout le parcours. */
function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    // Le serveur « sans base » provoque des 5xx sur des ressources sans lien avec l'assistant.
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}

async function commencer(page: Page): Promise<void> {
  await page.goto(`${URL_BASE}/nouveau`);
  await page.getByRole("button", { name: "Commencer un nouveau livre" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quel est le titre ?" })).toBeVisible();
  // Attendre que la page soit vivante : ce qui est tapé avant l'hydratation serait perdu.
  await expect(page.locator("form[data-pret=oui]")).toBeVisible();
}

const continuer = (page: Page) => page.getByRole("button", { name: "Continuer" }).click();

async function remplirJusquAuRecap(page: Page, titre: string): Promise<void> {
  await page.getByLabel("Titre du livre").fill(titre);
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Apprendre à négocier sans se justifier.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un indépendant qui vend ses services.");
  await continuer(page);
  await page.getByRole("radio", { name: /Histoires et leçons/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  await continuer(page); // histoires : jamais obligatoires
  await continuer(page); // Axion-IA.com : éteint par défaut
  await continuer(page); // longueur et papier : défauts
  await continuer(page); // paiement : défauts
  await expect(page.getByRole("heading", { level: 1, name: "Tout est bon ?" })).toBeVisible();
}

test("parcours complet à la souris : neuf écrans, récapitulatif, lancement non branché", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await commencer(page);
  const barre = page.getByRole("progressbar");
  await expect(barre).toHaveAttribute("aria-valuenow", "1");
  await expect(barre).toHaveAttribute("aria-valuemax", "9");
  // Aucune question de langue.
  await expect(page.getByText(/langue/i)).toHaveCount(0);
  // Retour absent sur le premier écran.
  await expect(page.getByRole("button", { name: "Retour" })).toHaveCount(0);

  // Titre avec un nombre : un conseil, jamais un blocage ni une réécriture.
  const titre = "Les 7 règles du « non » — négocier sans s’excuser";
  await page.getByLabel("Titre du livre").fill(titre);
  await expect(page.getByTestId("conseil-titre")).toContainText("nombre");
  await expect(page.getByLabel("Titre du livre")).toHaveValue(titre);
  // Auteur obligatoire.
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("auteur");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await expect(page.getByRole("link", { name: "Compléter la fiche" })).toHaveAttribute(
    "href",
    "/auteurs/nouveau",
  );
  if (CAPTURES) await page.screenshot({ path: join(CAPTURES, "nouveau-1-1280.png") });
  await continuer(page);

  await page.getByLabel("De quoi parle le livre ?").fill("Apprendre à négocier sans se justifier.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un indépendant qui vend ses services.");
  await continuer(page);

  await expect(page.getByRole("radio", { name: /Changer sa façon de voir/ })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(6);
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("type");
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);

  // Style d'après un livre : avertissement et deux champs.
  await page.getByRole("radio", { name: /D'après un livre/ }).check();
  await expect(page.getByTestId("avertissement-style")).toContainText(
    /ni l'auteur ni le livre ne seront cités/i,
  );
  await continuer(page);
  await expect(page.getByTestId("erreur").first()).toContainText("livre");
  await page.getByLabel("Titre du livre modèle").fill("Un livre que j'aime");
  await page.getByLabel("Auteur du livre modèle").fill("Quelqu'un d'autre");
  await continuer(page);

  // Histoires : facultatives, avec le message de l'absence.
  await expect(page.getByTestId("histoires-vide")).toContainText("n'inventera pas de souvenir");
  await page.getByRole("button", { name: "Ajouter une histoire" }).click();
  await page.getByLabel("Histoire 1").fill("Mon premier client m’a dit non, un mardi.");
  await expect(page.getByTestId("histoires-vide")).toHaveCount(0);
  await continuer(page);

  // Axion-IA.com éteint par défaut ; allumé, la place se choisit.
  const axion = page.getByRole("checkbox", { name: /Parler d'Axion-IA\.com/ });
  await expect(axion).not.toBeChecked();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await axion.check();
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("où parler");
  await page.getByRole("radio", { name: /À la fin/ }).check();
  await continuer(page);

  await page.getByLabel("Nombre de mots visé").fill("30000");
  await continuer(page);

  await page.getByLabel("Plafond de dépense (en dollars)").fill("75,50");
  await continuer(page);

  // Récapitulatif : chaque réponse, modifiable ; estimation et plafond.
  await expect(page.getByRole("heading", { level: 1, name: "Tout est bon ?" })).toBeVisible();
  const recap = page.getByTestId("recapitulatif");
  await expect(recap).toContainText(titre);
  await expect(recap).toContainText("Camille Essai");
  await expect(recap).toContainText("D'après « Un livre que j'aime », de Quelqu'un d'autre");
  await expect(recap).toContainText("30 000 mots");
  await expect(recap).toContainText("75,50 $");
  await expect(page.getByTestId("estimation")).toContainText("estimation");
  await expect(page.getByTestId("estimation")).toContainText("42 $");
  if (CAPTURES)
    await page.screenshot({ path: join(CAPTURES, "nouveau-9-1280.png"), fullPage: true });

  // Le lancement n'est pas branché : aucun bouton Lancer, la phrase honnête à la place.
  await expect(page.getByRole("button", { name: /Lancer/ })).toHaveCount(0);
  await expect(page.getByTestId("lancement-absent")).toHaveText(
    "Ton livre est prêt. Le lancement n'est pas encore branché.",
  );

  // Modifier une réponse depuis le récapitulatif, puis revenir.
  await page.getByRole("button", { name: "Modifier : Titre" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quel est le titre ?" })).toBeVisible();
  await expect(page.getByLabel("Titre du livre")).toHaveValue(titre);
  expect(erreurs).toEqual([]);
});

test("clavier seul : saisie, flèches sur les choix, Continuer et Retour", async ({ page }) => {
  const erreurs = surveillerConsole(page);
  await commencer(page);
  await page.getByLabel("Titre du livre").focus();
  await page.keyboard.type("Le silence qui vend");
  await page.keyboard.press("Tab"); // sous-titre
  await page.keyboard.press("Tab"); // nom de l'auteur
  await page.keyboard.type("Camille Essai");
  await page.getByRole("button", { name: "Continuer" }).focus();
  await expect(page.getByRole("button", { name: "Continuer" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /De quoi parle/ })).toBeVisible();
  await page.getByLabel("De quoi parle le livre ?").focus();
  await page.keyboard.type("Le sujet.");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Le lecteur.");
  await page.getByRole("button", { name: "Continuer" }).focus();
  await page.keyboard.press("Enter");
  // Choix du type aux flèches.
  await page.getByRole("radio", { name: /Histoires et leçons/ }).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: /Principes de vie/ })).toBeChecked();
  await page.getByRole("button", { name: "Retour" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Pour qui est ce livre ?")).toHaveValue("Le lecteur.");
  expect(erreurs).toEqual([]);
});

test("fermeture au milieu puis reprise ; plusieurs brouillons ; suppression confirmée", async ({
  page,
  context,
}) => {
  const erreurs = surveillerConsole(page);
  const marque = String(Date.now());
  const titreA = `Brouillon A ${marque}`;
  const titreB = `Brouillon B ${marque}`;
  await commencer(page);
  await page.getByLabel("Titre du livre").fill(titreA);
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Sujet gardé après fermeture.");
  await expect(page.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "enregistre");
  await page.close();

  // « Fermeture » : une page neuve, rien en mémoire.
  const neuve = await context.newPage();
  const erreurs2 = surveillerConsole(neuve);
  await neuve.goto(`${URL_BASE}/nouveau`);
  await neuve.getByRole("button", { name: "Commencer un nouveau livre" }).click();
  await expect(neuve.getByRole("heading", { level: 1, name: "Quel est le titre ?" })).toBeVisible();
  await neuve.getByLabel("Titre du livre").fill(titreB);
  await expect(neuve.getByTestId("statut-sauvegarde")).toHaveAttribute("data-statut", "enregistre");
  await neuve.goto(`${URL_BASE}/nouveau`);
  const liste = neuve.getByTestId("brouillon");
  const miens = liste.filter({ hasText: marque });
  await expect(miens).toHaveCount(2);
  // Le plus récemment modifié en premier.
  await expect(liste.first()).toContainText(titreB);

  // Reprise du brouillon A : au bon écran, avec le texte.
  await liste
    .filter({ hasText: titreA })
    .getByRole("link", { name: /Reprendre/ })
    .click();
  await expect(neuve.getByRole("heading", { level: 1, name: /De quoi parle/ })).toBeVisible();
  await expect(neuve.getByLabel("De quoi parle le livre ?")).toHaveValue(
    "Sujet gardé après fermeture.",
  );

  // Suppression : confirmation demandée, annuler ne supprime rien.
  await neuve.goto(`${URL_BASE}/nouveau`);
  const carteB = neuve.getByTestId("brouillon").filter({ hasText: titreB });
  await carteB.getByRole("button", { name: /Supprimer/ }).click();
  await neuve.getByRole("button", { name: "Annuler" }).click();
  await expect(neuve.getByTestId("brouillon").filter({ hasText: marque })).toHaveCount(2);
  await carteB.getByRole("button", { name: /Supprimer/ }).click();
  await neuve.getByRole("button", { name: "Oui, supprimer" }).click();
  await expect(neuve.getByTestId("brouillon").filter({ hasText: marque })).toHaveCount(1);
  await expect(neuve.getByTestId("brouillon").filter({ hasText: marque })).toContainText(titreA);
  expect([...erreurs, ...erreurs2]).toEqual([]);
});

test("un texte trop long est nommé avec son dépassement, et rien n'est coupé", async ({ page }) => {
  const erreurs = surveillerConsole(page);
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("T".repeat(230));
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("30 de trop (maximum 200)");
  await expect(page.getByLabel("Titre du livre")).toHaveValue("T".repeat(230));
  await page.getByLabel("Titre du livre").fill("Titre correct");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("s".repeat(2050));
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("50 de trop (maximum 2000)");
  expect(erreurs).toEqual([]);
});

test("sur un téléphone de 390 px : aucun défilement horizontal, capture du récapitulatif", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${URL_BASE}/nouveau`);
  await commencer(page);
  await remplirJusquAuRecap(page, "Un titre assez long pour passer à la ligne sur un petit écran");
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
  if (CAPTURES)
    await page.screenshot({ path: join(CAPTURES, "nouveau-9-390.png"), fullPage: true });
  await page.goto(`${URL_BASE}/nouveau`);
  const ecartListe = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecartListe).toBeLessThanOrEqual(0);
  expect(erreurs).toEqual([]);
});

test("l'ancien formulaire reste joignable pour les anciens livres", async ({ page }) => {
  await page.goto(`${URL_BASE}/nouveau`);
  const lien = page.getByRole("link", { name: /ancien formulaire/i });
  await expect(lien).toHaveAttribute("href", "/nouveau/ancien");
  await page.goto(`${URL_BASE}/nouveau/ancien`);
  await expect(page.getByTestId("navigation-principale")).toBeVisible();
});

test("un identifiant de brouillon inconnu montre un message simple, jamais une erreur brute", async ({
  page,
}) => {
  await page.goto(`${URL_BASE}/nouveau/b-inconnu0001`);
  await expect(page.getByText("Ce brouillon n'existe pas ou n'existe plus.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Voir mes brouillons" })).toBeVisible();
});
