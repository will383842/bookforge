import { defineConfig } from "vitest/config";

/**
 * Suite unitaire + intégration (docs/16 §1). Le Livre d'Or (test e2e maître) vit dans
 * `tests/livre-dor` et est lancé séparément par le gate pour que sa durée soit visible.
 * L'e2e UI (Playwright) a sa propre configuration (lot 8).
 */
export default defineConfig({
  test: {
    include: ["packages/**/*.test.ts", "apps/worker/**/*.test.ts", "tests/**/*.test.ts"],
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
      include: ["packages/*/src/**/*.ts", "apps/worker/src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/__fixtures__/**", "packages/*/src/**/index.ts"],
      reportsDirectory: "coverage",
    },
  },
});
