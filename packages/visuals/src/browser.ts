/**
 * L'unique Chromium de la chaîne de rendu (docs/11 §1.3 : « rendu Chromium headless
 * (Playwright) »). Un navigateur par processus, des pages jetables par rendu : lancer un
 * Chromium par image multiplierait les secondes de démarrage par le nombre de visuels.
 */

import { chromium, type Browser } from "playwright";

let partage: Promise<Browser> | undefined;

/** Le navigateur partagé — lancé au premier rendu, réutilisé ensuite. */
export async function getRenderBrowser(): Promise<Browser> {
  partage ??= chromium.launch({ headless: true });
  return partage;
}

/** Ferme le navigateur partagé. À appeler en fin de run (ou de suite de tests). */
export async function closeRenderBrowser(): Promise<void> {
  if (partage === undefined) return;
  const navigateur = await partage;
  partage = undefined;
  await navigateur.close();
}
