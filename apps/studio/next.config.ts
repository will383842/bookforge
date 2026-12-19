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
  experimental: {
    /**
     * LE PLAFOND DE CORPS DES SERVER ACTIONS — sans lui, l'import de fond de couverture est
     * INUTILISABLE.
     *
     * Next plafonne le corps d'une Server Action à 1 Mo par défaut et coupe la requête AVANT
     * que l'action ne s'exécute : le navigateur reçoit un 413 opaque (« A server error
     * occurred »), et le contrôle de taille de `import-actions.ts` — qui refuse poliment
     * au-delà de 40 Mo — n'est jamais atteint. L'écran promettait « 40 Mo au plus » et
     * « au moins 2 400 px de large » ; toute couverture répondant à cette consigne pèse plus
     * d'1 Mo. La fonctionnalité était donc morte pour l'usage exact qu'elle annonce.
     *
     * La valeur est délibérément SUPÉRIEURE au plafond du produit (40 Mo) : le corps
     * multipart pèse un peu plus que le fichier seul, et un fichier de 39,9 Mo doit être
     * refusé par le message français de l'action, jamais par une erreur de framework. Le
     * garde-fou qui parle reste `TAILLE_MAX_OCTETS`.
     */
    serverActions: { bodySizeLimit: "48mb" },
    /**
     * Depuis l'ajout de `proxy.ts` (3.8b), Next met en mémoire le corps des requêtes pour
     * le proxy et le TRONQUE à 10 Mo : une image importée de 12 Mo arriverait coupée. Même
     * valeur que le plafond des Server Actions.
     */
    proxyClientMaxBodySize: "48mb",
  },
  eslint: {
    // Le lint du dépôt est central (`pnpm gate`, eslint flat config) : la passe intégrée
    // de Next ferait un second linter aux règles divergentes.
    ignoreDuringBuilds: true,
  },
};

export default config;
