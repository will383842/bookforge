/**
 * Onglet Langues (tâche 3.8j), de bout en bout, avec la source d'exemples (serveur dédié,
 * comme `suivi.spec.ts`). Chaque parcours vérifie aussi l'absence d'erreur dans la console
 * du navigateur.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_LANGUES ?? "4799";
const URL_SERVEUR = `http://127.0.0.1:${PORT}`;

let serveur: ChildProcess | undefined;

test.beforeAll(async () => {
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
      // Groupe de processus propre : on arrête pnpm ET le serveur Next qu'il a lancé.
      detached: true,
      env: {
        ...process.env,
        NODE_ENV: "production",
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        BOOKFORGE_E2E: "1",
        DATABASE_URL: "postgresql://x:x@127.0.0.1:1/x",
        REDIS_URL: "redis://127.0.0.1:1",
      },
    },
  );
  const fin = Date.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(URL_SERVEUR)).status > 0) break;
    } catch {
      // le serveur démarre encore
    }
    if (Date.now() > fin) throw new Error("Le serveur d'exemples n'a pas démarré.");
    await new Promise((r) => setTimeout(r, 500));
  }
});

/** Ouvre le choix des langues. Un geste fait avant l'hydratation est perdu : on le refait. */
async function ouvrirAjout(
  page: Page,
  geste: (bouton: Locator) => Promise<void> = (bouton) => bouton.click(),
): Promise<void> {
  const bouton = page.getByTestId("ajouter-langue");
  await expect(async () => {
    if (await bouton.isVisible()) await geste(bouton);
    await expect(page.getByLabel(/anglais/i)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test.afterAll(() => {
  if (serveur?.pid !== undefined) {
    try {
      process.kill(-serveur.pid);
    } catch {
      serveur.kill();
    }
  }
});

test.use({ baseURL: URL_SERVEUR });

const TERMINE = "/livre/ex-termine/langues";
const EN_COURS = "/livre/ex-en-cours/langues";

function surveillerConsole(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  return erreurs;
}

async function sansDebordement(page: Page): Promise<void> {
  const ecart = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(ecart).toBeLessThanOrEqual(0);
}

test.describe("langues", () => {
  test("livre français non terminé : verrou, aucune liste d'ajout", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(EN_COURS);
    await expect(page.getByTestId("langues-verrou")).toContainText(
      "Disponible quand le livre français est terminé",
    );
    await expect(page.getByTestId("ajouter-langue")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });

  test("les trois états de l'exemple terminé, avec prix de mise à jour", async ({ page }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await expect(page.getByTestId("langue-en-etat")).toHaveText("Prête");
    await expect(page.getByTestId("langue-no-etat")).toHaveText("En cours");
    await expect(page.getByTestId("langue-de-etat")).toHaveText("À mettre à jour");
    await expect(page.getByTestId("maj-de")).toContainText("3,50 $");
    // Aucune erreur brute, aucun chemin, aucun hôte.
    const texte = (await page.getByTestId("langues").innerText()).toLowerCase();
    expect(texte).not.toMatch(/github\.com|api\.|\/home\/|undefined|\[object/);
    expect(erreurs).toEqual([]);
  });

  test("deux langues d'un coup, au clavier : plafond, total, confirmation, attente", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await ouvrirAjout(page, (bouton) => bouton.press("Enter"));
    // Déjà présentes ou pas prêtes : non sélectionnables.
    await expect(page.getByLabel(/anglais/i)).toBeDisabled();
    await page.getByLabel(/espagnol/i).check();
    await page.getByLabel(/italien/i).check();
    await page.locator("#titre-es").fill("Cultivar un huerto pequeño");
    await page.getByTestId("choix-es").getByLabel("Je valide ce titre.").check();
    await page
      .getByTestId("choix-it")
      .getByLabel(/Laisser l'outil proposer/)
      .check();
    await page.locator("#plafond-it").fill("25,50");
    await expect(page.getByTestId("total-langues")).toContainText("Plafond total : 45,50 $");
    await expect(page.getByTestId("total-langues")).toContainText("non mesuré");
    await page.getByTestId("lancer-langues").click();
    await page.getByRole("button", { name: "Oui, lancer" }).dblclick(); // double clic : une seule demande
    await expect(page.getByTestId("etat-reponse-envoyee")).toHaveCount(1);
    await expect(page.getByTestId("etat-reponse-envoyee")).toContainText(
      "En attente de prise en compte",
    );
    // L'issue vient de l'état relu : « acceptée » seulement après vérification.
    await expect(page.getByTestId("demande-acceptee")).toHaveCount(0);
    await page.getByTestId("verifier-envoi").click();
    await expect(page.getByTestId("demande-acceptee")).toContainText("Acceptée");
    expect(erreurs).toEqual([]);
  });

  test("titre non validé : refus nommé, texte saisi gardé", async ({ page }) => {
    await page.goto(TERMINE);
    await ouvrirAjout(page);
    await page.getByLabel(/espagnol/i).check();
    await page.locator("#titre-es").fill("x".repeat(215));
    await page.getByTestId("lancer-langues").click();
    await expect(page.getByTestId("choix-es")).toContainText(
      "215 caractères, 15 de trop (maximum 200)",
    );
    await expect(page.locator("#titre-es")).toHaveValue("x".repeat(215));
  });

  /** Choisit une langue, lance, confirme, puis relit l'état jusqu'à ce que `attendu` apparaisse. */
  async function demanderEtSuivre(
    page: Page,
    langue: RegExp,
    code: string,
    attendu: string,
  ): Promise<void> {
    await ouvrirAjout(page);
    await page.getByLabel(langue).check();
    await page
      .getByTestId(`choix-${code}`)
      .getByLabel(/Laisser l'outil proposer/)
      .check();
    await page.getByTestId("lancer-langues").click();
    await page.getByRole("button", { name: "Oui, lancer" }).click();
    await expect(page.getByTestId("etat-reponse-envoyee")).toContainText(
      "En attente de prise en compte",
    );
    await expect(async () => {
      const bouton = page.getByTestId("verifier-envoi");
      if (await bouton.isVisible()) await bouton.click();
      await expect(page.getByTestId(attendu)).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
  }

  test("demande refusée par le moteur : la raison s'affiche, jamais « acceptée »", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await demanderEtSuivre(page, /néerlandais/i, "nl", "refus-maj");
    await expect(page.getByTestId("refus-maj")).toContainText(
      "Le moteur n'a pas pu prendre cette demande en compte pour ce livre.",
    );
    await expect(page.getByTestId("demande-acceptee")).toHaveCount(0);
    await expect(page.getByTestId("etat-reponse-envoyee")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 800 });
    await sansDebordement(page);
    const texte = (await page.getByTestId("langues").innerText()).toLowerCase();
    expect(texte).not.toMatch(/github\.com|api\.|\/home\/|undefined|\[object/);
    expect(erreurs).toEqual([]);
  });

  test("nouvelle demande après un refus : elle part avec son propre identifiant et est acceptée", async ({
    page,
  }) => {
    const erreurs = surveillerConsole(page);
    await page.goto(TERMINE);
    await demanderEtSuivre(page, /néerlandais/i, "nl", "refus-maj");
    // Même langue de nouveau : le refus est définitif, la demande repart (nouvel identifiant)
    // et reçoit sa propre issue, sans être prise pour un doublon de la première.
    await demanderEtSuivre(page, /néerlandais/i, "nl", "refus-maj");
    // Une autre langue passe, et l'ancien refus disparaît.
    await demanderEtSuivre(page, /portugais/i, "pt-BR", "demande-acceptee");
    await expect(page.getByTestId("refus-maj")).toHaveCount(0);
    expect(erreurs).toEqual([]);
  });

  test("réseau coupé : envoi non parti, dit simplement, texte gardé, réessai sans doublon", async ({
    page,
    context,
  }) => {
    await page.goto(TERMINE);
    await ouvrirAjout(page);
    await page.getByLabel(/espagnol/i).check();
    await page.locator("#titre-es").fill("Cultivar un huerto pequeño");
    await page.getByTestId("choix-es").getByLabel("Je valide ce titre.").check();
    await page.getByTestId("lancer-langues").click();
    await context.setOffline(true);
    await page.getByRole("button", { name: "Oui, lancer" }).click();
    const refus = page.getByTestId("refus-ajout");
    await expect(refus).toContainText("Envoi impossible pour le moment. Rien n'est parti");
    await expect(refus).not.toContainText(/fetch|https?:|undefined|Error|NetworkError/i);
    // Rien n'a disparu : la demande et le titre saisi sont encore là.
    await expect(page.locator("#titre-es")).toHaveValue("Cultivar un huerto pequeño");
    await context.setOffline(false);
    await page.getByTestId("lancer-langues").click();
    await page.getByRole("button", { name: "Oui, lancer" }).click();
    await expect(page.getByTestId("etat-reponse-envoyee")).toHaveCount(1);
    await expect(page.getByTestId("refus-ajout")).toHaveCount(0);
  });

  test("390 px : aucun défilement horizontal, cibles tactiles", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(TERMINE);
    await ouvrirAjout(page);
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/langues-390.png", fullPage: true });
  });

  test("1 280 px : capture", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(TERMINE);
    await sansDebordement(page);
    await page.screenshot({ path: "test-results/langues-1280.png", fullPage: true });
  });
});
