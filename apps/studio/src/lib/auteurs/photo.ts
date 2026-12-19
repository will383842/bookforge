/**
 * LA PHOTO D'AUTEUR (tâche 3.8m, point 5) : vérifiée par ses premiers octets, 10 Mo au plus,
 * métadonnées retirées. Module PUR sur des octets.
 *
 * `sharp` existe dans le dépôt (worker, fabrication, visuals) mais PAS dans les dépendances
 * du Studio, et `package.json` du Studio n'est pas un fichier autorisé de cette tâche.
 * Le nettoyage est donc fait ici, à la main, sur la structure des fichiers :
 * - JPEG : on garde les segments d'image et APP0 (JFIF) / APP14 (Adobe) ; on retire EXIF,
 *   XMP, profils, commentaires (tous les APP1 à APP13 et APP15, COM).
 * - PNG : on garde IHDR, PLTE, tRNS, IDAT, IEND ; on retire tEXt, iTXt, zTXt, eXIf, tIME…
 * Le nettoyage ne ré-encode rien : les pixels sont identiques.
 * Une photo dont l'orientation est dans l'EXIF (rotation ≠ normale) est REFUSÉE avec un
 * message : retirer l'EXIF la ferait apparaître couchée, et on ne ré-encode pas ici.
 */

export const TAILLE_MAX_PHOTO = 10 * 1024 * 1024;
const DIMENSION_MAX = 20000;
/** Au plus 40 millions de pixels : au-delà, le décodage consommerait trop de mémoire. */
export const PIXELS_MAX = 40_000_000;
const MSG_PIXELS = "Cette photo est trop grande : elle dépasse 40 millions de pixels.";

export type ResultatPhoto =
  | { ok: true; type: "jpeg" | "png"; octets: Uint8Array; metadonneesRetirees: number }
  | { ok: false; erreur: string };

const refus = (erreur: string): ResultatPhoto => ({ ok: false, erreur });

function commencePar(o: Uint8Array, motif: number[]): boolean {
  return motif.every((v, i) => o[i] === v);
}

function ressembleASvg(o: Uint8Array): boolean {
  const debut = new TextDecoder("utf-8", { fatal: false })
    .decode(o.subarray(0, 512))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  return debut.startsWith("<svg") || debut.startsWith("<?xml") || debut.startsWith("<!doctype svg");
}

/** Lit l'orientation EXIF (1 = normale) dans un bloc TIFF, ou 1 si absente / illisible. */
function orientationTiff(t: Uint8Array): number {
  if (t.length < 14) return 1;
  const petit = t[0] === 0x49 && t[1] === 0x49;
  if (!petit && !(t[0] === 0x4d && t[1] === 0x4d)) return 1;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (p: number): number => (p + 2 <= t.length ? v.getUint16(p, petit) : 0);
  const u32 = (p: number): number => (p + 4 <= t.length ? v.getUint32(p, petit) : 0);
  const ifd = u32(4);
  const n = u16(ifd);
  for (let i = 0; i < n && i < 200; i++) {
    const e = ifd + 2 + i * 12;
    if (u16(e) === 0x0112) return u16(e + 8) || 1;
  }
  return 1;
}

const MSG_ROTATION =
  "Cette photo est enregistrée avec une rotation (indiquée dans ses métadonnées). Ouvre-la, remets-la droite, réenregistre-la, puis ajoute-la de nouveau.";

