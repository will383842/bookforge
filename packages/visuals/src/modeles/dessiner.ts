/**
 * `dessiner` : données d'un modèle de schéma → SVG autonome (tâche 6.2a).
 *
 * Autonome : pas de script, pas de police distante (la police est EMBARQUÉE par
 * `fontFaceSchema`), pas de `foreignObject`, tout texte échappé. Déterministe : mêmes données,
 * mêmes options, même SVG octet pour octet (aucun hasard, aucune date, nombres arrondis).
 *
 * Unité du dessin : le millimètre. Le corps du texte est donné en points (8,5 pt, jamais
 * moins de 8 pt : un texte qui ne tient pas fait échouer le dessin, il n'est jamais rétréci).
 *
 * Contrat avec `controlerSchema` : chaque texte porte `data-id` ; un texte posé dans une boîte
 * porte `data-boite="<id de la boîte>"` ; chaque trait à vérifier porte `data-trait`.
 */

import { schemaModeleSchema, type SchemaModele, type TexteModele } from "@bookforge/shared";
import { z } from "zod";
import { fontFaceSchema, PILE_SANS } from "../typo-schema.js";
import { couper, largeurTexte, normaliser, TexteTropLongError, type Graisse } from "./mesure.js";

export type ModeDessin = "imprime" | "ebook";

const optionsSchema = z
  .object({
    largeurMm: z.number().finite().min(30).max(200),
    /** Une demi-page 6×9 pouces fait 114 mm : aucun schéma ne peut dépasser cette hauteur. */
    hauteurMaxMm: z.number().finite().min(20).max(115),
    mode: z.enum(["imprime", "ebook"]),
  })
  .strict();
export type OptionsDessin = z.input<typeof optionsSchema>;

/** Corps du texte courant, en points. Plancher imprimé : 8 pt ; liseuse : 10,5 pt. */
export const CORPS_PT = 8.5;
export const CORPS_MIN_PT = 8;
export const CORPS_LISEUSE_PT = 10.5;
export const TITRE_PT = 10;
export const TITRE_LISEUSE_PT = 12.5;
const PT = 25.4 / 72;

interface Palette {
  fond: string;
  encre: string;
  clair: string;
  fort: string;
  surFort: string;
  fortSecondaire: string;
  trait: string;
}
export const PALETTES: Readonly<Record<ModeDessin, Palette>> = {
  // Noir, blanc et gris : tout reste lisible sur une impression en noir.
  imprime: {
    fond: "#ffffff",
    encre: "#000000",
    clair: "#e6e6e6",
    fort: "#262626",
    surFort: "#ffffff",
    fortSecondaire: "#262626",
    trait: "#6b6b6b",
  },
  // Charte BookForge : fond #faf8f3, sable #f0e9da, mocha #2a2520, brique #b23f16.
  ebook: {
    fond: "#faf8f3",
    encre: "#1a1815",
    clair: "#f0e9da",
    fort: "#b23f16",
    surFort: "#ffffff",
    fortSecondaire: "#2a2520",
    trait: "#6f6652",
  },
};

const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
const n = (v: number): string => String(Math.round(v * 100) / 100);

interface Contexte {
  W: number;
  pal: Palette;
  fs: number;
  fsTitre: number;
  lh: number;
  lhTitre: number;
  parts: string[];
  compteur: number;
  /** Pour le message « retire N caractères » quand c'est la hauteur qui manque. */
  mesures: { id: string; lignes: number; caracteres: number }[];
}

const MARGE = 0.4;

function nouvelId(c: Contexte, prefixe: string): string {
  c.compteur += 1;
  return `${prefixe}${c.compteur}`;
}

interface OptTexte {
  anchor?: "start" | "middle" | "end";
  graisse?: Graisse;
  taille?: number;
  fill: string;
  boite?: string;
}

