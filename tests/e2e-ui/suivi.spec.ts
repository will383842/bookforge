/** Suivi (3.8e). Serveur et source d'exemples comme `mes-livres.spec.ts`. */
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { EXEMPLES } from "../../packages/shared/src/console/exemples";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_SUIVI ?? "4796";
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
test.afterAll(() => {
  if (serveur?.pid !== undefined) {
    try {
      process.kill(-serveur.pid);
    } catch {
      serveur.kill();
    }
  }
});

/** Toute erreur de console ou de page fait échouer le parcours. */
function surveiller(page: Page): string[] {
  const erreurs: string[] = [];
  page.on("console", (m) => {
    // L'icône du navigateur (favicon) n'existe pas encore dans la coque : hors du périmètre de 3.8e.
    if (m.type() === "error" && !m.location().url.endsWith("/favicon.ico")) erreurs.push(m.text());
  });
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400 && !r.url().endsWith("/favicon.ico"))
      erreurs.push(`${r.status()} ${r.url()}`);
  });
  return erreurs;
}

test.use({ baseURL: URL_SERVEUR, viewport: { width: 1280, height: 800 } });

const POSTS = (page: Page): { n: number } => {
  const c = { n: 0 };
  page.on("request", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"] !== undefined) c.n += 1;
  });
  return c;
};

test("chaque exemple partagé a son suivi : sept étapes, dépense, sans erreur", async ({ page }) => {
  const erreurs = surveiller(page);
  for (const e of EXEMPLES) {
    await page.goto(`/livre/${e.id}/suivi`);
    await expect(page.getByTestId("titre-livre"), e.id).toHaveText(e.titre);
    await expect(page.getByTestId("etapes").locator("> li")).toHaveCount(7);
    await expect(page.getByTestId("depense")).toContainText("$");
  }
  expect(erreurs).toEqual([]);
});

test("livre en cours : chapitres, dernière nouvelle datée, dépense sur plafond, détails repliés", async ({
  page,
}) => {
  await page.goto("/livre/ex-en-cours/suivi");
  await expect(page.getByTestId("chapitres").locator("> li")).toHaveCount(3);
  await expect(page.getByTestId("derniere-nouvelle")).toContainText(
    "Chapitre 1 envoyé en relecture — 12 janvier",
  );
  await expect(page.getByTestId("depense")).toHaveText("8,50 $ sur 60 $");
  const details = page.getByTestId("details");
  await expect(details).not.toHaveAttribute("open", "");
  await details.getByText("Détails").click();
  await expect(page.getByTestId("controles")).toContainText("lisibilité : non fait");
  await expect(page.getByTestId("depense-par-etape")).toContainText("Relecture : non mesuré");
  await expect(page.getByTestId("derniere-lecture")).toContainText("Dernière lecture");
});

test("un livre à accord renvoie vers l'accord", async ({ page }) => {
  await page.goto("/livre/ex-accord-debut/suivi");
  await page.getByTestId("aller-accord").click();
  await expect(page).toHaveURL(/\/accord$/);
});

test("arrêter : confirmation, double clic = une commande, attente dite avec l'étape en cours", async ({
  page,
}) => {
  const posts = POSTS(page);
  await page.goto("/livre/ex-en-cours/suivi");
  await page.getByTestId("bouton-arreter").click();
  const fenetre = page.getByTestId("fenetre-confirmation").filter({ hasText: "Arrêter le livre" });
  await expect(fenetre).toBeVisible();
  await fenetre.getByRole("button", { name: "Oui, arrêter" }).dblclick();
  const retour = page.getByTestId("retour-en_attente");
  await expect(retour).toContainText(/en attente de prise en compte/i);
  await expect(retour).toContainText("L'étape en cours se termine");
  await expect(retour).not.toContainText(/c'est fait/i);
  expect(posts.n).toBe(1);
  await expect(page.getByTestId("bouton-arreter")).toBeDisabled();
});

test("annuler la confirmation n'envoie rien", async ({ page }) => {
  const posts = POSTS(page);
  await page.goto("/livre/ex-en-cours/suivi");
  await page.getByTestId("bouton-arreter").click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByTestId("fenetre-confirmation").filter({ hasText: "Arrêter le livre" }),
  ).toBeHidden();
  expect(posts.n).toBe(0);
});

