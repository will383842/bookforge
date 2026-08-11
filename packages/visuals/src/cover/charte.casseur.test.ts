/**
 * RELECTURE ADVERSARIALE — LA CHARTE AXION-IA (demande utilisateur du 2026-08-11).
 *
 * Trois promesses à casser : la VARIÉTÉ (deux livres ne partagent pas leur composition),
 * l'IDENTITÉ (la marque est présente sans écraser la direction), et la SÛRETÉ (aucun
 * accent hors-segment sous un bloc de texte — la preuve de contraste n'admet pas
 * d'exception décorative).
 */

import { describe, expect, it } from "vitest";
import type { CoverBlock, CoverDirection } from "@bookforge/shared";
import {
  ARCHETYPES,
  CHARTE_AXION,
  choisirArchetype,
  empreinte,
  harmoniserDirection,
} from "./charte.js";
import { composeCover, generativeBackground } from "./compose.js";
import { expectedCoverGeometry } from "./geometry.js";

const direction: CoverDirection = {
  name: "Braise contrôlée",
  concept: "Un signal chaud sur un champ profond",
  symbolique: "La maîtrise du feu",
  palette: ["#1c2733", "#e8e2d6", "#d97757"],
  titleFont: "Source Serif 4",
  bodyFont: "Source Sans 3",
  backgroundBrief: "Champ profond, aucune figuration, aucun texte",
  thumbnailArgument: "Le contraste chaud/froid se lit à 80 px",
  comparablesReference: ["Deep Work"],
  risk: "Trop sobre pour un rayon criard",
};

/** 6×9 pouces, 200 pages : la géométrie RÉELLE, calculée par le même code que la production. */
const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 200,
  paper: "white",
});

const blocs: CoverBlock[] = [
  {
    layer: "front.title",
    panel: "front",
    kind: "text",
    content: "L'IA pour vendre",
    fontSizePt: 34,
    rect: { xMm: 146, yMm: 40, widthMm: 100, heightMm: 40 },
  },
  {
    layer: "back.barcode-safe",
    panel: "back",
    kind: "reserved",
    rect: { xMm: 10, yMm: 190, widthMm: 50, heightMm: 30 },
  },
];

describe("variété — deux livres ne partagent pas leur composition", () => {
  it("le choix d'archétype est DÉTERMINISTE : même titre, même archétype, à chaque appel", () => {
    const a = choisirArchetype("L'IA pour vendre et prospecter", "Braise contrôlée");
    const b = choisirArchetype("L'IA pour vendre et prospecter", "Braise contrôlée");
    expect(a).toBe(b);
  });

  it("dix titres distincts couvrent au moins QUATRE archétypes — pas un rayon monotone", () => {
    const titres = [
      "L'IA pour vendre et prospecter",
      "Sauvegarder ses fichiers, et le prouver",
      "Ranger sa vie numérique",
      "Le télétravail sans friction",
      "Écrire pour être lu",
      "La retraite se prépare à trente ans",
      "Cuisiner pour la semaine en deux heures",
      "Parler en public sans notes",
      "Le jardin productif de dix mètres carrés",
      "Négocier son salaire",
    ];
    const vus = new Set(titres.map((t) => choisirArchetype(t, "Braise contrôlée")));
    expect(vus.size).toBeGreaterThanOrEqual(4);
  });

  it("l'empreinte est stable — les golden files et les re-fabrications en dépendent", () => {
    expect(empreinte("BookForge")).toBe(empreinte("BookForge"));
    expect(empreinte("BookForge")).not.toBe(empreinte("bookforge"));
  });

  it("chaque archétype produit un fond DIFFÉRENT des cinq autres", () => {
    const fonds = ARCHETYPES.map((a) => generativeBackground(direction, geometry, a));
    expect(new Set(fonds).size).toBe(ARCHETYPES.length);
  });
});

