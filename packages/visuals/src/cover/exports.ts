/**
 * Exports de la couverture (docs/11 §3) : « JPG 2560×1600 (ebook, < 50 Mo, RGB) ;
 * full-wrap print PDF 300 DPI — dos calculé par la table KDP ; carré 3000×3000
 * (audio V1.1). »
 */

import sharp from "sharp";
import type { Browser } from "playwright";
import { KDP_SPECS } from "@bookforge/fabrication";
import type { ComposedCover } from "./compose.js";

/** Le SVG recadré sur la seule face avant, hors fond perdu — la couverture ebook. */
export function frontOnlySvg(composed: ComposedCover): string {
  const { xMm, yMm, widthMm, heightMm } = composed.frontViewBox;
  // Chaque attribut est remplacé SÉPARÉMENT : exiger l'ordre `viewBox width height`
  // faisait du remplacement un no-op silencieux sur un SVG équivalent autrement ordonné —
  // et l'ebook partait avec le full-wrap ENTIER en couverture (casseur lot 5, B2).
  const racine = /<svg[^>]*>/.exec(composed.svg)?.[0];
  if (racine === undefined || !racine.includes("viewBox=")) {
    throw new Error("SVG de couverture sans viewBox racine : recadrage impossible.");
  }
  const recadree = racine
    .replace(/viewBox="[^"]*"/, `viewBox="${xMm} ${yMm} ${widthMm} ${heightMm}"`)
    .replace(/ width="[^"]*"/, ` width="${widthMm}mm"`)
    .replace(/ height="[^"]*"/, ` height="${heightMm}mm"`);
  return composed.svg.replace(racine, recadree);
}

/**
 * JPG ebook : portrait KDP, RGB. Le recadrage `cover` absorbe l'écart entre le ratio du
 * livre papier (ex. 6×9 = 0,667) et celui de la vignette KDP (1600/2560 = 0,625) — on
 * recadre, on n'étire jamais.
 */
export async function exportEbookJpg(composed: ComposedCover): Promise<Buffer> {
  const { width, height, maxBytes } = KDP_SPECS.ebookCover;
  const front = frontOnlySvg(composed);
  const hauteurIn = composed.frontViewBox.heightMm / 25.4;
  const densite = Math.ceil((height / hauteurIn) * (72 / 96));
  const jpg = await sharp(Buffer.from(front, "utf8"), { density: densite })
    .resize(width, height, { fit: "cover" })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92 })
    .toBuffer();
  if (jpg.byteLength >= maxBytes) {
    throw new Error(
      `Couverture ebook de ${jpg.byteLength} octets : KDP refuse au-delà de ${maxBytes}.`,
    );
  }
  return jpg;
}

/**
 * Full-wrap print : un PDF à la taille PHYSIQUE exacte du document (pouces), rendu par
 * Chromium — le seul de la chaîne qui écrive du PDF. 300 DPI est porté par le contenu
 * vectoriel : un SVG dans un PDF n'a pas de résolution, il a des cotes.
 */
export async function exportFullWrapPdf(
  browser: Browser,
  composed: ComposedCover,
): Promise<Buffer> {
  const widthIn = composed.widthMm / 25.4;
  const heightIn = composed.heightMm / 25.4;
  const page = await browser.newPage();
  try {
    await page.setContent(
      `<!doctype html><html><head><style>` +
        `@page { size: ${widthIn}in ${heightIn}in; margin: 0; }` +
        `html, body { margin: 0; padding: 0; }` +
        `svg { display: block; width: ${widthIn}in; height: ${heightIn}in; }` +
        `</style></head><body>${composed.svg}</body></html>`,
    );
    return await page.pdf({
      width: `${widthIn}in`,
      height: `${heightIn}in`,
      printBackground: true,
      pageRanges: "1",
    });
  } finally {
    await page.close();
  }
}

/** Le full-wrap déplié en PNG — la pièce que J11 regarde (docs/11 §4.5), pas un livrable. */
export async function exportFullWrapPng(composed: ComposedCover, widthPx = 1600): Promise<Buffer> {
  const largeurIn = composed.widthMm / 25.4;
  const densite = Math.ceil((widthPx / largeurIn) * (72 / 96));
  return sharp(Buffer.from(composed.svg, "utf8"), { density: densite })
    .resize({ width: widthPx })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
}

/** Carré 3000×3000 (audio, V1.1) : la face avant recadrée au carré, centrée. */
export async function exportSquareJpg(composed: ComposedCover): Promise<Buffer> {
  const front = frontOnlySvg(composed);
  const hauteurIn = composed.frontViewBox.heightMm / 25.4;
  const densite = Math.ceil((3000 / hauteurIn) * (72 / 96));
  return sharp(Buffer.from(front, "utf8"), { density: densite })
    .resize(3000, 3000, { fit: "cover" })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92 })
    .toBuffer();
}
