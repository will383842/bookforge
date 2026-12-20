/** Octets d'images FABRIQUÉS pour les tests (aucune vraie image). Hors du code livré. */
import { deflateSync } from "node:zlib";

/** Un PNG en-tête valide (signature + IHDR) ; `poids` complète avec des zéros. */
export function faussePng(largeur: number, hauteur: number, poids = 0): Buffer {
  const entete = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(entete, 0);
  entete.writeUInt32BE(13, 8);
  entete.write("IHDR", 12, "ascii");
  entete.writeUInt32BE(largeur, 16);
  entete.writeUInt32BE(hauteur, 20);
  entete[24] = 8; // profondeur
  entete[25] = 2; // couleur
  const fin = Buffer.from(deflateSync(Buffer.alloc(1)));
  const base = Buffer.concat([entete, fin]);
  return poids > base.length ? Buffer.concat([base, Buffer.alloc(poids - base.length)]) : base;
}

/** Un JPEG minimal : SOI, un segment SOF0 avec les cotes, EOI. */
export function fauxJpeg(largeur: number, hauteur: number, poids = 0): Buffer {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(17, 2);
  sof[4] = 8;
  sof.writeUInt16BE(hauteur, 5);
  sof.writeUInt16BE(largeur, 7);
  sof[9] = 3;
  const base = Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
  return poids > base.length ? Buffer.concat([base, Buffer.alloc(poids - base.length)]) : base;
}
