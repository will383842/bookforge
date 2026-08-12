/**
 * TDD — la géométrie de couverture (docs/11 §3 et §4), écrit après une panne de production.
 *
 * Ces épreuves ne sont pas théoriques : elles rejouent les nombres EXACTS d'un run réel du
 * 2026-08-12, où huit réponses d'Opus complètes et justes ont été rejetées d'affilée.
 */

import { describe, expect, it } from "vitest";
import {
  GEOMETRY_TOLERANCE_MM,
  coverDirectionsSchema,
  rectContains,
  rectsOverlap,
  type CoverBlock,
  type RectMm,
} from "./images";

/* ------------------------------------------------------- les chiffres de la production */

/** 6×9 pouces, 54 pages : le format du livre pilote « L'IA pour vendre et prospecter ». */
const SAFE_AREA: RectMm = { xMm: 9.53, yMm: 9.53, widthMm: 295.18, heightMm: 215.89 };

/**
 * Le bloc qui a tout fait échouer, recopié tel quel.
 *
 * `9.53 + 295.18` vaut 304.70999999999997954 en double, et `165.02 + 139.69` vaut
 * 304.71000000000003638. Les deux valent 304,71 mm pour un imprimeur ; ils diffèrent de
 * 5,68 × 10⁻¹⁴ mm pour un `<=`.
 */
const TITRE: RectMm = { xMm: 165.02, yMm: 34, widthMm: 139.69, heightMm: 50 };

describe("confinement d'un rectangle — la panne du 2026-08-12", () => {
  it("ACCEPTE un bloc dont le bord droit coïncide avec celui de la surface sûre", () => {
    // Le dépassement mesuré en production : 57 femtomètres, soit moins qu'un noyau
    // atomique, sur une géométrie exprimée au centième de millimètre. Le refuser a coûté
    // huit appels Opus et cinquante minutes, sur une étape que TOUT livre traverse.
    expect(SAFE_AREA.xMm + SAFE_AREA.widthMm).not.toBe(TITRE.xMm + TITRE.widthMm);
    expect(rectContains(SAFE_AREA, TITRE)).toBe(true);
  });

  it("refuse toujours un bloc qui sort VRAIMENT, d'un dixième de millimètre", () => {
    // La tolérance ne doit pas devenir une permission : un dixième de millimètre est
    // visible à l'impression, et la marge de sécurité KDP existe pour être tenue.
    const debordant: RectMm = { ...TITRE, widthMm: TITRE.widthMm + 0.1 };
    expect(rectContains(SAFE_AREA, debordant)).toBe(false);
  });

  it("garde la tolérance très en dessous du plus petit trait imprimable", () => {
    // Un micron : mille fois plus fin que le centième de millimètre où vit la géométrie,
    // et des millions de fois plus grand que l'erreur de représentation binaire.
    expect(GEOMETRY_TOLERANCE_MM).toBeGreaterThan(1e-12);
    expect(GEOMETRY_TOLERANCE_MM).toBeLessThanOrEqual(1e-3);
  });

  it("reste vrai sur les quatre bords, pas seulement à droite", () => {
    const colleAuxQuatreBords: RectMm = {
      xMm: SAFE_AREA.xMm,
      yMm: SAFE_AREA.yMm,
      widthMm: SAFE_AREA.widthMm,
      heightMm: SAFE_AREA.heightMm,
    };
    expect(rectContains(SAFE_AREA, colleAuxQuatreBords)).toBe(true);
  });
});

describe("recouvrement de deux rectangles — le symétrique du même défaut", () => {
  it("ne voit PAS de recouvrement entre deux rectangles qui se touchent bord à bord", () => {
    // La zone du code-barres est refusée à tout ce qui porte de l'information. Un bloc
    // posé juste au-dessus d'elle la touche sans l'occuper : le déclarer en conflit
    // rejetterait une composition correcte, exactement comme le confinement le faisait.
    const zone: RectMm = { xMm: 165.02, yMm: 194.95, widthMm: 52.71, heightMm: 30.48 };
    const auDessus: RectMm = { xMm: 165.02, yMm: 164.47, widthMm: 52.71, heightMm: 30.48 };
    expect(auDessus.yMm + auDessus.heightMm).toBe(zone.yMm);
    expect(rectsOverlap(auDessus, zone)).toBe(false);
  });

  it("voit toujours un vrai recouvrement d'un dixième de millimètre", () => {
    const zone: RectMm = { xMm: 100, yMm: 100, widthMm: 50, heightMm: 30 };
    const mordant: RectMm = { xMm: 100, yMm: 70.1, widthMm: 50, heightMm: 30 };
    expect(rectsOverlap(mordant, zone)).toBe(true);
  });
});

