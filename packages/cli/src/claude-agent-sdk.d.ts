/**
 * Déclaration du Claude Agent SDK, dépendance de RUNTIME et non d'installation.
 *
 * Le SDK embarque un binaire natif Claude Code : l'imposer à `pnpm install` alourdirait
 * chaque poste et chaque exécution du gate, alors que tout le projet tourne en mock
 * (ADR-8) et que seul `bookforge smoke --real` en a besoin. Il est donc importé
 * dynamiquement, et cette déclaration permet au typage de passer sans lui.
 *
 * Le jour où il est installé, sa propre déclaration de types prend le dessus.
 */
declare module "@anthropic-ai/claude-agent-sdk" {
  export function query(input: {
    prompt: string;
    options?: Record<string, unknown>;
  }): AsyncIterable<{ type: string; text?: string; [key: string]: unknown }>;
}
