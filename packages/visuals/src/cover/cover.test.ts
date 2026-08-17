/**
 * Studio couverture (docs/11 §3-§4) : géométrie dérivée de la table KDP, composition à
 * couches, et LES SEPT INVARIANTS — « un test chacun — dont la zone code-barres, testée
 * par intersection géométrique avec une couche volontairement débordante, et le seuil de
 * pages du texte de dos, testé de part et d'autre du seuil » (docs/16 §1).
 */

import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  backCoverCopySchema,
  coverDirectionSchema,
  type BackCoverCopy,
  type CoverBlock,
  type CoverDirection,
} from "@bookforge/shared";
import { hexToRgb } from "../color.js";
import {
  avecReplis,
  composeCover,
  generativeBackground,
  paveDeTexte,
  PT_TO_MM,
  wrapText,
} from "./compose.js";
import { exportFullWrapPng } from "./exports.js";
import {
  checkBarcodeZone,
  checkCoverIdentity,
  checkHook,
  checkNonDuplication,
  checkSafetyMargins,
  checkSpineText,
  checkWordBudget,
  checkContrastOnRender,
  runCoverInvariants,
} from "./invariants.js";
import { compareCoverGeometry, expectedCoverGeometry } from "./geometry.js";

/* ------------------------------------------------------------------- décor */

const direction: CoverDirection = coverDirectionSchema.parse({
  name: "Épure utile",
  concept: "Un dégradé calme, le titre en pleine page.",
  symbolique: "La sérénité d'un fichier sauvegardé.",
  palette: ["#12263a", "#3d6b9e", "#f7f5f0"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Dégradé bleu nuit vers bleu acier, aucun texte.",
  thumbnailArgument: "Un seul mot lisible à 80 px : le titre.",
  comparablesReference: ["Guides pratiques sobres du rayon informatique"],
  risk: "Trop discret face aux couvertures criardes de la niche.",
});

/** 6×9 pouces, 200 pages papier blanc : dos de 0,45 pouce, texte de dos autorisé. */
const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 200,
  paper: "white",
});

const dansLeSur = geometry.safeArea;
const foldBack = geometry.bleedMm + geometry.pageWidthMm;
const foldFront = foldBack + geometry.spineMm;

function bloc(surcharges: Partial<CoverBlock> & Pick<CoverBlock, "layer" | "panel">): CoverBlock {
  return {
    kind: "text",
    content: "Texte de couverture",
    fontSizePt: 12,
    rect: { xMm: dansLeSur.xMm + 5, yMm: dansLeSur.yMm + 5, widthMm: 60, heightMm: 12 },
    ...surcharges,
  };
}

const blocsValides: CoverBlock[] = [
  bloc({
    layer: "front.title",
    panel: "front",
    content: "Guide de test",
    fontSizePt: 34,
    rect: { xMm: foldFront + 20, yMm: 40, widthMm: 110, heightMm: 30 },
  }),
  bloc({
    layer: "back.hook",
    panel: "back",
    content: "Et si la prochaine panne ne vous coûtait rien ?",
    rect: { xMm: dansLeSur.xMm, yMm: 30, widthMm: 100, heightMm: 15 },
  }),
  bloc({
    layer: "spine.title",
    panel: "spine",
    content: "Guide de test",
    fontSizePt: 10,
    rect: {
      xMm: foldBack + geometry.spineSafetyMm,
      yMm: 60,
      widthMm: geometry.spineMm - 2 * geometry.spineSafetyMm,
      heightMm: 100,
    },
  }),
  {
    layer: "back.barcode-safe",
    panel: "back",
    kind: "reserved",
    rect: geometry.barcodeZone,
  },
];

/** Le rectangle DEMANDÉ tient-il dans la surface de sécurité ? (l'ancienne — et seule — mesure) */
function rectDansSafeArea(rect: { xMm: number; yMm: number; widthMm: number; heightMm: number }) {
  return (
    rect.xMm >= dansLeSur.xMm &&
    rect.yMm >= dansLeSur.yMm &&
    rect.xMm + rect.widthMm <= dansLeSur.xMm + dansLeSur.widthMm &&
    rect.yMm + rect.heightMm <= dansLeSur.yMm + dansLeSur.heightMm
  );
}

const copie: BackCoverCopy = backCoverCopySchema.parse({
  category: "Informatique pratique",
  hook: "Et si la prochaine panne ne vous coûtait rien ?",
  bullets: ["Sauvegardez en 10 minutes", "Restaurez sans sueur froide", "Vérifiez sans y penser"],
  pitch: "Pour celles et ceux qui remettent la sauvegarde à demain depuis des années.",
  proof: { quote: "La règle 3-2-1 tient en une soirée.", attribution: "Chapitre 2" },
  bio: "L'auteur accompagne des indépendants dans leur informatique quotidienne.",
  footer: "Bee Éditions",
  wordCount: 52,
});

/* ------------------------------------------------------------ géométrie KDP */