test("reprendre un livre arrêté", async ({ page }) => {
  await page.goto("/livre/ex-arrete/suivi");
  await expect(page.getByTestId("etat-arrete-par-toi")).toContainText("Rien n'est perdu");
  await expect(page.getByTestId("bouton-arreter")).toHaveCount(0);
  await page.getByTestId("bouton-reprendre").click();
  await page.getByRole("button", { name: "Oui, reprendre" }).click();
  await expect(page.getByTestId("retour-en_attente")).toContainText(
    "En attente de prise en compte",
  );
});

test("plafond : saisie invalide expliquée, refus du moteur affiché avec sa raison", async ({
  page,
}) => {
  await page.goto("/livre/ex-en-cours/suivi");
  await page.getByTestId("champ-plafond").fill("abc");
  await expect(page.getByText("Écris un montant en dollars")).toBeVisible();
  await expect(page.getByTestId("bouton-changer-plafond")).toBeDisabled();
  await page.getByTestId("champ-plafond").fill("5");
  await expect(page.getByText("au moins ce qui est déjà dépensé")).toBeVisible();
  await page.getByTestId("champ-plafond").fill("600");
  await page.getByTestId("bouton-changer-plafond").click();
  await page.getByRole("button", { name: "Oui, changer" }).click();
  await expect(page.getByTestId("retour-refusee")).toContainText(
    "Le moteur refuse un plafond au-dessus de 500 $.",
  );
  // Un plafond accepté : attente, jamais « fait ».
  await page.getByTestId("champ-plafond").fill("80");
  await page.getByTestId("bouton-changer-plafond").click();
  await page.getByRole("button", { name: "Oui, changer" }).click();
  await expect(page.getByTestId("retour-en_attente")).toBeVisible();
});

test("états : plafond atteint, panne avec cause, crédits épuisés", async ({ page }) => {
  await page.goto("/livre/ex-plafond-atteint/suivi");
  await expect(page.getByTestId("etat-plafond-atteint")).toContainText(
    "60 $ dépensés, plafond atteint",
  );
  await page.goto("/livre/ex-en-panne/suivi");
  await expect(page.getByTestId("etat-en-panne")).toBeVisible();
  await page.goto("/livre/ex-credits-epuises/suivi");
  await expect(page.getByTestId("etat-credits-epuises")).toContainText("Le livre est sauvegardé");
});

test("lecture impossible : message simple, sans détail technique", async ({ page }) => {
  await page.goto("/livre/ex-illisible/suivi");
  const m = page.getByTestId("lecture-impossible");
  await expect(m).toBeVisible();
  await expect(m).not.toContainText(/https?:|\.com|undefined|Error|zod/i);
});

test("livre inconnu : page introuvable ; ancien livre local : jamais le suivi GitHub", async ({
  page,
}) => {
  const r = await page.goto("/livre/ex-nexiste-pas/suivi");
  expect(r?.status()).toBe(404);
  await page.goto("/livre/clx1abcd0000abcdefghijklm/suivi");
  // L'ancien écran (base locale, éteinte ici) répond : aucun suivi de livre GitHub n'est montré.
  await expect(page.getByTestId("etapes")).toHaveCount(0);
  await expect(page.getByTestId("navigation-principale")).toBeVisible();
});

test.describe("téléphone, 390 px", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("aucun défilement horizontal ; capture", async ({ page }) => {
    for (const id of ["ex-en-cours", "ex-termine", "ex-accord-livre-fini"]) {
      await page.goto(`/livre/${id}/suivi`);
      const ecart = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(ecart, id).toBeLessThanOrEqual(0);
    }
    await page.goto("/livre/ex-en-cours/suivi");
    await page.screenshot({ path: "test-results/suivi-390.png", fullPage: true });
  });
});

