/**
 * Post-traitement des visuels (docs/11 §1.2) : marges et police sur le SVG, puis
 * « PNG 300 DPI via sharp + variante e-ink (niveaux de gris, contraste vérifié ≥ 4.5:1) ».
 */

import sharp from "sharp";
import type { ArtDirection } from "@bookforge/shared";
import { CONTRAST_THRESHOLD, grayscaleContrastRatio } from "./color.js";
import { fontFaceSchema, PILE_SANS } from "./typo-schema.js";

/** Marge ajoutée autour du schéma, en unités du viewBox (docs/11 §1.2 « marges »). */
const SVG_MARGIN = 24;

/**
 * LA CHARTE GRAPHIQUE DES SCHÉMAS, imposée après le rendu.
 *
 * Mermaid rend en thème `base` : filets d'un pixel, angles vifs, libellés en graisse
 * normale. C'est lisible et c'est daté — l'allure d'un organigramme de traitement de texte.
 * Les variables de thème de mermaid portent les COULEURS ; elles ne portent ni le rayon des
 * angles, ni l'épaisseur des traits, ni la graisse. Ces trois-là ne s'atteignent que par le
 * CSS du document, et c'est ce que ce bloc pose.
 *
 * Il est écrit en CSS et non en attributs parce que la rastérisation des schémas passe par
 * CHROMIUM (`svgToPngViaNavigateur`, seul moteur qui sache composer les `<tspan>` de
 * mermaid) : les propriétés géométriques SVG2 — `rx`, `ry` — y sont pleinement appliquées.
 *
 * `!important` partout : mermaid pose ses propres styles en ligne sur chaque forme, et un
 * sélecteur de même spécificité perdrait la course. Ce n'est pas une facilité, c'est la
 * seule façon de reprendre la main sans réécrire le SVG forme par forme.
 */
function charteDesSchemas(encre: string): string {
  return (
    // Angles arrondis et traits épais sur toutes les boîtes, quelle que soit la forme
    // que mermaid a choisie pour le nœud.
    `.node rect,.node polygon,.node circle,.node ellipse,.node path,` +
    `.cluster rect,.label-container{rx:14px!important;ry:14px!important;` +
    `stroke-width:2.6px!important;stroke-linejoin:round!important;}` +
    // Les libellés : demi-gras, jamais maigres. C'est ce qui sépare un schéma d'un croquis.
    `.nodeLabel,.node .label,.node text,.cluster-label text{font-weight:600!important;` +
    `font-family:${PILE_SANS}!important;}` +
    // Les liens : même épaisseur que les cadres, extrémités arrondies. Un trait d'un pixel
    // disparaît à l'impression sur papier bouffant, et se casse en gris sur liseuse e-ink.
    `.edgePath path,.flowchart-link,path.path,.relation{stroke-width:2.6px!important;` +
    `stroke-linecap:round!important;stroke-linejoin:round!important;}` +
    // Les têtes de flèche pleines, à la même encre que le trait.
    `marker path,marker polygon,.marker{fill:${encre}!important;stroke:${encre}!important;}` +
    // Les étiquettes posées sur les liens : plus petites que les nœuds, jamais en gras —
    // elles commentent la relation, elles ne la concurrencent pas.
    `.edgeLabel,.edgeLabel text,.edgeLabel rect{font-family:${PILE_SANS}!important;` +
    `font-weight:400!important;}` +
    `.edgeLabel rect{fill:#ffffff!important;}`
  );
}

/**
 * Applique marges et police de la charte à un SVG rendu. La palette, elle, est injectée
 * AU RENDU (thème mermaid, config Chart.js) — repeindre après coup un SVG arbitraire
 * reviendrait à deviner quelle forme porte quel rôle.
 */
