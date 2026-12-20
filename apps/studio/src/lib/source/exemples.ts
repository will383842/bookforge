/**
 * LA SOURCE FACTICE de la console (exemples partagés), pour les tests d'interface.
 * Pas de `server-only` ici (la frontière de `lib/source` n'en autorise que deux fichiers) :
 * l'appelant garde `server-only`, et `exemplesAutorises` refuse la production.
 */
import type { EtatLivre } from "@bookforge/shared";
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";

/** Un livre dont l'état n'a pas pu être lu : son identifiant et une raison en français. */
export interface LivreNonLu {
  livre: string;
  raison: string;
}

/** La source factice est choisie par l'environnement, refusée en production sauf test dédié. */
export function exemplesAutorises(env: Record<string, string | undefined>): boolean {
  if (env.BOOKFORGE_CONSOLE_SOURCE !== "exemples") return false;
  if (env.NODE_ENV === "production" && env.BOOKFORGE_E2E !== "1") return false;
  return true;
}

/**
 * Les livres d'exemple, et ceux qu'on déclare « illisibles » pour un test
 * (`BOOKFORGE_EXEMPLES_NON_LUS=ex-casse,ex-autre`, identifiants de forme simple seulement).
 */
export function livresExemples(env: Record<string, string | undefined>): {
  livres: readonly EtatLivre[];
  nonLus: LivreNonLu[];
} {
  const noms = (env.BOOKFORGE_EXEMPLES_NON_LUS ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x));
  return {
    livres: EXEMPLES,
    nonLus: noms.map((livre) => ({ livre, raison: "Fichier d'état illisible (exemple de test)." })),
  };
}