test("capture à 1 280 px", async ({ page }) => {
  await page.goto("/livre/ex-en-cours/suivi");
  await page.screenshot({ path: "test-results/suivi-1280.png", fullPage: true });
});

test("refus tardif du moteur : « en attente » puis « refusée » avec sa raison, boutons de nouveau actifs", async ({
  page,
}) => {
  const erreurs: string[] = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  await page.clock.install();
  await page.goto("/livre/ex-plafond-atteint/suivi");
  await page.getByTestId("bouton-reprendre").click();
  await page.getByRole("button", { name: "Oui, reprendre" }).click();
  await expect(page.getByTestId("retour-en_attente")).toContainText(
    "En attente de prise en compte",
  );
  await expect(page.getByTestId("bouton-reprendre")).toBeDisabled();
  // Le moteur répond après coup : l'écran le montre sans que Will recharge la page.
  // Chaque lecture attend une vraie réponse du serveur : on avance l'horloge par pas.
  await expect(async () => {
    await page.clock.runFor(25_000);
    await expect(page.getByTestId("retour-refusee")).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId("retour-refusee")).toContainText(
    "Le moteur n'a pas pu prendre cette demande en compte",
  );
  await expect(page.getByTestId("retour-en_attente")).toHaveCount(0);
  await expect(page.getByTestId("bouton-reprendre")).toBeEnabled();
  expect(erreurs).toEqual([]);
});

test("commande acceptée après coup : « prise en compte », sans recharger", async ({ page }) => {
  await page.clock.install();
  await page.goto("/livre/ex-arrete/suivi");
  await page.getByTestId("bouton-reprendre").click();
  await page.getByRole("button", { name: "Oui, reprendre" }).click();
  await expect(page.getByTestId("retour-en_attente")).toBeVisible();
  await expect(async () => {
    await page.clock.runFor(25_000);
    await expect(page.getByTestId("retour-en_attente")).toHaveCount(0, { timeout: 1_500 });
  }).toPass({ timeout: 30_000 });
});

test("plafond 60 $ puis 80 $ sans quitter la page : deux commandes, deux identifiants", async ({
  page,
}) => {
  const corps: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") corps.push(r.postData() ?? "");
  });
  await page.clock.install();
  await page.goto("/livre/ex-en-cours/suivi");
  for (const v of ["60", "80"]) {
    await page.getByTestId("champ-plafond").fill(v);
    await page.getByTestId("bouton-changer-plafond").click();
    await page.getByRole("button", { name: "Oui, changer" }).click();
    await expect(page.getByTestId("retour-en_attente")).toBeVisible();
    await expect(async () => {
      await page.clock.runFor(25_000);
      await expect(page.getByTestId("retour-en_attente")).toHaveCount(0, { timeout: 1_500 });
    }).toPass({ timeout: 30_000 });
  }
  const ids = corps.join("\n").match(/cmd-[0-9a-f-]{36}/g) ?? [];
  expect(new Set(ids).size).toBeGreaterThanOrEqual(2);
});

test("origine invalide : message propre, jamais « Ancien livre »", async ({ page }) => {
  await page.goto("/livre/Pas%20Valide/suivi");
  await expect(page.getByText("Ancien livre")).toHaveCount(0);
});

test("donnée du cache : gestes désactivés, raison et date écrites", async ({ page }) => {
  await page.goto("/livre/ex-credits-epuises/suivi");
  await expect(page.getByTestId("derniere-lecture")).toContainText("Donnée ancienne");
  await expect(page.getByTestId("actions-gelees")).toContainText("dernière lecture gardée");
  await expect(page.getByTestId("bouton-reprendre")).toBeDisabled();
  await expect(page.getByTestId("champ-plafond")).toBeVisible();
  await expect(page.getByTestId("bouton-changer-plafond")).toBeDisabled();
});
