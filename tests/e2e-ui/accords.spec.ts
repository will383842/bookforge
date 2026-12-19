/** Les trois accords (3.8e). Serveur et source d'exemples comme `mes-livres.spec.ts`. */
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = process.env.BOOKFORGE_E2E_ACCORDS ?? "4797";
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

test("sommaire : promesse et sommaire lisibles en entier, empreinte affichée", async ({ page }) => {
  const erreurs = surveiller(page);
  await page.goto("/livre/ex-accord-sommaire/accord");
  await expect(page.getByTestId("partie-promesse")).toContainText("La promesse du livre");
  await expect(page.getByTestId("partie-sommaire")).toContainText("Le sommaire");
  // Texte entier : le dernier élément de liste est là.
  await expect(page.getByTestId("partie-promesse")).toContainText("Deuxième point à retenir.");
  await expect(page.getByTestId("empreinte")).toHaveText("aaaaaaaa");
  expect(erreurs).toEqual([]);
});

test("sommaire : on refuse la promesse sans refuser le sommaire ; remarque obligatoire", async ({
  page,
}) => {
  const posts = POSTS(page);
  await page.goto("/livre/ex-accord-sommaire/accord");
  await page.getByTestId("a-revoir-promesse").click();
  await expect(page.getByText("Écris une remarque")).toBeVisible();
  expect(posts.n).toBe(0);
  await page.getByTestId("remarque-promesse").fill("Trop vague : « pour qui ? »");
  await page.getByTestId("a-revoir-promesse").click();
  await expect(page.getByTestId("etat-reponse-envoyee")).toContainText(
    "En attente de prise en compte",
  );
  expect(posts.n).toBe(1);
  // Le sommaire reste refusable de son côté.
  await expect(page.getByTestId("a-revoir-sommaire")).toBeEnabled();
});

test("début : introduction et chapitre 1 lisibles en entier", async ({ page }) => {
  await page.goto("/livre/ex-accord-debut/accord");
  await expect(page.getByTestId("partie-introduction")).toContainText("Premier point à retenir.");
  await expect(page.getByTestId("partie-chapitre_1")).toContainText("Deuxième point à retenir.");
});

test("« Oui, continue » : double clic = une seule commande, attente jamais « fait »", async ({
  page,
}) => {
  const posts = POSTS(page);
  await page.goto("/livre/ex-accord-debut/accord");
  await page.getByTestId("oui-continue").dblclick();
  await expect(page.getByTestId("etat-reponse-envoyee")).toBeVisible();
  await expect(page.getByTestId("reponse")).not.toContainText(/c'est fait/i);
  expect(posts.n).toBe(1);
  await expect(page.getByTestId("oui-continue")).toBeDisabled();
});

test("« À revoir » exige une remarque, gardée localement après rechargement", async ({ page }) => {
  await page.goto("/livre/ex-accord-debut/accord");
  await page.getByTestId("a-revoir").click();
  await expect(page.getByText("Écris une remarque")).toBeVisible();
  await page.getByTestId("remarque-globale").fill("Chapitre 1 trop long, à resserrer.");
  await page.reload();
  await expect(page.getByTestId("remarque-globale")).toHaveValue(
    "Chapitre 1 trop long, à resserrer.",
  );
});

test("livre fini : un défaut sans décision bloque « Oui, continue »", async ({ page }) => {
  const posts = POSTS(page);
  await page.goto("/livre/ex-accord-livre-fini/accord");
  const oui = page.getByTestId("oui-continue");
  await expect(oui).toBeDisabled();
  await expect(page.getByTestId("aide-continuer")).toContainText("1 défaut sans décision");
  // Le défaut déjà accepté (avec sa raison) est montré, non rouvert.
  await expect(page.getByTestId("defaut-def-002")).toContainText("C'est le style voulu");
  await page.getByTestId("accepter-def-001").check();
  await expect(oui).toBeDisabled(); // raison manquante
  await page.getByTestId("raison-def-001").fill("Voulu : phrase longue assumée.");
  await expect(oui).toBeEnabled();
  await oui.click();
  await expect(page.getByTestId("etat-reponse-envoyee")).toBeVisible();
  expect(posts.n).toBe(1);
});

test("livre fini : corriger ou retirer ne demandent pas de raison ; au clavier", async ({
  page,
}) => {
  await page.goto("/livre/ex-accord-livre-fini/accord");
  await page.getByTestId("retirer-def-001").focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("oui-continue")).toBeEnabled();
  await page.getByTestId("oui-continue").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("etat-reponse-envoyee")).toBeVisible();
});

test("empreinte périmée : réponse refusée, texte saisi gardé, relecture proposée", async ({
  page,
}) => {
  await page.goto("/livre/ex-accord-perime/accord");
  await page.getByTestId("remarque-globale").fill("Il manque un exemple concret.");
  await page.getByTestId("a-revoir").click();
  await expect(page.getByTestId("etat-empreinte-perimee")).toContainText(
    "Ce texte a changé, relis-le",
  );
  await expect(page.getByTestId("remarque-globale")).toHaveValue("Il manque un exemple concret.");
  await page.getByTestId("relire").click();
  await expect(page.getByTestId("empreinte")).not.toHaveText("aaaaaaaa");
  // Avec la nouvelle version lue, la même remarque passe.
  await page.getByTestId("a-revoir").click();
  await expect(page.getByTestId("etat-reponse-envoyee")).toBeVisible();
});

test("un livre qui n'attend aucun accord ne montre aucun formulaire", async ({ page }) => {
  // Le livre en cours n'attend aucun accord : la page le dit, et ne propose rien.
  await page.goto("/livre/ex-en-cours/accord");
  await expect(page.getByText("Rien à décider pour le moment")).toBeVisible();
  await expect(page.getByTestId("formulaire-accord")).toHaveCount(0);
});

test("texte d'un livre : du texte, jamais du HTML", async ({ page }) => {
  await page.goto("/livre/ex-accord-debut/accord");
  expect(await page.getByTestId("texte-accord").locator("script, img, iframe").count()).toBe(0);
});

test.describe("téléphone, 390 px", () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test("aucun défilement horizontal ; capture", async ({ page }) => {
    for (const id of ["ex-accord-sommaire", "ex-accord-debut", "ex-accord-livre-fini"]) {
      await page.goto(`/livre/${id}/accord`);
      const ecart = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(ecart, id).toBeLessThanOrEqual(0);
    }
    await page.goto("/livre/ex-accord-livre-fini/accord");
    await page.screenshot({ path: "test-results/accord-390.png", fullPage: true });
  });
});

test("capture à 1 280 px", async ({ page }) => {
  await page.goto("/livre/ex-accord-sommaire/accord");
  await page.screenshot({ path: "test-results/accord-1280.png", fullPage: true });
});

test("remarque gardée après l’envoi, tant que le moteur n’a pas accepté", async ({ page }) => {
  await page.goto("/livre/ex-accord-sommaire/accord");
  await page.getByTestId("remarque-globale").fill("Reprends la promesse.");
  await page.getByTestId("a-revoir").click();
  await expect(page.getByTestId("remarque-globale")).toHaveValue("Reprends la promesse.");
  await page.reload();
  await expect(page.getByTestId("remarque-globale")).toHaveValue("Reprends la promesse.");
});