export function applyCharteToSvg(svg: string, charte: ArtDirection): string {
  const motifViewBox = /viewBox="([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)[ ,]+([\d.eE+-]+)"/;
  const correspondance = motifViewBox.exec(svg);
  let resultat = svg;
  if (correspondance) {
    const [, x, y, largeur, hauteur] = correspondance;
    const nx = Number(x) - SVG_MARGIN;
    const ny = Number(y) - SVG_MARGIN;
    const nl = Number(largeur) + 2 * SVG_MARGIN;
    const nh = Number(hauteur) + 2 * SVG_MARGIN;
    resultat = resultat.replace(motifViewBox, `viewBox="${nx} ${ny} ${nl} ${nh}"`);
  }
  // La police de la charte s'impose à la racine : les styles internes de mermaid la
  // reprennent par héritage quand le thème l'a reçue, ceci couvre le reste.
  if (!/<svg[^>]*font-family=/.test(resultat)) {
    resultat = resultat.replace(/<svg /, `<svg font-family="${charte.typography.schemaFamily}" `);
  }

  /**
   * La police EMBARQUÉE et la charte graphique, insérées juste après la balise racine.
   *
   * L'ordre compte : ce `<style>` est placé en TÊTE du SVG, donc avant celui que mermaid
   * écrit lui-même. À spécificité égale, la dernière règle l'emporterait — d'où les
   * `!important` de `charteDesSchemas`. On ne peut pas se contenter d'être derrière : le
   * bloc de mermaid est généré, sa position n'est pas un contrat.
   */
  const encre = charte.palette.find((entry) => entry.role === "encre")?.hex ?? "#1a1a1a";
  const style = `<style>${fontFaceSchema()}${charteDesSchemas(encre)}</style>`;
  const finBalise = resultat.indexOf(">");
  if (finBalise !== -1 && !resultat.includes("@font-face")) {
    resultat = resultat.slice(0, finBalise + 1) + style + resultat.slice(finBalise + 1);
  }
  return resultat;
}

/** Rastérise un SVG en PNG 300 DPI (métadonnée de densité comprise — le print la lit). */
export async function svgToPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg, "utf8"), { density: 300 })
    .flatten({ background: "#ffffff" })
    .png()
    .withMetadata({ density: 300 })
    .toBuffer();
}

/**
 * Rastérise un SVG **par le NAVIGATEUR**, puis repose la densité 300 DPI.
 *
 * POURQUOI DEUX RASTERISEURS. `svgToPng` (sharp/resvg) suffit pour un SVG dont chaque glyphe
 * porte sa position — c'est le cas des tracés et des schémas simples. Il ne suffit PAS pour
 * du TEXTE MIS EN PAGE : mermaid, en SVG natif, découpe un libellé en un `<tspan>` par mot
 * et laisse le moteur de rendu calculer où chacun se pose. resvg ne fait pas cette mise en
 * page — il colle les mots les uns aux autres, et « Trois copies au total » devient
 * « Troiscopiesautotal ». Mesuré le 2026-08-09, sur le premier livre du produit.
 *
 * Chromium, lui, a déjà fait ce calcul pour produire le SVG : c'est donc le seul moteur qui
 * garantit que l'image montre exactement ce que le schéma disait. On l'utilise là où il y a
 * du texte à composer, et `sharp` reste pour tout le reste — deux outils, deux emplois, et
 * la raison de chacun écrite ici.
 *
 * LE FACTEUR D'ÉCHELLE EST CALCULÉ, PLUS SUPPOSÉ (2026-08-17).
 *
 * Il valait `3` en dur, avec ce commentaire : « ~288 px/pouce ». Le calcul était faux, et
 * d'un ordre de grandeur sur les petites figures. Un `deviceScaleFactor` multiplie la
 * largeur INTRINSÈQUE du SVG — celle que mermaid a décidée, entre 270 et 850 px selon le
 * schéma — et non une quelconque largeur d'impression. Le thème print, lui, étire ensuite
 * chaque figure à `width: 100 %` de la colonne, soit 4,95 pouces. Un schéma de 275 px rendu
 * à 3× donne 825 px étalés sur 4,95 pouces : **167 ppi**. La norme d'impression est 300.
 *
 * Mesuré sur le livre pilote : les figures sortaient entre 110 et 236 ppi, toutes sous la
 * norme, et aucun contrôle ne le voyait — le PNG existait, pesait son poids, et affichait
 * un contraste correct. Une image basse définition ne se voit qu'imprimée.
 *
 * L'échelle se déduit donc de la CIBLE : `largeur imprimée × 300 ppi ÷ largeur intrinsèque`.
 * Bornée à 8 pour ne pas fabriquer des captures de 10 000 px sur un schéma déjà large, et
 * plancher à 3 pour ne jamais dégrader l'existant.
 */

