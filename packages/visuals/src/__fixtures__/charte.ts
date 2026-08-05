/** Une charte I1 minimale et VALIDE (parsée, pas juste typée) pour les tests du paquet. */

import { artDirectionSchema, type ArtDirection } from "@bookforge/shared";

export function charteDeTest(surcharges: Partial<ArtDirection> = {}): ArtDirection {
  return artDirectionSchema.parse({
    palette: [
      { role: "fond", hex: "#f7f5f0", grayscaleLuminance: 95, usage: "Fond de tous les visuels." },
      { role: "encre", hex: "#1f2430", grayscaleLuminance: 14, usage: "Traits, texte, axes." },
      { role: "accent", hex: "#3d6b9e", grayscaleLuminance: 42, usage: "Série secondaire." },
    ],
    contrastPairs: [{ foreground: "#1f2430", background: "#f7f5f0", ratio: 12.5 }],
    typography: {
      schemaFamily: "Source Sans 3",
      captionFamily: "Source Serif 4",
      licence: "OFL",
      baseSizePt: 11,
      minSizePt: 8,
    },
    diagramStyle: {
      shapeVocabulary: ["rectangle à coins arrondis", "losange"],
      strokeWidthPt: 1.5,
      cornerRadiusPt: 4,
      arrowStyle: "plein",
      maxElements: 7,
      labelMaxWords: 6,
    },
    illustrationStyle: {
      description: "Aplats géométriques sobres.",
      medium: "vectoriel",
      lighting: "plate",
      composition: "centrée",
      forbidden: ["texte", "visages"],
    },
    captionStyle: { position: "sous", prefix: "Figure — ", sentenceCase: true },
    einkRules: ["Deux gris porteurs d'information doivent différer d'au moins 30 points."],
    forbidden: ["ampoules pour dire idée"],
    rationale: "Sobriété lisible pour un guide pratique grand public.",
    ...surcharges,
  });
}
