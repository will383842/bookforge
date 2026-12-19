/** Fonctions pures des composants communs (sans dépendance, donc testables seules). */

/**
 * Ramène une valeur en degrés hors de la plage 170°-260° (bleus et cyans), que la charte
 * s'interdit. Fonction pure, testée sur les 360 degrés.
 */
export function teinteCouverture(valeur: number): number {
  const base = ((Math.trunc(valeur) % 270) + 270) % 270;
  return base < 170 ? base : base + 100;
}

/** Formate des centimes de dollar entiers : « 60 $ », « 12,50 $ ». Jamais de flottant brut. */
export function formaterDollars(centimes: number): string {
  if (!Number.isInteger(centimes) || centimes < 0) return "—";
  const entier = Math.floor(centimes / 100);
  const reste = centimes % 100;
  return reste === 0 ? `${entier} $` : `${entier},${String(reste).padStart(2, "0")} $`;
}

/** Les états généraux d'un livre (contrat de la tâche 3.8a). */
export type EtatGeneral =
  | "brouillon"
  | "en_cours"
  | "a_toi_de_jouer"
  | "arrete"
  | "credits_epuises"
  | "plafond_atteint"
  | "en_panne"
  | "termine"
  | "ancien";

export const ETIQUETTES_ETAT: Record<EtatGeneral, { texte: string; classe: string }> = {
  brouillon: { texte: "Brouillon", classe: "bg-fond-doux text-encre" },
  en_cours: { texte: "En cours", classe: "bg-accent-doux text-accent-fort" },
  a_toi_de_jouer: { texte: "À toi de jouer", classe: "bg-or text-encre" },
  arrete: { texte: "Arrêté", classe: "bg-danger-doux text-danger" },
  credits_epuises: { texte: "Crédits épuisés", classe: "bg-danger-doux text-danger" },
  plafond_atteint: { texte: "Plafond atteint", classe: "bg-alerte-doux text-alerte" },
  en_panne: { texte: "En panne", classe: "bg-danger-doux text-danger" },
  termine: { texte: "Terminé", classe: "bg-succes-doux text-succes" },
  ancien: { texte: "Ancien", classe: "bg-fond-doux text-encre" },
};

/** Le libellé français d'un état général — une seule source pour tous les écrans. */
export function libelleEtatGeneral(etat: EtatGeneral): string {
  return ETIQUETTES_ETAT[etat].texte;
}
