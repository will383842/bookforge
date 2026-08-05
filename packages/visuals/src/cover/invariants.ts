/**
 * Les SEPT invariants du panneau arrière et du full-wrap (docs/11 §4.4) — « bloquants à
 * la fabrication », « violation = échec de fabrication, jamais un avertissement ».
 *
 * Les invariants 1 à 5 sont déjà refusés à la frontière I6 (`coverDirectionsSchema`) pour
 * épargner un rendu ; ils sont REJOUÉS ici parce que la fabrication ne fait pas confiance
 * à l'amont — une composition éditée à la main dans le studio (lot 8) n'est jamais
 * repassée par le schéma d'I6. Les invariants 6 (contraste sur le fond réellement rendu)
 * et 7 (non-duplication) ne peuvent vivre QU'ici : il leur faut le rendu et les autres
 * textes du livre.
 */

import sharp from "sharp";
import {
  BACK_COVER_WORD_BUDGET,
  countBackCoverWords,
  rectsOverlap,
  type BackCoverCopy,
  type CoverBlock,
  type CoverGeometry,
  type RectMm,
} from "@bookforge/shared";
import { CONTRAST_THRESHOLD, wcagContrastRatio } from "../color.js";
import type { ComposedCover } from "./compose.js";

export interface CoverInvariantViolation {
  /** Numéro docs/11 §4.4 — 1 à 7. */
  invariant: number;
  layer?: string;
  message: string;
}

function rectContains(outer: RectMm, inner: RectMm): boolean {
  return (
    inner.xMm >= outer.xMm &&
    inner.yMm >= outer.yMm &&
    inner.xMm + inner.widthMm <= outer.xMm + outer.widthMm &&
    inner.yMm + inner.heightMm <= outer.yMm + outer.heightMm
  );
}

/** Invariant 1 — zone code-barres VIDE : aucune couche visible ne l'intersecte. */
export function checkBarcodeZone(
  blocks: readonly CoverBlock[],
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  if (!blocks.some((block) => block.layer === "back.barcode-safe")) {
    violations.push({
      invariant: 1,
      message: "La couche « back.barcode-safe » est absente : la zone n'est pas réservée.",
    });
  }
  for (const block of blocks) {
    if (block.layer === "back.barcode-safe") continue;
    // Le fond continu passe sous le code-barres sans le gêner ; tout ce qui PORTE quelque
    // chose (texte, aplat) est fautif.
    if (block.kind === "image" && block.layer === "front.background") continue;
    if (rectsOverlap(block.rect, geometry.barcodeZone)) {
      violations.push({
        invariant: 1,
        layer: block.layer,
        message: `La couche « ${block.layer} » empiète sur la zone du code-barres KDP.`,
      });
    }
  }
  return violations;
}

/** Invariant 2 — marge de sécurité : aucun texte près d'une coupe ni d'une pliure. */
export function checkSafetyMargins(
  blocks: readonly CoverBlock[],
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  const foldBack = geometry.bleedMm + geometry.pageWidthMm;
  const foldFront = foldBack + geometry.spineMm;
  for (const block of blocks) {
    if (block.kind !== "text") continue;
    if (!rectContains(geometry.safeArea, block.rect)) {
      violations.push({
        invariant: 2,
        layer: block.layer,
        message: `La couche « ${block.layer} » sort de la surface de sécurité (coupe).`,
      });
      continue;
    }
    const left = block.rect.xMm;
    const right = block.rect.xMm + block.rect.widthMm;
    const loinDesPliures =
      block.panel === "back"
        ? right <= foldBack - geometry.safetyMm
        : block.panel === "front"
          ? left >= foldFront + geometry.safetyMm
          : left >= foldBack + geometry.spineSafetyMm &&
            right <= foldFront - geometry.spineSafetyMm;
    if (!loinDesPliures) {
      violations.push({
        invariant: 2,
        layer: block.layer,
        message: `La couche « ${block.layer} » passe trop près d'une pliure de dos.`,
      });
    }
  }
  return violations;
}

/** Invariant 3 — texte de dos présent SI ET SEULEMENT SI le seuil KDP est atteint. */
export function checkSpineText(
  blocks: readonly CoverBlock[],
  spineText: string | undefined,
  geometry: CoverGeometry,
): CoverInvariantViolation[] {
  const aDuTexte =
    Boolean(spineText?.trim()) ||
    blocks.some(
      (block) => block.panel === "spine" && block.kind === "text" && block.content?.trim(),
    );
  if (aDuTexte === geometry.spineTextAllowed) return [];
  return [
    {
      invariant: 3,
      message: geometry.spineTextAllowed
        ? "Le dos est assez épais pour porter du texte, et il est muet."
        : "Le dos est trop mince pour porter du texte : KDP refusera l'impression.",
    },
  ];
}

/** Invariant 4 — accroche présente : un panneau arrière muet ne part pas en fabrication. */
export function checkHook(blocks: readonly CoverBlock[]): CoverInvariantViolation[] {
  const hook = blocks.find((block) => block.layer === "back.hook");
  if (hook?.content?.trim()) return [];
  return [
    {
      invariant: 4,
      layer: "back.hook",
      message: "Accroche absente ou vide sur le panneau arrière.",
    },
  ];
}

