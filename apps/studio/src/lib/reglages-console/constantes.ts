/** Listes fermées des réglages : module PUR, importable par les composants client. */

import { CLES_PAPIER, FORMATS_PAPIER, type ClePapier } from "../papiers";

/** Clés de papier : UNE liste pour tout le studio (`../papiers`), gardée contre le moteur. */
export const PAPIERS = CLES_PAPIER;

export const LIBELLES_PAPIER = Object.fromEntries(
  FORMATS_PAPIER.map((f) => [f.cle, f.libelle]),
) as Record<ClePapier, string>;

/** Anciens libellés en cm (avant la PR 18) → clé la plus proche. */
export const ANCIEN_PAPIER: Record<string, ClePapier> = {
  "12,7 x 20,32 cm": "5x8",
  "13,34 x 20,32 cm": "5.5x8.5",
  "13,97 x 21,59 cm": "5.5x8.5",
  "15,24 x 22,86 cm": "6x9",
};

export const PAIEMENTS = ["credits_api", "forfait_max"] as const;

export const MAX_AUTEUR_NOM = 200;
export const MAX_EMAIL = 200;
