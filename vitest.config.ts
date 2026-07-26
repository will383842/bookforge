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
    // Les tests d'intégration touchent Postgres/Redis : un seul fork évite les
    // collisions de schéma entre fichiers (docs/16 §1).
    pool: "forks",
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html"],
      include: ["packages/*/src/**/*.ts"],
      exclude: ["**/*.test.ts", "**/__fixtures__/**", "packages/*/src/**/index.ts"],
      reportsDirectory: "coverage",
    },
  },
});
