/**
 * `scripts/gate.mjs` n'a pas de package propre (racine du monorepo) et son glob
 * `include` (vitest.config.ts) ne couvre pas `scripts/**`, donc ce fichier vit ici,
 * sous `tests/`, comme le Livre d'Or — c'est le seul endroit d'où il est réellement
 * exécuté par `pnpm exec vitest run`.
 *
 * `gate.mjs` n'exposant aucune fonction testable (script top-level), on le teste en
 * l'exécutant réellement en sous-processus : c'est le seul filtre (`only`) qui ne
 * déclenche AUCUNE commande externe (aucune étape ne correspond), donc sans risque
 * de lancer récursivement prettier/eslint/tsc/vitest depuis l'intérieur de vitest.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GATE_SCRIPT = join(REPO_ROOT, "scripts", "gate.mjs");

describe("pnpm gate <étape inconnue> (docs/16 §3, docs/17 §4)", () => {
  it("ne doit JAMAIS annoncer GATE VERT quand le filtre ne correspond à aucune étape connue", () => {
    // `pnpm gate etape-qui-nexiste-pas` : une faute de frappe dans le nom d'étape,
    // ou une étape renommée/retirée. STEPS.filter ne retient rien, results reste
    // vide, et Math.max(...[]) / le calcul de failed.length ne doivent pas produire
    // un verdict vert : c'est le pire des faux positifs pour un gate qualité.
    const result = spawnSync(
      process.execPath,
      [GATE_SCRIPT, "etape-qui-nexiste-vraiment-pas-du-tout"],
      { encoding: "utf8", cwd: REPO_ROOT },
    );
    expect(result.stdout).not.toContain("GATE VERT");
    expect(result.status).not.toBe(0);
  });
});
