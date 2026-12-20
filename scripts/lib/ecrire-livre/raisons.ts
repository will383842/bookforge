/**
 * Les CODES de raison de pause (D-184). La raison enregistrée sur le run commence par un code
 * fixe, une constante par motif, TOUTE ICI. Le code se lit par égalité de préfixe, jamais par
 * recherche de mots dans le texte.
 */
export const CODES_RAISON = {
  plafond: "[plafond]",
  plafond_absent: "[plafond_absent]",
  echeance: "[echeance]",
  /** Pause d'échéance ou d'arrêt SANS relais : seul « Reprendre » continue le livre (3.2-b). */
  echeance_sans_relais: "[echeance_sans_relais]",
  /** La sauvegarde du livre a échoué deux fois de suite : arrêt propre (3.2-b). */
  sauvegarde_impossible: "[sauvegarde_impossible]",
  commande_en_attente: "[commande_en_attente]",
  reserve_impossible: "[reserve_impossible]",
  modele_sans_prix: "[modele_sans_prix]",
  credits: "[credits]",
  fenetre_fermee: "[fenetre_fermee]",
} as const;

export type CleRaison = keyof typeof CODES_RAISON;

/** « [code] texte » : le code d'abord, une espace, puis la phrase destinée à l'auteur. */
export function raisonAvecCode(cle: CleRaison, texte: string): string {
  return `${CODES_RAISON[cle]} ${texte}`;
}

/** Le code porté par une raison, par égalité de préfixe ; nul si aucun. */
export function codeDeRaison(raison: string | null | undefined): CleRaison | null {
  if (raison === null || raison === undefined) return null;
  for (const cle of Object.keys(CODES_RAISON) as CleRaison[]) {
    const code = CODES_RAISON[cle];
    if (raison === code || raison.startsWith(`${code} `)) return cle;
  }
  return null;
}

/** Les deux motifs qui laissent le livre reprendre seul au passage suivant. */
export function estPauseDeRelais(raison: string | null | undefined): boolean {
  const c = codeDeRaison(raison);
  return c === "echeance" || c === "commande_en_attente";
}