describe("expectedCoverGeometry — la table KDP convertie, jamais recalculée", () => {
  it("largeur = 2 pages + dos + 2 fonds perdus, en millimètres", () => {
    // 6″ = 152,4 mm ; dos 200 p blanc = 0,4504″ = 11,44 mm ; fond perdu 3,18 mm.
    expect(geometry.pageWidthMm).toBeCloseTo(152.4, 1);
    expect(geometry.spineMm).toBeCloseTo(11.44, 1);
    expect(geometry.widthMm).toBeCloseTo(2 * 152.4 + 11.44 + 2 * 3.18, 0);
  });

  it("compare l'écho d'I6 à la géométrie réelle : conforme → aucun écart", () => {
    expect(compareCoverGeometry(geometry, geometry)).toEqual([]);
  });

  it("détecte un dos composé sur un MAUVAIS gabarit", () => {
    const faux = { ...geometry, spineMm: geometry.spineMm + 3 };
    const ecarts = compareCoverGeometry(faux, geometry);
    expect(ecarts.some((ecart) => ecart.includes("spineMm"))).toBe(true);
  });
});

/* ------------------------------------------------------------- composition */

describe("composeCover — le document à couches nommées (docs/11 §3)", () => {
  const composed = composeCover(direction, geometry, blocsValides, {
    fontFamily: "Source Sans 3",
    textColor: "#f7f5f0",
  });

  it("chaque couche est un groupe nommé portant son panneau", () => {
    expect(composed.svg).toContain(`id="layer:front.title" data-panel="front"`);
    expect(composed.svg).toContain(`id="layer:back.hook" data-panel="back"`);
    expect(composed.svg).toContain(`id="layer:spine.title" data-panel="spine"`);
  });

  it("le fond est UNE couche continue sur les trois panneaux, jamais dupliquée", () => {
    const fonds = composed.svg.match(/id="layer:background"/g) ?? [];
    expect(fonds).toHaveLength(1);
    expect(composed.svg).toContain(`width="${geometry.widthMm}" height="${geometry.heightMm}"`);
  });

  it("la couche du code-barres est PRÉSENTE et VIDE", () => {
    expect(composed.svg).toMatch(/<g id="layer:back\.barcode-safe" data-panel="back"><\/g>/);
  });

  it("le texte du dos est pivoté de 90°", () => {
    const dos = /<g id="layer:spine\.title"[^>]*>(.*?)<\/g>/.exec(composed.svg);
    expect(dos?.[1]).toContain("rotate(90)");
  });

  it("le viewBox de la face avant recadre à droite du dos, hors fond perdu", () => {
    expect(composed.frontViewBox.xMm).toBeCloseTo(foldFront, 2);
    expect(composed.frontViewBox.widthMm).toBeCloseTo(geometry.pageWidthMm, 2);
  });

  it("est déterministe — golden files (docs/16)", () => {
    const deux = composeCover(direction, geometry, blocsValides, {
      fontFamily: "Source Sans 3",
      textColor: "#f7f5f0",
    });
    expect(deux.svg).toBe(composed.svg);
  });

  it("generativeBackground n'écrit AUCUN texte — le texte de fond est le marqueur n° 1", () => {
    expect(generativeBackground(direction, geometry)).not.toContain("<text");
  });

  it("wrapText coupe aux mots, jamais au milieu d'un mot", () => {
    const lignes = wrapText("La règle trois deux un protège vos fichiers", 40, 12);
    expect(lignes.length).toBeGreaterThan(1);
    expect(lignes.join(" ")).toBe("La règle trois deux un protège vos fichiers");
  });
});

/* --------------------------------------------------- le fond génératif refondu */

