/**
 * LECTURE DES DIMENSIONS D UNE IMAGE, depuis son en-tete.
 *
 * Ce module est SEPARE de l action serveur qui l utilise, et pas par gout du rangement :
 * dans un fichier `"use server"`, Next exige que TOUT export soit une fonction asynchrone.
 * Une fonction pure et synchrone y casserait le build — et elle serait de toute facon
 * intestable, puisque les tests ne chargent pas le graphe des actions serveur.
 */

/**
 * Lit les dimensions d'une image SANS bibliothèque, depuis son en-tête.
 *
 * `sharp` sait le faire, mais il ne doit pas entrer dans le Studio : c'est une dépendance
 * native, et un module natif dans un composant serveur Next se paie en surprises de build.
 * Les trois formats acceptés portent leur taille dans les premiers octets — la lire est
 * quinze lignes, et c'est la seule chose dont on ait besoin ici.
 */
export function dimensionsImage(octets: Buffer): { largeur: number; hauteur: number } | undefined {
  // PNG : signature 8 octets, puis IHDR — largeur et hauteur en big-endian aux offsets 16 et 20.
  if (octets.length > 24 && octets.readUInt32BE(0) === 0x89504e47) {
    return { largeur: octets.readUInt32BE(16), hauteur: octets.readUInt32BE(20) };
  }
  // JPEG : on parcourt les segments jusqu'à un marqueur SOF (0xC0-0xCF, hors C4/C8/CC).
  if (octets.length > 4 && octets[0] === 0xff && octets[1] === 0xd8) {
    let position = 2;
    while (position + 9 < octets.length) {
      if (octets[position] !== 0xff) {
        position += 1;
        continue;
      }
      const marqueur = octets[position + 1] ?? 0;
      const estSof = marqueur >= 0xc0 && marqueur <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marqueur);
      if (estSof) {
        return {
          hauteur: octets.readUInt16BE(position + 5),
          largeur: octets.readUInt16BE(position + 7),
        };
      }
      position += 2 + octets.readUInt16BE(position + 2);
    }
    return undefined;
  }
  // WebP : conteneur RIFF. Seule la forme VP8X porte le canevas de façon simple et fiable.
  if (
    octets.length > 30 &&
    octets.toString("ascii", 0, 4) === "RIFF" &&
    octets.toString("ascii", 8, 12) === "WEBP" &&
    octets.toString("ascii", 12, 16) === "VP8X"
  ) {
    return {
      largeur: 1 + (octets.readUIntLE(24, 3) & 0xffffff),
      hauteur: 1 + (octets.readUIntLE(27, 3) & 0xffffff),
    };
  }
  return undefined;
}
