/**
 * LE CONTRÔLE D'UNE IMAGE DE COUVERTURE avant tout enregistrement (tâche 3.8g, point 4).
 *
 * Pur, sans disque ni réseau. JPEG et PNG seulement. Le FORMAT se lit sur les premiers
 * octets, jamais sur le nom ni sur le type annoncé par le navigateur. Chaque refus dit la
 * mesure et le seuil, en français, sans chemin ni mot technique brut.
 *
 * Seuils : on réutilise ceux du moteur de couverture (`@bookforge/visuals`, fond importé) :
 * 1 200 px de large au minimum, 2 % d'écart de proportions au plus.
 */

import { ECART_PROPORTIONS_MAX, LARGEUR_MINIMALE_PX } from "@bookforge/visuals/cover/fond-importe";

/** Au-delà, c'est un fichier de production, pas une couverture (même plafond que l'ancien import). */
export const POIDS_MAX_OCTETS = 40 * 1024 * 1024;
/** Une cote au-delà de ceci n'est pas une image de couverture. */
export const COTE_MAX_PX = 20_000;
/**
 * Nombre total de points au-delà duquel l'image n'est plus affichable sans risque pour la
 * mémoire (un PNG de 12 Mo peut annoncer 20 000 × 20 000 points). 80 millions : le double
 * d'une couverture dépliée très haute définition.
 */
export const POINTS_MAX = 80_000_000;

export interface Cotes {
  readonly largeurPx: number;
  readonly hauteurPx: number;
}

export type CodeRefus =
  "vide" | "trop_lourd" | "format" | "illisible" | "trop_petite" | "trop_grande" | "proportions";

export type VerdictImage =
  | {
      accepte: true;
      format: "png" | "jpeg";
      largeurPx: number;
      hauteurPx: number;
      poidsOctets: number;
      /** « non fait » quand le gabarit n'est pas connu : jamais « fait » sans contrôle. */
      proportions: "fait" | "non fait";
    }
  | { accepte: false; code: CodeRefus; raison: string };

const refuser = (code: CodeRefus, raison: string): VerdictImage => ({
  accepte: false,
  code,
  raison,
});

const mo = (octets: number): string => `${(octets / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;

function lirePng(o: Uint8Array): Cotes | null {
  if (o.length < 24) return null;
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  if (String.fromCharCode(o[12] ?? 0, o[13] ?? 0, o[14] ?? 0, o[15] ?? 0) !== "IHDR") return null;
  // L'en-tête d'un PNG fait toujours 13 octets : autre chose = fichier abîmé ou fabriqué.
  if (v.getUint32(8) !== 13) return null;
  return { largeurPx: v.getUint32(16), hauteurPx: v.getUint32(20) };
}

function lireJpeg(o: Uint8Array): Cotes | null {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  let p = 2;
  while (p + 9 < o.length) {
    if (o[p] !== 0xff) {
      p += 1;
      continue;
    }
    const m = o[p + 1] ?? 0;
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      p += 2;
      continue;
    }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { hauteurPx: v.getUint16(p + 5), largeurPx: v.getUint16(p + 7) };
    }
    const taille = v.getUint16(p + 2);
    if (taille < 2) return null;
    p += 2 + taille;
  }
  return null;
}

/** Les cotes d'une image déjà contrôlée (PNG ou JPEG), ou `null` si elles sont illisibles. */
export function lireCotesImage(octets: Uint8Array): Cotes | null {
  const estPng = octets.length >= 8 && octets[0] === 0x89 && octets[1] === 0x50;
  return estPng ? lirePng(octets) : lireJpeg(octets);
}

export function controlerImage(octets: Uint8Array, attendues: Cotes | null): VerdictImage {
  if (octets.length === 0) return refuser("vide", "Le fichier est vide. Choisis une image.");
  if (octets.length > POIDS_MAX_OCTETS) {
    return refuser(
      "trop_lourd",
      `Image trop lourde : ${mo(octets.length)}, maximum ${mo(POIDS_MAX_OCTETS)}. Réenregistre-la en moins lourd.`,
    );
  }
  const estPng =
    octets.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => octets[i] === b);
  const estJpeg =
    octets.length >= 3 && octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff;
  if (!estPng && !estJpeg) {
    return refuser(
      "format",
      "Ce fichier n'est ni un JPEG ni un PNG, même si son nom le laisse croire. Réenregistre l'image dans l'un de ces deux formats.",
    );
  }
  const cotes = estPng ? lirePng(octets) : lireJpeg(octets);
  if (cotes === null || cotes.largeurPx <= 0 || cotes.hauteurPx <= 0) {
    return refuser(
      "illisible",
      "L'image est abîmée : ses dimensions sont illisibles. Réexporte-la depuis ton logiciel.",
    );
  }
  const { largeurPx, hauteurPx } = cotes;
  if (largeurPx > COTE_MAX_PX || hauteurPx > COTE_MAX_PX) {
    return refuser(
      "trop_grande",
      `Image démesurée : ${largeurPx} × ${hauteurPx} px, maximum ${COTE_MAX_PX} px de chaque côté.`,
    );
  }
  if (largeurPx * hauteurPx > POINTS_MAX) {
    const millions = (n: number): string => String(Math.round(n / 1_000_000));
    return refuser(
      "trop_grande",
      `Image démesurée : ${largeurPx} × ${hauteurPx} px, soit ${millions(largeurPx * hauteurPx)} millions de points, maximum ${millions(POINTS_MAX)} millions. Réduis-la avant de la déposer.`,
    );
  }
  if (largeurPx < LARGEUR_MINIMALE_PX) {
    return refuser(
      "trop_petite",
      `Image trop petite : ${largeurPx} px de large, minimum ${LARGEUR_MINIMALE_PX} px. À cette taille, la couverture serait floue.`,
    );
  }
  if (attendues !== null) {
    const attendu = attendues.largeurPx / attendues.hauteurPx;
    const reel = largeurPx / hauteurPx;
    if (Math.abs(reel - attendu) / attendu > ECART_PROPORTIONS_MAX) {
      return refuser(
        "proportions",
        `Mauvaises proportions : ton image fait ${largeurPx} × ${hauteurPx} px, la demande attend ${attendues.largeurPx} × ${attendues.hauteurPx} px (à 2 % près). Redemande-la, ou exporte-la à ces dimensions.`,
      );
    }
  }
  return {
    accepte: true,
    format: estPng ? "png" : "jpeg",
    largeurPx,
    hauteurPx,
    poidsOctets: octets.length,
    proportions: attendues === null ? "non fait" : "fait",
  };
}
