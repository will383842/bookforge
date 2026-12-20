/**
 * L'ASSISTANT « NOUVEAU LIVRE » dans le navigateur (tâche 3.8d), SANS base de données.
 *
 * Le test lance son propre serveur (build de production déjà faite par le serveur de la
 * suite) sur un autre port, avec un dossier de console JETABLE et une base injoignable : il
 * n'écrit jamais dans le vrai dossier de données et ne touche pas à la base de la scène.
 * Aucun appel payant, aucune clé, aucune donnée réelle : un livre inventé.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { NOMS_STYLES } from "./noms-styles";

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
  if (dossier !== "")
    rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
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
  await page
    .getByLabel(/qu'est-ce que le lecteur saura faire/)
    .fill("Négocier un tarif sans s'excuser ni baisser son prix.");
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
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByRole("radio", { name: /Dans tout le livre/ }).check();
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
  await expect(recap).toContainText("Négocier un tarif sans s'excuser ni baisser son prix.");
  await expect(recap).toContainText(/Dans tout le livre/i);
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
  await page.getByLabel("De quoi parle le livre ?").fill("s".repeat(550));
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("50 de trop (maximum 500)");
  await expect(page.getByLabel("De quoi parle le livre ?")).toHaveValue("s".repeat(550));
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

/* ------------------------------------------------ corrections de relecture (PR 36) */

const statut = (page: Page) => page.getByTestId("statut-sauvegarde");

/** Un second onglet sur le MÊME brouillon, ouvert maintenant. */
async function ouvrirAutreOnglet(page: Page): Promise<Page> {
  const autre = await page.context().newPage();
  await autre.goto(page.url());
  await expect(autre.locator("form[data-pret=oui]")).toBeVisible();
  return autre;
}

test("deux onglets : après un conflit, plus rien ne part sans un clic (« Prendre l'autre version »)", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  await commencer(page);
  const b = await ouvrirAutreOnglet(page);
  // Onglet A écrit en premier : le disque porte « Titre A ».
  await page.getByLabel("Titre du livre").fill("Titre A");
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  // Onglet B (ouvert avant) écrit ensuite : conflit.
  await b.getByLabel("Titre du livre").fill("Titre B");
  await expect(b.getByTestId("conflit")).toBeVisible();
  await expect(statut(b)).toHaveAttribute("data-statut", "conflit");
  // Une lettre de plus, le délai passé : le disque ne bouge pas.
  await b.getByLabel("Titre du livre").pressSequentially("xyz");
  await b.waitForTimeout(1500);
  await expect(b.getByTestId("conflit")).toBeVisible();
  const relu = await page.context().newPage();
  await relu.goto(page.url());
  await expect(relu.getByLabel("Titre du livre")).toHaveValue("Titre A");
  // « Prendre l'autre version » : B recharge depuis le disque.
  await b.getByRole("button", { name: "Prendre l'autre version" }).click();
  await expect(b.getByLabel("Titre du livre")).toHaveValue("Titre A");
  await expect(statut(b)).toHaveAttribute("data-statut", "enregistre");
  await expect(b.getByTestId("conflit")).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test("deux onglets : « Garder mon texte » envoie TOUTES les réponses de l'onglet", async ({
  page,
}) => {
  await commencer(page);
  const b = await ouvrirAutreOnglet(page);
  await page.getByLabel("Nom de l'auteur").fill("Auteur A");
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  await b.getByLabel("Titre du livre").fill("Titre B");
  await expect(b.getByTestId("conflit")).toBeVisible();
  await b.getByRole("button", { name: "Garder mon texte" }).click();
  await expect(statut(b)).toHaveAttribute("data-statut", "enregistre");
  const relu = await page.context().newPage();
  await relu.goto(page.url());
  await expect(relu.getByLabel("Titre du livre")).toHaveValue("Titre B");
  // Le nom d'auteur de B (vide, jamais touché) a bien été envoyé avec le reste : le disque
  // porte exactement ce que B affiche.
  await expect(relu.getByLabel("Nom de l'auteur")).toHaveValue(
    await b.getByLabel("Nom de l'auteur").inputValue(),
  );
});

test("un choix est enregistré tout de suite : fermer aussitôt n'en perd aucun", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Fermeture rapide");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  const adresse = page.url();
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  const contexte = page.context();
  await page.close();
  const neuve = await contexte.newPage();
  await neuve.goto(adresse);
  await expect(neuve.getByRole("radio", { name: /Guide pratique/ })).toBeChecked();
});

test("une valeur refusée est nommée, et les autres réponses sont enregistrées", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Un titre");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  await continuer(page);
  await continuer(page);
  const adresse = page.url();
  // Écran de la longueur : une valeur absurde est refusée, par son nom.
  await page.getByLabel("Nombre de mots visé").fill("-5");
  await expect(page.getByTestId("refus")).toContainText("Longueur");
  // Retour au titre : le nouveau titre est enregistré malgré la longueur refusée.
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Retour" }).click();
  await page.getByLabel("Titre du livre").fill("Titre gardé");
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  await page.goto(adresse);
  await expect(page.locator("form[data-pret=oui]")).toBeVisible();
  await expect(page.getByLabel("Titre du livre")).toHaveValue("Titre gardé");
});

