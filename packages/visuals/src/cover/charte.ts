/**
 * LA CHARTE AXION-IA — l'identité de marque des couvertures (demande du 2026-08-11).
 *
 * Les valeurs ne sortent pas d'un nuancier imaginé : elles ont été EXTRAITES du CSS servi
 * par axion-ia.com le 2026-08-11 (30 occurrences de #c24a1b, 20 de #D97757…). Le site est
 * la source de vérité de la marque ; le jour où il change, c'est ICI qu'on met à jour.
 *
 * Deux règles gouvernent l'usage :
 *
 * 1. LA MARQUE INFLÉCHIT, ELLE N'ÉCRASE PAS. Chaque livre garde sa direction artistique
 *    (I6) ; l'harmonisation tire sa palette VERS la famille terracotta/crème — assez pour
 *    qu'un rayon de livres Axion-IA se reconnaisse, pas assez pour que deux livres se
 *    confondent. Écraser la palette rendrait toutes les couvertures identiques : le
 *    contraire de la demande.
 *
 * 2. LES ACCENTS NE TOUCHENT JAMAIS LE TEXTE. La preuve de contraste des couvertures
 *    (invariant 6) repose sur « toute surface sous un bloc de texte appartient au segment
 *    entre les deux premières couleurs de la direction ». Les éléments de marque purs
 *    (pastille, filets terracotta) se posent donc UNIQUEMENT là où la géométrie garantit
 *    qu'aucun bloc de texte ne les recouvre — c'est vérifié par rectangle, pas promis.
 */

import { melangeHex } from "../color.js";
import type { CoverDirection } from "@bookforge/shared";

/** Les couleurs de marque, telles que servies par axion-ia.com (2026-08-11). */
export const CHARTE_AXION = {
  /** Terracotta principal — la couleur la plus fréquente du site. */
  terracotta: "#c24a1b",
  /** Terracotta clair — survols et aplats doux. */
  terracottaClair: "#D97757",
  /** Brique profonde — les à-plats sombres de la marque. */
  brique: "#8c3010",
  /** Crème chaude — le fond dominant du site. */
  creme: "#FFF5EC",
  /** Sable rosé — les cartes et sections. */
  sable: "#f5e3d8",
  /** Encre chaude — le texte du site, jamais un noir pur. */
  encre: "#2a2520",
  /** Bleu électrique — l'accent secondaire, à dose homéopathique. */
  bleu: "#1a4dd9",
} as const;

/**
 * Part d'inflexion vers la marque. Mesurée à l'œil sur les huit fonds d'essai : à 0,10
 * l'inflexion est subliminale, à 0,30 toutes les directions se ressemblent. 0,18 réchauffe
 * sans uniformiser.
 */
const INFLEXION = 0.18;

/**
 * Harmonise une direction I6 avec la marque : la couleur sombre du couple tire vers la
 * brique, la claire vers la crème. Le SEGMENT [c1, c2] reste un segment — la preuve de
 * contraste de l'invariant 6 s'applique à la palette harmonisée exactement comme à
 * l'originale, puisque c'est ELLE que le fond peint désormais.
 */
/** Luminance relative approchée d'un hex — assez pour ordonner deux pôles. */
export function luminanceHex(hex: string): number {
  const v = parseInt(hex.slice(1), 16);
  return ((v >> 16) & 255) * 0.2126 + ((v >> 8) & 255) * 0.7152 + (v & 255) * 0.0722;
}

export function harmoniserDirection(direction: CoverDirection): CoverDirection {
  const [premiere, seconde, ...reste] = direction.palette;
  if (premiere === undefined || seconde === undefined) return direction;
  /**
   * La polarité se MESURE, elle ne se suppose pas. I6 ne garantit aucun ordre : la
   * première couverture réelle est arrivée claire-d'abord (["#FFFFFF", "#1A1A1A", …]),
   * l'inflexion supposée sombre→clair a mélangé le blanc vers la brique et le noir vers
   * la crème — segment effondré en brun moyen, contraste mesuré à 1,18:1 sous le titre,
   * couverture refusée par l'invariant 6 (2026-08-11). Chaque pôle tire désormais vers le
   * membre de la marque QUI LUI RESSEMBLE : le sombre vers la brique, le clair vers la
   * crème, quelles que soient leurs positions.
   */
  const premiereEstSombre = luminanceHex(premiere) <= luminanceHex(seconde);
  return {
    ...direction,
    palette: [
      // melangeHex(a, b, part) pèse A à `part` : la direction doit donc venir EN PREMIER
      // avec 1 − inflexion. Écrit à l'envers, l'"inflexion de 0,18" appliquait 82 % de
      // marque — toutes les couvertures sortaient en terracotta saturé, et le juge J11 l'a
      // refusée (note 5,6 : « brun terracotta saturé ») le 2026-08-11. Le casseur ne voyait
      // rien : il vérifiait « différent de l'original », ce qui est vrai dans les deux sens.
      melangeHex(
        premiere,
        premiereEstSombre ? CHARTE_AXION.brique : CHARTE_AXION.creme,
        1 - INFLEXION,
      ),
      melangeHex(
        seconde,
        premiereEstSombre ? CHARTE_AXION.creme : CHARTE_AXION.brique,
        1 - INFLEXION,
      ),
      ...reste,
    ],
  };
}

/** Les six archétypes de composition — la variété STRUCTURELLE entre couvertures. */
export const ARCHETYPES = [
  /** Champ vertical + socle au nombre d'or (la composition historique). */
  "socle-or",
  /** Bandeau vertical côté tranche, filet terracotta à sa frontière. */
  "bandeau-lateral",
  /** Champ uni + cadre intérieur filet — la convention des maisons d'édition. */
  "cadre-editorial",
  /** Deux horizons francs, filet double à la ligne de partage. */
  "horizon-double",
  /** Champ clair montant, assise sombre basse — typographique. */
  "assise-basse",
  /** Champ presque uni au pôle sombre, trois filets rythmiques au pied. */
  "filets-rythmiques",
] as const;
export type Archetype = (typeof ARCHETYPES)[number];

/**
 * FNV-1a 32 bits — un hachage stable, sans dépendance, suffisant pour répartir des
 * couvertures. Le déterminisme est la propriété qui compte : le même livre garde son
 * archétype à chaque re-fabrication, deux titres différents en tirent presque toujours
 * deux différents.
 */
export function empreinte(texte: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * L'archétype d'un livre : haché sur le TITRE et le nom de la direction. Le titre porte
 * l'identité du livre ; la direction I6 varie déjà par livre — ensemble ils font qu'un
 * rayon entier ne montre pas deux compositions identiques côte à côte.
 */
export function choisirArchetype(titre: string, directionName: string): Archetype {
  return ARCHETYPES[empreinte(`${titre}::${directionName}`) % ARCHETYPES.length]!;
}
