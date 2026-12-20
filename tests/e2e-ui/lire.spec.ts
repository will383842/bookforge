/**
 * LIRE (tâche 3.8f). Deux familles de parcours, AUCUN sauté :
 *
 * - l'ancien livre de la scène (identifiant de la base locale) : la page délègue, sans rien
 *   mélanger avec un livre GitHub ;
 * - des livres GitHub, lus par une source factice en mémoire (`lib/lecture/source-e2e.ts`)
 *   sur un SERVEUR DÉDIÉ, lancé par ce fichier sur son propre port, avec un dossier
 *   temporaire jetable. Aucun réseau, aucun jeton, aucune base de livre.
 *
 * Chaque parcours vérifie aussi qu'aucune erreur n'arrive dans la console du navigateur.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { testDatabaseUrl } from "@bookforge/db/testing";
import { lireScene } from "./scene";

const scene = lireScene();
const LIVRE_GITHUB = "ex-termine";
const PORT_LIRE = process.env.BOOKFORGE_E2E_LIRE_PORT ?? "4783";
const BASE_LIRE = `http://127.0.0.1:${PORT_LIRE}`;

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // L'icône de l'onglet n'existe pas encore (hors périmètre) : seule elle est écartée.
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico"))
      erreurs.push(`console: ${m.text()}`);
  });
  return erreurs;
}

async function sansDebordement(page: Page): Promise<void> {
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart, "défilement horizontal").toBeLessThanOrEqual(0);
}

test.describe("Lire : ancien livre", () => {
  test("délègue à l'atelier de l'ancien livre, sans erreur, sans débordement à 390 px", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    for (const largeur of [1280, 390]) {
      await page.setViewportSize({ width: largeur, height: 800 });
      await page.goto(`/livre/${scene.bookId}/lire`);
      await expect(page.getByText("Cet ancien livre se lit dans son atelier")).toBeVisible();
      await expect(page.getByTestId("texte-chapitre")).toHaveCount(0);
      await sansDebordement(page);
    }
    expect(erreurs).toEqual([]);
  });
});

/** Sélectionne `extrait` à l'intérieur d'un bloc : de vraies sélections, comme à la souris. */
async function selectionner(page: Page, extrait: string): Promise<void> {
  const poser = async (): Promise<boolean> => {
    // Repartir d'une sélection vide, et laisser le navigateur le dire : reposer le même
    // intervalle d'un seul geste ne déclencherait aucun événement « selectionchange ».
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.waitForTimeout(100);
    return page.evaluate((cherche) => {
      const zone = document.querySelector("[data-testid=texte-chapitre]");
      if (zone === null) return false;
      const marcheur = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
      const noeuds: Text[] = [];
      let n: Node | null;
      while ((n = marcheur.nextNode()) !== null) noeuds.push(n as Text);
      for (const bloc of Array.from(zone.querySelectorAll("[data-passage]"))) {
        const dedans = noeuds.filter((t) => bloc.contains(t));
        const plein = dedans.map((t) => t.data).join("");
        const debut = plein.indexOf(cherche);
        if (debut === -1) continue;
        const trouver = (pos: number): [Text, number] => {
          let cumul = 0;
          for (const t of dedans) {
            if (pos <= cumul + t.data.length) return [t, pos - cumul];
            cumul += t.data.length;
          }
          const dernier = dedans[dedans.length - 1] as Text;
          return [dernier, dernier.data.length];
        };
        const [a, ao] = trouver(debut);
        const [b, bo] = trouver(debut + cherche.length);
        window.getSelection()?.setBaseAndExtent(a, ao, b, bo);
        return true;
      }
      return false;
    }, extrait);
  };
  // La page doit avoir pris la sélection en compte (hydratation faite) : sinon on recommence.
  await expect(async () => {
    expect(await poser(), `extrait introuvable : ${extrait}`).toBe(true);
    await expect(page.getByTestId("passage-choisi")).not.toContainText("Aucun passage choisi", {
      timeout: 500,
    });
  }).toPass({ timeout: 10_000, intervals: [300] });
}