describe("generativeBackground — un fond de couverture, pas un fond de gabarit", () => {
  /**
   * LA PROPRIÉTÉ QUI TIENT L'INVARIANT 6, et la raison d'être de ce contrôle.
   *
   * La couleur de texte est choisie en amont pour contraster avec les DEUX premières
   * couleurs de la direction. Le contraste variant de façon monotone avec la clarté, tout
   * mélange situé entre ces deux couleurs contraste au moins autant que la pire des deux :
   * si aucune surface du fond ne sort de ce segment, l'invariant 6 est vrai par construction.
   *
   * Le fond précédent posait un cercle dans la TROISIÈME couleur — le plus souvent la plus
   * claire, celle-là même qui sert au texte. Ce contrôle échoue sur cette version.
   */
  it("ne peint AUCUNE couleur hors du segment des deux premières couleurs de la direction", () => {
    const fond = generativeBackground(direction, geometry);
    const premiere = hexToRgb("#12263a");
    const seconde = hexToRgb("#3d6b9e");
    const couleurs = [...fond.matchAll(/(?:fill|stop-color)="(#[0-9a-fA-F]{6})"/g)].map(
      (correspondance) => correspondance[1] ?? "",
    );
    expect(couleurs.length).toBeGreaterThan(2);
    for (const couleur of couleurs) {
      const rgb = hexToRgb(couleur);
      for (const canal of ["r", "g", "b"] as const) {
        const min = Math.min(premiere[canal], seconde[canal]);
        const max = Math.max(premiere[canal], seconde[canal]);
        expect(rgb[canal], `${couleur} (canal ${canal})`).toBeGreaterThanOrEqual(min);
        expect(rgb[canal], `${couleur} (canal ${canal})`).toBeLessThanOrEqual(max);
      }
    }
  });

  /**
   * LA CONTINUITÉ, mesurée sur les PIXELS et non sur la chaîne SVG. Le fond « traverse le
   * dos » (docs/11 §3) : sa ligne d'horizon doit tomber à la même hauteur sur le panneau
   * arrière, sur le dos et sur la face avant. Un fond composé pour la seule face avant, ou
   * un dégradé en diagonale, donnerait trois hauteurs différentes — ou aucune rupture du
   * tout, ce que ce contrôle refuse aussi en exigeant une rupture NETTE.
   */
  it("sa ligne d'horizon tombe à la MÊME hauteur sur les trois panneaux", async () => {
    const sansTexte = composeCover(
      direction,
      geometry,
      blocsValides,
      { fontFamily: "Source Sans 3", textColor: "#f7f5f0" },
      // L'horizon commun aux trois panneaux est la signature de l'archétype SOCLE-OR :
      // on l'épingle. Les autres archétypes tiennent la continuité autrement (bandes et
      // filets pleine largeur) — leurs propriétés ont leurs propres casseurs (charte).
      { includeTextLayers: false, archetype: "socle-or" },
    );
    const largeurPx = 600;
    const png = await exportFullWrapPng(sansTexte, largeurPx);
    const { data, info } = await sharp(png).grayscale().raw().toBuffer({ resolveWithObject: true });
    const gris = (x: number, y: number): number => data[y * info.width + x] ?? 0;

    /** La ligne où la colonne change le plus brutalement de valeur. */
    const rupture = (x: number): { y: number; ecart: number } => {
      let meilleur = { y: 0, ecart: 0 };
      for (let y = 1; y < info.height - 1; y += 1) {
        const ecart = Math.abs(gris(x, y + 1) - gris(x, y - 1));
        if (ecart > meilleur.ecart) meilleur = { y, ecart };
      }
      return meilleur;
    };

    const echelle = largeurPx / geometry.widthMm;
    const colonnes = {
      arriere: Math.round(geometry.pageWidthMm * 0.5 * echelle),
      dos: Math.round((geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm / 2) * echelle),
      avant: Math.round(
        (geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm + geometry.pageWidthMm * 0.5) *
          echelle,
      ),
    };
    const ruptures = Object.entries(colonnes).map(([nom, x]) => [nom, rupture(x)] as const);
    for (const [nom, mesure] of ruptures) {
      // Une rupture NETTE : un dégradé lisse ne dépasse pas 2 ou 3 niveaux de gris d'une
      // ligne à l'autre, la ligne d'horizon en franchit plus de dix.
      expect(mesure.ecart, `${nom} : aucune ligne d'horizon franche`).toBeGreaterThan(10);
    }
    const hauteurs = ruptures.map(([, mesure]) => mesure.y);
    expect(Math.max(...hauteurs) - Math.min(...hauteurs)).toBeLessThanOrEqual(1);
    // Et elle tombe bien à la section d'or, pas n'importe où.
    const attendue = info.height * 0.618;
    expect(Math.abs((hauteurs[0] ?? 0) - attendue)).toBeLessThan(info.height * 0.02);
  }, 30_000);

  it("reste DÉTERMINISTE au caractère près — les golden files en dépendent", () => {
    expect(generativeBackground(direction, geometry)).toBe(
      generativeBackground(direction, geometry),
    );
  });

  it("une direction à une seule couleur ne casse pas le fond — elle l'aplatit", () => {
    const monochrome = coverDirectionSchema.parse({
      ...direction,
      palette: ["#12263a", "#12263a"],
    });
    const fond = generativeBackground(monochrome, geometry);
    expect(fond).toContain("<rect");
    expect(fond).not.toContain("NaN");
  });
});

/* ------------------------------------------- la hiérarchie typographique posée */

