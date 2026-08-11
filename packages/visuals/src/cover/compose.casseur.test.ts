/**
 * RELECTURE ADVERSARIALE — LA COMPOSITION DE COUVERTURE (docs/17 §5, rôle « casseur »).
 *
 * Attaques sur la mécanique PURE : `wrapText` (mots interminables, largeurs minuscules,
 * corps énormes), l'échappement XML des contenus I6 (qui viennent d'un modèle), la
 * rotation du dos, le viewBox de la face avant, les couches réservées et vides.
 */

import { describe, expect, it } from "vitest";
import { coverDirectionSchema, type CoverBlock, type CoverDirection } from "@bookforge/shared";
import { composeCover, generativeBackground, PT_TO_MM, wrapText } from "./compose.js";
import { expectedCoverGeometry } from "./geometry.js";

/* ------------------------------------------------------------------ fixtures */

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 300,
  paper: "white",
});

const direction: CoverDirection = coverDirectionSchema.parse({
  name: "Sobre",
  concept: "Un aplat calme.",
  symbolique: "La méthode avant le bruit.",
  palette: ["#10243e", "#f2ede4", "#c25b3a"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Dégradé sombre vers clair, aucune lettre.",
  thumbnailArgument: "Un seul contraste fort, lisible à 80 px.",
  comparablesReference: ["Deep Work"],
  risk: "Peut sembler austère.",
});

const STYLE = { fontFamily: "Source Sans 3", textColor: "#f2ede4" };

function bloc(surcharges: Partial<CoverBlock> & Pick<CoverBlock, "layer" | "panel">): CoverBlock {
  return {
    kind: "text",
    content: "Contenu.",
    rect: { xMm: 20, yMm: 30, widthMm: 100, heightMm: 40 },
    ...surcharges,
  } as CoverBlock;
}

/* ==================================================================== wrapText */

describe("wrapText — mots interminables, largeurs minuscules, corps énormes", () => {
  it("découpe nominale : trois mots courts sur une largeur de trois caractères", () => {
    // 10 pt → caractère estimé à 10 × 0,3528 × 0,52 ≈ 1,835 mm ; 6 mm ≈ 3 caractères.
    expect(wrapText("aa bb cc", 6, 10)).toEqual(["aa", "bb", "cc"]);
  });

  it("un mot PLUS LONG que la ligne n'est jamais coupé : il déborde en une seule ligne (limite assumée du découpage naïf)", () => {
    const lignes = wrapText("anticonstitutionnellement", 5, 12);
    expect(lignes).toEqual(["anticonstitutionnellement"]);
  });

  it("largeur minuscule (0,1 mm) : un mot par ligne, jamais de boucle infinie ni de ligne vide", () => {
    const lignes = wrapText("un deux trois quatre", 0.1, 11);
    expect(lignes).toEqual(["un", "deux", "trois", "quatre"]);
    expect(lignes.every((ligne) => ligne.length > 0)).toBe(true);
  });

  it("corps énorme (200 pt) sur bloc normal : même comportement qu'une largeur minuscule", () => {
    expect(wrapText("gros titre choc", 100, 200)).toEqual(["gros", "titre", "choc"]);
  });

  it("les sauts de ligne du contenu sont respectés : deux paragraphes ne fusionnent pas", () => {
    expect(wrapText("ligne une\nligne deux", 200, 10)).toEqual(["ligne une", "ligne deux"]);
  });

  it("contenu fait d'espaces et de sauts de ligne : AUCUNE ligne, pas de ligne fantôme", () => {
    expect(wrapText("  \n \t \n", 100, 11)).toEqual([]);
  });

  it("PROPRIÉTÉ : aucune ligne multi-mots ne dépasse la capacité estimée", () => {
    const texte =
      "la sauvegarde est une habitude quotidienne pas un projet annuel et chaque copie compte";
    const largeurMm = 40;
    const corpsPt = 11;
    const capacite = Math.max(1, Math.floor(largeurMm / (corpsPt * PT_TO_MM * 0.52)));
    for (const ligne of wrapText(texte, largeurMm, corpsPt)) {
      if (ligne.includes(" ")) {
        expect(ligne.length, ligne).toBeLessThanOrEqual(capacite);
      }
    }
  });

  it("espaces multiples entre mots : ni mot vide ni double espace dans les lignes", () => {
    const lignes = wrapText("un    deux \t trois", 200, 10);
    expect(lignes).toEqual(["un deux trois"]);
  });
});

/* ================================================================= composeCover */

describe("composeCover — échappement, panneaux, rotation du dos, frontViewBox", () => {
  it("le contenu hostile d'I6 ne s'échappe JAMAIS du nœud texte", () => {
    const composed = composeCover(
      direction,
      geometry,
      [bloc({ layer: "front.title", panel: "front", content: `Titre <img src=x> & "fin"` })],
      STYLE,
    );
    expect(composed.svg).not.toContain("<img");
    expect(composed.svg).toContain("&lt;img src=x&gt; &amp; &quot;fin&quot;");
  });

  it("une police avec guillemets ne casse pas l'attribut font-family du document", () => {
    const composed = composeCover(direction, geometry, [], {
      ...STYLE,
      fontFamily: `Arial"; onload="x`,
    });
    // La police demandée est désormais suivie d'un repli générique (`avecReplis`) : ce qui
    // est contractuel ici, c'est que les guillemets soient ÉCHAPPÉS — donc qu'ils ne
    // referment pas l'attribut et n'ouvrent pas un gestionnaire d'événement.
    expect(composed.svg).toContain(`font-family="Arial&quot;; onload=&quot;x,`);
    expect(composed.svg).not.toContain(`onload="x"`);
  });

  it("le texte du dos est pivoté de 90° et centré sur SON bloc — pas sur le document", () => {
    const rect = { xMm: 157.5, yMm: 40, widthMm: 12, heightMm: 150 };
    const composed = composeCover(
      direction,
      geometry,
      [bloc({ layer: "spine.title", panel: "spine", content: "Titre du dos", rect })],
      STYLE,
    );
    expect(composed.svg).toContain(`transform="translate(${157.5 + 6} ${40 + 75}) rotate(90)"`);
  });

  it("la couche réservée (code-barres) est PRÉSENTE et VIDE — elle réserve, elle ne montre rien", () => {
    const composed = composeCover(
      direction,
      geometry,
      [
        bloc({
          layer: "back.barcode-safe",
          panel: "back",
          kind: "reserved",
          rect: geometry.barcodeZone,
        }),
      ],
      STYLE,
    );
    expect(composed.svg).toContain(`<g id="layer:back.barcode-safe" data-panel="back"></g>`);
  });

  it("un bloc texte au contenu vide devient une couche vide, pas un <text> fantôme", () => {
    const composed = composeCover(
      direction,
      geometry,
      [bloc({ layer: "front.subtitle", panel: "front", content: "   " })],
      STYLE,
    );
    expect(composed.svg).toContain(`<g id="layer:front.subtitle" data-panel="front"></g>`);
    expect(composed.svg).not.toContain("<text");
  });

  it("includeTextLayers:false : AUCUN texte rendu — la pièce des invariants de contraste", () => {
    const composed = composeCover(
      direction,
      geometry,
      [
        bloc({ layer: "front.title", panel: "front", content: "Titre" }),
        bloc({ layer: "back.hook", panel: "back", content: "Accroche" }),
      ],
      STYLE,
      { includeTextLayers: false },
    );
    expect(composed.svg).not.toContain("<text");
    // Le fond, lui, est toujours là.
    expect(composed.svg).toContain(`id="layer:background"`);
  });

  it("frontViewBox : la face avant HORS fond perdu, recalculée à la main", () => {
    const composed = composeCover(direction, geometry, [], STYLE);
    expect(composed.frontViewBox.xMm).toBeCloseTo(
      geometry.bleedMm + geometry.pageWidthMm + geometry.spineMm,
      10,
    );
    expect(composed.frontViewBox.yMm).toBeCloseTo(geometry.bleedMm, 10);
    expect(composed.frontViewBox.widthMm).toBeCloseTo(geometry.pageWidthMm, 10);
    expect(composed.frontViewBox.heightMm).toBeCloseTo(
      geometry.heightMm - 2 * geometry.bleedMm,
      10,
    );
    // Le bord droit du viewBox retombe sur la coupe droite du livre fini, au jeu près des
    // arrondis indépendants du pont pouces→mm (chaque cote arrondie à 0,01 mm : dérive
    // maximale observée 0,02 mm — trente fois sous la tolérance géométrique de 0,5 mm).
    expect(
      Math.abs(
        composed.frontViewBox.xMm +
          composed.frontViewBox.widthMm -
          (geometry.widthMm - geometry.bleedMm),
      ),
    ).toBeLessThanOrEqual(0.02);
  });

  it("le fond génératif couvre TOUT le document, dégradé aux couleurs de la direction", () => {
    /**
     * Le champ PART de la première couleur de la direction et reste dans son voisinage :
     * il ne traverse plus tout l'écart jusqu'à la seconde. Un dégradé de bord à bord
     * transformait un fond blanc en gris moyen, et J11 l'a relevé mot pour mot — « gris
     * clair uniforme (~#E2E2E2) et non le blanc #FFFFFF de la charte » (2026-08-11). On
     * épingle donc le point de DÉPART, jamais des mélanges intermédiaires : ce sont eux
     * qu'un réglage de nuance doit pouvoir bouger sans casser un test.
     */
    const fond = generativeBackground(direction, geometry);
    expect(fond).toContain(`width="${geometry.widthMm}" height="${geometry.heightMm}"`);
    expect(fond).toContain(`stop-color="#10243e"`);
    // Trois arrêts, tous dans le segment de la direction (le casseur de segment le vérifie).
    expect((fond.match(/stop-color=/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("le fond génératif est DÉTERMINISTE — même direction, même géométrie, même chaîne", () => {
    expect(generativeBackground(direction, geometry)).toBe(
      generativeBackground(direction, geometry),
    );
  });

  it("une couleur de texte hors format (#fff, rouge) est refusée à la frontière", () => {
    expect(() =>
      composeCover(direction, geometry, [], { fontFamily: "Arial", textColor: "#fff" }),
    ).toThrowError();
    expect(() =>
      composeCover(direction, geometry, [], { fontFamily: "", textColor: "#ffffff" }),
    ).toThrowError();
  });

  it("chaque bloc I6 rend SA couche nommée avec SON panneau", () => {
    const composed = composeCover(
      direction,
      geometry,
      [
        bloc({ layer: "back.hook", panel: "back", content: "Accroche" }),
        bloc({ layer: "front.title", panel: "front", content: "Titre" }),
      ],
      STYLE,
    );
    expect(composed.svg).toContain(`<g id="layer:back.hook" data-panel="back">`);
    expect(composed.svg).toContain(`<g id="layer:front.title" data-panel="front">`);
  });
});
