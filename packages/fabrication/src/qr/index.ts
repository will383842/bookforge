/**
 * LE QR TRAÇABLE DU LIVRE (docs/09 §6, §6 bis).
 *
 * Deux pages du livre imprimé en portent un : le « message aux lecteurs » (page 5) et la
 * page Axion-IA de fin. Les deux n'existent qu'aux niveaux de marque « mention discrète »
 * et « livre de marque » — au niveau « aucune », il n'y a ni invitation ni QR, et le scan
 * mécanique du manuscrit y veille (docs/10 §1).
 *
 * CE QUE LE DOCUMENT EXIGE, ET POURQUOI ÇA VA ENSEMBLE.
 *
 * Vectoriel, correction M au minimum (Q sur fond non uni), au moins 2 cm de côté, zone de
 * silence de 4 modules : « les trois contraintes vont ensemble, en violer une suffit ». Un
 * QR bitmap à 300 DPI perd ses angles ; un QR de 15 mm avec une correction basse ne survit
 * pas à l'encre qui bave ; une zone de silence rognée empêche le décodeur de trouver ses
 * repères. Aucune de ces fautes ne se voit à l'écran — elles se voient sur le papier, une
 * fois les mille exemplaires imprimés.
 *
 * D'où la seule garantie qui compte, et que ce module rend possible : **relire**. Le SVG est
 * rastérisé à sa taille d'impression réelle et repassé dans un décodeur qui ne sait rien de
 * l'encodeur. « Un QR qu'on n'a pas relu est un QR dont on ignore s'il marche. »
 *
 * L'URL, enfin, n'est jamais l'adresse finale : seule l'indirection `/r/<code>` est
 * imprimée. Une page du site peut déménager ; un QR imprimé ne se corrige pas.
 */

import QRCode from "qrcode";
import jsQR from "jsqr";
import sharp from "sharp";
import { BookForgeError } from "@bookforge/shared";

/** Marge blanche minimale, en modules (docs/09 §6). */
export const ZONE_DE_SILENCE_MODULES = 4;

/** Côté imprimé minimal, en millimètres (docs/09 §6 : « ≥ 2 cm de côté »). */
export const TAILLE_MINIMALE_MM = 20;

/**
 * Résolution de contrôle. 300 points par pouce est la résolution d'impression du livre
 * (docs/11 §1) : relire à une définition plus confortable prouverait qu'un QR se lit sur un
 * écran, ce que personne ne demande.
 */
const DPI_DE_CONTROLE = 300;

/**
 * L'URL d'indirection vient de `@bookforge/shared` (`campaignUrl`) et n'est PAS réécrite
 * ici. Elle y était déjà, avec son schéma de code, ses deux formats et ses trois
 * destinations — en composer une seconde version dans la fabrication aurait donné deux
 * façons d'écrire l'adresse imprimée, et c'est toujours la mauvaise qu'on corrige.
 */
export { campaignUrl } from "@bookforge/shared";

export interface QrCompose {
  /** Le SVG, prêt à être intégré au PDF ou à l'EPUB. */
  svg: string;
  /** Côté de la matrice, en modules — hors zone de silence. */
  modules: number;
  /** Niveau de correction d'erreur réellement appliqué. */
  correction: "M" | "Q";
  /** Côté imprimé, en millimètres. */
  tailleMm: number;
  /** Ce que le QR doit rendre au décodeur — la référence de la relecture. */
  donnees: string;
}

export interface ComposerQrOptions {
  donnees: string;
  /** Côté imprimé. Défaut : le minimum du document, jamais moins. */
  tailleMm?: number;
  /**
   * Vrai si le QR est posé sur autre chose qu'un aplat : docs/09 §6 impose alors la
   * correction Q. Un fond travaillé mange des modules ; une correction plus haute les rend.
   */
  fondNonUni?: boolean;
}