describe("composeCover — la hiérarchie typographique, ce qui sépare l'édité de l'amateur", () => {
  const STYLE = { fontFamily: "Source Sans 3", textColor: "#f7f5f0" };

  const couche = (svg: string, layer: string): string =>
    new RegExp(`<g id="layer:${layer.replace(".", "\\.")}"[^>]*>(.*?)</g>`).exec(svg)?.[1] ?? "";

  const blocTexte = (
    layer: CoverBlock["layer"],
    content: string,
    fontSizePt: number,
  ): CoverBlock => ({
    layer,
    panel: "front",
    kind: "text",
    content,
    fontSizePt,
    rect: { xMm: foldFront + 20, yMm: 40, widthMm: 110, heightMm: 40 },
  });

  it("le titre prend la police de TITRE de la direction, le texte courant l'autre", () => {
    const svg = composeCover(
      direction,
      geometry,
      [
        blocTexte("front.title", "Un titre", 34),
        { ...blocTexte("front.subtitle", "Un sous-titre", 13), panel: "front" },
      ],
      STYLE,
    ).svg;
    // La police DEMANDÉE est en tête de pile ; ce qui suit est le repli générique de la
    // même famille (`avecReplis`), qui n'entre en jeu que si la police est absente.
    expect(couche(svg, "front.title")).toContain(`font-family="Source Serif 4,`);
    expect(couche(svg, "front.subtitle")).toContain(`font-family="Source Sans 3,`);
    // Et le repli garde la FAMILLE : un titre serif ne dégrade pas en linéale.
    expect(couche(svg, "front.title")).toContain("Georgia");
    expect(couche(svg, "front.subtitle")).toContain("sans-serif");
  });

  it("quatre couches, quatre graisses ou casses — pas quatre fois le même réglage", () => {
    const svg = composeCover(
      direction,
      geometry,
      [
        blocTexte("front.title", "Un titre", 30),
        blocTexte("front.author", "Camille Verne", 12),
        { ...blocTexte("back.category", "informatique pratique", 9), panel: "back" },
        { ...blocTexte("back.pitch", "Un paragraphe de présentation.", 11), panel: "back" },
      ],
      STYLE,
    ).svg;
    expect(couche(svg, "front.title")).toContain(`font-weight="700"`);
    expect(couche(svg, "back.pitch")).toContain(`font-weight="400"`);
    // Petites capitales : la casse est appliquée AU TEXTE, jamais par `text-transform` —
    // aucun rasteriseur SVG ne l'applique, et la couche partirait en bas de casse.
    expect(couche(svg, "back.category")).toContain("INFORMATIQUE PRATIQUE");
    expect(svg).not.toContain("text-transform");
    // Signature et catégorie sont espacées ; le pitch ne l'est pas.
    expect(couche(svg, "front.author")).toContain("letter-spacing");
    expect(couche(svg, "back.pitch")).not.toContain("letter-spacing");
  });

  it("le pavé de lignes est CENTRÉ dans son bloc, il n'y pend plus depuis le bord haut", () => {
    const bloc = blocTexte("front.title", "Court", 20);
    const svg = composeCover(direction, geometry, [bloc], STYLE).svg;
    const y = Number(/<text[^>]* y="([\d.]+)"/.exec(couche(svg, "front.title"))?.[1] ?? "0");
    const centre = bloc.rect.yMm + bloc.rect.heightMm / 2;
    const corpsMm = 20 * PT_TO_MM;
    // Une seule ligne : sa ligne de base tombe à mi-hauteur du bloc, descendue du demi-œil
    // qui recentre OPTIQUEMENT les capitales (une ligne de base posée pile au centre laisse
    // le texte paraître trop haut).
    expect(y - centre).toBeGreaterThan(0);
    expect(y - centre).toBeLessThan(corpsMm * 0.5);
    // L'ancienne pose (haut du bloc + un corps) tombait 12 mm plus haut sur ce bloc.
    expect(y).toBeGreaterThan(bloc.rect.yMm + 10);
  });

  it("l'interlettrage des capitales est REPORTÉ dans la découpe — sinon la ligne déborde", () => {
    // Le même texte, la même largeur, le même corps : la couche espacée doit se couper en
    // plus de lignes que la couche courante, faute de quoi elle sortirait du bloc.
    const contenu = "une signature un peu longue pour la largeur";
    const largeur = 60;
    const lignesCourantes = wrapText(contenu, largeur, 12);
    const lignesEspacees = wrapText(contenu.toUpperCase(), largeur, 12, 0.72);
    expect(lignesEspacees.length).toBeGreaterThan(lignesCourantes.length);
  });
});

/* -------------------------------------------------- les sept invariants (§4.4) */

