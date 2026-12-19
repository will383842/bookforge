/** Actualisation douce (cadre : pas de sondage serré ; la limite GitHub est partagée). */

export const DELAI_MINIMAL_MS = 60_000;
const DELAI_HORS_LIGNE_MS = 120_000;

/**
 * Délai avant la prochaine lecture, ou `null` : on s'arrête. Onglet caché ou livre qui ne
 * tourne pas = aucune lecture. Jamais sous 60 secondes.
 */
export function delaiActualisation(o: {
  visible: boolean;
  livreEnCours: boolean;
  enLigne: boolean;
}): number | null {
  if (!o.visible || !o.livreEnCours) return null;
  return o.enLigne ? DELAI_MINIMAL_MS : DELAI_HORS_LIGNE_MS;
}
