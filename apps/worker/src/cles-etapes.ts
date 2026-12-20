/**
 * LES CLÉS D'ÉTAPE (`stepKey`) DES APPELS DE JUGES ET DES ÉTAPES PAR LANGUE (2.4-b, point 8).
 *
 * Une seule définition de chaque forme de clé, utilisée par ceux qui l'ÉCRIVENT (`tribunal.ts`,
 * `traduction.ts`, `maquette.ts`) et lue par `garde-depense.ts` pour ranger la dépense dans sa
 * langue. Avant, chaque clé était un gabarit écrit à la main à côté de son appel, et la garde
 * ne reconnaissait la langue que dans une liste de préfixes : `J1:en:boucle:1` était compté en
 * français, et le plafond de l'anglais ne couvrait pas ses juges.
 *
 * Le test de `garde-depense.test.ts` parcourt ces constructeurs : une forme ajoutée ici sans
 * que la garde la reconnaisse le fait échouer.
 */

/** Le numéro court d'un juge — `J6-ennui` → `J6`, `J-F1-intrigue` → `J-F1`. */
export function judgeNum(key: string): string {
  const match = /^(J-?F?\d+)/.exec(key);
  return match?.[1] ?? key;
}

/** Juge d'un chapitre, passe de boucle `boucle`. Français. */
export const cleJugeChapitre = (juge: string, chapitre: number, boucle: number): string =>
  `${judgeNum(juge)}:chapitre:${chapitre}:boucle:${boucle}`;
/** Juge des pièces (préface, conclusion…). Français. */
export const cleJugePieces = (juge: string, boucle: number): string =>
  `${judgeNum(juge)}:pieces:boucle:${boucle}`;
/** Re-jugement d'un chapitre réécrit. Français. */
export const cleJugeRejugement = (juge: string, chapitre: number): string =>
  `${judgeNum(juge)}:rediff:chapitre:${chapitre}:boucle:1`;
/** Second jury. Français. */
export const cleJugeJury2 = (juge: string): string => `${judgeNum(juge)}:jury2:boucle:1`;
/** Passe de correction d'un chapitre. Français. */
export const clePasseChapitre = (passe: string, chapitre: number, boucle: number): string =>
  `${passe}:chapitre:${chapitre}:boucle:${boucle}`;
/** Passe de correction d'une pièce. Français. */
export const clePassePiece = (passe: string, piece: string, boucle: number): string =>
  `${passe}:piece:${piece}:boucle:${boucle}`;
/** Banc d'essai et son juge (J16). Français. */
export const cleBancJ16 = (artefact: string): string => `J16:banc:${artefact}`;
export const cleJugeJ16 = (artefact: string, boucle: number): string =>
  `J16:artifact:${artefact}:boucle:${boucle}`;

/** Juge du manuscrit d'une langue TRADUITE — porte la langue : `J1:en:boucle:1`. */
export const cleJugeDeLangue = (juge: string, langue: string): string =>
  `${judgeNum(juge)}:${langue}:boucle:1`;
/** Juge de maquette d'une langue — `J18:en`. */
export const cleMaquetteDeLangue = (langue: string): string => `J18:${langue}`;
/** Tour du juge natif d'une langue — `T4:en:tour:2`. */
export const cleTourNatif = (langue: string, tour: number): string => `T4:${langue}:tour:${tour}`;
/** Correction d'après le juge natif — `T3:en:correction:2`. */
export const cleCorrectionNative = (langue: string, tour: number): string =>
  `T3:${langue}:correction:${tour}`;
