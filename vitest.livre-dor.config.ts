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
export default defineConfig({
  test: {
    include: ["tests/livre-dor/**/*.test.ts"],
    /**
     * Base de données PROPRE au Livre d'Or.
     *
     * `VITEST_POOL_ID` ne distingue que les travailleurs d'une même exécution : la suite
     * unitaire et celle-ci commencent toutes deux à 1 et se retrouvaient donc dans la même
     * base. Le Livre d'Or y écrit un livre entier, et le test de restauration de
     * `packages/db` relevait ses 52 `StepState` comme un écart. C'est ce qui rendait le gate
     * rouge une fois sur deux — et un gate non reproductible ne prouve rien (docs/17 §4).
     */
    env: { BOOKFORGE_TEST_SUITE: "livredor" },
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
