/** Listes fermées des réglages : module PUR, importable par les composants client. */

/** Clés de papier : celles du livre (PR 18). Une seule liste, lue par tous les écrans. */
export const PAPIERS = ["5x8", "5.5x8.5", "6x9"] as const;

export const LIBELLES_PAPIER: Record<(typeof PAPIERS)[number], string> = {
  "5x8": "5 × 8 pouces (12,7 × 20,32 cm)",
  "5.5x8.5": "5,5 × 8,5 pouces (13,97 × 21,59 cm)",
  "6x9": "6 × 9 pouces (15,24 × 22,86 cm)",
};

/** Anciens libellés en cm (avant la PR 18) → clé la plus proche. */
export const ANCIEN_PAPIER: Record<string, (typeof PAPIERS)[number]> = {
  "12,7 x 20,32 cm": "5x8",
  "13,34 x 20,32 cm": "5.5x8.5",
  "13,97 x 21,59 cm": "5.5x8.5",
  "15,24 x 22,86 cm": "6x9",
};

export const PAIEMENTS = ["credits_api", "forfait_max"] as const;

export const MAX_AUTEUR_NOM = 200;
export const MAX_EMAIL = 200;
