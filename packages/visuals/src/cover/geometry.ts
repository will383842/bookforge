/**
 * Le pont entre la table KDP (en pouces — packages/fabrication) et la composition de
 * couverture (en millimètres — le repère des blocs I6, `rectMmSchema`).
 *
 * La géométrie du full-wrap n'est JAMAIS recalculée ici : elle dérive de
 * `fullWrapDimensions` et se convertit. I6 en reçoit l'écho et le recopie ; cette
 * fonction permet de vérifier que ce qu'il a recopié est bien ce que le livre mesure.
 */

import {
  KDP_SPECS,
  barcodeZone,
  fullWrapDimensions,
  type FullWrapDimensions,
  type PaperType,
} from "@bookforge/fabrication";
import type { CoverGeometry, RectMm } from "@bookforge/shared";

export const IN_TO_MM = 25.4;

const mm = (inches: number): number => Math.round(inches * IN_TO_MM * 100) / 100;

export interface CoverBookSpec {
  trimWidthIn: number;
  trimHeightIn: number;
  pageCount: number;
  paper: PaperType;
}

/** La géométrie de couverture ATTENDUE pour ce livre, en millimètres, depuis la table KDP. */
export function expectedCoverGeometry(spec: CoverBookSpec): {
  geometry: CoverGeometry;
  wrap: FullWrapDimensions;
} {
  const wrap = fullWrapDimensions(spec);
  const barre = barcodeZone(wrap);
  const bleedMm = mm(KDP_SPECS.bleedIn);
  const safetyMm = mm(KDP_SPECS.safetyMarginIn);
  const geometry: CoverGeometry = {
    widthMm: mm(wrap.widthIn),
    heightMm: mm(wrap.heightIn),
    pageWidthMm: mm(wrap.trimWidthIn),
    spineMm: mm(wrap.spineIn),
    bleedMm,
    safetyMm,
    spineSafetyMm: mm(KDP_SPECS.spineTextClearanceIn),
    safeArea: {
      xMm: bleedMm + safetyMm,
      yMm: bleedMm + safetyMm,
      widthMm: mm(wrap.widthIn) - 2 * (bleedMm + safetyMm),
      heightMm: mm(wrap.heightIn) - 2 * (bleedMm + safetyMm),
    },
    barcodeZone: {
      xMm: mm(barre.xIn),
      yMm: mm(barre.yIn),
      widthMm: mm(barre.widthIn),
      heightMm: mm(barre.heightIn),
    },
    spineTextAllowed: wrap.spineTextAllowed,
  };
  return { geometry, wrap };
}

/** Tolérance de comparaison entre géométrie échoée par I6 et géométrie réelle. */
export const GEOMETRY_TOLERANCE_MM = 0.5;

function rectsProches(a: RectMm, b: RectMm, tolerance: number): boolean {
  return (
    Math.abs(a.xMm - b.xMm) <= tolerance &&
    Math.abs(a.yMm - b.yMm) <= tolerance &&
    Math.abs(a.widthMm - b.widthMm) <= tolerance &&
    Math.abs(a.heightMm - b.heightMm) <= tolerance
  );
}

/**
 * Compare la géométrie contre laquelle I6 a composé à la géométrie réelle du livre.
 * « Une composition juste dans un mauvais gabarit est aussi inutilisable qu'une
 * composition fausse » (`coverGeometrySchema`). Rend les écarts — vide si conforme.
 */
export function compareCoverGeometry(
  echoed: CoverGeometry,
  expected: CoverGeometry,
  tolerance: number = GEOMETRY_TOLERANCE_MM,
): string[] {
  const ecarts: string[] = [];
  const champs: [keyof CoverGeometry & string, number, number][] = [
    ["widthMm", echoed.widthMm, expected.widthMm],
    ["heightMm", echoed.heightMm, expected.heightMm],
    ["pageWidthMm", echoed.pageWidthMm, expected.pageWidthMm],
    ["spineMm", echoed.spineMm, expected.spineMm],
    ["bleedMm", echoed.bleedMm, expected.bleedMm],
    ["safetyMm", echoed.safetyMm, expected.safetyMm],
  ];
  for (const [nom, recu, attendu] of champs) {
    if (Math.abs(recu - attendu) > tolerance) {
      ecarts.push(`${nom} : ${recu} mm composés contre ${attendu} mm réels.`);
    }
  }
  if (!rectsProches(echoed.barcodeZone, expected.barcodeZone, tolerance)) {
    ecarts.push("La zone code-barres composée ne correspond pas au gabarit KDP réel.");
  }
  if (echoed.spineTextAllowed !== expected.spineTextAllowed) {
    ecarts.push(
      `spineTextAllowed : ${echoed.spineTextAllowed} composé contre ${expected.spineTextAllowed} réel.`,
    );
  }
  return ecarts;
}