describe("invariant 1 — zone code-barres vide, testée par intersection GÉOMÉTRIQUE", () => {
  it("une composition propre passe", () => {
    expect(checkBarcodeZone(blocsValides, geometry)).toEqual([]);
  });

  it("une couche VOLONTAIREMENT débordante sur la zone est un échec, jamais un avertissement", () => {
    const deborde = [
      ...blocsValides,
      bloc({
        layer: "back.footer",
        panel: "back",
        content: "Bee Éditions — ISBN",
        // Posée pour mordre le coin haut-gauche de la zone code-barres.
        rect: {
          xMm: geometry.barcodeZone.xMm - 10,
          yMm: geometry.barcodeZone.yMm - 2,
          widthMm: 20,
          heightMm: 8,
        },
      }),
    ];
    const violations = checkBarcodeZone(deborde, geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(1);
    expect(violations[0]?.layer).toBe("back.footer");
  });

  it("l'absence de la couche de réservation est en soi une violation", () => {
    const sans = blocsValides.filter((block) => block.layer !== "back.barcode-safe");
    expect(checkBarcodeZone(sans, geometry).some((v) => v.invariant === 1)).toBe(true);
  });
});

describe("invariant 2 — marge de sécurité (coupe ET pliures)", () => {
  it("une composition propre passe", () => {
    expect(checkSafetyMargins(blocsValides, geometry)).toEqual([]);
  });

  it("un texte collé au bord de coupe est refusé", () => {
    const colle = [
      bloc({
        layer: "back.category",
        panel: "back",
        rect: { xMm: 0.5, yMm: 30, widthMm: 40, heightMm: 8 },
      }),
    ];
    expect(checkSafetyMargins(colle, geometry)[0]?.invariant).toBe(2);
  });

  it("un texte de face avant qui chevauche la pliure du dos est refusé", () => {
    const chevauche = [
      bloc({
        layer: "front.subtitle",
        panel: "front",
        rect: { xMm: foldFront - 4, yMm: 80, widthMm: 60, heightMm: 10 },
      }),
    ];
    expect(checkSafetyMargins(chevauche, geometry)[0]?.invariant).toBe(2);
  });
});

/* ------------------------------------ invariant 2, mesuré sur ce qui est ÉCRIT */

/**
 * LE TITRE QUI NE DÉPASSE JAMAIS — parce que la fixture était courte.
 *
 * « Guide de test » tient sur une ligne dans n'importe quel bloc. Un vrai modèle rend des
 * titres de cent signes, des accroches de trois phrases, des sous-titres qui expliquent. Or
 * `composeCover` ne tronque rien : il empile autant de lignes qu'il en faut AUTOUR du centre
 * du bloc, et l'invariant 2 ne regardait que le rectangle DEMANDÉ par le modèle — jamais le
 * pavé écrit. Une couverture pouvait donc être « conforme » avec son titre à cheval sur le
 * massicot.
 *
 * Les trois contrôles ci-dessous vont du plus mécanique au plus physique : la géométrie
 * annoncée, sa concordance avec le SVG réellement produit, et l'encre sur l'image.
 */
describe("invariant 2 — le texte ÉCRIT, pas le rectangle demandé", () => {
  /** Un titre de vrai livre : 122 signes, dans le bloc que la fixture courte occupait. */
  const titreLong = bloc({
    layer: "front.title",
    panel: "front",
    content:
      "Sauvegarder ses fichiers sans y penser : la méthode complète pour ne plus jamais " +
      "perdre une photo, un contrat ou un souvenir",
    fontSizePt: 34,
    rect: { xMm: foldFront + 20, yMm: 40, widthMm: 110, heightMm: 30 },
  });

  it("le pavé écrit déborde du bloc demandé, et la violation le CHIFFRE", () => {
    const pave = paveDeTexte(titreLong);
    expect(pave, "un bloc de texte non vide a toujours un pavé").toBeDefined();
    expect(pave?.lignes.length).toBeGreaterThan(1);
    // Le bloc va de 40 à 70 mm ; le pavé en sort par les deux bouts.
    expect(pave?.rect.yMm ?? 0).toBeLessThan(titreLong.rect.yMm);
    expect((pave?.rect.yMm ?? 0) + (pave?.rect.heightMm ?? 0)).toBeGreaterThan(
      titreLong.rect.yMm + titreLong.rect.heightMm,
    );

    const violations = checkSafetyMargins([titreLong], geometry);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(2);
    expect(violations[0]?.layer).toBe("front.title");
    expect(violations[0]?.message).toContain("DÉBORDE");
    // Le rectangle demandé, lui, est irréprochable : c'est bien la sortie qui est jugée.
    expect(rectDansSafeArea(titreLong.rect)).toBe(true);
  });

  it("un dos trop bavard sort du livre par la tête et par le pied", () => {
    const dosLong = bloc({
      layer: "spine.title",
      panel: "spine",
      // Titre ET sous-titre sur le dos, ce qu'un modèle compose volontiers : 105 signes.
      content:
        "Sauvegarder ses fichiers sans y penser — la méthode complète, sans jargon et sans " +
        "logiciel à acheter",
      fontSizePt: 12,
      rect: {
        xMm: foldBack + geometry.spineSafetyMm,
        yMm: 60,
        widthMm: geometry.spineMm - 2 * geometry.spineSafetyMm,
        heightMm: 100,
      },
    });
    // Le texte du dos n'est JAMAIS découpé : il court sur toute sa longueur, centré sur le
    // bloc — il sort donc de la hauteur du livre bien avant de sortir de son bloc.
    const pave = paveDeTexte(dosLong);
    expect(pave?.lignes).toHaveLength(1);
    expect(pave?.rect.heightMm ?? 0).toBeGreaterThan(geometry.safeArea.heightMm);
    expect(checkSafetyMargins([dosLong], geometry)[0]?.message).toContain("DÉBORDE");
  });

  /**
   * LA CONCORDANCE. `paveDeTexte` ne vaut que s'il décrit le document que `composeCover`
   * écrit vraiment — deux calculs séparés divergeraient au premier réglage d'interlignage.
   * On relit donc les ordonnées des `<text>` du SVG produit et on les confronte au pavé.
   */
  it("le pavé annoncé encadre les lignes de base RÉELLEMENT écrites dans le SVG", () => {
    const composed = composeCover(direction, geometry, [titreLong], {
      fontFamily: "Source Sans 3",
      textColor: "#f7f5f0",
    });
    const couche = /<g id="layer:front\.title"[^>]*>(.*?)<\/g>/.exec(composed.svg)?.[1] ?? "";
    const basesY = [...couche.matchAll(/<text x="[-\d.]+" y="([-\d.]+)"/g)].map((m) =>
      Number(m[1]),
    );
    const pave = paveDeTexte(titreLong);
    expect(basesY).toHaveLength(pave?.lignes.length ?? 0);
    for (const y of basesY) {
      expect(y).toBeGreaterThanOrEqual(pave?.rect.yMm ?? 0);
      expect(y).toBeLessThanOrEqual((pave?.rect.yMm ?? 0) + (pave?.rect.heightMm ?? 0));
    }
  });

  /**
   * LA PREUVE PHYSIQUE. Tout ce qui précède est de l'arithmétique ; ceci est de l'encre.
   * La composition est rendue sur fond blanc, en noir, et l'on compte les pixels sombres
   * TOMBÉS HORS de la surface de sécurité — c'est-à-dire ce que le massicot emporte.
   */
  it("l'encre du titre débordant tombe HORS de la surface de sécurité, sur les pixels", async () => {
    const surBlanc = (blocs: CoverBlock[]) =>
      composeCover(
        direction,
        geometry,
        blocs,
        { fontFamily: "Source Sans 3", textColor: "#000000" },
        {
          backgroundSvg:
            `<rect x="0" y="0" width="${geometry.widthMm}" height="${geometry.heightMm}" ` +
            `fill="#ffffff"/>`,
        },
      );
    const encreHorsSurface = async (blocs: CoverBlock[]): Promise<number> => {
      const largeurPx = 1200;
      const echelle = largeurPx / geometry.widthMm;
      const png = await exportFullWrapPng(surBlanc(blocs), largeurPx);
      const { data, info } = await sharp(png)
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const x0 = geometry.safeArea.xMm * echelle;
      const y0 = geometry.safeArea.yMm * echelle;
      const x1 = x0 + geometry.safeArea.widthMm * echelle;
      const y1 = y0 + geometry.safeArea.heightMm * echelle;
      let hors = 0;
      for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
          if ((data[y * info.width + x] ?? 255) >= 128) continue;
          if (x < x0 || x > x1 || y < y0 || y > y1) hors += 1;
        }
      }
      return hors;
    };

    const titreCourt = bloc({ ...titreLong, content: "Guide de test" });
    const [court, long] = await Promise.all([
      encreHorsSurface([titreCourt]),
      encreHorsSurface([titreLong]),
    ]);
    expect(court, "un titre court ne laisse aucune encre hors de la surface").toBe(0);
    expect(long, "le titre long doit répandre de l'encre hors de la surface").toBeGreaterThan(200);
  }, 60_000);

  it("les compositions courtes de la fixture restent CONFORMES — aucun faux positif", () => {
    expect(checkSafetyMargins(blocsValides, geometry)).toEqual([]);
  });
});

