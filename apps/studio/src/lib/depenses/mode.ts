/** La source factice (exemples partagés) : choisie par l'environnement, refusée en production. */
export function exemplesAutorises(env: Record<string, string | undefined>): boolean {
  if (env.BOOKFORGE_CONSOLE_SOURCE !== "exemples") return false;
  if (env.NODE_ENV === "production" && env.BOOKFORGE_E2E !== "1") return false;
  return true;
}
