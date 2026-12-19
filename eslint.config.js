// ESLint 9 — configuration plate (flat config), TypeScript strict (docs/03 §1).
import tseslint from "typescript-eslint";
import prettierConfig from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/generated/**",
      "**/*.d.ts",
      "docs/**",
      // Scripts de couverture hors dépôt applicatif (déjà exclus de prettier) : chemins
      // absolus voulus, propres à la machine de Will.
      "_cover/**",
    ],
  },
  ...tseslint.configs.recommended,
  prettierConfig,
  {
    rules: {
      // ADR/CLAUDE.md : aucun `any` non justifié — un `any` doit porter une
      // dérogation explicite (eslint-disable-next-line + raison).
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      "no-console": "off",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-restricted-syntax": [
        "error",
        {
          // docs/02 §4 : aucun chemin absolu en dur — tout passe par shared/paths.ts
          selector: "Literal[value=/^(?:[A-Za-z]:[\\\\/]|\\/(?:home|Users|var|etc|opt)\\/)/]",
          message:
            "Chemin absolu en dur interdit (docs/02 §4) : utiliser packages/shared/src/paths.ts.",
        },
      ],
    },
  },
  {
    // Les tests peuvent utiliser des chemins temporaires et des doublures typées large.
    files: ["**/*.test.ts", "**/*.spec.ts", "tests/**/*.ts", "**/__fixtures__/**/*.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
  {
    files: ["scripts/**/*.mjs", "*.js", "*.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
);
