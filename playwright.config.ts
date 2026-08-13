/**
 * Les tests d'interface (docs/16 §1 : « E2E UI (Playwright) — les 6 exigences UX
 * contractuelles du doc 14 §3 + parcours »).
 *
 * Trois décisions valent d'être dites :
 *
 * 1. **Une base à part, nommée `_ui`.** L'étiquette de suite est posée AVANT le calcul de
 *    l'URL, comme le Livre d'Or pose la sienne. Sans elle, la suite d'interface écrirait
 *    dans la base des tests d'intégration ; le premier `TRUNCATE` de l'autre suite ferait
 *    disparaître le livre de la scène en plein test, et l'échec accuserait l'interface.
 * 2. **La build de PRODUCTION est servie**, jamais le mode développement (voir
 *    `scripts/studio-e2e-server.mjs`).
 * 3. **Un seul navigateur, Chromium.** docs/14 ne promet pas un support multi-navigateurs :
 *    le Studio est une application locale, lancée par `bookforge up` dans le navigateur de
 *    la machine. Tripler la durée du gate pour valider Safari serait payer une garantie que
 *    personne n'a demandée.
 */

import { defineConfig, devices } from "@playwright/test";
import { testDatabaseUrl } from "@bookforge/db/testing";
import { PORT_WS_TESTS } from "./tests/e2e-ui/scene";

// AVANT le calcul de l'URL : `testDatabaseUrl` compose le nom de base à partir de cette
// variable, et la lecture se fait à l'appel, pas au chargement du module.
process.env.BOOKFORGE_TEST_SUITE = "ui";

const PORT = process.env.BOOKFORGE_E2E_PORT ?? "4782";
const BASE_URL = `http://127.0.0.1:${PORT}`;
/**
 * Le port du canal temps réel PENDANT LES TESTS — délibérément différent du 4781 de
 * production (docs/02 §3).
 *
 * Il valait 4781, celui du vrai worker. Un `bookforge up` en cours — le cas NORMAL quand on
 * fabrique un livre — le tenait donc déjà, et la suite se bloquait sans un mot : le serveur
 * du worker acceptait la sonde HTTP de Playwright et ne répondait jamais. Vingt-cinq
 * minutes, zéro ligne de sortie, aucun test exécuté. Le port du worker répond désormais à
 * `/sante` (D-082), mais la vraie correction est ici : les deux ne se disputent plus rien.
 */
const PORT_WS = PORT_WS_TESTS;

export default defineConfig({
  testDir: "tests/e2e-ui",
  globalSetup: "./tests/e2e-ui/global-setup.ts",
  // La scène est UNE, partagée : deux travailleurs qui valideraient le même checkpoint en
  // même temps poseraient deux commandes concurrentes et se liraient l'un l'autre.
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node scripts/studio-e2e-server.mjs",
      url: BASE_URL,
      reuseExistingServer: false,
      // La build de production du Studio prend une minute sur une machine chargée ; le
      // défaut de Playwright (60 s) la couperait au milieu.
      timeout: 300_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        BOOKFORGE_E2E_PORT: PORT,
        // Le Studio doit lire la base de la SCÈNE, pas celle de travail. L'URL est calculée
        // ici, dans le processus qui connaît l'étiquette de suite.
        DATABASE_URL: urlDeLaBaseUi(),
        /**
         * La timeline doit viser la DOUBLURE, pas le worker de la machine. Lu à l'exécution
         * par le composant serveur et passé en propriété — surtout PAS un `NEXT_PUBLIC_*` :
         * celui-là serait gravé dans le bundle à la compilation, et cette build écrit dans
         * le même `.next` que celle que `bookforge up` sert. On y figerait le port des
         * tests pour le vrai Studio.
         */
        BOOKFORGE_WS_PORT: PORT_WS,
        NODE_ENV: "production",
      },
    },
    {
      // La doublure du canal temps réel du worker. Sans elle, la timeline ne pouvait
      // jamais passer « en direct » pendant un test, et l'assertion qui la vérifie
      // acceptait donc les deux issues — c'est-à-dire ne vérifiait rien.
      command: "node scripts/ws-doublure.mjs",
      url: `http://127.0.0.1:${PORT_WS}/sante`,
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: "pipe",
      stderr: "pipe",
      env: { BOOKFORGE_WS_PORT: PORT_WS },
    },
  ],
});

/** L'URL de la base `_ui` — celle que le Studio servira pendant toute la suite. */
function urlDeLaBaseUi(): string {
  const url = testDatabaseUrl();
  if (url === undefined) {
    throw new Error(
      "Aucune base de test configurée : les tests d'interface ne peuvent pas démarrer le Studio sans base.",
    );
  }
  return url;
}
