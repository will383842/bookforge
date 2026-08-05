/**
 * Composition du document SVG de couverture (docs/11 §3-§4) : un document à COUCHES
 * NOMMÉES, chaque couche portant son panneau (`front` | `spine` | `back`) — c'est ce
 * document qui vit dans `CoverDesign.layers` et que l'éditeur du lot 8 manipulera.
 *
 * Le fond est CONTINU sur les trois panneaux : « il traverse le dos ; une image de fond
 * conçue pour la seule face avant est étirée ou recadrée, jamais dupliquée » (docs/11 §3).
 * Le texte est TOUJOURS posé en SVG par-dessus — jamais dans l'image de fond (annexe 99
 * F.4 : « le texte généré par IA est le marqueur n° 1 de l'amateurisme »).
 */

import type { CoverBlock, CoverDirection, CoverGeometry } from "@bookforge/shared";
import { z } from "zod";

/** 1 point typographique en millimètres — la seule conversion de corps du studio. */
export const PT_TO_MM = 25.4 / 72;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Découpe naïve d'un texte en lignes tenant dans une largeur donnée. L'estimation
 * (0,52 em par caractère) est volontairement prudente : une ligne coupée trop tôt reste
 * lisible, une ligne qui déborde du bloc viole la marge de sécurité.
 */
export function wrapText(content: string, widthMm: number, fontSizePt: number): string[] {
  const largeurCaractereMm = fontSizePt * PT_TO_MM * 0.52;
  const parLigne = Math.max(1, Math.floor(widthMm / largeurCaractereMm));
  const lignes: string[] = [];
  for (const paragraphe of content.split("\n")) {
    const mots = paragraphe.split(/\s+/).filter(Boolean);
    let courante = "";
    for (const mot of mots) {
      const candidate = courante.length === 0 ? mot : `${courante} ${mot}`;
      if (candidate.length > parLigne && courante.length > 0) {
        lignes.push(courante);
        courante = mot;
      } else {
        courante = candidate;
      }
    }
    if (courante.length > 0) lignes.push(courante);
  }
  return lignes;
}

export interface ComposeOptions {
  /**
   * SVG du fond choisi (galerie locale, import, ou génération API). Absent → fond
   * génératif local dérivé de la direction (docs/11 §3 : « galerie de fonds SVG
   * génératifs locaux »).
   */
  backgroundSvg?: string;
  /** Rendre ou non les couches de texte — les invariants de contraste rendent SANS. */
  includeTextLayers?: boolean;
}

/**
 * Fond génératif local : un dégradé de la palette de la direction, traversant les trois
 * panneaux, plus une forme d'accent discrète. Déterministe — golden files.
 */
export function generativeBackground(direction: CoverDirection, geometry: CoverGeometry): string {
  const [premiere, seconde] = direction.palette;
  const accent = direction.palette[2] ?? seconde ?? premiere;
  return (
    `<defs><linearGradient id="fond-degrade" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${premiere}"/>` +
    `<stop offset="1" stop-color="${seconde ?? premiere}"/>` +
    `</linearGradient></defs>` +
    `<rect x="0" y="0" width="${geometry.widthMm}" height="${geometry.heightMm}" fill="url(#fond-degrade)"/>` +
    `<circle cx="${geometry.widthMm * 0.78}" cy="${geometry.heightMm * 0.24}" ` +
    `r="${geometry.heightMm * 0.35}" fill="${accent}" opacity="0.18"/>`
  );
}

const composeInputSchema = z
  .object({
    fontFamily: z.string().min(1),
    textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })
  .strict();

export interface ComposedCover {
  /** Le document SVG complet du full-wrap, couches nommées. */
  svg: string;
  widthMm: number;
  heightMm: number;
  /** Le viewBox de la seule face avant — l'export ebook recadre dessus. */
  frontViewBox: { xMm: number; yMm: number; widthMm: number; heightMm: number };
}