export function composerQr(options: ComposerQrOptions): QrCompose {
  const tailleMm = options.tailleMm ?? TAILLE_MINIMALE_MM;
  if (tailleMm < TAILLE_MINIMALE_MM) {
    throw new BookForgeError(
      "CONFIG_INVALID",
      `QR de ${tailleMm} mm refusé : docs/09 §6 impose au moins 2 cm de côté. En dessous, ` +
        `les modules deviennent plus petits que la trame d'impression et le code cesse ` +
        `d'être scannable — sans que rien ne le montre à l'écran.`,
      { tailleMm },
    );
  }

  const correction = options.fondNonUni === true ? "Q" : "M";
  const svg = QRCode.create(options.donnees, { errorCorrectionLevel: correction });
  const modules = svg.modules.size;

  return {
    svg: matriceVersSvg(svg.modules, modules),
    modules,
    correction,
    tailleMm,
    donnees: options.donnees,
  };
}

/**
 * Matrice → SVG, avec la zone de silence comptée dans la `viewBox`.
 *
 * Un carré par module noir plutôt qu'un tracé continu : le PDF final est composé par un
 * moteur qui peut réordonner les tracés, et des rectangles indépendants ne se déforment pas.
 * Le surcoût en octets est négligeable devant l'EPUB.
 */
function matriceVersSvg(matrice: { get(x: number, y: number): number }, cote: number): string {
  const total = cote + 2 * ZONE_DE_SILENCE_MODULES;
  const carres: string[] = [];
  for (let y = 0; y < cote; y += 1) {
    for (let x = 0; x < cote; x += 1) {
      if (matrice.get(x, y) === 1) {
        carres.push(
          `<rect x="${x + ZONE_DE_SILENCE_MODULES}" y="${y + ZONE_DE_SILENCE_MODULES}" ` +
            `width="1" height="1"/>`,
        );
      }
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="Code QR">` +
    // Le fond blanc EST la zone de silence : sans lui, le QR posé sur un fond de couverture
    // n'aurait aucune marge et deviendrait illisible.
    `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
    `<g fill="#000000">${carres.join("")}</g>` +
    `</svg>`
  );
}

export interface RelectureQr {
  ok: boolean;
  /** Ce que le décodeur a lu — absent s'il n'a rien lu. */
  donnees?: string;
  /** Pourquoi la relecture a échoué, quand elle échoue. */
  raison?: string;
  /** Côté de l'image de contrôle, en pixels — pour le journal de fabrication. */
  pixels: number;
}

/**
 * RELIT le QR : rastérisation à la taille d'impression réelle, puis décodage.
 *
 * C'est le contrôle que docs/09 §6 rend bloquant. Il ne vérifie pas notre matrice contre
 * nos propres structures — cela ne prouverait rien, l'encodeur serait comparé à lui-même.
 * Il transforme le SVG en PIXELS, à la définition du papier, et les donne à un décodeur
 * tiers qui ne sait rien de nous. Ce qui en ressort est ce qu'un téléphone lira.
 */
export async function relireQr(qr: QrCompose): Promise<RelectureQr> {
  // mm → pouces → points. C'est la taille RÉELLE sur le papier qui décide, pas une
  // résolution de confort : relire un QR agrandi ne dit rien de celui qu'on imprime.
  const pixels = Math.round((qr.tailleMm / 25.4) * DPI_DE_CONTROLE);

  const brut = await sharp(Buffer.from(qr.svg, "utf8"))
    .resize(pixels, pixels, { fit: "fill" })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const lu = jsQR(new Uint8ClampedArray(brut), pixels, pixels);
  if (lu === null) {
    return {
      ok: false,
      raison:
        `Le QR rastérisé à ${qr.tailleMm} mm (${pixels} px à ${DPI_DE_CONTROLE} DPI) n'a pas ` +
        `pu être relu. La fabrication s'arrête : un QR qu'on n'a pas relu est un QR dont on ` +
        `ignore s'il marche, et il part à l'impression pour toujours (docs/09 §6).`,
      pixels,
    };
  }
  if (lu.data !== qr.donnees) {
    return {
      ok: false,
      // Le contenu lu n'est PAS recopié dans le message : il vient d'un décodage, il peut
      // être n'importe quoi.
      raison:
        `Le QR relu ne rend pas l'URL attendue : le code imprimé mènerait ailleurs que là ` +
        `où le livre le promet.`,
      pixels,
    };
  }
  return { ok: true, donnees: lu.data, pixels };
}