describe("invariant 3 — texte de dos, seuil testé DE PART ET D'AUTRE (docs/16 §1)", () => {
  const geo79 = expectedCoverGeometry({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 79,
    paper: "white",
  }).geometry;
  const geo80 = expectedCoverGeometry({
    trimWidthIn: 6,
    trimHeightIn: 9,
    pageCount: 80,
    paper: "white",
  }).geometry;

  it("79 pages : du texte de dos est une violation", () => {
    expect(geo79.spineTextAllowed).toBe(false);
    expect(checkSpineText(blocsValides, "Guide de test", geo79)[0]?.invariant).toBe(3);
  });

  it("80 pages : KDP autorise, la place manque — le dos se laisse MUET (D-156)", () => {
    // Deux conditions, longtemps confondues : le DROIT d'écrire sur le dos (le seuil KDP,
    // franchi ici) et la PLACE d'y écrire (1,4 mm utiles pour une ligne qui en demande 3,24).
    expect(geo80.spineTextAllowed, "KDP autorise dès 80 pages").toBe(true);
    const sansDos = blocsValides.filter((block) => block.panel !== "spine");
    expect(checkSpineText(sansDos, undefined, geo80), "un dos muet n'est plus une faute").toEqual(
      [],
    );
    expect(checkSpineText(blocsValides, "Guide de test", geo80)[0]?.invariant).toBe(3);
  });

  it("300 pages : le dos a la place, et le texte y redevient EXIGÉ", () => {
    const geo300 = expectedCoverGeometry({
      trimWidthIn: 6,
      trimHeightIn: 9,
      pageCount: 300,
      paper: "white",
    }).geometry;
    const sansDos = blocsValides.filter((block) => block.panel !== "spine");
    expect(checkSpineText(sansDos, undefined, geo300)[0]?.invariant).toBe(3);
    expect(checkSpineText(blocsValides, "Guide de test", geo300)).toEqual([]);
  });
});