/* ------------------------------------------ le même cas, à travers le schéma complet */

function direction(nom: string): Record<string, unknown> {
  return {
    name: nom,
    concept: "Une fiche cartonnée posée à plat, vue de trois quarts.",
    symbolique: "La méthode tient sur une fiche : rien à retenir, tout à appliquer.",
    palette: ["#1a1a1a", "#ffffff"],
    titleFont: "Source Serif 4",
    bodyFont: "Inter",
    backgroundBrief: "Fiche au trait sur fond blanc, aucun texte dans l'image.",
    thumbnailArgument: "Le titre reste lisible à 80 px, la fiche se lit comme un bloc.",
    comparablesReference: ["Deep Work"],
    risk: "Une fiche peut passer pour un support scolaire.",
  };
}

function bloc(
  layer: CoverBlock["layer"],
  panel: CoverBlock["panel"],
  kind: CoverBlock["kind"],
  rect: RectMm,
  content?: string,
): Record<string, unknown> {
  return content === undefined
    ? { layer, panel, kind, rect }
    : { layer, panel, kind, rect, content };
}

function compositionDeProduction(): Record<string, unknown> {
  return {
    directions: ["Fiche annotée", "Carnet posé", "Trame sobre", "Bandeau plein"].map(direction),
    recommended: "Fiche annotée",
    recommendationRationale: "Elle tient en vignette et ne promet rien qu'elle ne tienne.",
    geometry: {
      widthMm: 314.24,
      heightMm: 234.95,
      pageWidthMm: 152.4,
      spineMm: 3.09,
      bleedMm: 3.18,
      safetyMm: 6.35,
      spineSafetyMm: 1.59,
      safeArea: SAFE_AREA,
      barcodeZone: { xMm: 100.6, yMm: 194.95, widthMm: 52.71, heightMm: 30.48 },
      spineTextAllowed: false,
    },
    backCover: {
      category: "Business",
      hook: "Votre IA écrit bien. Elle ne vend pas.",
      bullets: ["Douze méthodes prêtes à l'emploi", "Vos mots, pas ceux de la machine"],
      pitch: "Un guide court pour faire écrire l'IA avec votre matière, pas à votre place.",
      proof: { quote: "J'ai arrêté de réécrire ses mails.", attribution: "Une lectrice" },
      bio: "Williams Jullin accompagne des indépendants sur leur prospection.",
      footer: "Axion-IA",
      wordCount: 40,
    },
    blocks: [
      bloc("back.barcode-safe", "back", "reserved", {
        xMm: 100.6,
        yMm: 194.95,
        widthMm: 52.71,
        heightMm: 30.48,
      }),
      bloc(
        "back.hook",
        "back",
        "text",
        { xMm: 9.53, yMm: 20, widthMm: 130, heightMm: 12 },
        "Votre IA écrit bien. Elle ne vend pas.",
      ),
      // LE BLOC DE LA PANNE : son bord droit coïncide avec celui de la surface sûre.
      bloc("front.title", "front", "text", TITRE),
    ],
  };
}

describe("`coverDirectionsSchema` sur la composition réellement rendue en production", () => {
  it("ACCEPTE la composition que huit appels Opus d'affilée n'ont pas réussi à faire passer", () => {
    const resultat = coverDirectionsSchema.safeParse(compositionDeProduction());
    const motifs = resultat.success ? [] : resultat.error.issues.map((souci) => souci.message);
    expect(motifs).toEqual([]);
    expect(resultat.success).toBe(true);
  });

  it("refuse encore un titre qui sort franchement de la surface sûre", () => {
    const composition = compositionDeProduction();
    const blocs = composition.blocks as Record<string, unknown>[];
    const rang = blocs.findIndex((bloc) => bloc.layer === "front.title");
    blocs[rang] = bloc("front.title", "front", "text", {
      ...TITRE,
      widthMm: TITRE.widthMm + 5,
    });
    const resultat = coverDirectionsSchema.safeParse(composition);
    expect(resultat.success).toBe(false);
    // Le SEUL reproche : le débordement. Si l'épreuve visait le mauvais bloc, elle
    // passerait aussi — mais en détruisant l'accroche, et pour une autre raison.
    expect(resultat.error?.issues.map((souci) => souci.message)).toEqual([
      "La couche « front.title » sort de la surface de sécurité.",
    ]);
  });
});