/** Coupe puis écrit un texte ; rend le nombre de lignes. `yHaut` = haut de la première ligne. */
function ecrire(
  c: Contexte,
  t: TexteModele,
  x: number,
  yHaut: number,
  largeur: number,
  o: OptTexte,
): { lignes: string[]; hauteur: number } {
  const taille = o.taille ?? c.fs;
  const graisse = o.graisse ?? 400;
  const lh = taille === c.fsTitre ? c.lhTitre : c.lh;
  const lignes = couper(t.texte, t.id, largeur, graisse, taille);
  c.mesures.push({ id: t.id, lignes: lignes.length, caracteres: [...t.texte].length });
  lignes.forEach((l, i) => {
    const base = yHaut + i * lh + (lh - 1.3 * taille) / 2 + 1.025 * taille;
    c.parts.push(
      `<text data-id="${esc(t.id)}"${o.boite ? ` data-boite="${o.boite}"` : ""} x="${n(x)}" y="${n(base)}" ` +
        `font-size="${n(taille)}" font-weight="${graisse}" fill="${o.fill}"` +
        `${o.anchor && o.anchor !== "start" ? ` text-anchor="${o.anchor}"` : ""}>${esc(l)}</text>`,
    );
  });
  return { lignes, hauteur: lignes.length * lh };
}

/** Hauteur d'un texte SANS l'écrire (pour dimensionner une boîte avant de la dessiner). */
function lignesDe(c: Contexte, t: TexteModele, largeur: number, graisse: Graisse): string[] {
  return couper(t.texte, t.id, largeur, graisse, c.fs);
}

function rect(
  c: Contexte,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
  rx = 1.6,
): string {
  const id = nouvelId(c, "b");
  c.parts.push(
    `<rect id="${id}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${rx}" fill="${fill}"` +
      `${stroke ? ` stroke="${stroke}" stroke-width="0.3"` : ""}/>`,
  );
  return id;
}

function trait(
  c: Contexte,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  couleur: string,
  w = 0.3,
): void {
  c.parts.push(
    `<line data-trait="1" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${couleur}" ` +
      `stroke-width="${w}" stroke-linecap="round"/>`,
  );
}

function pointe(c: Contexte, x: number, y: number, dir: "bas" | "droite", couleur: string): void {
  const d =
    dir === "bas"
      ? `M${n(x - 1.1)} ${n(y - 1.6)}L${n(x)} ${n(y)}L${n(x + 1.1)} ${n(y - 1.6)}Z`
      : `M${n(x - 1.6)} ${n(y - 1.1)}L${n(x)} ${n(y)}L${n(x - 1.6)} ${n(y + 1.1)}Z`;
  c.parts.push(`<path d="${d}" fill="${couleur}"/>`);
}

const PAD_X = 2;
const PAD_Y = 1.7;
const ECART_TITRE = 3.2;

function titre(c: Contexte, d: SchemaModele): number {
  const { hauteur } = ecrire(c, d.titre, MARGE, MARGE, c.W - 2 * MARGE, {
    graisse: 700,
    taille: c.fsTitre,
    fill: c.pal.encre,
  });
  return MARGE + hauteur + ECART_TITRE;
}

/* ---------------------------------------------------------------- comparaison */

function comparaison(c: Contexte, d: Extract<SchemaModele, { modele: "comparaison" }>): number {
  const wi = c.W - 2 * MARGE;
  const ecart = 2;
  const cw = (wi - ecart) / 2;
  let y = titre(c, d);
  const utile = cw - 2 * PAD_X;
  const tetes = d.colonnes.map((col) => lignesDe(c, col, utile, 700));
  const hTete = Math.max(...tetes.map((l) => l.length)) * c.lh + 2 * PAD_Y;
  d.colonnes.forEach((col, i) => {
    const x = MARGE + i * (cw + ecart);
    const id = rect(c, x, y, cw, hTete, i === 0 ? c.pal.clair : c.pal.fort);
    ecrire(c, col, x + cw / 2, y + (hTete - (tetes[i]?.length ?? 1) * c.lh) / 2, utile, {
      anchor: "middle",
      graisse: 700,
      fill: i === 0 ? c.pal.encre : c.pal.surFort,
      boite: id,
    });
  });
  y += hTete + 1.6;
  d.lignes.forEach((l, r) => {
    const ls = l.cellules.map((cel) => lignesDe(c, cel, utile, 400));
    const h = Math.max(...ls.map((x) => x.length)) * c.lh + 2 * PAD_Y;
    l.cellules.forEach((cel, i) => {
      ecrire(c, cel, MARGE + i * (cw + ecart) + PAD_X, y + PAD_Y, utile, { fill: c.pal.encre });
    });
    y += h;
    if (r < d.lignes.length - 1) trait(c, MARGE, y, MARGE + wi, y, c.pal.trait, 0.2);
  });
  return y + MARGE;
}