describe("invariant 4 — accroche présente", () => {
  it("présente : passe ; absente ou vide : violation", () => {
    expect(checkHook(blocsValides)).toEqual([]);
    const muette = blocsValides.map((block) =>
      block.layer === "back.hook" ? { ...block, content: "   " } : block,
    );
    expect(checkHook(muette)[0]?.invariant).toBe(4);
  });
});

describe("invariant 5 — budget de 150 mots, RECALCULÉ", () => {
  it("52 mots réels : passe", () => {
    expect(checkWordBudget(copie)).toEqual([]);
  });

  it("un pitch gonflé au-delà de 150 mots réels est refusé, quel que soit wordCount déclaré", () => {
    const gonflee: BackCoverCopy = {
      ...copie,
      pitch: Array.from({ length: 160 }, (_, i) => `mot${i}`).join(" "),
      wordCount: 40, // le modèle ment — le compte réel fait foi
    };
    expect(checkWordBudget(gonflee)[0]?.invariant).toBe(5);
  });
});

describe("invariant 6 — contraste mesuré sur le fond RÉELLEMENT rendu", () => {
  it("texte clair sur le dégradé sombre : passe ; texte sombre à peine différent : refusé", async () => {
    const sansTexte = composeCover(
      direction,
      geometry,
      blocsValides,
      {
        fontFamily: "Source Sans 3",
        textColor: "#f7f5f0",
        // includeTextLayers false : seul le fond est rendu, c'est LUI qu'on échantillonne.
      },
      { includeTextLayers: false },
    );

    const clair = await checkContrastOnRender(sansTexte, blocsValides, "#f7f5f0");
    expect(clair).toEqual([]);

    const sombre = await checkContrastOnRender(sansTexte, blocsValides, "#1a2b3f");
    expect(sombre.length).toBeGreaterThan(0);
    expect(sombre[0]?.invariant).toBe(6);
  }, 30_000);
});

