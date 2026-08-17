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

import {
  ASCENDANTE_EM,
  DESCENDANTE_EM,
  CORPS_PLANCHER_PT,
  dosPeutPorterDuTexte,
  epaisseurLigneMm,
  type CoverBlock,
  type CoverDirection,
  type CoverGeometry,
  type RectMm,
} from "@bookforge/shared";
import { z } from "zod";
import { melangeHex } from "../color.js";
import { CHARTE_AXION, choisirArchetype, type Archetype } from "./charte.js";

/** 1 point typographique en millimètres — la seule conversion de corps du studio. */
export const PT_TO_MM = 25.4 / 72;

// La règle du dos et ses métriques vivent dans `@bookforge/shared` : le schéma d'I6 en a
// besoin AUSSI, et deux implémentations d'une même règle sont exactement ce qui a produit
// D-155. On les réexporte pour que `mise-en-page` et les invariants les prennent ici.
export { CORPS_PLANCHER_PT, dosPeutPorterDuTexte, epaisseurLigneMm };

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Largeur moyenne d'un caractère, en em, pour l'estimation de découpe par défaut. */
const LARGEUR_CARACTERE_EM = 0.52;

/**
 * Découpe naïve d'un texte en lignes tenant dans une largeur donnée. L'estimation
 * (0,52 em par caractère) est volontairement prudente : une ligne coupée trop tôt reste
 * lisible, une ligne qui déborde du bloc viole la marge de sécurité.
 *
 * `largeurEm` permet aux couches qui portent de l'interlettrage ou des capitales d'annoncer
 * leur vraie largeur : sans lui, une ligne en petites capitales espacées serait coupée
 * d'après la largeur du bas de casse et déborderait du bloc.
 */