function nettoyerJpeg(o: Uint8Array): ResultatPhoto {
  const sortie: Uint8Array[] = [o.subarray(0, 2)];
  let p = 2;
  let retire = 0;
  let sof = false;
  let sos = false;
  while (p < o.length) {
    if (o[p] !== 0xff) return refus("Ce fichier JPEG est abîmé : sa structure est illisible.");
    while (o[p] === 0xff && p < o.length) p++;
    const marqueur = o[p++];
    if (marqueur === undefined) break;
    if (marqueur === 0xd9) {
      sortie.push(Uint8Array.of(0xff, 0xd9));
      return sof && sos
        ? finJpeg(sortie, retire)
        : refus("Ce fichier JPEG est incomplet : il ne contient pas d'image.");
    }
    if (marqueur === 0x01 || (marqueur >= 0xd0 && marqueur <= 0xd8)) continue;
    if (p + 2 > o.length) return refus("Ce fichier JPEG est tronqué.");
    const longueur = (o[p]! << 8) | o[p + 1]!;
    if (longueur < 2 || p + longueur > o.length) return refus("Ce fichier JPEG est tronqué.");
    const segment = o.subarray(p - 2, p + longueur); // ff + marqueur + longueur + données
    const corps = o.subarray(p + 2, p + longueur);
    if (marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur)) {
      if (corps.length < 5) return refus("Ce fichier JPEG est abîmé.");
      const h = (corps[1]! << 8) | corps[2]!;
      const l = (corps[3]! << 8) | corps[4]!;
      if (h < 1 || l < 1 || h > DIMENSION_MAX || l > DIMENSION_MAX) {
        return refus("Les dimensions de cette photo sont hors limites.");
      }
      if (h * l > PIXELS_MAX) return refus(MSG_PIXELS);
      sof = true;
    }
    if (
      marqueur === 0xe1 &&
      corps.length > 6 &&
      String.fromCharCode(...corps.subarray(0, 4)) === "Exif"
    ) {
      if (orientationTiff(corps.subarray(6)) !== 1) return refus(MSG_ROTATION);
    }
    const aRetirer =
      (marqueur >= 0xe1 && marqueur <= 0xed) || marqueur === 0xef || marqueur === 0xfe;
    if (aRetirer) retire += segment.length;
    else sortie.push(segment);
    p += longueur;
    if (marqueur === 0xda) {
      // Données d'image : elles courent jusqu'au prochain VRAI marqueur. `FF 00` (octet
      // d'échappement), `FF D0`–`FF D7` (reprise) et `FF FF` (remplissage) en font partie.
      sos = true;
      let q = p;
      while (q < o.length) {
        if (o[q] === 0xff) {
          const suivant = o[q + 1];
          if (suivant === undefined) break;
          if (suivant === 0x00 || (suivant >= 0xd0 && suivant <= 0xd7) || suivant === 0xff) {
            q += suivant === 0xff ? 1 : 2;
            continue;
          }
          break;
        }
        q++;
      }
      if (q + 1 >= o.length)
        return refus("Ce fichier JPEG est tronqué : la fin de l'image manque.");
      sortie.push(o.subarray(p, q));
      p = q; // le marqueur trouvé (autre passe, tables ou fin) est traité par la boucle
    }
  }
  return refus("Ce fichier JPEG est incomplet.");
}

function finJpeg(morceaux: Uint8Array[], retire: number): ResultatPhoto {
  const total = morceaux.reduce((s, m) => s + m.length, 0);
  const octets = new Uint8Array(total);
  let p = 0;
  for (const m of morceaux) {
    octets.set(m, p);
    p += m.length;
  }
  return { ok: true, type: "jpeg", octets, metadonneesRetirees: retire };
}

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const A_GARDER_PNG = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

function nettoyerPng(o: Uint8Array): ResultatPhoto {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  const morceaux: Uint8Array[] = [o.subarray(0, 8)];
  let p = 8;
  let retire = 0;
  let premier = true;
  let idat = false;
  while (p + 12 <= o.length) {
    const longueur = v.getUint32(p);
    const nom = String.fromCharCode(o[p + 4]!, o[p + 5]!, o[p + 6]!, o[p + 7]!);
    if (longueur > o.length || p + 12 + longueur > o.length) {
      return refus("Ce fichier PNG est tronqué.");
    }
    if (premier) {
      if (nom !== "IHDR" || longueur !== 13) return refus("Ce fichier PNG est abîmé.");
      const l = v.getUint32(p + 8);
      const h = v.getUint32(p + 12);
      if (l < 1 || h < 1 || l > DIMENSION_MAX || h > DIMENSION_MAX) {
        return refus("Les dimensions de cette photo sont hors limites.");
      }
      if (l * h > PIXELS_MAX) return refus(MSG_PIXELS);
      premier = false;
    }
    const bloc = o.subarray(p, p + 12 + longueur);
    if (nom === "eXIf" && orientationTiff(o.subarray(p + 8, p + 8 + longueur)) !== 1) {
      return refus(MSG_ROTATION);
    }
    if (A_GARDER_PNG.has(nom)) {
      morceaux.push(bloc);
      if (nom === "IDAT") idat = true;
    } else {
      retire += bloc.length;
    }
    p += 12 + longueur;
    if (nom === "IEND") {
      if (!idat) return refus("Ce fichier PNG ne contient pas d'image.");
      const total = morceaux.reduce((s, m) => s + m.length, 0);
      const octets = new Uint8Array(total);
      let q = 0;
      for (const m of morceaux) {
        octets.set(m, q);
        q += m.length;
      }
      return { ok: true, type: "png", octets, metadonneesRetirees: retire };
    }
  }
  return refus("Ce fichier PNG est incomplet.");
}

/** Vérifie et nettoie une photo. N'échoue jamais par exception. */
export function verifierPhoto(octets: Uint8Array): ResultatPhoto {
  if (octets.length === 0) return refus("Le fichier est vide.");
  if (octets.length > TAILLE_MAX_PHOTO) return refus("La photo dépasse 10 Mo.");
  if (commencePar(octets, [0xff, 0xd8, 0xff])) return nettoyerJpeg(octets);
  if (commencePar(octets, SIGNATURE_PNG)) return nettoyerPng(octets);
  if (ressembleASvg(octets))
    return refus("Les images SVG ne sont pas acceptées : choisis un JPEG ou un PNG.");
  return refus("Ce fichier n'est ni un JPEG ni un PNG (le contenu ne correspond pas à son nom).");
}
