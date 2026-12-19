import "server-only";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { getPaths } from "@bookforge/shared";
import { creerLecteurJeton, dossierConsole } from "./jeton";
import { creerSource } from "./source";
import type { SourceLivres } from "./types";
import { instanceUnique } from "./unique";

export { identifiantCommande } from "./commandes";
export type * from "./types";

/** La source du processus : un seul client, donc un seul budget d'appels et un seul cache. */
export function source(): SourceLivres {
  return instanceUnique("bookforge.console.source", creerInstance);
}

function creerInstance(): SourceLivres {
  let racineDepot: string;
  try {
    racineDepot = getPaths().root;
  } catch {
    racineDepot = process.cwd();
  }
  const lecteur = creerLecteurJeton({ env: process.env, racineDepot, existe: existsSync });
  return creerSource({
    fetch: (...a) => fetch(...a),
    maintenant: () => Date.now(),
    lireJeton: () => lecteur.lire(),
    oublierJeton: () => lecteur.oublier(),
    dossier: dossierConsole(process.env) ?? join(tmpdir(), "BookForge-Console"),
  });
}