describe("invariant 8 — la couverture porte le titre et l'auteur de CE livre", () => {
  const identite = {
    title: "Sauvegarder ses fichiers",
    subtitle: "et le prouver",
    penName: "Camille Verne",
  };

  const face = (titre: string, auteur: string): CoverBlock[] => [
    bloc({ layer: "front.title", panel: "front", content: titre }),
    bloc({ layer: "front.author", panel: "front", content: auteur }),
  ];

  it("titre et auteur du livre : conforme", () => {
    expect(checkCoverIdentity(face("Sauvegarder ses fichiers", "Camille Verne"), identite)).toEqual(
      [],
    );
  });

  /**
   * LE DÉFAUT RÉEL, celui du premier livre du produit : la face avant reprenait le titre et
   * l'auteur du gabarit de démonstration. Aucun des sept invariants de docs/11 §4.4 ne le
   * voyait — ils regardent la géométrie et le contraste, jamais l'identité.
   */
  it("le titre d'un AUTRE livre est refusé, avec les deux titres dans le message", () => {
    const violations = checkCoverIdentity(face("Guide de test", "Camille Verne"), identite);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(8);
    expect(violations[0]?.layer).toBe("front.title");
    expect(violations[0]?.message).toContain("Guide de test");
    expect(violations[0]?.message).toContain("Sauvegarder ses fichiers");
  });

  it("un nom de plume qui n'est pas celui du livre est refusé", () => {
    const violations = checkCoverIdentity(
      face("Sauvegarder ses fichiers", "Jean Dupont"),
      identite,
    );
    expect(violations).toHaveLength(1);
    expect(violations[0]?.layer).toBe("front.author");
  });

  it("TOLÈRE la casse, les accents, l'apostrophe courbe et l'espace fine", () => {
    const accentue = {
      title: "L'art d'archiver — méthode",
      penName: "Élodie Sénéchal",
    };
    const pose = face("L’ART D’ARCHIVER — METHODE", "elodie senechal");
    expect(checkCoverIdentity(pose, accentue)).toEqual([]);
  });

  it("TOLÈRE le sous-titre posé dans sa propre couche : le titre seul suffit", () => {
    expect(checkCoverIdentity(face("Sauvegarder ses fichiers", "Camille Verne"), identite)).toEqual(
      [],
    );
    // …et le titre fusionné avec son sous-titre passe tout autant.
    expect(
      checkCoverIdentity(face("Sauvegarder ses fichiers et le prouver", "Camille Verne"), identite),
    ).toEqual([]);
  });

  it("TOLÈRE « par » devant la signature, et les capitales d'usage", () => {
    expect(
      checkCoverIdentity(face("Sauvegarder ses fichiers", "par CAMILLE VERNE"), identite),
    ).toEqual([]);
  });

  it("REFUSE un préfixe trop court — « Le » n'est pas un titre", () => {
    const violations = checkCoverIdentity(face("Sauvegarder", "Camille Verne"), {
      title: "Sauvegarder ses fichiers, restaurer sans peur et dormir tranquille",
      penName: "Camille Verne",
    });
    expect(violations[0]?.invariant).toBe(8);
  });

  it("une face avant SANS titre ou SANS auteur est une violation, pas un silence", () => {
    const sansAuteur = [bloc({ layer: "front.title", panel: "front", content: identite.title })];
    expect(checkCoverIdentity(sansAuteur, identite)).toHaveLength(1);
    const sansTitre = [bloc({ layer: "front.author", panel: "front", content: identite.penName })];
    expect(checkCoverIdentity(sansTitre, identite)).toHaveLength(1);
    expect(checkCoverIdentity([], identite)).toHaveLength(2);
  });

  it("l'identité NON FOURNIE est elle-même une violation — un contrôle non branché ne protège rien", () => {
    const violations = checkCoverIdentity(face("Guide de test", "Camille Verne"), undefined);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.invariant).toBe(8);
    expect(violations[0]?.message).toContain("bookIdentity");
  });

  it("runCoverInvariants fait tomber la composition entière sur ce seul défaut", async () => {
    const blocs: CoverBlock[] = [
      ...blocsValides,
      bloc({
        layer: "front.author",
        panel: "front",
        content: "Camille Verne",
        rect: { xMm: foldFront + 20, yMm: 180, widthMm: 90, heightMm: 10 },
      }),
    ];
    const style = { fontFamily: "Source Sans 3", textColor: "#f7f5f0" };
    const sansTexte = composeCover(direction, geometry, blocs, style, {
      includeTextLayers: false,
    });
    const entree = {
      geometry,
      blocks: blocs,
      backCover: copie,
      spineText: "Guide de test",
      textColor: "#f7f5f0",
      composedWithoutText: sansTexte,
    };
    // « Guide de test » est bien le titre posé par `blocsValides` : avec la bonne identité,
    // rien à signaler ; avec celle d'un autre livre, la fabrication s'arrête.
    expect(
      await runCoverInvariants({
        ...entree,
        bookIdentity: { title: "Guide de test", penName: "Camille Verne" },
      }),
    ).toEqual([]);
    const violations = await runCoverInvariants({ ...entree, bookIdentity: identite });
    expect(violations.map((violation) => violation.invariant)).toEqual([8]);
  }, 30_000);
});

describe("invariant 7 — non-duplication avec Z3 et le résumé intérieur", () => {
  const accroche = "Et si la prochaine panne ne vous coûtait rien ?";

  it("des textes distincts passent", () => {
    expect(
      checkNonDuplication(accroche, "Une description Amazon différente.", "Un résumé différent."),
    ).toEqual([]);
  });

  it("l'accroche recopiée mot pour mot dans Z3 est refusée — même à la casse près", () => {
    const violations = checkNonDuplication(
      accroche,
      `  ET SI LA PROCHAINE PANNE ne vous coûtait rien ?`,
      undefined,
    );
    expect(violations[0]?.invariant).toBe(7);
  });

  it("l'accroche recopiée du résumé intérieur est refusée", () => {
    expect(checkNonDuplication(accroche, undefined, accroche)[0]?.invariant).toBe(7);
  });
});

describe("avecReplis — une police absente ne doit pas dégrader en monospace", () => {
  it("fait suivre une linéale d'un repli sans empattement", () => {
    // Le défaut vu à l'aperçu : « Source Sans 3 » n'est pas installée, le moteur retombe
    // sur SA police par défaut — un monospace — et le sous-titre d'une couverture de livre
    // prend l'air d'un ticket de caisse.
    const pile = avecReplis("Source Sans 3");
    expect(pile.startsWith("Source Sans 3,")).toBe(true);
    expect(pile).toContain("sans-serif");
    expect(pile).not.toContain("serif,");
  });

  it("fait suivre un serif d'un repli à empattements", () => {
    // La hiérarchie typographique doit survivre à l'absence : un titre serif qui dégrade
    // en linéale perd la distinction titre/courant, qui est tout le propos.
    const pile = avecReplis("Source Serif 4");
    expect(pile.startsWith("Source Serif 4,")).toBe(true);
    expect(pile).toContain("Georgia");
    expect(pile).not.toContain("sans-serif");
  });

  it("garde la police demandée EN TÊTE — le repli n'est qu'un repli", () => {
    // Le jour où la bibliothèque locale de docs/11 §3 arrive, rien ne doit changer ici.
    expect(avecReplis("Playfair Display").split(",")[0]).toBe("Playfair Display");
  });
});