/**
 * Compose le full-wrap : fond continu, puis chaque bloc I6 dans sa couche
 * `<g id="layer:…" data-panel="…">`. Le texte du dos est pivoté de 90° — il se lit de
 * haut en bas quand le livre est debout, la convention de l'édition française et de KDP.
 */
export function composeCover(
  direction: CoverDirection,
  geometry: CoverGeometry,
  blocks: readonly CoverBlock[],
  style: z.input<typeof composeInputSchema>,
  options: ComposeOptions = {},
): ComposedCover {
  const { fontFamily, textColor } = composeInputSchema.parse(style);
  const includeText = options.includeTextLayers ?? true;

  const couches: string[] = [];
  couches.push(
    `<g id="layer:background" data-panel="full-wrap">` +
      (options.backgroundSvg ?? generativeBackground(direction, geometry)) +
      `</g>`,
  );

  for (const block of blocks) {
    if (block.kind === "reserved") {
      // La zone du code-barres : une couche PRÉSENTE et VIDE — elle réserve, elle ne
      // montre rien (docs/11 §4.2 : « obligatoire, toujours vide »).
      couches.push(`<g id="layer:${block.layer}" data-panel="${block.panel}"></g>`);
      continue;
    }
    if (block.kind === "image") {
      // Les couches d'image autres que le fond (voile de lisibilité, bandeau) : un aplat.
      couches.push(
        `<g id="layer:${block.layer}" data-panel="${block.panel}">` +
          `<rect x="${block.rect.xMm}" y="${block.rect.yMm}" width="${block.rect.widthMm}" ` +
          `height="${block.rect.heightMm}" fill="${textColor}" opacity="0.08"/></g>`,
      );
      continue;
    }
    if (!includeText) continue;
    const contenu = block.content ?? "";
    if (contenu.trim().length === 0) {
      couches.push(`<g id="layer:${block.layer}" data-panel="${block.panel}"></g>`);
      continue;
    }
    const corpsPt = block.fontSizePt ?? 11;
    const corpsMm = corpsPt * PT_TO_MM;
    const interligne = corpsMm * 1.35;

    if (block.panel === "spine") {
      // Texte de dos : pivoté, centré sur la hauteur du bloc.
      const cx = block.rect.xMm + block.rect.widthMm / 2;
      const cy = block.rect.yMm + block.rect.heightMm / 2;
      couches.push(
        `<g id="layer:${block.layer}" data-panel="spine">` +
          `<text x="0" y="0" transform="translate(${cx} ${cy}) rotate(90)" ` +
          `text-anchor="middle" dominant-baseline="middle" font-size="${corpsMm}" ` +
          `fill="${textColor}">${escapeXml(contenu)}</text></g>`,
      );
      continue;
    }

    const lignes = wrapText(contenu, block.rect.widthMm, corpsPt);
    const centre = block.panel === "front";
    const x = centre ? block.rect.xMm + block.rect.widthMm / 2 : block.rect.xMm;
    const morceaux = lignes.map((ligne, index) => {
      const y = block.rect.yMm + corpsMm + index * interligne;
      return (
        `<text x="${x}" y="${y}"${centre ? ` text-anchor="middle"` : ""} ` +
        `font-size="${corpsMm}" fill="${textColor}">${escapeXml(ligne)}</text>`
      );
    });
    couches.push(
      `<g id="layer:${block.layer}" data-panel="${block.panel}">${morceaux.join("")}</g>`,
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${geometry.widthMm} ${geometry.heightMm}" ` +
    `width="${geometry.widthMm}mm" height="${geometry.heightMm}mm" ` +
    `font-family="${escapeXml(fontFamily)}">` +
    couches.join("") +
    `</svg>`;

  // La face avant hors fond perdu : c'est elle que l'ebook montre.
  const frontX = geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm;
  return {
    svg,
    widthMm: geometry.widthMm,
    heightMm: geometry.heightMm,
    frontViewBox: {
      xMm: frontX,
      yMm: geometry.bleedMm,
      widthMm: geometry.pageWidthMm,
      heightMm: geometry.heightMm - 2 * geometry.bleedMm,
    },
  };
}
