/**
 * LA MISE EN PAGE DE COUVERTURE — le code compose, le modèle écrit.
 *
 * Pourquoi ce module existe (2026-08-11, première couverture réelle) : I6 rendait à la fois
 * les TEXTES et leurs RECTANGLES. Deux conséquences, mesurées :
 *
 * 1. Une famille entière d'échecs. Trois cycles de trois tentatives ont été brûlés sur
 *    « la couche front.title sort de la surface de sécurité », puis sur des types de bloc
 *    inventés. Un modèle qui pose des cotes en millimètres fait de l'arithmétique à
 *    l'estime — et une inégalité ratée fait rejeter la réponse entière.
 * 2. Une composition sans ÉQUILIBRE. La couverture acceptée par les invariants portait
 *    tout son texte dans la moitié haute et laissait un tiers de la face vide : marges
 *    tenues, contraste tenu, et un trou au milieu que personne ne mesurait.
 *
 * D'où le partage : le modèle décide de ce qui est ÉCRIT (c'est son métier), le code décide
 * d'OÙ ça tombe (c'est de la géométrie). Les rectangles produits ici sont dans la surface de
 * sécurité par construction, jamais par vérification a posteriori.
 *
 * Les proportions viennent de la composition éditoriale classique : le titre au tiers haut
 * (là où l'œil entre dans une vignette), l'auteur assis sur la ligne basse, la bannière
 * entre les deux — et AUCUNE bande morte : la hauteur disponible est distribuée, pas
 * consommée par le haut.
 */

import type { CoverBlock, CoverGeometry, RectMm } from "@bookforge/shared";
import type { Archetype } from "./charte.js";
import { CORPS_PLANCHER_PT, PT_TO_MM, dosPeutPorterDuTexte } from "./compose.js";

/** Ce que le modèle fournit : du texte, rien que du texte. */
export interface ContenusCouverture {
  title: string;
  subtitle?: string;
  authorName: string;
  /** La ligne de bandeau, quand la direction en veut une. */
  banner?: string;
  spineText?: string;
  publisher?: string;
  back: {
    category?: string;
    hook?: string;
    pitch?: string;
    bullets?: readonly string[];
    comparables?: string;
    proof?: string;
    bio?: string;
    footer?: string;
  };
}

const mm = (v: number): number => Math.round(v * 100) / 100;
/** Origine arrondie vers le HAUT et étendue vers le BAS : un rectangle reste dans son cadre
 *  même après arrondi au centième — 0,01 mm de dépassement suffit à faire échouer un
 *  invariant, et l'arrondi symétrique en produisait (2026-08-11). */
const mmHaut = (v: number): number => Math.ceil(v * 100) / 100;
const mmBas = (v: number): number => Math.floor(v * 100) / 100;

/**
 * Corps typographique tiré de la LONGUEUR et de la place : un titre de six mots ne se
 * compose pas au même corps qu'un titre de deux. La formule est prudente — mieux vaut un
 * titre un peu petit qu'un titre qui déborde, et `wrapText` recoupe de toute façon.
 */
function corpsAjuste(texte: string, largeurMm: number, hauteurMm: number, max: number): number {
  const caracteres = Math.max(1, texte.length);
  // Largeur : combien de points tiennent si l'on veut au plus trois lignes.
  const parLargeur = ((largeurMm * 3) / (caracteres * 0.52)) * (72 / 25.4);
  // Hauteur : trois lignes à 1,2 d'interligne doivent tenir dans le bloc.
  const parHauteur = (hauteurMm / (3 * 1.2)) * (72 / 25.4);
  // Plancher de la charte (voir `CORPS_PLANCHER_PT`) : on préfère un débordement REFUSÉ,
  // qui se voit et se dit, à un texte imprimé trop petit pour être lu. Là où le plancher
  // est physiquement intenable — le dos d'un livre mince —, ce n'est pas le corps qu'on
  // rabote : c'est le bloc qu'on ne pose pas (`dosPeutPorterDuTexte`, D-156).
  return Math.max(CORPS_PLANCHER_PT, Math.min(max, Math.floor(Math.min(parLargeur, parHauteur))));
}

/** Le panneau utile (surface de sécurité) d'une face, en coordonnées du document déplié. */
function panneau(geometry: CoverGeometry, cote: "front" | "back"): RectMm {
  const { bleedMm, safetyMm, pageWidthMm, spineMm, heightMm, widthMm } = geometry;
  const x = cote === "front" ? bleedMm + pageWidthMm + spineMm + safetyMm : bleedMm + safetyMm;
  // La largeur se mesure DEPUIS l'origine arrondie, jamais sur la valeur brute : arrondir
  // l'origine vers le haut ET la largeur sur le brut cumulait les deux erreurs et sortait
  // du cadre d'un centième (2026-08-11).
  const xArrondi = mmHaut(x);
  const yArrondi = mmHaut(bleedMm + safetyMm);
  // La limite est celle du DOCUMENT, pas la somme des parties : `widthMm` est arrondi au
  // centième et peut tomber sous cette somme (318,01 contre 318,02 mesurés) — un panneau
  // calculé par addition sortait alors du cadre d'un centième.
  const droite = Math.min(x + pageWidthMm - 2 * safetyMm, widthMm - bleedMm - safetyMm);
  const bas = heightMm - (bleedMm + safetyMm);
  return {
    xMm: xArrondi,
    yMm: yArrondi,
    widthMm: mmBas(droite - xArrondi),
    heightMm: mmBas(bas - yArrondi),
  };
}