test("un plafond au-dessus du maximum parle du maximum, pas du minimum", async ({ page }) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Plafond");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  await continuer(page);
  await continuer(page);
  await continuer(page);
  await page.getByLabel("Plafond de dépense (en dollars)").fill("1000001");
  await continuer(page);
  await expect(page.getByTestId("erreur")).toContainText("1 000 000 $");
  await expect(page.getByTestId("erreur")).not.toContainText("au moins");
  // Le focus va au champ fautif, qui est décrit par son erreur.
  const champ = page.getByLabel("Plafond de dépense (en dollars)");
  await expect(champ).toBeFocused();
  await expect(champ).toHaveAttribute("aria-describedby", /erreur/);
});

test("après « Continuer » en erreur, le focus va au premier champ fautif, décrit par son erreur", async ({
  page,
}) => {
  await commencer(page);
  await continuer(page);
  const titre = page.getByLabel("Titre du livre");
  await expect(titre).toBeFocused();
  await expect(titre).toHaveAttribute("aria-invalid", "true");
  const ids = ((await titre.getAttribute("aria-describedby")) ?? "").split(" ");
  const idErreur = ids.find((i) => i.endsWith("-erreur"));
  expect(idErreur).toBeDefined();
  await expect(page.locator(`[id="${idErreur ?? ""}"]`)).toContainText("titre");
});

test("supprimer une histoire non vide demande confirmation ; annuler laisse le texte", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Histoires");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  await page.getByRole("button", { name: "Ajouter une histoire" }).click();
  await page.getByLabel("Histoire 1").fill("Un souvenir vrai.");
  await page.getByRole("button", { name: "Supprimer l'histoire n°1" }).click();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByLabel("Histoire 1")).toHaveValue("Un souvenir vrai.");
  await page.getByRole("button", { name: "Supprimer l'histoire n°1" }).click();
  await page.getByRole("button", { name: "Oui, supprimer" }).click();
  await expect(page.getByLabel("Histoire 1")).toHaveCount(0);
});

test("« Ton livre est prêt » apparaît quand le contrat accepte la commande, même aux limites exactes", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Contrat");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("s".repeat(500));
  await page.getByLabel("Pour qui est ce livre ?").fill("l".repeat(500));
  await page.getByLabel(/qu'est-ce que le lecteur saura faire/).fill("p".repeat(500));
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  // 30 histoires de 2 000 caractères : les limites exactes du bref (D-189). Au-delà,
  // l'assistant refuse lui-même (écran des histoires) : le contrat ne peut plus refuser seul.
  for (let i = 1; i <= 30; i++) {
    await page.getByRole("button", { name: "Ajouter une histoire" }).click();
    await page.getByLabel(`Histoire ${i}`, { exact: true }).fill("a".repeat(2000));
  }
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  for (let i = 0; i < 4; i++) await continuer(page);
  await expect(page.getByRole("heading", { level: 1, name: "Tout est bon ?" })).toBeVisible();
  await expect(page.getByTestId("refus-contrat")).toHaveCount(0);
  await expect(page.getByTestId("lancement-absent")).toBeVisible();
});

test("une commande que le contrat refuse montre la raison, jamais « Ton livre est prêt »", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Contrat refusé");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  await page.getByRole("radio", { name: /Williams Jullin/ }).check();
  await continuer(page);
  // Filet de sécurité (D-189) : chaque histoire est permise, mais un caractère de contrôle
  // s'écrit sur six caractères en JSON, donc l'ensemble dépasse la taille de la commande.
  for (let i = 1; i <= 12; i++) {
    await page.getByRole("button", { name: "Ajouter une histoire" }).click();
    await page.getByLabel(`Histoire ${i}`, { exact: true }).fill("\u0001".repeat(2000));
  }
  await expect(statut(page)).toHaveAttribute("data-statut", "enregistre");
  for (let i = 0; i < 4; i++) await continuer(page);
  await expect(page.getByRole("heading", { level: 1, name: "Tout est bon ?" })).toBeVisible();
  await expect(page.getByTestId("refus-contrat")).toContainText(/histoires/i);
  await expect(page.getByTestId("lancement-absent")).toHaveCount(0);
});