/** Largeur de la colonne de texte du gabarit 6×9, en pouces (marge 0,5 + gouttière 0,55). */
export const LARGEUR_COLONNE_IN = 4.95;
/** La norme d'impression, en points par pouce. */
export const PPI_IMPRESSION = 300;
/** La largeur minimale, en pixels, d'une figure destinée à l'impression. */
export const LARGEUR_CIBLE_PX = Math.ceil(LARGEUR_COLONNE_IN * PPI_IMPRESSION);
const ECHELLE_MIN = 3;
const ECHELLE_MAX = 16;

/**
 * Largeur intrinsèque d'un SVG, lue sur son `viewBox` puis sur son attribut `width`.
 * Sans indication, on retombe sur le plancher — jamais sur une valeur inventée.
 */
export function largeurIntrinseque(svg: string): number | null {
  const viewBox = /viewBox="[\d.eE+-]+[ ,]+[\d.eE+-]+[ ,]+([\d.eE+-]+)[ ,]+[\d.eE+-]+"/.exec(svg);
  if (viewBox) {
    const largeur = Number(viewBox[1]);
    if (Number.isFinite(largeur) && largeur > 0) return largeur;
  }
  const attribut = /<svg[^>]*\swidth="([\d.]+)(?:px)?"/.exec(svg);
  if (attribut) {
    const largeur = Number(attribut[1]);
    if (Number.isFinite(largeur) && largeur > 0) return largeur;
  }
  return null;
}

/** Le facteur d'échelle qui garantit 300 ppi une fois la figure étirée à la colonne. */
export function echelleDeRendu(svg: string): number {
  const intrinseque = largeurIntrinseque(svg);
  if (intrinseque === null) return ECHELLE_MIN;
  const cible = LARGEUR_COLONNE_IN * PPI_IMPRESSION;
  return Math.min(ECHELLE_MAX, Math.max(ECHELLE_MIN, Math.ceil(cible / intrinseque)));
}

interface NavigateurDeRendu {
  newPage(options?: { deviceScaleFactor?: number }): Promise<{
    setContent(html: string): Promise<void>;
    locator(selector: string): { screenshot(options: { type: "png" }): Promise<Buffer> };
    close(): Promise<void>;
  }>;
}

/**
 * Rastérise, MESURE, et recommence une fois si la cible n'est pas atteinte.
 *
 * L'échelle calculée vise la largeur avant détourage. Or le détourage retire la respiration
 * de mermaid et la marge de charte, qui pèsent d'autant plus que l'échelle est haute : la
 * figure sort systématiquement sous la cible, de 20 à 30 %. Compenser par un facteur
 * forfaitaire reviendrait à deviner. On mesure le résultat réel et, s'il manque, on reprend
 * une seule fois à l'échelle exacte qui manquait. Deux rendus au pire, et une garantie
 * plutôt qu'une estimation.
 */
export async function svgToPngViaNavigateur(
  browser: NavigateurDeRendu,
  svg: string,
): Promise<Buffer> {
  const premier = await rendreUneFois(browser, svg, echelleDeRendu(svg));
  const largeur = (await sharp(premier).metadata()).width ?? 0;
  if (largeur >= LARGEUR_CIBLE_PX || largeur === 0) return premier;
  const corrigee = Math.min(
    ECHELLE_MAX,
    Math.ceil(echelleDeRendu(svg) * (LARGEUR_CIBLE_PX / largeur)),
  );
  if (corrigee <= echelleDeRendu(svg)) return premier;
  return rendreUneFois(browser, svg, corrigee);
}