export function wrapText(
  content: string,
  widthMm: number,
  fontSizePt: number,
  largeurEm: number = LARGEUR_CARACTERE_EM,
): string[] {
  const largeurCaractereMm = fontSizePt * PT_TO_MM * largeurEm;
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

/**
 * La police demandée, SUIVIE d'un repli générique de la même famille.
 *
 * Les directions I6 nomment des polices libres premium (« Source Serif 4 », « Source Sans
 * 3 ») que docs/11 §3 prévoit dans une bibliothèque locale — laquelle n'est pas encore
 * livrée. Sans repli déclaré, le moteur de rendu ne trouve rien et retombe sur SA police
 * par défaut : un monospace, sur le sous-titre d'une couverture de livre. Le résultat a
 * l'air d'un ticket de caisse, et c'est ce qu'on voyait à l'aperçu.
 *
 * Nommer le repli ne remplace pas la bibliothèque : cela garantit seulement qu'une police
 * absente dégrade vers une police de la BONNE FAMILLE. Un serif reste un serif, une
 * linéale reste une linéale — la hiérarchie typographique survit à l'absence.
 *
 * La détection est délibérément grossière (le mot « serif » ou « slab » dans le nom) :
 * elle n'a qu'un choix binaire à faire, et se tromper coûte une nuance de dégradation,
 * jamais une couverture illisible.
 */
export function avecReplis(police: string): string {
  const serif = /serif|slab|garamond|georgia|times|playfair|merriweather/i.test(police);
  const replis = serif
    ? `Georgia, "Times New Roman", serif`
    : `system-ui, "Segoe UI", Helvetica, Arial, sans-serif`;
  // La police demandée d'abord : le jour où la bibliothèque locale arrive, rien à changer.
  return `${police}, ${replis}`;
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
  /**
   * Archétype IMPOSÉ — l'éditeur de couverture du Studio et les tests qui vérifient une
   * composition précise. Absent : choisi par hachage du titre (charte.ts), déterministe
   * par livre et varié entre livres.
   */
  archetype?: Archetype;
  /**
   * Pose la signature de marque (filet terracotta). FAUX par défaut : docs/10 §1 fait du
   * niveau « aucune » un ENGAGEMENT de non-présence, vérifié mécaniquement — une signature
   * posée d'office le trahirait, et J11 a refusé la couverture d'un livre réglé sur
   * « aucune » en citant sa charte (note 4,7, 2026-08-11).
   */
  signatureDeMarque?: boolean;
}

/** Arrondi d'une cote à 0,01 mm : un SVG lisible, et un rendu identique d'un appel à l'autre. */
function mm(valeur: number): number {
  return Math.round(valeur * 100) / 100;
}

/**
 * Hauteur relative du socle. La section d'or place la rupture au tiers bas : le champ
 * respire au-dessus (là où vivent titre et accroche), le socle porte en dessous.
 */
const SOCLE = 0.618;

/** Épaisseur du filet qui souligne le socle, en millimètres. */
const FILET_MM = 0.9;

/**
 * Dosage du SOCLE sur le segment de palette — et l'écart qui le sépare du champ COMPTE.
 *
 * Il valait 0,8 quand le champ descend à 0,86 : six centièmes de segment, soit « une dizaine
 * de points de clarté » que J11 a mesurés le 2026-08-17 sur la couverture de « Le Second ».
 * Conséquence : « convertis en gris, ils forment un même voile, et le filet horizontal reste
 * le seul indice de la séparation » — et le nom d'auteur, assis sur le socle, avait l'air
 * échoué là plutôt que posé.
 *
 * À 0,58, le socle est franchement plus sombre que le champ : la bande devient une DÉCISION
 * de composition, lisible en niveaux de gris comme sur une liseuse e-ink. Il reste sur le
 * segment entre les deux couleurs de la direction, donc la garantie de l'invariant 6 tient
 * telle quelle : la couleur de texte est choisie pour affronter les deux extrémités, et tout
 * mélange intermédiaire contraste au moins autant que la pire des deux.
 */
const SOCLE_MELANGE = 0.58;

/**
 * Fond génératif local (docs/11 §3, « galerie de fonds SVG génératifs locaux »).
 *
 * CE QU'IL A CESSÉ D'ÊTRE : un dégradé en diagonale plus un cercle à 18 % d'opacité — le
 * fond par défaut de n'importe quel gabarit, et le premier signe qu'une couverture n'a pas
 * été composée. Trois défauts précis, corrigés ici :
 *
 * 1. LA DIAGONALE. Un dégradé de coin à coin est composé pour le document déplié ; recadré
 *    sur la seule face avant — le format que 100 % des lecteurs voient sur la page Amazon —
 *    il ne montre qu'un angle, donc une teinte plate et arbitraire. Le champ est désormais
 *    VERTICAL (à peine incliné) : il se lit pareil sur le déplié et sur la face seule.
 * 2. LE CERCLE. Une forme posée au hasard sur un panneau ne traverse rien et ne structure
 *    rien. À sa place, un SOCLE horizontal souligné d'un filet, qui court sur les trois
 *    panneaux : le fond « traverse le dos » au sens propre, et la composition a une assise.
 * 3. LES COULEURS. Le cercle prenait la troisième couleur de la direction — souvent la plus
 *    claire, celle du texte — et remontait la moyenne du fond sous les blocs, au détriment
 *    de l'invariant 6.
 *
 * D'où la RÈGLE tenue par ce fond, et vérifiée par son test : toute surface peinte est une
 * couleur du SEGMENT entre les deux premières couleurs de la direction. Comme la couleur de
 * texte est choisie pour contraster avec ces deux extrémités, et que le contraste varie de
 * façon monotone avec la clarté, tout mélange intermédiaire contraste au moins autant que la
 * pire des deux. L'invariant 6 devient une propriété démontrable et non plus un espoir.
 *
 * Déterministe : aucun aléa, aucune date, des cotes arrondies au centième de millimètre.
 */
export function generativeBackground(
  direction: CoverDirection,
  geometry: CoverGeometry,
  archetype: Archetype = "socle-or",
): string {
  const [premiere, seconde] = direction.palette;
  /**
   * LE CHAMP EST CELUI DE LA DIRECTION — pas celui que ce fichier préfère.
   *
   * J'ai d'abord réordonné la palette par luminance pour imposer un champ sombre : une
   * règle inventée ici, et qui CONTREDIT la direction artistique du livre. Sur « la fiche
   * annotée » — charte blanc, encre noire, trois gris, aplats interdits au-delà du quart —
   * elle a produit un aplat brun-taupe sur toute la couverture. J11 l'a refusée (note 4,7,
   * 2026-08-11) en citant la charte, et il avait raison : un compositeur n'a pas à décider
   * de la clarté d'un livre.
   *
   * `champ` est donc la PREMIÈRE couleur de la direction (son fond déclaré) et `appui` la
   * seconde. Tous les dosages ci-dessous restent majoritairement `champ` : une direction
   * claire donne une couverture claire, une direction sombre une couverture sombre, et la
   * preuve de contraste tient dans les deux cas puisque la couleur de texte est choisie
   * contre ces surfaces-là.
   */
  const haut = premiere ?? "#101010";
  const bas = seconde ?? haut;
  // Trois arrêts plutôt que deux : un dégradé à deux arrêts se lit comme un défaut de
  // rendu, trois lui donnent une inflexion — c'est la différence entre un fond et un fondu.
  // Les surfaces principales restent PRÈS du champ (0,86 à 0,96) : un dégradé qui traverse
  // tout l'écart entre les deux pôles transforme un fond blanc en gris moyen, et une charte
  // qui dit « fond blanc » n'est plus respectée. La variation se joue dans la nuance, pas
  // dans le contraste — celui-ci appartient au texte.
  const largeur = geometry.widthMm;
  const hauteur = geometry.heightMm;
  const champ =
    `<defs><linearGradient id="fond-champ" x1="0" y1="0" x2="0.12" y2="1">` +
    `<stop offset="0" stop-color="${haut}"/>` +
    `<stop offset="0.58" stop-color="${melangeHex(haut, bas, 0.94)}"/>` +
    `<stop offset="1" stop-color="${melangeHex(haut, bas, 0.86)}"/>` +
    `</linearGradient></defs>` +
    `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="url(#fond-champ)"/>`;

  /**
   * PROFONDEUR — ce qui sépare un aplat d'une couverture. Deux effets, tous deux dans le
   * segment [haut, bas], donc couverts par la preuve de contraste :
   * — un VIGNETTAGE radial qui assombrit doucement les angles (le regard converge) ;
   * — une TEXTURE de filets fins (hachures à 0,25 mm, pas de 3 mm) posée sur les surfaces
   *   d'assise. Le jugement à l'œil du 2026-08-11 : sans eux, « propre mais plat ».
   */
  const vignette =
    `<defs><radialGradient id="vignette" cx="0.5" cy="0.42" r="0.85">` +
    `<stop offset="0.62" stop-color="${haut}" stop-opacity="0"/>` +
    `<stop offset="1" stop-color="${haut}" stop-opacity="0.42"/>` +
    `</radialGradient></defs>` +
    `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="url(#vignette)"/>`;
  // La diagonale vit DANS la tuile : `patternTransform="rotate(45)"` envoyait Chromium
  // sur un chemin de rasterisation lent (+30 s sur le carré 3000×3000, mesuré).
  const texture =
    `<defs><pattern id="texture-filets" width="6" height="6" patternUnits="userSpaceOnUse">` +
    `<line x1="0" y1="6" x2="6" y2="0" stroke="${melangeHex(haut, bas, 0.92)}" stroke-width="0.22"/>` +
    `</pattern></defs>`;
  const surTexture = (x: number, y: number, w: number, h: number): string =>
    `<rect x="${mm(x)}" y="${mm(y)}" width="${mm(w)}" height="${mm(h)}" fill="url(#texture-filets)" opacity="0.18"/>`;

  /**
   * LA RÈGLE DE POLARITÉ, apprise à l'œil (2026-08-11) : une couverture n'a qu'UNE couleur
   * de texte — toute surface susceptible d'en porter reste donc dans la gamme sombre à
   * moyenne du segment (part de `haut` ≥ 0,45). L'« assise claire » de la première version
   * rendait le nom d'auteur invisible, et l'invariant 6 aurait brûlé des essais dessus.
   * Les éclats clairs n'existent qu'en FILETS, jamais en surface portante. La variété est
   * GÉOMÉTRIQUE : bandes, cadres, horizons, rythmes — pas des polarités inversées.
   */
  switch (archetype) {
    case "bandeau-lateral": {
      // Un bandeau côté tranche, la convention des collections : il traverse le dos et
      // donne une verticale forte que la vignette Amazon lit encore à 80 px.
      const bande = mm(largeur * 0.16);
      return (
        champ +
        `<rect x="0" y="0" width="${bande}" height="${hauteur}" fill="${melangeHex(haut, bas, 0.9)}"/>` +
        surTexture(0, 0, largeur * 0.16, hauteur) +
        `<rect x="${bande}" y="0" width="${FILET_MM}" height="${hauteur}" fill="${melangeHex(haut, bas, 0.18)}"/>` +
        vignette
      );
    }
    case "cadre-editorial": {
      // Plaque sombre posée, cadre filet clair : la couverture « maison d'édition ».
      const marge = mm(geometry.bleedMm + 7);
      return (
        `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="${melangeHex(haut, bas, 0.95)}"/>` +
        texture +
        surTexture(0, 0, largeur, hauteur) +
        vignette +
        `<rect x="${marge}" y="${marge}" width="${mm(largeur - 2 * marge)}" ` +
        `height="${mm(hauteur - 2 * marge)}" fill="none" stroke="${melangeHex(haut, bas, 0.22)}" stroke-width="${FILET_MM}"/>`
      );
    }
    case "horizon-double": {
      // Deux horizons de la même famille sombre — le partage au tiers, filet double clair.
      const yLigne = mm(hauteur * 0.382);
      return (
        `<rect x="0" y="0" width="${largeur}" height="${yLigne}" fill="${melangeHex(haut, bas, 0.96)}"/>` +
        `<rect x="0" y="${yLigne}" width="${largeur}" height="${mm(hauteur - yLigne)}" ` +
        `fill="${melangeHex(haut, bas, 0.88)}"/>` +
        texture +
        surTexture(0, 0, largeur, yLigne) +
        `<rect x="0" y="${yLigne}" width="${largeur}" height="${FILET_MM}" fill="${melangeHex(haut, bas, 0.16)}"/>` +
        `<rect x="0" y="${mm(yLigne + FILET_MM * 2.2)}" width="${largeur}" height="${mm(FILET_MM / 2)}" fill="${melangeHex(haut, bas, 0.16)}"/>` +
        vignette
      );
    }
    case "assise-basse": {
      // Champ moyen montant, assise PROFONDE : le nom d'auteur s'assoit sur le plus
      // sombre — même famille, jamais une inversion de polarité.
      const yAssise = mm(hauteur * 0.8);
      return (
        `<defs><linearGradient id="fond-assise" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="${melangeHex(haut, bas, 0.96)}"/>` +
        `<stop offset="1" stop-color="${melangeHex(haut, bas, 0.88)}"/>` +
        `</linearGradient></defs>` +
        `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="url(#fond-assise)"/>` +
        `<rect x="0" y="${yAssise}" width="${largeur}" height="${mm(hauteur - yAssise)}" ` +
        `fill="${melangeHex(haut, bas, 0.94)}"/>` +
        texture +
        surTexture(0, yAssise, largeur, hauteur - yAssise) +
        `<rect x="0" y="${yAssise}" width="${largeur}" height="${FILET_MM}" fill="${melangeHex(haut, bas, 0.2)}"/>` +
        vignette
      );
    }
    case "filets-rythmiques": {
      // Champ sombre presque uni ; trois filets clairs au pied, en rythme — la sobriété
      // qui se remarque. Les filets vivent sous la marge de sécurité basse : aucun texte.
      const yBase = mm(hauteur - geometry.bleedMm - 4);
      const filets = [0, 2.2, 4.4]
        .map(
          (delta) =>
            `<rect x="0" y="${mm(yBase + delta)}" width="${largeur}" ` +
            `height="${mm(FILET_MM / 1.5)}" fill="${melangeHex(haut, bas, 0.3)}"/>`,
        )
        .join("");
      return (
        `<rect x="0" y="0" width="${largeur}" height="${hauteur}" fill="${melangeHex(haut, bas, 0.95)}"/>` +
        texture +
        surTexture(0, 0, largeur, hauteur) +
        vignette +
        filets
      );
    }
    case "socle-or":
    default: {
      const ySocle = mm(hauteur * SOCLE);
      return (
        champ +
        `<rect x="0" y="${ySocle}" width="${largeur}" height="${mm(hauteur - ySocle)}" fill="${melangeHex(haut, bas, SOCLE_MELANGE)}"/>` +
        texture +
        surTexture(0, ySocle, largeur, hauteur - ySocle) +
        // Le filet clair souligne le socle : une extrémité du segment, un éclat d'un
        // millimètre que la couleur de texte sait déjà affronter.
        `<rect x="0" y="${ySocle}" width="${largeur}" height="${FILET_MM}" fill="${melangeHex(haut, bas, 0.18)}"/>` +
        vignette
      );
    }
  }
}

const composeInputSchema = z
  .object({
    fontFamily: z.string().min(1),
    textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })
  .strict();

/**
 * LA HIÉRARCHIE TYPOGRAPHIQUE, couche par couche (docs/11 §3 et §4.2).
 *
 * Ce qui distingue une couverture professionnelle d'une couverture amateur n'est pas un
 * effet : c'est que le titre, le sous-titre, le nom d'auteur et la catégorie ne se
 * ressemblent pas. La version précédente posait TOUTES les couches dans la même police, la
 * même graisse et le même interlettrage — seul le corps changeait, et une couverture dont
 * la seule variable est le corps se lit comme un formulaire.
 *
 * Le CORPS n'est pas touché : il vient d'I6 et c'est lui que les invariants de marge de
 * sécurité ont validé contre le rectangle du bloc. Ce qui change ici est ce qui ne modifie
 * pas la boîte : la police (titre ou courant, deux fontes de la direction), la graisse, la
 * casse et l'interlettrage — avec sa conséquence sur la largeur, reportée dans le calcul de
 * découpe pour qu'une ligne en capitales espacées ne sorte pas du bloc.
 */
interface StyleDeCouche {
  /** `titre` prend `direction.titleFont`, `courant` prend `direction.bodyFont`. */
  fonte: "titre" | "courant";
  graisse: number;
  /** Interlettrage en em : négatif serre les grands corps, positif aère les capitales. */
  interlettrage: number;
  capitales: boolean;
  italique: boolean;
  /** Largeur moyenne d'un caractère, en em, casse et interlettrage compris. */
  largeurEm: number;
}

function styleDeCouche(layer: string): StyleDeCouche {
  const base: StyleDeCouche = {
    fonte: "courant",
    graisse: 400,
    interlettrage: 0,
    capitales: false,
    italique: false,
    largeurEm: LARGEUR_CARACTERE_EM,
  };
  switch (layer) {
    case "front.title":
    case "spine.title":
      // Un grand corps se serre : aux tailles de titre, l'approche par défaut d'une fonte
      // paraît lâche. C'est le réglage le plus visible de toute la couverture.
      return { ...base, fonte: "titre", graisse: 700, interlettrage: -0.015, largeurEm: 0.52 };
    case "back.hook":
      return { ...base, fonte: "titre", graisse: 600, interlettrage: -0.005, largeurEm: 0.53 };
    case "front.subtitle":
      return { ...base, graisse: 400, interlettrage: 0.01, largeurEm: 0.53 };
    case "front.author":
    case "spine.author":
      // Petites capitales espacées : la convention de l'édition pour une signature.
      return {
        ...base,
        graisse: 600,
        interlettrage: 0.14,
        capitales: true,
        largeurEm: 0.72,
      };
    case "back.category":
    case "front.banner":
      // docs/11 §4.2 : « une ligne, petites capitales ».
      return { ...base, graisse: 600, interlettrage: 0.12, capitales: true, largeurEm: 0.7 };
    case "back.proof":
    case "back.comparables":
      // Une citation et un « pour les lecteurs de… » se distinguent du pitch par l'italique.
      return { ...base, italique: true, largeurEm: 0.5 };
    case "back.footer":
    case "spine.publisher":
      return { ...base, interlettrage: 0.04, largeurEm: 0.56 };
    default:
      return base;
  }
}

/** Le texte tel qu'il sera POSÉ : la casse est appliquée avant la découpe et l'échappement. */
function contenuPose(contenu: string, style: StyleDeCouche): string {
  return style.capitales ? contenu.toUpperCase() : contenu;
}

/* ================================================== où le texte tombe VRAIMENT */

/**
 * Hauteur du jambage supérieur et profondeur du jambage inférieur, en part de corps. Les
 * valeurs sont celles d'une serif de labeur ; elles servent à borner la bande d'encre
 * autour d'une ligne de base, pas à composer.
 */
// Les métriques viennent de `@bookforge/shared` : le schéma d'I6 en a besoin pour savoir si
// une ligne tient dans un dos, et deux jeux de valeurs auraient divergé (D-155, D-156).
const ASCENDANTE = ASCENDANTE_EM;
const DESCENDANTE = DESCENDANTE_EM;

/**
 * LA DISPOSITION D'UNE COUCHE DE TEXTE — l'unique endroit où l'on décide OÙ les lignes
 * tombent. `composeCover` s'en sert pour écrire le SVG, `paveDeTexte` pour dire quelle
 * surface elles occupent : deux calculs séparés auraient divergé au premier réglage, et
 * le contrôle aurait mesuré une composition qui n'existe pas.
 */
interface Disposition {
  style: StyleDeCouche;
  pose: string;
  corpsPt: number;
  corpsMm: number;
  interligne: number;
  lignes: string[];
  /** Abscisse d'ancrage des `<text>` — le CENTRE du bloc quand `centre` vaut vrai. */
  x: number;
  centre: boolean;
  /** Ordonnée de la ligne de base de la première ligne. */
  premiereLigne: number;
}

function disposition(block: CoverBlock): Disposition | undefined {
  if (block.kind !== "text") return undefined;
  const contenu = block.content ?? "";
  if (contenu.trim().length === 0) return undefined;
  const corpsPt = block.fontSizePt ?? 11;
  const corpsMm = corpsPt * PT_TO_MM;
  const style = styleDeCouche(block.layer);
  const pose = contenuPose(contenu, style);
  // L'interlignage se resserre quand le corps grandit : 1,35 convient à un pitch de 10 pt
  // et disloque un titre de 34 pt, où les lignes doivent former un bloc.
  const interligne = corpsMm * (corpsPt >= 24 ? 1.12 : corpsPt >= 16 ? 1.24 : 1.35);
  const lignes =
    block.panel === "spine" ? [pose] : wrapText(pose, block.rect.widthMm, corpsPt, style.largeurEm);
  const centre = block.panel === "front";
  const x = centre ? block.rect.xMm + block.rect.widthMm / 2 : block.rect.xMm;
  // Le pavé de lignes est CENTRÉ VERTICALEMENT dans son bloc, au lieu de pendre depuis le
  // bord haut : un titre de deux lignes dans un bloc prévu pour trois laissait sinon un
  // vide sous lui, et c'est exactement l'effet « gabarit non rempli » d'une couverture
  // amateur. Le demi-œil (0,35 em) recentre optiquement sur les capitales.
  const premiereLigne =
    block.rect.yMm + (block.rect.heightMm - (lignes.length - 1) * interligne) / 2 + corpsMm * 0.35;
  return { style, pose, corpsPt, corpsMm, interligne, lignes, x, centre, premiereLigne };
}

/** La largeur d'une ligne posée, avec la MÊME métrique que celle qui a servi à la découper. */
function largeurDeLigne(ligne: string, corpsMm: number, largeurEm: number): number {
  return ligne.length * corpsMm * largeurEm;
}

export interface PaveDeTexte {
  layer: string;
  panel: CoverBlock["panel"];
  /** Les lignes RÉELLEMENT posées — casse appliquée, découpe faite. */
  lignes: string[];
  /**
   * La boîte que les glyphes occupent, en millimètres. Ce n'est PAS `block.rect` : c'est ce
   * que la composition a écrit, qui peut en sortir largement.
   */
  rect: RectMm;
}

/**
 * LA BOÎTE RÉELLEMENT OCCUPÉE PAR UNE COUCHE DE TEXTE — le défaut le plus coûteux du studio
 * couverture, et celui qu'aucun invariant ne voyait.
 *
 * `composeCover` ne tronque rien et ne redimensionne rien : il découpe le texte à la largeur
 * du bloc, empile les lignes autour du centre du bloc, et écrit. Si le contenu demande plus
 * de lignes que la hauteur n'en porte, le pavé DÉBORDE — vers le haut ET vers le bas, à parts
 * égales. Les sept invariants, eux, ne regardaient que `block.rect`, c'est-à-dire la boîte
 * que le modèle avait DEMANDÉE, jamais celle que la composition avait écrite.
 *
 * Mesuré le 2026-08-10 sur un titre de 120 signes dans un bloc de 110 × 30 mm : huit lignes
 * au lieu d'une, la première ligne de base à 12,2 mm du haut du document (le fond perdu en
 * fait 3,2, la marge de sécurité s'arrête à 9,5) et la dernière à 106 mm — 7 % de l'encre du
 * titre hors de la surface de sécurité, sur un document que `checkSafetyMargins` déclarait
 * conforme. Sur le papier : un titre coupé net par le massicot.
 *
 * La largeur des glyphes est estimée, et l'estimation est la MÊME que celle de `wrapText` —
 * ce qui rend la mesure cohérente avec la découpe par construction. Elle ne prétend pas au
 * dixième de millimètre ; elle attrape ce qui compte : un pavé qui sort de sa page.
 */
export function paveDeTexte(block: CoverBlock): PaveDeTexte | undefined {
  const pose = disposition(block);
  if (pose === undefined) return undefined;
  const { corpsMm, interligne, lignes, style } = pose;

  if (block.panel === "spine") {
    // Le dos est PIVOTÉ de 90° : la ligne court le long de la hauteur du livre, et son corps
    // occupe l'épaisseur du dos. Aucune découpe — un titre trop long dépasse par les deux
    // bouts, `text-anchor="middle"` obligeant.
    const longueur = largeurDeLigne(lignes[0] ?? "", corpsMm, style.largeurEm);
    const epaisseur = corpsMm * (ASCENDANTE + DESCENDANTE);
    const cx = block.rect.xMm + block.rect.widthMm / 2;
    const cy = block.rect.yMm + block.rect.heightMm / 2;
    return {
      layer: block.layer,
      panel: block.panel,
      lignes,
      rect: {
        xMm: cx - epaisseur / 2,
        yMm: cy - longueur / 2,
        widthMm: epaisseur,
        heightMm: longueur,
      },
    };
  }

  const largeurMax = Math.max(
    ...lignes.map((ligne) => largeurDeLigne(ligne, corpsMm, style.largeurEm)),
  );
  const haut = pose.premiereLigne - corpsMm * ASCENDANTE;
  const bas = pose.premiereLigne + (lignes.length - 1) * interligne + corpsMm * DESCENDANTE;
  return {
    layer: block.layer,
    panel: block.panel,
    lignes,
    rect: {
      xMm: pose.centre ? pose.x - largeurMax / 2 : pose.x,
      yMm: haut,
      widthMm: largeurMax,
      heightMm: bas - haut,
    },
  };
}

/** Les attributs typographiques d'une couche, prêts à être collés dans un `<text>`. */
function attributsDeStyle(
  style: StyleDeCouche,
  direction: CoverDirection,
  corpsMm: number,
): string {
  const police = avecReplis(style.fonte === "titre" ? direction.titleFont : direction.bodyFont);
  // L'interlettrage est exprimé en UNITÉS DU DOCUMENT (des millimètres ici) et non en `em` :
  // les rasteriseurs SVG ne s'accordent pas sur les unités relatives dans cet attribut, et
  // un `em` ignoré rendrait des capitales collées là où la découpe en prévoyait d'espacées.
  const interlettrage =
    style.interlettrage === 0 ? "" : ` letter-spacing="${mm(style.interlettrage * corpsMm)}"`;
  return (
    ` font-family="${escapeXml(police)}" font-weight="${style.graisse}"` +
    (style.italique ? ` font-style="italic"` : "") +
    interlettrage
  );
}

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

  // L'ARCHÉTYPE de composition est tiré du titre — déterministe par livre, différent d'un
  // livre à l'autre. L'harmonisation de MARQUE, elle, vit en AMONT (worker, après I6) :
  // la couleur de texte est choisie contre la palette harmonisée, et les invariants
  // mesurent la même chose que ce qui est peint. L'harmoniser ICI a dégradé un contraste
  // mesuré à 4,42:1 sous un titre (2026-08-11) — le casseur l'a refusée, à raison.
  const titre = blocks.find((b) => b.layer === "front.title" && b.kind === "text");
  const archetype =
    options.archetype ??
    choisirArchetype(
      titre !== undefined && titre.kind === "text" ? (titre.content ?? "") : "",
      direction.name,
    );

  const couches: string[] = [];
  couches.push(
    `<g id="layer:background" data-panel="full-wrap" data-archetype="${archetype}">` +
      (options.backgroundSvg ?? generativeBackground(direction, geometry, archetype)) +
      `</g>`,
  );

  /**
   * LE CARTOUCHE BLANC DU CODE-BARRES. KDP imprime le code-barres par-dessus la 4e : sans
   * fond blanc, les barres tombent sur un aplat sombre et deviennent illisibles au scanner.
   * J11 l'a nommé (note 4,7, 2026-08-11) : « le bas de la 4e n'offre aucun cartouche
   * blanc ». Il est posé APRÈS le fond et AVANT tout texte — et le fond, lui, n'a pas à
   * s'arrêter : c'est ce rectangle qui protège, pas une absence de peinture.
   */
  couches.push(
    `<g id="layer:barcode-cartouche" data-panel="back">` +
      `<rect x="${mm(geometry.barcodeZone.xMm)}" y="${mm(geometry.barcodeZone.yMm)}" ` +
      `width="${mm(geometry.barcodeZone.widthMm)}" height="${mm(geometry.barcodeZone.heightMm)}" ` +
      `fill="#ffffff"/></g>`,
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
    // La disposition est calculée par le MÊME code que `paveDeTexte` : c'est ce qui garantit
    // que le contrôle de débordement mesure la composition réellement écrite ici.
    const pose = disposition(block);
    if (pose === undefined) {
      couches.push(`<g id="layer:${block.layer}" data-panel="${block.panel}"></g>`);
      continue;
    }
    const { corpsMm, interligne, lignes, style } = pose;
    const attributs = attributsDeStyle(style, direction, corpsMm);

    if (block.panel === "spine") {
      // Texte de dos : pivoté, centré sur la hauteur du bloc.
      const cx = block.rect.xMm + block.rect.widthMm / 2;
      const cy = block.rect.yMm + block.rect.heightMm / 2;
      couches.push(
        `<g id="layer:${block.layer}" data-panel="spine">` +
          `<text x="0" y="0" transform="translate(${cx} ${cy}) rotate(90)" ` +
          `text-anchor="middle" dominant-baseline="middle" font-size="${corpsMm}"${attributs} ` +
          `fill="${textColor}">${escapeXml(pose.pose)}</text></g>`,
      );
      continue;
    }

    const morceaux = lignes.map((ligne, index) => {
      const y = mm(pose.premiereLigne + index * interligne);
      return (
        `<text x="${pose.x}" y="${y}"${pose.centre ? ` text-anchor="middle"` : ""} ` +
        `font-size="${corpsMm}"${attributs} fill="${textColor}">${escapeXml(ligne)}</text>`
      );
    });
    couches.push(
      `<g id="layer:${block.layer}" data-panel="${block.panel}">${morceaux.join("")}</g>`,
    );
  }

  // ------------------------------------------------- la signature de marque
  //
  // Une pastille carrée terracotta au pied du dos et une au pied de la 4e : la signature
  // discrète d'un rayon Axion-IA. Le terracotta pur SORT du segment de la direction — il
  // n'a donc pas la preuve de contraste des fonds, et ne doit JAMAIS passer sous un bloc
  // de texte. Ce n'est pas promis, c'est vérifié : la pastille ne se pose que si aucun
  // rectangle de texte ne la recouvre. Une couverture dense la perd — tant pis pour la
  // signature, jamais pour la lisibilité.
  const rectsTexte = blocks.filter((b) => b.kind === "text").map((b) => b.rect);
  const libre = (r: RectMm): boolean =>
    rectsTexte.every(
      (t) =>
        r.xMm + r.widthMm <= t.xMm ||
        t.xMm + t.widthMm <= r.xMm ||
        r.yMm + r.heightMm <= t.yMm ||
        t.yMm + t.heightMm <= r.yMm,
    );
  // LA SIGNATURE : un filet fin au pied de la 4e, pas des carrés. J11 a refusé le premier
  // essai (note 5,6) en décrivant « deux carrés orange vif en bas à gauche » : à 3 mm, une
  // pastille ne se lit pas comme une signature mais comme un défaut de rendu. Un filet de
  // 24 × 0,7 mm sous le pied dit la même chose sans se faire remarquer.
  const LARGEUR_FILET = 24;
  const HAUTEUR_FILET = 0.7;
  const filetMarque: RectMm = {
    xMm: geometry.bleedMm + 8,
    yMm: geometry.heightMm - geometry.bleedMm - 7,
    widthMm: LARGEUR_FILET,
    heightMm: HAUTEUR_FILET,
  };
  if (options.signatureDeMarque === true && includeText && libre(filetMarque)) {
    couches.push(
      `<g id="layer:brand" data-panel="back"><rect x="${mm(filetMarque.xMm)}" ` +
        `y="${mm(filetMarque.yMm)}" width="${LARGEUR_FILET}" height="${HAUTEUR_FILET}" ` +
        `fill="${CHARTE_AXION.terracotta}"/></g>`,
    );
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${geometry.widthMm} ${geometry.heightMm}" ` +
    `width="${geometry.widthMm}mm" height="${geometry.heightMm}mm" ` +
    `font-family="${escapeXml(avecReplis(fontFamily))}">` +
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
