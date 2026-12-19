import "server-only";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { getPaths } from "@bookforge/shared";
import { creerLecteurJeton, dossierConsole } from "./jeton";
import { creerSourceE2E } from "../lecture/source-e2e";
import { creerSource } from "./source";
import type { SourceLivres } from "./types";

export { identifiantCommande } from "./commandes";
export type * from "./types";

let instance: SourceLivres | null = null;

/** La source du processus : un seul client, donc un seul budget d'appels et un seul cache. */
export function source(): SourceLivres {
  if (instance !== null) return instance;
  // Serveur de test dédié : source factice en mémoire, refusée en production hors BOOKFORGE_E2E=1.
  if (process.env.BOOKFORGE_CONSOLE_SOURCE === "exemples") {
    instance = creerSourceE2E(process.env);
    return instance;
  }
  let racineDepot: string;
  try {
    racineDepot = getPaths().root;
  } catch {
    racineDepot = process.cwd();
  }
  const lecteur = creerLecteurJeton({ env: process.env, racineDepot, existe: existsSync });
  instance = creerSource({
    fetch: (...a) => fetch(...a),
    maintenant: () => Date.now(),
    lireJeton: () => lecteur.lire(),
    oublierJeton: () => lecteur.oublier(),
    dossier: dossierConsole(process.env) ?? join(tmpdir(), "BookForge-Console"),
  });
  return instance;
}