/* --------------------------------------------------------------------- étapes */

function etapes(c: Contexte, d: Extract<SchemaModele, { modele: "etapes" }>): number {
  const wi = c.W - 2 * MARGE;
  // La pastille contient la boîte réelle du chiffre (qui descend de ~0,55 corps sous la base).
  const r = Math.max(3.2, 0.9 * c.fs + 0.5);
  const xt = MARGE + 2 * r + 3;
  const utile = wi - (xt - MARGE);
  let y = titre(c, d);
  const cy: number[] = [];
  d.etapes.forEach((e, i) => {
    const lt = lignesDe(c, e.titre, utile, 700);
    const ld = e.detail ? lignesDe(c, e.detail, utile, 400) : [];
    const bloc = (lt.length + ld.length) * c.lh;
    const decal = Math.max(0, r - c.lh / 2);
    const hauteur = Math.max(2 * r, decal + bloc);
    cy.push(y + r);
    const cid = nouvelId(c, "b");
    c.parts.push(
      `<circle id="${cid}" cx="${n(MARGE + r)}" cy="${n(y + r)}" r="${r}" fill="${c.pal.fort}"/>`,
    );
    ecrire(
      c,
      { id: `num-${e.titre.id}`, texte: String(i + 1) },
      MARGE + r,
      y + r - c.lh / 2,
      2 * r,
      {
        anchor: "middle",
        graisse: 700,
        fill: c.pal.surFort,
        boite: cid,
      },
    );
    ecrire(c, e.titre, xt, y + decal, utile, { graisse: 700, fill: c.pal.encre });
    if (e.detail)
      ecrire(c, e.detail, xt, y + decal + lt.length * c.lh, utile, { fill: c.pal.encre });
    y += hauteur + 3.4;
  });
  // Le fil entre deux pastilles : d'une pastille à la suivante, jamais à travers un chiffre.
  for (let i = 0; i < cy.length - 1; i += 1) {
    trait(c, MARGE + r, (cy[i] ?? 0) + r, MARGE + r, (cy[i + 1] ?? 0) - r, c.pal.fort, 0.5);
  }
  // Le dernier texte n'est pas dans une boîte : sa boîte réelle dépasse sa ligne par le bas.
  return y - 3.4 + MARGE + 0.3 * c.fs;
}

/* ---------------------------------------------------------------------- arbre */

