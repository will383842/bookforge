/**
 * Studio couverture (docs/11 §3-§4) : géométrie dérivée de la table KDP, composition à
 * couches, et LES SEPT INVARIANTS — « un test chacun — dont la zone code-barres, testée
 * par intersection géométrique avec une couche volontairement débordante, et le seuil de
 * pages du texte de dos, testé de part et d'autre du seuil » (docs/16 §1).
 */

import { describe, expect, it } from "vitest";
import {
  backCoverCopySchema,
  coverDirectionSchema,
  type BackCoverCopy,
  type CoverBlock,
  type CoverDirection,
} from "@bookforge/shared";
import { composeCover, generativeBackground, wrapText } from "./compose.js";
import {
  checkBarcodeZone,
  checkHook,
  checkNonDuplication,
  checkSafetyMargins,
  checkSpineText,
  checkWordBudget,
  checkContrastOnRender,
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

  it("80 pages : le texte de dos est exigé — un dos muet est une violation", () => {
    expect(geo80.spineTextAllowed).toBe(true);
    const sansDos = blocsValides.filter((block) => block.panel !== "spine");
    expect(checkSpineText(sansDos, undefined, geo80)[0]?.invariant).toBe(3);
    expect(checkSpineText(blocsValides, "Guide de test", geo80)).toEqual([]);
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
