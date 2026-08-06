import { defineConfig } from "vitest/config";

/**
 * Suite unitaire + intégration (docs/16 §1). Le Livre d'Or (test e2e maître) vit dans
 * `tests/livre-dor` et est lancé séparément par le gate pour que sa durée soit visible.
 * L'e2e UI (Playwright) a sa propre configuration (lot 8).
 */
export default defineConfig({
  test: {
    /**
     * `apps/studio` est inclus depuis le lot 8. Il ne l'était pas, et le relecteur casseur
     * a montré ce que cela coûtait : toute la logique de DÉCISION du Studio — synthèse des
     * verdicts, heure de reprise du quota, statut affiché — est de la fonction pure, et
     * elle n'avait aucun test. Quatre défauts de calcul y vivaient, dont deux produisaient
     * un vert menteur sur l'écran qui décide de publier. La couverture, elle, ne les
     * mesurait même pas : elle était aveugle plutôt que rouge.
     */
    include: [
      "packages/**/*.test.ts",
      "apps/worker/**/*.test.ts",
      "apps/studio/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "tests/e2e/**",
      "tests/livre-dor/**",
    ],
    environment: "node",
    globals: false,
    restoreMocks: true,
    // Les tests d'intégration touchent Postgres/Redis. `forks` isole les processus, mais
    // n'en lance PAS qu'un seul : la non-collision entre fichiers est assurée par une base
    // par travailleur (`VITEST_POOL_ID`, voir `packages/db/src/testing.ts`), pas par la
    // sérialisation de toute la suite (docs/16 §1, §3 : le gate reste sous 10 min).
    pool: "forks",
    testTimeout: 60_000,
    // 120 s : depuis le lot 6, la suite contient des intégrations LOURDES (pagination
    // Paged.js dans Chromium, epubcheck en JVM) qui saturent le CPU pendant que les
    // hooks des suites base migrent leur schéma. À 30 s, le gate était rouge une fois
    // sur deux PAR CONTENTION — et un gate non reproductible ne prouve rien (docs/17).
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html"],
      // `apps/worker` est inclus depuis le lot 3 : c'est LÀ que vit le moteur du pipeline
      // (run, contexte, exécution, persistance, éditions, ordonnancement) — près de deux
      // mille lignes qui n'étaient pas mesurées du tout, alors que docs/16 §2 fixe un seuil
      // de 80 % sur le code hors UI.
      // `apps/studio/src/lib` seulement : les composants React sont couverts par
      // Playwright (docs/16 §1), la LOGIQUE l'est ici. Mesurer les `.tsx` gonflerait le
      // dénominateur d'un code que la suite unitaire n'a pas vocation à exécuter.
      include: ["packages/*/src/**/*.ts", "apps/worker/src/**/*.ts", "apps/studio/src/lib/**/*.ts"],
      exclude: ["**/*.test.ts", "**/__fixtures__/**", "packages/*/src/**/index.ts"],
      reportsDirectory: "coverage",
    },
  },
});
