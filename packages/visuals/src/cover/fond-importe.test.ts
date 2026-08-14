import { describe, expect, it } from "vitest";
import { expectedCoverGeometry } from "./geometry.js";
import {
  LARGEUR_MINIMALE_PX,
  LARGEUR_RECOMMANDEE_PX,
  composeCouvertureComplete,
  cotesEnPixels,
  fondImporteEnSvg,
  jugerCouvertureComplete,
  jugerFondImporte,
  uriDeDonnees,
} from "./fond-importe.js";

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 120,
  paper: "white",
});

describe("jugerFondImporte — ce qu'on accepte, ce qu'on refuse, ce qu'on signale", () => {
  it("accepte une image nette dans un format que Chromium sait poser", () => {
    expect(jugerFondImporte({ mimeType: "image/jpeg", largeurPx: 4000, hauteurPx: 2600 })).toEqual({
      accepte: true,
    });
  });

  it("refuse un format que le rendu ne saurait pas embarquer", () => {
    const verdict = jugerFondImporte({ mimeType: "image/tiff", largeurPx: 4000, hauteurPx: 2600 });
    expect(verdict.accepte).toBe(false);
    // Le refus NOMME les formats acceptés : « format non pris en charge » seul oblige à
    // deviner lequel fournir.
    expect(verdict.refus).toContain("image/jpeg");
  });

  it("refuse une image trop petite EN DISANT la mesure et le seuil", () => {
    const verdict = jugerFondImporte({ mimeType: "image/png", largeurPx: 800, hauteurPx: 600 });
    expect(verdict.accepte).toBe(false);
    expect(verdict.refus).toContain("800");
    expect(verdict.refus).toContain(String(LARGEUR_MINIMALE_PX));
  });

  it("ACCEPTE en avertissant entre le minimum et la recommandation", () => {
    // C'est l'utilisateur qui sait si son image vise le papier ou l'ebook : refuser les
    // deux parce que l'un serait moyen déciderait à sa place.
    const verdict = jugerFondImporte({ mimeType: "image/webp", largeurPx: 1800, hauteurPx: 1200 });
    expect(verdict.accepte).toBe(true);
    expect(verdict.avertissement).toContain(String(LARGEUR_RECOMMANDEE_PX));
  });
});

describe("fondImporteEnSvg — la règle du fond continu (docs/11 §3)", () => {
  it("couvre le full-wrap ENTIER, dos compris", () => {
    const svg = fondImporteEnSvg("data:image/png;base64,AAAA", geometry);
    expect(svg).toContain(`width="${geometry.widthMm}"`);
    expect(svg).toContain(`height="${geometry.heightMm}"`);
    expect(svg).toContain(`x="0"`);
  });

  it("RECADRE sans jamais déformer ni répéter", () => {
    // `slice` remplit en recadrant ; `meet` laisserait des bandes, et un motif répété
    // donnerait une couture visible au pli — l'endroit exact où l'œil se pose quand on
    // retourne le livre.
    const svg = fondImporteEnSvg("data:image/png;base64,AAAA", geometry);
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).not.toContain("pattern");
    expect(svg).not.toContain("repeat");
  });

  it("embarque l'image, sans dépendre d'un fichier au moment du rendu", () => {
    // Le SVG composé est archivé dans `CoverDesign.layers` et réexporté plus tard : un
    // `href` vers un chemin disque produirait une couverture vide le jour où le fichier
    // bouge.
    const uri = uriDeDonnees("image/jpeg", Buffer.from("bonjour"));
    expect(uri.startsWith("data:image/jpeg;base64,")).toBe(true);
    expect(fondImporteEnSvg(uri, geometry)).toContain(uri);
  });
});

/** Cotes en px au rapport EXACT du gabarit — le cas nominal du mode complet. */
function pixelsAuRapportDuGabarit(largeurPx: number): { largeurPx: number; hauteurPx: number } {
  return {
    largeurPx,
    hauteurPx: Math.round(largeurPx / (geometry.widthMm / geometry.heightMm)),
  };
}

describe("jugerCouvertureComplete — les proportions d'une image qui porte du texte placé", () => {
  it("accepte une image au rapport du full-wrap", () => {
    const verdict = jugerCouvertureComplete({
      mimeType: "image/jpeg",
      ...pixelsAuRapportDuGabarit(4000),
      geometry,
    });
    expect(verdict.accepte).toBe(true);
  });

  it("REFUSE un rapport hors tolérance EN DONNANT les cotes cibles en mm et en px", () => {
    // 3000 × 2000 : le 3:2 d'un appareil photo, pas celui d'un full-wrap. `slice`
    // recadrerait par le centre et le dos quitterait la pliure — c'est exactement le
    // dégât que ce juge existe pour empêcher.
    const verdict = jugerCouvertureComplete({
      mimeType: "image/jpeg",
      largeurPx: 3000,
      hauteurPx: 2000,
      geometry,
    });
    expect(verdict.accepte).toBe(false);
    const cibles = cotesEnPixels(geometry);
    expect(verdict.refus).toContain(`${geometry.widthMm} × ${geometry.heightMm} mm`);
    expect(verdict.refus).toContain(`${cibles.largeurPx} × ${cibles.hauteurPx} px`);
  });

  it("reste soumis aux juges du fond : format et résolution d'abord", () => {
    const verdict = jugerCouvertureComplete({
      mimeType: "image/tiff",
      ...pixelsAuRapportDuGabarit(4000),
      geometry,
    });
    expect(verdict.accepte).toBe(false);
    expect(verdict.refus).toContain("image/jpeg");
  });
});

describe("composeCouvertureComplete — l'image est la couverture, le gabarit reste la loi", () => {
  const uri = uriDeDonnees("image/jpeg", Buffer.from("couverture"));
  const composed = composeCouvertureComplete(uri, geometry);

  it("ne compose AUCUNE couche de texte — c'est la définition du mode", () => {
    expect(composed.svg).toContain(uri);
    expect(composed.svg).not.toContain("<text");
    expect(composed.svg).toContain('data-mode="couverture-complete"');
  });

  it("pose le cartouche blanc du code-barres : KDP imprimera le sien quoi qu'il arrive", () => {
    expect(composed.svg).toContain('id="layer:barcode-cartouche"');
    expect(composed.svg).toContain('fill="#ffffff"');
    // La couche de réserve reste déclarée : les écrans qui listent les couches la lisent.
    expect(composed.svg).toContain('id="layer:back.barcode-safe"');
  });

  it("découpe la MÊME face avant que la voie composée — l'export ebook en dépend", () => {
    // Deux définitions de la face divergeraient un jour ; celle-ci doit rester le miroir
    // exact de `composeCover`.
    expect(composed.frontViewBox).toEqual({
      xMm: geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm,
      yMm: geometry.bleedMm,
      widthMm: geometry.pageWidthMm,
      heightMm: geometry.heightMm - 2 * geometry.bleedMm,
    });
    expect(composed.widthMm).toBe(geometry.widthMm);
    expect(composed.heightMm).toBe(geometry.heightMm);
  });
});