function arbre(c: Contexte, d: Extract<SchemaModele, { modele: "arbre" }>): number {
  const wi = c.W - 2 * MARGE;
  const wq = wi * 0.54;
  const libelleCote = d.reponseQuiContinue === "oui" ? d.libelleNon : d.libelleOui;
  const libelleBas = d.reponseQuiContinue === "oui" ? d.libelleOui : d.libelleNon;
  const gapH = Math.max(largeurTexte(libelleCote.texte, 700, c.fs, libelleCote.id) + 3, 9);
  const wo = wi - wq - gapH;
  if (wo < 22) {
    throw new Error("Le modèle « arbre » n'a pas assez de largeur : élargis la figure.");
  }
  const gapV = 7.5;
  let y = titre(c, d);
  const lignesQ = d.questions.map((q) => lignesDe(c, q.question, wq - 2 * PAD_X, 700));
  const lignesO = d.questions.map((q) => lignesDe(c, q.issue, wo - 2 * PAD_X, 400));
  const lignesF = lignesDe(c, d.issueFinale, wq - 2 * PAD_X, 700);
  const tops: { qTop: number; qH: number; row: number; rowH: number }[] = [];
  d.questions.forEach((_, i) => {
    const qH = (lignesQ[i]?.length ?? 1) * c.lh + 2 * PAD_Y;
    const oH = (lignesO[i]?.length ?? 1) * c.lh + 2 * PAD_Y;
    const rowH = Math.max(qH, oH);
    tops.push({ qTop: y + (rowH - qH) / 2, qH, row: y, rowH });
    y += rowH + gapV;
  });
  const fH = lignesF.length * c.lh + 2 * PAD_Y;
  const fTop = y;

  d.questions.forEach((q, i) => {
    const t = tops[i];
    if (t === undefined) return;
    const idQ = rect(c, MARGE, t.qTop, wq, t.qH, c.pal.fortSecondaire);
    ecrire(c, q.question, MARGE + wq / 2, t.qTop + PAD_Y, wq - 2 * PAD_X, {
      anchor: "middle",
      graisse: 700,
      fill: c.pal.surFort,
      boite: idQ,
    });
    const cy = t.row + t.rowH / 2;
    const oH = (lignesO[i]?.length ?? 1) * c.lh + 2 * PAD_Y;
    const xo = MARGE + wq + gapH;
    const idO = rect(c, xo, cy - oH / 2, wo, oH, c.pal.fond, c.pal.encre);
    ecrire(c, q.issue, xo + wo / 2, cy - oH / 2 + PAD_Y, wo - 2 * PAD_X, {
      anchor: "middle",
      fill: c.pal.encre,
      boite: idO,
    });
    trait(c, MARGE + wq, cy, xo - 1.5, cy, c.pal.encre, 0.4);
    pointe(c, xo, cy, "droite", c.pal.encre);
    // L'étiquette de la réponse se pose AU-DESSUS du trait, jamais dessus.
    c.parts.push(
      `<text data-id="${esc(libelleCote.id)}-${i}" x="${n(MARGE + wq + gapH / 2)}" y="${n(cy - (0.54 * c.fs + 0.3))}" ` +
        `font-size="${n(c.fs)}" font-weight="700" fill="${c.pal.encre}" text-anchor="middle">${esc(normaliser(libelleCote.texte))}</text>`,
    );
    const bas = (tops[i + 1]?.qTop ?? fTop) - 0;
    const cx = MARGE + wq / 2;
    trait(c, cx, t.qTop + t.qH, cx, bas - 1.6, c.pal.encre, 0.4);
    pointe(c, cx, bas, "bas", c.pal.encre);
    c.parts.push(
      `<text data-id="${esc(libelleBas.id)}-${i}" x="${n(cx + 1.4)}" y="${n((t.qTop + t.qH + bas) / 2 + 0.33 * c.fs)}" ` +
        `font-size="${n(c.fs)}" font-weight="700" fill="${c.pal.encre}">${esc(normaliser(libelleBas.texte))}</text>`,
    );
  });
  const idF = rect(c, MARGE, fTop, wq, fH, c.pal.fort);
  ecrire(c, d.issueFinale, MARGE + wq / 2, fTop + PAD_Y, wq - 2 * PAD_X, {
    anchor: "middle",
    graisse: 700,
    fill: c.pal.surFort,
    boite: idF,
  });
  return fTop + fH + MARGE;
}

/* ---------------------------------------------------------------------- liste */

