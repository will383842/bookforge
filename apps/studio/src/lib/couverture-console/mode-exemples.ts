/**
 * Source factice de test : `BOOKFORGE_CONSOLE_SOURCE=exemples`, refusée si `NODE_ENV=production`
 * sauf si `BOOKFORGE_E2E=1` (cadre commun, point 4). Aucune donnée réelle.
 */
export function modeExemples(env: Record<string, string | undefined> = process.env): boolean {
  if (env.BOOKFORGE_CONSOLE_SOURCE !== "exemples") return false;
  return env.NODE_ENV !== "production" || env.BOOKFORGE_E2E === "1";
}
