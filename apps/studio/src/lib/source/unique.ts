/**
 * Une seule instance par processus, gardée sur `globalThis` : Next recharge les modules
 * (développement) ou les duplique entre routes ; sans cela, chaque copie aurait son propre
 * budget d'appels et ne saurait pas qu'un 401 a déjà arrêté les autres.
 */
export function instanceUnique<T>(cle: string, fabriquer: () => T): T {
  const g = globalThis as unknown as Record<symbol, unknown>;
  const k = Symbol.for(cle);
  if (g[k] === undefined) g[k] = fabriquer();
  return g[k] as T;
}