/**
 * Les ancres verticales de la face avant, en PART de sa hauteur utile — par archétype,
 * pour que la composition suive le fond au lieu de le contredire. Chaque triplet est
 * (début du titre, début du bandeau, ligne de l'auteur) et laisse toujours le pied libre.
 */
const ANCRES: Readonly<Record<Archetype, { titre: number; bandeau: number; auteur: number }>> =
  Object.freeze({
    // La BANNIÈRE descend au deux tiers : composée à mi-hauteur, elle laissait un vide
    // de plus d'un tiers entre elle et le nom d'auteur — vu à l'œil sur la couverture
    // réelle du 2026-08-11, alors que le casseur mesurait des RECTANGLES contigus et non
    // l'ENCRE. Masse en haut (titre + sous-titre), ligne aux deux tiers, signature en pied :
    // la répartition classique d'une couverture éditée.
    "socle-or": { titre: 0.1, bandeau: 0.7, auteur: 0.86 },
    "bandeau-lateral": { titre: 0.12, bandeau: 0.7, auteur: 0.86 },
    "cadre-editorial": { titre: 0.14, bandeau: 0.68, auteur: 0.84 },
    "horizon-double": { titre: 0.08, bandeau: 0.66, auteur: 0.86 },
    "assise-basse": { titre: 0.12, bandeau: 0.66, auteur: 0.87 },
    "filets-rythmiques": { titre: 0.11, bandeau: 0.7, auteur: 0.85 },
  });

/**
 * Compose les blocs de couverture. Aucune sortie de la surface de sécurité n'est possible :
 * chaque rectangle est calculé DANS le panneau, et borné avant d'être rendu.
 */