test("un disque qui ne répond pas n'est pas annoncé comme un brouillon disparu", async ({
  page,
}) => {
  // Un DOSSIER à la place du fichier : la lecture échoue (EISDIR), ce n'est pas « absent ».
  mkdirSync(join(dossier, "brouillons", "b-disque0009.json"), { recursive: true });
  await page.goto(`${URL_BASE}/nouveau/b-disque0009`);
  await expect(page.getByText("pas lisible pour l'instant")).toBeVisible();
  await expect(page.getByText("n'existe plus")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Réessayer" })).toBeVisible();
});

const retirerReglages = (): void =>
  rmSync(join(dossier, "reglages"), { recursive: true, force: true });

test("un réglage changé se retrouve dans le NOUVEAU livre, et pas dans un brouillon déjà créé", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  try {
    await commencer(page);
    const adresseAncien = page.url();
    await page.goto(`${URL_BASE}/reglages`);
    await page.waitForLoadState("networkidle");
    await page.getByLabel(/Plafond par défaut/).fill("45,50");
    await page.getByLabel("Taille du papier par défaut").selectOption("6x9");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByTestId("retour-reglages")).toContainText("enregistrés");

    await commencer(page);
    expect(page.url()).not.toBe(adresseAncien);
    await expect(page.getByTestId("avis-reglages")).toHaveCount(0);
    await remplirJusquAuRecap(page, "Réglages");
    await page.getByRole("button", { name: "Retour" }).click();
    await expect(page.getByLabel("Plafond de dépense (en dollars)")).toHaveValue("45,50");
    await page.getByRole("button", { name: "Retour" }).click();
    await expect(page.getByLabel("Taille du papier")).toHaveValue("6x9");

    // Le brouillon créé AVANT le changement n'a pas bougé.
    await page.goto(adresseAncien);
    await expect(page.locator("form[data-pret=oui]")).toBeVisible();
    await page.getByLabel("Titre du livre").fill("Ancien");
    await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
    await continuer(page);
    await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
    await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
    await continuer(page);
    await page.getByRole("radio", { name: /Guide pratique/ }).check();
    await continuer(page);
    await page.getByRole("radio", { name: /Williams Jullin/ }).check();
    for (let i = 0; i < 4; i++) await continuer(page);
    await expect(page.getByLabel("Plafond de dépense (en dollars)")).toHaveValue("60");
    await page.getByRole("button", { name: "Retour" }).click();
    await expect(page.getByLabel("Taille du papier")).toHaveValue("5.5x8.5");
  } finally {
    retirerReglages();
  }
  expect(erreurs).toEqual([]);
});

test("format poche 11 × 18 cm : proposé, choisi au clavier, repris au récapitulatif, 390 px sans débordement", async ({
  page,
}) => {
  const erreurs = surveillerConsole(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await commencer(page);
  await remplirJusquAuRecap(page, "Format poche");
  await page.getByRole("button", { name: "Retour" }).click();
  await page.getByRole("button", { name: "Retour" }).click();
  const papier = page.getByLabel("Taille du papier");
  await expect(papier.locator("option", { hasText: "11 × 18 cm" })).toHaveCount(1);
  await papier.selectOption("4.33x7.09");
  await expect(papier).toHaveValue("4.33x7.09");
  await continuer(page);
  await continuer(page);
  await expect(page.getByRole("heading", { level: 1, name: "Tout est bon ?" })).toBeVisible();
  await expect(page.getByTestId("recapitulatif")).toContainText(
    "4,33 × 7,09 pouces (11 × 18 cm), format poche",
  );
  const deborde = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(deborde).toBe(false);
  expect(erreurs).toEqual([]);
});

test("réglages illisibles : valeurs habituelles ET un message simple à l'écran", async ({
  page,
}) => {
  try {
    mkdirSync(join(dossier, "reglages"), { recursive: true });
    writeFileSync(join(dossier, "reglages", "console.json"), "{pas du json");
    await page.goto(`${URL_BASE}/nouveau`);
    await page.getByRole("button", { name: "Commencer un nouveau livre" }).click();
    const avis = page.getByTestId("avis-reglages");
    await expect(avis).toContainText("réglages n'ont pas pu être lus");
    await expect(avis).not.toContainText(/json|ENOENT|\//i);
    await expect(page.locator("form[data-pret=oui]")).toBeVisible();
  } finally {
    retirerReglages();
  }
});

test("le choix du style montre les mêmes noms que l'écran Styles, dans le même ordre", async ({
  page,
}) => {
  await commencer(page);
  await page.getByLabel("Titre du livre").fill("Styles");
  await page.getByLabel("Nom de l'auteur").fill("Camille Essai");
  await continuer(page);
  await page.getByLabel("De quoi parle le livre ?").fill("Un sujet.");
  await page.getByLabel("Pour qui est ce livre ?").fill("Un lecteur.");
  await continuer(page);
  await page.getByRole("radio", { name: /Guide pratique/ }).check();
  await continuer(page);
  const noms = await page
    .locator('input[name="style"]')
    .evaluateAll((els) =>
      els.map((e) => e.closest("label")?.querySelector(".font-bold")?.textContent ?? ""),
    );
  expect(noms).toEqual(NOMS_STYLES);
});
