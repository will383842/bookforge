/**
 * Chargement des fixtures versionnées (docs/05 §5).
 *
 * Le mock lit `packages/llm/fixtures/<promptKey>.json`. Le dossier est la SOURCE, le
 * `Record` passé en mémoire n'est qu'une commodité de test : c'est ce qui rend les golden
 * files de docs/16 possibles, puisque le contenu est versionné avec le code.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BookForgeError } from "@bookforge/shared";
import type { MockFixture } from "./mock";

/** Racine du dossier de fixtures, résolue depuis ce fichier (jamais un chemin en dur). */
export function fixturesRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
}

/**
 * Charge toutes les fixtures présentes sur disque. Une fixture illisible LÈVE au lieu
 * d'être ignorée : un mock qui saute silencieusement un fichier corrompu ferait échouer
 * le Livre d'Or très loin de la cause.
 */
export function loadFixtures(directory: string = fixturesRoot()): Record<string, MockFixture> {
  if (!existsSync(directory)) return {};
  const fixtures: Record<string, MockFixture> = {};

  for (const name of readdirSync(directory)) {
    if (!name.endsWith(".json")) continue;
    const promptKey = name.slice(0, -".json".length);
    const path = join(directory, name);
    try {
      fixtures[promptKey] = JSON.parse(readFileSync(path, "utf8")) as MockFixture;
    } catch (error) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Fixture illisible « ${name} » : ${error instanceof Error ? error.message : String(error)}`,
        { path },
      );
    }
  }
  return fixtures;
}