function liste(c: Contexte, d: Extract<SchemaModele, { modele: "liste" }>): number {
  const wi = c.W - 2 * MARGE;
  const pad = 3;
  const cote = 3.4;
  const xt = MARGE + pad + cote + 2.6;
  const utile = MARGE + wi - pad - xt;
  const lt = couper(d.titre.texte, d.titre.id, wi - 2 * pad, 700, c.fsTitre);
  const hTitre = lt.length * c.lhTitre;
  // Hauteur totale d'abord (le fond se dessine avant son contenu).
  const blocs = d.cases.map((k) => lignesDe(c, k, utile, 400));
  const hCases =
    blocs.reduce((s, b) => s + Math.max(cote, b.length * c.lh), 0) + 2.6 * (blocs.length - 1);
  const H = pad + hTitre + 2.6 + hCases + pad;
  const idFond = rect(c, MARGE, MARGE, wi, H, c.pal.clair, undefined, 2.4);
  ecrire(c, d.titre, MARGE + pad, MARGE + pad, wi - 2 * pad, {
    graisse: 700,
    taille: c.fsTitre,
    fill: c.pal.encre,
    boite: idFond,
  });
  let y = MARGE + pad + hTitre + 2.6;
  d.cases.forEach((k, i) => {
    const h = Math.max(cote, (blocs[i]?.length ?? 1) * c.lh);
    const yt = y + (h - (blocs[i]?.length ?? 1) * c.lh) / 2;
    c.parts.push(
      `<rect x="${n(MARGE + pad)}" y="${n(yt + c.lh / 2 - cote / 2)}" width="${cote}" height="${cote}" rx="0.6" ` +
        `fill="${c.pal.fond}" stroke="${c.pal.encre}" stroke-width="0.35"/>`,
    );
    ecrire(c, k, xt, yt, utile, { fill: c.pal.encre, boite: idFond });
    y += h + 2.6;
  });
  return MARGE + H + MARGE;
}

/* ------------------------------------------------------------------ dessiner */

export function dessiner(donnees: unknown, options: OptionsDessin): string {
  const d = schemaModeleSchema.parse(donnees);
  const o = optionsSchema.parse(options);
  const liseuse = o.mode === "ebook";
  const fs = (liseuse ? CORPS_LISEUSE_PT : CORPS_PT) * PT;
  const fsTitre = (liseuse ? TITRE_LISEUSE_PT : TITRE_PT) * PT;
  const c: Contexte = {
    W: o.largeurMm,
    pal: PALETTES[o.mode],
    fs,
    fsTitre,
    // Liseuse : +1 mm, car la boîte mesurée est arrondie à l'unité et un accent haut en ajoute une.
    lh: fs * 1.4 + (liseuse ? 1 : 0),
    lhTitre: fsTitre * 1.4 + (liseuse ? 1 : 0),
    parts: [],
    compteur: 0,
    mesures: [],
  };
  let hauteur: number;
  switch (d.modele) {
    case "comparaison":
      hauteur = comparaison(c, d);
      break;
    case "etapes":
      hauteur = etapes(c, d);
      break;
    case "arbre":
      hauteur = arbre(c, d);
      break;
    case "liste":
      hauteur = liste(c, d);
      break;
  }
  if (hauteur > o.hauteurMaxMm) {
    const exces = hauteur - o.hauteurMaxMm;
    const pire = [...c.mesures].sort(
      (a, b) => b.lignes - a.lignes || b.caracteres - a.caracteres,
    )[0];
    if (pire === undefined) throw new Error("Schéma vide.");
    const parLigne = pire.caracteres / pire.lignes;
    const aRetirer = Math.max(1, Math.ceil((exces / c.lh) * parLigne));
    throw new TexteTropLongError(
      pire.id,
      pire.caracteres,
      aRetirer,
      `la figure fait ${n(hauteur)} mm de haut pour ${n(o.hauteurMaxMm)} mm permis (une demi-page).`,
    );
  }
  const H = Math.round(hauteur * 100) / 100;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(c.W)} ${n(H)}" width="${n(c.W)}mm" height="${n(H)}mm" ` +
    `role="img" text-rendering="geometricPrecision" font-family='${PILE_SANS}'>` +
    `<title>${esc(normaliser(d.altText.texte))}</title>` +
    `<style>${fontFaceSchema()}</style>` +
    `<rect x="0" y="0" width="${n(c.W)}" height="${n(H)}" fill="${c.pal.fond}"/>` +
    c.parts.join("") +
    `</svg>`
  );
}
