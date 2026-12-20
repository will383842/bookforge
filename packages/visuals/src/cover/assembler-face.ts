/**
 * 7.1-A2 : composition d'une couverture à partir d'une image de FACE seule.
 *
 * - « texte incorporé » : l'outil ne pose AUCUN texte sur la face.
 * - « fond sans texte » : titre, sous-titre et auteur posés en SVG (`disposerBlocs` et
 *   `composeCover`, donc mêmes pavés et mêmes marges que le reste du studio).
 * Dos et arrière sont toujours composés par l'outil, sur fond blanc ; la zone du code-barres
 * reste vide. Un texte d'arrière trop long est une ERREUR, jamais un texte coupé.
 *
 * Non fait ici : le contrôle de CONTRASTE du texte posé sur l'image (il demande un rendu,
 * asynchrone) ; il est du ressort du branchement 7.1-B.
 */

import sharp from "sharp";
import {
  dosPeutPorterDuTexte,
  rectContains,
  rectsOverlap,
  type CoverBlock,
  type CoverDirection,
  type CoverGeometry,
} from "@bookforge/shared";
import { KDP_SPECS } from "@bookforge/fabrication";
import { DPI_CIBLE, jugerFace } from "./face-seule.js";
import { composeCover, paveDeTexte, type ComposedCover } from "./compose.js";
import { frontOnlySvg } from "./exports.js";
import { checkSafetyMargins } from "./invariants.js";
import { disposerBlocs, type ContenusCouverture } from "./mise-en-page.js";

export type Face =
  | { mode: "texte-incorpore"; imageUri: string }
  | {
      mode: "fond-sans-texte";
      imageUri: string;
      titre: string;
      sousTitre?: string;
      auteur: string;
    };

const COULEUR_TEXTE = "#1a1a1a";
const DIRECTION: CoverDirection = {
  name: "Face seule",
  concept: "Image de face fournie, dos et arrière sur fond blanc.",
  symbolique: "Sans objet.",
  palette: ["#ffffff", "#e8e8e8"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Image importée.",
  thumbnailArgument: "Sans objet.",
  comparablesReference: ["Sans objet"],
  risk: "Sans objet.",
};

const mm = (v: number): number => Math.round(v * 100) / 100;

function verifierImage(uri: string): void {
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(uri)) {
    throw new Error("Image de face invalide : une URI de données png, jpeg ou webp est attendue.");
  }
}

export function assemblerCouverture(
  face: Face,
  g: CoverGeometry,
  dos: { texte: string } | null,
  arriere: { accroche: string; texte: string },
  image: { largeurPx: number; hauteurPx: number },
  dpiMinimum: number = DPI_CIBLE,
): ComposedCover {
  verifierImage(face.imageUri);
  // Une image refusée n'est jamais assemblée ni recadrée en silence.
  const format = /^data:(image\/[a-z]+);/.exec(face.imageUri)?.[1] ?? "";
  const jugement = jugerFace({ ...image, format }, g, dpiMinimum);
  if (!jugement.accepte) {
    throw new Error(`Image de face refusée : ${jugement.raisons.join(" ")}`);
  }
  const accroche = arriere.accroche.trim();
  const texteArriere = arriere.texte.trim();
  if (accroche.length === 0 && texteArriere.length === 0) {
    throw new Error("Texte d'arrière vide : une quatrième de couverture muette ne part pas.");
  }

  const incorpore = face.mode === "texte-incorpore";
  const contenus: ContenusCouverture = {
    title: incorpore ? "" : face.titre,
    ...(incorpore || face.sousTitre === undefined ? {} : { subtitle: face.sousTitre }),
    authorName: incorpore ? "" : face.auteur,
    ...(dos !== null ? { spineText: dos.texte } : {}),
    back: { hook: accroche, pitch: texteArriere },
  };
  const poserDos = dos !== null && dosPeutPorterDuTexte(g);
  const blocs: CoverBlock[] = disposerBlocs(g, "socle-or", contenus).filter((b) => {
    if (b.panel === "front") return !incorpore;
    if (b.panel === "spine") return poserDos;
    return true;
  });

  // Refus plutôt que coupe : chaque pavé réellement posé doit tenir dans sa surface.
  for (const b of blocs) {
    if (b.kind !== "text") continue;
    const pave = paveDeTexte(b);
    if (pave === undefined) continue;
    const zone = b.panel === "spine" ? b.rect : g.safeArea;
    const dedans =
      b.panel === "spine"
        ? rectContains(b.rect, pave.rect)
        : rectContains(zone, pave.rect) && pave.rect.heightMm <= b.rect.heightMm + 0.5;
    const touche = b.panel === "back" && rectsOverlap(pave.rect, g.barcodeZone);
    if (!dedans || touche) {
      const lieu = b.panel === "front" ? "face" : b.panel === "back" ? "arrière" : "dos";
      throw new Error(
        `Texte trop long pour la ${lieu} (couche ${b.layer}) : raccourcis-le, il n'est jamais coupé.`,
      );
    }
  }
  const fautes = checkSafetyMargins(blocs, g);
  if (fautes.length > 0) {
    throw new Error(`Marge de sécurité non tenue : ${fautes.map((f) => f.message).join(" ; ")}`);
  }

  const faceX = mm(g.bleedMm + g.pageWidthMm + g.spineMm);
  const fond =
    `<rect x="0" y="0" width="${g.widthMm}" height="${g.heightMm}" fill="#ffffff"/>` +
    `<image href="${face.imageUri}" x="${faceX}" y="0" width="${mm(g.widthMm - faceX)}" ` +
    `height="${g.heightMm}" preserveAspectRatio="xMidYMid slice"/>`;

  return composeCover(
    DIRECTION,
    g,
    blocs,
    { fontFamily: DIRECTION.bodyFont, textColor: COULEUR_TEXTE },
    { backgroundSvg: fond, archetype: "socle-or" },
  );
}

/**
 * JPG ebook : la face est COMPLÉTÉE par des bandes blanches vers 1600×2560 au lieu d'être
 * recadrée (un titre incorporé ne doit pas être coupé), avec un contour gris fin.
 */
export async function exporterEbookFaceSeule(composed: ComposedCover): Promise<Buffer> {
  const { width, height, maxBytes } = KDP_SPECS.ebookCover;
  const vue = composed.frontViewBox;
  const densite = Math.ceil((height / (vue.heightMm / 25.4)) * (72 / 96));
  const interne = await sharp(Buffer.from(frontOnlySvg(composed), "utf8"), { density: densite })
    .resize(width, height, { fit: "inside" })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const meta = await sharp(interne).metadata();
  const w = meta.width ?? width;
  const h = meta.height ?? height;
  const left = Math.round((width - w) / 2);
  const top = Math.round((height - h) / 2);
  const contour = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
      `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="none" stroke="#9a9a9a" stroke-width="2"/></svg>`,
  );
  const jpg = await sharp({
    create: { width, height, channels: 3, background: "#ffffff" },
  })
    .composite([
      { input: interne, left, top },
      { input: contour, left, top },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();
  if (jpg.byteLength >= maxBytes) {
    throw new Error(
      `Couverture ebook de ${jpg.byteLength} octets : KDP refuse au-delà de ${maxBytes}.`,
    );
  }
  return jpg;
}
