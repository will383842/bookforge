/**
 * Le pont entre `globalSetup` et les tests : le fichier où la scène dépose ses
 * identifiants, et la fonction qui les relit.
 *
 * `lireScene` REFUSE de rendre un objet incomplet. Sans ce contrôle, un `globalSetup`
 * partiellement en échec produirait des identifiants `undefined`, les URL visitées
 * seraient `/livre/undefined`, et les tests échoueraient en accusant l'interface d'un
 * défaut qui vient du harnais.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Sous `.turbo/` : un dossier déjà ignoré par git et par prettier. */
export const CHEMIN_SCENE = join(RACINE, ".turbo", "e2e-ui-scene.json");

/**
 * Le port du canal temps réel PENDANT LES TESTS — jamais 4781, celui du vrai worker.
 *
 * Lu ici, par la configuration comme par les tests, pour qu'un seul endroit décide. Les
 * deux appels à `/pousser` de `parcours.spec.ts` le codaient en dur : déplacer la doublure
 * sans les toucher les aurait envoyés frapper à la porte du worker de la machine — donc,
 * quand un livre se fabrique, à une porte qui ne répond jamais (D-082).
 */
export const PORT_WS_TESTS = process.env.BOOKFORGE_E2E_WS_PORT ?? "4881";

/** L'URL HTTP de la doublure — celle par laquelle un test lui fait diffuser un événement. */
export const URL_DOUBLURE_WS = `http://127.0.0.1:${PORT_WS_TESTS}`;

export interface Scene {
  bookId: string;
  editionId: string;
  runId: string;
  runEnPauseId: string;
  bookEnPauseId: string;
  /** Heure de reprise ISO posée dans le motif de pause quota (exigence UX 3). */
  repriseQuotaIso: string;
}

const CLES: (keyof Scene)[] = [
  "bookId",
  "editionId",
  "runId",
  "runEnPauseId",
  "bookEnPauseId",
  "repriseQuotaIso",
];

export function lireScene(): Scene {
  let brut: unknown;
  try {
    brut = JSON.parse(readFileSync(CHEMIN_SCENE, "utf8"));
  } catch (erreur) {
    throw new Error(
      `La scène des tests d'interface est illisible (${CHEMIN_SCENE}) : le globalSetup a-t-il tourné ?`,
      { cause: erreur },
    );
  }
  if (typeof brut !== "object" || brut === null) {
    throw new Error("La scène des tests d'interface n'est pas un objet.");
  }
  const scene = brut as Record<string, unknown>;
  const manquantes = CLES.filter((cle) => typeof scene[cle] !== "string" || scene[cle] === "");
  if (manquantes.length > 0) {
    throw new Error(`Scène incomplète — identifiants manquants : ${manquantes.join(", ")}`);
  }
  return brut as Scene;
}