describe("identité — la marque infléchit sans écraser", () => {
  it("harmoniserDirection tire le pôle sombre vers la brique et le clair vers la crème", () => {
    const h = harmoniserDirection(direction);
    expect(h.palette[0]).not.toBe(direction.palette[0]);
    expect(h.palette[1]).not.toBe(direction.palette[1]);
    // La troisième couleur (texte) n'est PAS touchée : elle appartient au contraste.
    expect(h.palette[2]).toBe(direction.palette[2]);
  });

  it("l'harmonisation mesure la POLARITÉ — une palette claire-d'abord garde son pôle clair clair", () => {
    /**
     * La première couverture réelle (2026-08-11) : I6 a rendu ["#FFFFFF", "#1A1A1A", …] —
     * le clair D'ABORD. L'harmonisation supposait l'ordre sombre→clair : le blanc partait
     * vers la brique, le noir vers la crème, le segment s'effondrait en brun moyen et le
     * contraste mesuré tombait à 1,18:1 sous le titre. La polarité se MESURE en luminance.
     */
    const claireDAbord: CoverDirection = {
      ...direction,
      palette: ["#FFFFFF", "#1A1A1A", "#4D4D4D"],
    };
    const h = harmoniserDirection(claireDAbord);
    const luminance = (hex: string): number => {
      const v = parseInt(hex.slice(1), 16);
      return ((v >> 16) & 255) * 0.2126 + ((v >> 8) & 255) * 0.7152 + (v & 255) * 0.0722;
    };
    // Le pôle clair reste FRANCHEMENT clair, le sombre franchement sombre.
    expect(luminance(h.palette[0]!)).toBeGreaterThan(200);
    expect(luminance(h.palette[1]!)).toBeLessThan(60);
  });

  it("l'inflexion reste MINORITAIRE : la direction domine sa propre couverture", () => {
    /**
     * Le casseur d'origine vérifiait « différent de l'original » — vrai dans les deux sens.
     * Il a laissé passer une inflexion écrite à l'envers : 82 % de marque, et toutes les
     * couvertures en terracotta saturé (J11, note 5,6, 2026-08-11). On mesure désormais la
     * PART : chaque pôle harmonisé reste plus proche de sa couleur d'origine que de la
     * couleur de marque vers laquelle il tire.
     */
    const distance = (x: string, y: string): number => {
      const [a, b] = [parseInt(x.slice(1), 16), parseInt(y.slice(1), 16)];
      return (
        Math.abs(((a >> 16) & 255) - ((b >> 16) & 255)) +
        Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) +
        Math.abs((a & 255) - (b & 255))
      );
    };
    const h = harmoniserDirection(direction);
    expect(distance(h.palette[0]!, direction.palette[0]!)).toBeLessThan(
      distance(h.palette[0]!, CHARTE_AXION.brique),
    );
    expect(distance(h.palette[1]!, direction.palette[1]!)).toBeLessThan(
      distance(h.palette[1]!, CHARTE_AXION.creme),
    );
  });

  it("deux directions différentes restent différentes APRÈS harmonisation — pas d'uniforme", () => {
    const autre: CoverDirection = { ...direction, palette: ["#0b3d2e", "#f2efe6", "#c8a24a"] };
    const h1 = harmoniserDirection(direction);
    const h2 = harmoniserDirection(autre);
    expect(h1.palette[0]).not.toBe(h2.palette[0]);
    expect(h1.palette[1]).not.toBe(h2.palette[1]);
  });

  it("la signature de marque n'apparaît QUE si on la demande — « aucune » est un engagement", () => {
    // docs/10 §1 : au niveau « aucune », le livre ne porte aucune trace de la maison. J11 a
    // refusé une couverture qui en portait une malgré ce réglage (note 4,7, 2026-08-11).
    const sans = composeCover(direction, geometry, blocs, {
      fontFamily: "Source Sans 3",
      textColor: "#f7f5f0",
    });
    expect(sans.svg).not.toContain(CHARTE_AXION.terracotta);

    const { svg } = composeCover(
      direction,
      geometry,
      blocs,
      { fontFamily: "Source Sans 3", textColor: "#f7f5f0" },
      { signatureDeMarque: true },
    );
    expect(svg).toContain(CHARTE_AXION.terracotta);
    expect(svg).toContain(`id="layer:brand"`);
  });
});

describe("sûreté — aucun accent hors-segment sous un texte", () => {
  it("un bloc de texte qui couvre l'emplacement de la pastille la fait DISPARAÎTRE", () => {
    const envahissant: CoverBlock[] = [
      ...blocs,
      {
        layer: "back.hook",
        panel: "back",
        kind: "text",
        content: "Une accroche qui prend toute la page",
        fontSizePt: 16,
        // Couvre tout le bas du document déplié : pieds de dos ET de 4e compris.
        rect: { xMm: 0, yMm: geometry.heightMm - 30, widthMm: geometry.widthMm, heightMm: 30 },
      },
    ];
    const { svg } = composeCover(
      direction,
      geometry,
      envahissant,
      { fontFamily: "Source Sans 3", textColor: "#f7f5f0" },
      { signatureDeMarque: true },
    );
    // La signature cède TOUJOURS la place à la lisibilité.
    expect(svg).not.toContain(CHARTE_AXION.terracotta);
  });

  it("chaque archétype rend un fond déterministe au caractère près", () => {
    for (const archetype of ARCHETYPES) {
      const a = generativeBackground(direction, geometry, archetype);
      const b = generativeBackground(direction, geometry, archetype);
      expect(a, archetype).toBe(b);
    }
  });
});