test.describe("Lire : livres GitHub (serveur dédié, source factice)", () => {
  test.use({ baseURL: BASE_LIRE });
  let serveur: ChildProcess | null = null;
  let dossier = "";

  test.beforeAll(async () => {
    dossier = mkdtempSync(join(tmpdir(), "bookforge-lire-"));
    serveur = spawn(
      "pnpm",
      [
        "--filter",
        "@bookforge/studio",
        "exec",
        "next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        PORT_LIRE,
      ],
      {
        cwd: process.cwd(),
        stdio: "ignore",
        env: {
          ...process.env,
          PORT: PORT_LIRE,
          NODE_ENV: "production",
          BOOKFORGE_CONSOLE_SOURCE: "exemples",
          BOOKFORGE_CONSOLE_EXEMPLES: "lire",
          BOOKFORGE_E2E: "1",
          DATABASE_URL: testDatabaseUrl() ?? process.env.DATABASE_URL ?? "",
          TMPDIR: dossier,
          TEMP: dossier,
          LOCALAPPDATA: dossier,
        },
      },
    );
    const fin = Date.now() + 120_000;
    for (;;) {
      try {
        const r = await fetch(`${BASE_LIRE}/livre/${LIVRE_GITHUB}/lire`);
        if (r.status === 200) break;
      } catch {
        /* le serveur démarre */
      }
      if (Date.now() > fin) throw new Error("Le serveur dédié de Lire n'a pas démarré.");
      await new Promise((ok) => setTimeout(ok, 500));
    }
  });

  test.afterAll(() => {
    serveur?.kill();
    if (dossier !== "")
      rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  test("sommaire, chapitre suivant et précédent, sans erreur, 1 280 et 390 px", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/livre/${LIVRE_GITHUB}/lire`);
    await expect(page.getByTestId("sommaire").getByRole("link")).toHaveCount(3);
    await expect(page.getByTestId("texte-chapitre")).toBeVisible();
    await page.getByTestId("chapitre-suivant").click();
    await expect(page).toHaveURL(/chapitre=1/);
    await page.getByTestId("chapitre-precedent").click();
    await expect(page).toHaveURL(/chapitre=0/);
    await page.screenshot({ path: "test-results/lire-1280.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 800 });
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/lire-390.png", fullPage: true });
    expect(erreurs).toEqual([]);
  });

  test("un chapitre non écrit montre l'état vide, sans erreur", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/ex-en-cours/lire?chapitre=1`);
    await expect(page.getByText("Ce chapitre n'est pas encore écrit")).toBeVisible();
    await expect(page.getByTestId("texte-chapitre")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });

  test("HTML hostile affiché comme du texte, accents et guillemets gardés dans le passage", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=1`);
    await expect(page.getByText("<b>texte hostile</b>", { exact: false })).toBeVisible();
    await expect(page.getByTestId("texte-chapitre").locator("script, img, b")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { __pirate?: number }).__pirate),
    ).toBeUndefined();
    const phrase = "« C’est l’été\u00a0! » dit-il, là où l’été éclôt.";
    await selectionner(page, phrase);
    await expect(page.getByTestId("passage-choisi").locator("blockquote")).toHaveText(phrase);
    expect(erreurs).toEqual([]);
  });

  test("une sélection qui traverse du gras est refusée avec un message clair ; le bloc entier est accepté", async ({
    page,
  }) => {
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=0`);
    await selectionner(page, "avec du gras et un lien");
    await expect(page.getByTestId("passage-balisage")).toContainText("mise en forme");
    await expect(page.getByTestId("commenter-passage")).toBeDisabled();
    await selectionner(page, "Un paragraphe avec du gras et un lien sûr à suivre.");
    await expect(page.getByTestId("passage-balisage")).toHaveCount(0);
    await expect(page.getByTestId("commenter-passage")).toBeEnabled();
  });

  test("un passage répété demande d'élargir la sélection", async ({ page }) => {
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=0`);
    await selectionner(page, "Arrose le soir.");
    await expect(page.getByTestId("passage-repete")).toBeVisible();
  });

  test("clavier : Entrée sur un lien le suit, il ne sélectionne pas le bloc", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page
      .context()
      .route("https://exemple.fr/**", (r) => r.fulfill({ body: "ok", contentType: "text/html" }));
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=0`);
    await page.getByRole("link", { name: "lien sûr" }).focus();
    const ouverture = page.waitForEvent("popup");
    await page.keyboard.press("Enter");
    const popup = await ouverture;
    await expect(popup).toHaveURL(/exemple\.fr\/guide/);
    await expect(page.getByTestId("passage-choisi")).not.toContainText("Passage choisi");
    expect(erreurs).toEqual([]);
  });

  test("sélection au clavier : Tab puis Entrée choisit le paragraphe, un commentaire part en attente, un second sur un autre passage part aussi", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=1`);
    await page.locator("[data-passage]").first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("passage-choisi")).toContainText("Passage choisi");
    await page.getByTestId("commenter-passage").click();
    await page.getByLabel("Ta remarque sur ce passage").fill("Plus simple, s'il te plaît.");
    await page.getByTestId("envoyer").click();
    await expect(page.getByText("En attente de prise en compte")).toBeVisible();
    await expect(page.getByTestId("demande-acceptee")).toHaveCount(0);
    // Une commande en attente ne bloque pas la suivante, sur un autre passage.
    await selectionner(page, "Dernier paragraphe, simple et unique.");
    await expect(page.getByTestId("commenter-passage")).toBeEnabled();
    await page.getByTestId("commenter-passage").click();
    await page.getByLabel("Ta remarque sur ce passage").fill("Très bien.");
    await page.getByTestId("envoyer").click();
    await expect(page.getByText("En attente de prise en compte")).toBeVisible();
    expect(erreurs).toEqual([]);
  });

  test("double clic sur Envoyer : une seule attente, aucune erreur", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=2`);
    await selectionner(page, "Conclusion : un potager se soigne un peu chaque jour.");
    await page.getByTestId("commenter-passage").click();
    await page.getByLabel("Ta remarque sur ce passage").fill("Merci.");
    await page.getByTestId("envoyer").dblclick();
    await expect(page.getByText("En attente de prise en compte")).toHaveCount(1);
    await expect(page.getByTestId("demande-refusee")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });

  test("donnée ancienne : on peut lire, aucune action d'envoi n'est possible, la raison est dite", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(`/livre/ex-cache/lire?chapitre=2`);
    await expect(page.getByTestId("donnee-ancienne")).toBeVisible();
    await expect(page.getByTestId("lecture-sans-reponse")).toContainText("Donnée ancienne");
    await selectionner(page, "Conclusion : un potager se soigne un peu chaque jour.");
    await expect(page.getByTestId("commenter-passage")).toBeDisabled();
    await expect(page.getByTestId("remplacer-phrase")).toBeDisabled();
    await expect(page.getByTestId("refaire-chapitre")).toBeDisabled();
    expect(erreurs).toEqual([]);
  });

  test("hors ligne : on peut lire, pas répondre", async ({ page, context }) => {
    await page.goto(`/livre/${LIVRE_GITHUB}/lire?chapitre=2`);
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByTestId("lecture-sans-reponse")).toContainText("Pas d'internet");
    await expect(page.getByTestId("refaire-chapitre")).toBeDisabled();
    await context.setOffline(false);
  });
});
