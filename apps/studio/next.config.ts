import type { NextConfig } from "next";

/**
 * Le Studio (docs/14) — l'UI, rien d'autre : « ne fait JAMAIS d'appel LLM direct, ni
 * d'écriture d'artefacts » (docs/02 §2). Il lit l'état en base et écrit des commandes ;
 * le worker exécute.
 */
const config: NextConfig = {
  reactStrictMode: true,
  // Prisma est natif : il doit rester EXTERNE au bundle serveur, sinon le moteur de
  // requête n'est pas trouvé au runtime de production.
  serverExternalPackages: ["@prisma/client", ".prisma/client"],
  typedRoutes: true,
  eslint: {
    // Le lint du dépôt est central (`pnpm gate`, eslint flat config) : la passe intégrée
    // de Next ferait un second linter aux règles divergentes.
    ignoreDuringBuilds: true,
  },
};

export default config;