async function rendreUneFois(
  browser: NavigateurDeRendu,
  svg: string,
  echelle: number,
): Promise<Buffer> {
  const page = await browser.newPage({ deviceScaleFactor: echelle });
  try {
    /**
     * LE SVG EST FORCÉ À SA TAILLE INTRINSÈQUE (2026-08-17).
     *
     * Mermaid pose `style="max-width: 275px"` et `width="100%"` sur sa racine `<svg>`. Le
     * navigateur composait donc la figure à 275 px quelle que soit la taille réelle de son
     * `viewBox` — 530 px pour certains schémas — et le `deviceScaleFactor` multipliait
     * cette taille RABOTÉE, pas la vraie. Calculer une échelle sur le `viewBox` sans lever
     * ce plafond revenait à viser une cible que la mise en page ne pouvait pas atteindre.
     *
     * On impose donc la largeur du `viewBox` au conteneur, et on neutralise le plafond de
     * mermaid. La hauteur suit d'elle-même, le ratio du `viewBox` étant conservé.
     */
    const intrinseque = largeurIntrinseque(svg);
    const largeurCss = intrinseque === null ? "" : `width:${Math.round(intrinseque)}px;`;
    await page.setContent(
      `<!doctype html><html><head><style>` +
        `#cible>svg{max-width:none!important;width:100%!important;height:auto!important;}` +
        `</style></head>` +
        `<body style="margin:0;background:#ffffff;display:inline-block">` +
        `<div id="cible" style="display:inline-block;${largeurCss}">${svg}</div></body></html>`,
    );
    const png = await page.locator("#cible").screenshot({ type: "png" });
    /**
     * LE BLANC PARASITE EST DÉTOURÉ (D-105).
     *
     * Le viewBox de mermaid porte sa propre respiration, et `applyCharteToSvg` en ajoute
     * encore (SVG_MARGIN). La capture gardait donc une bordure blanche large, invisible en
     * soi — mais le thème print cale la figure sur la largeur de la colonne, et c'est ce
     * BLANC qui prenait la place. Résultat mesuré page 24 du livre pilote : un schéma qui
     * n'atteint ni le fer gauche ni le fer droit du texte, et des libellés composés plus
     * petits que la légende parce que le dessin utile n'occupe qu'une fraction du cadre.
     *
     * `trim` supprime les bords d'une couleur uniforme. Deux gardes : `background` fixé au
     * blanc de la capture (sinon sharp devine à partir du pixel du coin, et un schéma
     * bordé de gris perdrait son cadre), et un seuil bas — les anticrénelages laissent des
     * pixels presque blancs qu'un seuil trop strict conserverait.
     *
     * L'image détourée est ENSUITE remarginée de quelques pixels : une figure dont l'encre
     * touche le bord se colle visuellement au texte qui l'entoure.
     */
    const detoure = await sharp(png)
      .trim({ background: "#ffffff", threshold: 12 })
      .extend({ top: 8, bottom: 8, left: 8, right: 8, background: "#ffffff" })
      .png()
      .toBuffer();
    // La densité est une MÉTADONNÉE : la capture ne la porte pas, et le PDF print la lit
    // pour dimensionner l'image. La reposer ici évite une figure au format d'un timbre.
    return await sharp(detoure).withMetadata({ density: 300 }).png().toBuffer();
  } finally {
    await page.close();
  }
}

export interface EinkVariant {
  png: Buffer;
  contrastRatio: number;
  readable: boolean;
}

/**
 * La variante e-ink : niveaux de gris, contraste MESURÉ sur les pixels réels du rendu
 * (séparation d'Otsu — voir `grayscaleContrastRatio`), verdict contre le seuil 4.5:1.
 * Le verdict est rendu, pas décidé : c'est l'appelant qui déclenche la régénération.
 */
export async function toEinkVariant(png: Buffer): Promise<EinkVariant> {
  const gris = await sharp(png).grayscale().png().toBuffer();
  const { data } = await sharp(gris).grayscale().raw().toBuffer({ resolveWithObject: true });
  const ratio = grayscaleContrastRatio(data);
  return { png: gris, contrastRatio: ratio, readable: ratio >= CONTRAST_THRESHOLD };
}
