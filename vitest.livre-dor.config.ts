import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Le LIVRE D'OR — test e2e maître (docs/16 §1).
 *
 * Il a sa propre configuration, et le gate le lance séparément, pour UNE raison : sa durée
 * doit être visible. docs/16 fixe une cible de moins de cinq minutes, et un test noyé dans
 * les 900 autres ne la rendrait jamais mesurable. « Toute évolution qui casse le Livre d'Or
 * bloque le lot. »
 *
 * `fileParallelism: false` : le Livre d'Or écrit un livre entier en base. Deux fichiers
 * concurrents sur la même base de test se marcheraient dessus, et l'échec ressemblerait à un
 * défaut du pipeline plutôt qu'à un défaut du harnais.
 */
/**
 * L'étiquette de suite est posée AUSSI sur le processus principal, pas seulement dans
 * `test.env` : `globalSetup` tourne ici, avant tout travailleur, et c'est elle qui lui dit
 * quelles bases purger. Sans elle, la purge du Livre d'Or viserait la racine de la suite
 * principale — donc les bases d'une exécution voisine, en plein milieu de son travail.
 */
process.env.BOOKFORGE_TEST_SUITE = "livredor";

export default defineConfig({
  test: {
    include: ["tests/livre-dor/**/*.test.ts"],
    globalSetup: ["./vitest.global-setup.ts"],
    /**
     * Base de données PROPRE au Livre d'Or.
     *
     * `VITEST_POOL_ID` ne distingue que les travailleurs d'une même exécution : la suite
     * unitaire et celle-ci commencent toutes deux à 1 et se retrouvaient donc dans la même
     * base. Le Livre d'Or y écrit un livre entier, et le test de restauration de
     * `packages/db` relevait ses 52 `StepState` comme un écart. C'est ce qui rendait le gate
     * rouge une fois sur deux — et un gate non reproductible ne prouve rien (docs/17 §4).
     */
    env: {
      BOOKFORGE_TEST_SUITE: "livredor",
      /**
       * Racine de données PROPRE à l'e2e. Sans elle, chaque exécution du Livre d'Or
       * écrivait ses rendus (visuels, couverture) sous la VRAIE racine
       * `~/BookForge/assets/<bookId>` — dix dossiers orphelins en une matinée de lot 5,
       * la même famille d'incident que l'étalonnage du lot 4. Tout vit désormais sous
       * `assets/e2e`, effaçable d'un bloc sans toucher aux données réelles.
       */
      BOOKFORGE_HOME: join(homedir(), "BookForge", "assets", "e2e"),
    },
    environment: "node",
    globals: false,
    restoreMocks: true,
    pool: "forks",
    fileParallelism: false,
    // Le livre entier en mock : long par nature, mais très en dessous de la cible de
    // docs/16 (< 5 min). Un plafond serré ferait échouer le test sur une machine lente
    // plutôt que sur un défaut.
    testTimeout: 240_000,
    hookTimeout: 120_000,
  },
});
