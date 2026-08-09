import { describe, expect, it } from "vitest";
import { dimensionsImage } from "./image-entete";

/**
 * La lecture des dimensions touche un FICHIER UTILISATEUR (CLAUDE.md : tests obligatoires
 * sur ces zones). Ce qu'elle décide n'est pas cosmétique : c'est elle qui alimente le
 * verdict d'acceptation, donc elle qui laisse passer — ou non — une couverture floue vers
 * une publication.
 *
 * Les images sont FABRIQUÉES ICI, octet par octet, plutôt que lues sur le disque : un test
 * qui dépend d'un fichier d'exemple ne dit plus rien le jour où quelqu'un le remplace, et
 * l'on veut éprouver l'analyse d'en-tête, pas la présence d'un fichier.
 */

/** Un PNG minimal : signature + longueur + « IHDR » + largeur/hauteur en big-endian. */
function pngDe(largeur: number, hauteur: number): Buffer {
  const octets = Buffer.alloc(32);
  octets.writeUInt32BE(0x89504e47, 0);
  octets.writeUInt32BE(0x0d0a1a0a, 4);
  octets.writeUInt32BE(13, 8);
  octets.write("IHDR", 12, "ascii");
  octets.writeUInt32BE(largeur, 16);
  octets.writeUInt32BE(hauteur, 20);
  return octets;
}

/** Un JPEG minimal : SOI, un segment à sauter, puis un SOF0 portant hauteur puis largeur. */
function jpegDe(largeur: number, hauteur: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)]);
  const sof0 = Buffer.alloc(11);
  sof0.writeUInt16BE(0xffc0, 0);
  sof0.writeUInt16BE(0x0011, 2);
  sof0.writeUInt8(8, 4);
  sof0.writeUInt16BE(hauteur, 5);
  sof0.writeUInt16BE(largeur, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof0, Buffer.alloc(8)]);
}

describe("dimensionsImage — l'octet décide, jamais le nom du fichier", () => {
  it("lit un PNG", () => {
    expect(dimensionsImage(pngDe(2560, 1600))).toEqual({ largeur: 2560, hauteur: 1600 });
  });

  it("lit un JPEG en sautant les segments qui précèdent le SOF", () => {
    // Le piège classique : s'arrêter au premier marqueur venu. Un JPEG réel porte un ou
    // plusieurs segments APP avant le SOF, et les lire comme des dimensions donnerait des
    // nombres arbitraires — qui passeraient le seuil d'acceptation par hasard.
    expect(dimensionsImage(jpegDe(4000, 2600))).toEqual({ largeur: 4000, hauteur: 2600 });
  });

  it("lit un WebP de forme VP8X", () => {
    const octets = Buffer.alloc(40);
    octets.write("RIFF", 0, "ascii");
    octets.write("WEBP", 8, "ascii");
    octets.write("VP8X", 12, "ascii");
    // Le canevas VP8X est stocké en « valeur moins un », sur trois octets petit-boutistes.
    octets.writeUIntLE(3199, 24, 3);
    octets.writeUIntLE(2399, 27, 3);
    expect(dimensionsImage(octets)).toEqual({ largeur: 3200, hauteur: 2400 });
  });

  it("rend `undefined` sur ce qu'elle ne sait pas lire, plutôt qu'un chiffre inventé", () => {
    // Un zéro rendu ici serait pire qu'un refus : il ferait échouer le contrôle de taille
    // avec un message parlant d'une image « de 0 px », qui n'apprendrait rien.
    expect(dimensionsImage(Buffer.from("ceci n'est pas une image"))).toBeUndefined();
    expect(dimensionsImage(Buffer.alloc(0))).toBeUndefined();
  });

  it("ne se laisse pas emporter par un JPEG tronqué", () => {
    // Un fichier coupé en cours de transfert ne doit ni boucler ni lire hors du tampon.
    const tronque = jpegDe(4000, 2600).subarray(0, 8);
    expect(() => dimensionsImage(tronque)).not.toThrow();
  });
});
