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

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    // Descente récursive : les jeux de fixtures se rangent par dossier (`livre-dor/`), ce
    // qui les rend lisibles et remplaçables d'un bloc. Un seul dossier plat aurait mêlé le
    // Livre d'Or aux fixtures de démonstration, et personne n'aurait su lesquelles bouger.
    if (entry.isDirectory()) {
      // Le contrôle de doublon doit franchir la frontière des dossiers : une même clé définie
      // dans `fixtures/E3.json` et dans `fixtures/livre-dor/E3.json` est exactement le cas
      // « deux fichiers, un gagnant arbitraire », et `Object.assign` l'aurait tranché en
      // silence selon l'ordre de lecture du système de fichiers.
      for (const [clef, valeur] of Object.entries(loadFixtures(join(directory, entry.name)))) {
        refuserDoublon(fixtures, clef, join(directory, entry.name));
        fixtures[clef] = valeur;
      }
      continue;
    }
    if (!entry.name.endsWith(".json")) continue;
    // Le nom porte `<promptKey>` ou `<promptKey>@<stepKey>`, les `:` du `stepKey` étant
    // écrits `-` : `:` est interdit dans un nom de fichier Windows, et le dépôt doit se
    // cloner partout. La clé rendue est celle que `MockTransport` cherche.
    const clef = entry.name.slice(0, -".json".length);
    const path = join(directory, entry.name);
    refuserDoublon(fixtures, clef, path);
    try {
      fixtures[clef] = JSON.parse(readFileSync(path, "utf8")) as MockFixture;
    } catch (error) {
      throw new BookForgeError(
        "CONFIG_INVALID",
        `Fixture illisible « ${entry.name} » : ${error instanceof Error ? error.message : String(error)}`,
        { path },
      );
    }
  }
  return fixtures;
}

/**
 * Deux fichiers pour une même clé : le second écraserait le premier en silence, et le Livre
 * d'Or partirait avec un contenu que personne n'a choisi.
 */
function refuserDoublon(fixtures: Record<string, MockFixture>, clef: string, path: string): void {
  if (fixtures[clef] === undefined) return;
  throw new BookForgeError(
    "CONFIG_INVALID",
    `Fixture en double pour « ${clef} » : deux fichiers la définissent, dont ${path}.`,
    { path, key: clef },
  );
}