/** Invariant 5 — budget de texte : 150 mots au plus, RECALCULÉS, jamais crus. */
export function checkWordBudget(backCover: BackCoverCopy): CoverInvariantViolation[] {
  const reels = countBackCoverWords(backCover);
  if (reels <= BACK_COVER_WORD_BUDGET) return [];
  return [
    {
      invariant: 5,
      message: `Panneau arrière de ${reels} mots — le budget physique est de ${BACK_COVER_WORD_BUDGET}.`,
    },
  ];
}

/**
 * Invariant 6 — contraste ≥ 4.5:1 « mesuré sur le fond réellement rendu sous le bloc
 * (pas sur la couleur nominale de la charte) ». La composition est rendue SANS ses
 * couches de texte, la couleur moyenne sous chaque bloc de texte est échantillonnée, et
 * le ratio WCAG est calculé contre la couleur du texte.
 */
export async function checkContrastOnRender(
  composedWithoutText: ComposedCover,
  blocks: readonly CoverBlock[],
  textColor: string,
): Promise<CoverInvariantViolation[]> {
  const largeurPx = 600;
  const echelle = largeurPx / composedWithoutText.widthMm;
  const densite = (largeurPx / (composedWithoutText.widthMm / 25.4)) * (72 / 96);
  const png = await sharp(Buffer.from(composedWithoutText.svg, "utf8"), { density: densite })
    .resize({ width: largeurPx })
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer();
  const meta = await sharp(png).metadata();
  const hauteurPx = meta.height ?? Math.round(composedWithoutText.heightMm * echelle);

  const violations: CoverInvariantViolation[] = [];
  for (const block of blocks) {
    if (block.kind !== "text" || !block.content?.trim()) continue;
    const left = Math.max(0, Math.floor(block.rect.xMm * echelle));
    const top = Math.max(0, Math.floor(block.rect.yMm * echelle));
    const width = Math.max(1, Math.min(Math.ceil(block.rect.widthMm * echelle), largeurPx - left));
    const height = Math.max(1, Math.min(Math.ceil(block.rect.heightMm * echelle), hauteurPx - top));
    const stats = await sharp(png).extract({ left, top, width, height }).stats();
    const [r, g, b] = stats.channels;
    if (!r || !g || !b) continue;
    const hex = `#${[r.mean, g.mean, b.mean]
      .map((moyenne) => Math.round(moyenne).toString(16).padStart(2, "0"))
      .join("")}`;
    const ratio = wcagContrastRatio(textColor, hex);
    if (ratio < CONTRAST_THRESHOLD) {
      violations.push({
        invariant: 6,
        layer: block.layer,
        message:
          `Contraste ${ratio.toFixed(2)}:1 sous « ${block.layer} » (fond rendu ${hex}) — ` +
          `seuil ${CONTRAST_THRESHOLD}:1.`,
      });
    }
  }
  return violations;
}

function normaliserTexte(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Invariant 7 — non-duplication : l'accroche n'est identique mot pour mot ni à la
 * description Amazon (Z3) ni au résumé intérieur — « contextes de lecture différents ».
 */
export function checkNonDuplication(
  hook: string,
  amazonDescription: string | undefined,
  interiorSummary: string | undefined,
): CoverInvariantViolation[] {
  const violations: CoverInvariantViolation[] = [];
  const accroche = normaliserTexte(hook);
  if (accroche.length === 0) return violations;
  if (amazonDescription !== undefined && normaliserTexte(amazonDescription) === accroche) {
    violations.push({
      invariant: 7,
      layer: "back.hook",
      message: "L'accroche recopie mot pour mot la description Amazon (Z3).",
    });
  }
  if (interiorSummary !== undefined && normaliserTexte(interiorSummary) === accroche) {
    violations.push({
      invariant: 7,
      layer: "back.hook",
      message: "L'accroche recopie mot pour mot le résumé intérieur.",
    });
  }
  return violations;
}

export interface CoverInvariantsInput {
  geometry: CoverGeometry;
  blocks: readonly CoverBlock[];
  backCover: BackCoverCopy;
  spineText?: string;
  textColor: string;
  composedWithoutText: ComposedCover;
  amazonDescription?: string;
  interiorSummary?: string;
}

/** Les sept, dans l'ordre de docs/11 §4.4. Une liste vide est le SEUL laissez-passer. */
export async function runCoverInvariants(
  input: CoverInvariantsInput,
): Promise<CoverInvariantViolation[]> {
  const hook = input.blocks.find((block) => block.layer === "back.hook")?.content ?? "";
  return [
    ...checkBarcodeZone(input.blocks, input.geometry),
    ...checkSafetyMargins(input.blocks, input.geometry),
    ...checkSpineText(input.blocks, input.spineText, input.geometry),
    ...checkHook(input.blocks),
    ...checkWordBudget(input.backCover),
    ...(await checkContrastOnRender(input.composedWithoutText, input.blocks, input.textColor)),
    ...checkNonDuplication(hook, input.amazonDescription, input.interiorSummary),
  ];
}