export function disposerBlocs(
  geometry: CoverGeometry,
  archetype: Archetype,
  contenus: ContenusCouverture,
): CoverBlock[] {
  const avant = panneau(geometry, "front");
  const arriere = panneau(geometry, "back");
  const ancres = ANCRES[archetype];
  const blocs: CoverBlock[] = [];

  const borner = (r: RectMm, dans: RectMm): RectMm => ({
    xMm: mmHaut(Math.max(dans.xMm, r.xMm)),
    yMm: mmHaut(Math.max(dans.yMm, r.yMm)),
    widthMm: mmBas(Math.min(r.widthMm, dans.xMm + dans.widthMm - Math.max(dans.xMm, r.xMm))),
    heightMm: mmBas(Math.min(r.heightMm, dans.yMm + dans.heightMm - Math.max(dans.yMm, r.yMm))),
  });

  const poser = (
    layer: CoverBlock["layer"],
    panel: CoverBlock["panel"],
    contenu: string | undefined,
    rect: RectMm,
    dans: RectMm,
    corpsMax: number,
  ): void => {
    const texte = (contenu ?? "").trim();
    if (texte.length === 0) return;
    const borne = borner(rect, dans);
    if (borne.widthMm <= 0 || borne.heightMm <= 0) return;
    blocs.push({
      layer,
      panel,
      kind: "text",
      content: texte,
      fontSizePt: corpsAjuste(texte, borne.widthMm, borne.heightMm, corpsMax),
      rect: borne,
    });
  };

  /* ------------------------------------------------------------------ face avant */

  const hautTitre = avant.yMm + avant.heightMm * ancres.titre;
  const hauteurTitre = avant.heightMm * 0.24;
  poser(
    "front.title",
    "front",
    contenus.title,
    { xMm: avant.xMm, yMm: mm(hautTitre), widthMm: avant.widthMm, heightMm: mm(hauteurTitre) },
    avant,
    46,
  );

  poser(
    "front.subtitle",
    "front",
    contenus.subtitle,
    {
      xMm: avant.xMm,
      yMm: mm(hautTitre + hauteurTitre + avant.heightMm * 0.035),
      widthMm: avant.widthMm,
      heightMm: mm(avant.heightMm * 0.12),
    },
    avant,
    17,
  );

  poser(
    "front.banner",
    "front",
    contenus.banner,
    {
      xMm: avant.xMm,
      yMm: mm(avant.yMm + avant.heightMm * ancres.bandeau),
      widthMm: avant.widthMm,
      heightMm: mm(avant.heightMm * 0.1),
    },
    avant,
    12,
  );

  poser(
    "front.author",
    "front",
    contenus.authorName,
    {
      xMm: avant.xMm,
      yMm: mm(avant.yMm + avant.heightMm * ancres.auteur),
      widthMm: avant.widthMm,
      heightMm: mm(avant.heightMm * 0.08),
    },
    avant,
    15,
  );

  /* ------------------------------------------------------------------ quatrième */

  // La 4e se lit de haut en bas : catégorie, accroche, promesse, points, comparables,
  // preuve, bio — puis la zone du code-barres, intouchable, et le pied au-dessus d'elle.
  const zoneCode = geometry.barcodeZone;
  const basUtile = Math.min(arriere.yMm + arriere.heightMm, zoneCode.yMm) - 4;
  let curseur = arriere.yMm;
  /**
   * La 4e se TASSE : chaque bande prend la hauteur dont son texte a besoin, et le curseur
   * avance d'autant. Les parts fixes laissaient « deux vides d'environ un quart de hauteur »
   * entre paragraphe, liste et citation quand les textes étaient courts — J11, note 4,7.
   * La part reste un PLAFOND : elle empêche un texte long de manger la page.
   */
  const bande = (
    part: number,
    contenu: string | undefined,
    layer: CoverBlock["layer"],
    corps: number,
  ): void => {
    const disponible = basUtile - arriere.yMm;
    const texte = (contenu ?? "").trim();
    if (texte.length === 0) return;
    // Hauteur NÉCESSAIRE : lignes estimées à la largeur du panneau, interligne 1,25.
    const parLigne = Math.max(1, Math.floor(arriere.widthMm / (corps * PT_TO_MM * 0.52)));
    const sauts = texte.split("\n").length - 1;
    const lignes = Math.max(1, Math.ceil(texte.length / parLigne) + sauts);
    const necessaire = lignes * corps * PT_TO_MM * 1.25 + 2.5;
    const hauteur = Math.min(necessaire, disponible * part);
    poser(
      layer,
      "back",
      contenu,
      { xMm: arriere.xMm, yMm: mm(curseur), widthMm: arriere.widthMm, heightMm: mm(hauteur) },
      arriere,
      corps,
    );
    curseur += hauteur;
  };

  bande(0.06, contenus.back.category, "back.category", 10);
  bande(0.16, contenus.back.hook, "back.hook", 17);
  bande(0.22, contenus.back.pitch, "back.pitch", 11);
  bande(0.2, contenus.back.bullets?.map((b) => `— ${b}`).join("\n"), "back.bullets", 10.5);
  bande(0.1, contenus.back.comparables, "back.comparables", 10);
  bande(0.12, contenus.back.proof, "back.proof", 10);
  bande(0.14, contenus.back.bio, "back.bio", 9.5);

  poser(
    "back.footer",
    "back",
    contenus.back.footer,
    {
      xMm: arriere.xMm,
      yMm: mm(basUtile - 6),
      widthMm: arriere.widthMm,
      heightMm: 5,
    },
    arriere,
    9,
  );

  // La zone du code-barres : présente, vide, exactement à ses cotes (docs/11 §4.2).
  blocs.push({
    layer: "back.barcode-safe",
    panel: "back",
    kind: "reserved",
    rect: {
      xMm: mm(zoneCode.xMm),
      yMm: mm(zoneCode.yMm),
      widthMm: mm(zoneCode.widthMm),
      heightMm: mm(zoneCode.heightMm),
    },
  });

  /* ----------------------------------------------------------------------- dos */

  // `dosPeutPorterDuTexte` et non `spineTextAllowed` : KDP autorise le texte de dos dès 80
  // pages, mais un dos de 5,3 mm n'offre que 2,1 mm entre ses marges de sécurité, où aucune
  // ligne au plancher de la charte ne tient. On ne pose donc RIEN plutôt que de poser un bloc
  // que l'invariant 2 refusera — ce refus, insatisfiable, a bloqué « Le Second » le
  // 2026-08-17 (D-156). `checkSpineText` consulte la MÊME fonction et accepte le dos muet.
  if (dosPeutPorterDuTexte(geometry)) {
    const dos: RectMm = {
      xMm: mm(geometry.bleedMm + geometry.pageWidthMm + geometry.spineSafetyMm),
      yMm: mm(geometry.bleedMm + geometry.safetyMm),
      widthMm: mm(geometry.spineMm - 2 * geometry.spineSafetyMm),
      heightMm: mm(geometry.heightMm - 2 * (geometry.bleedMm + geometry.safetyMm)),
    };
    if (dos.widthMm > 0) {
      poser(
        "spine.title",
        "spine",
        contenus.spineText ?? contenus.title,
        { ...dos, heightMm: mm(dos.heightMm * 0.7) },
        dos,
        11,
      );
      poser(
        "spine.author",
        "spine",
        contenus.authorName,
        {
          xMm: dos.xMm,
          yMm: mm(dos.yMm + dos.heightMm * 0.74),
          widthMm: dos.widthMm,
          heightMm: mm(dos.heightMm * 0.24),
        },
        dos,
        9,
      );
    }
  }

  return blocs;
}
