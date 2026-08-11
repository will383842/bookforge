/**
 * RELECTURE ADVERSARIALE — LA MISE EN PAGE (2026-08-11).
 *
 * Ce module existe parce que le modèle plaçait mal. Les promesses à casser sont donc
 * exactement celles qu'il ne tenait pas : rester DANS la surface de sécurité, ne jamais
 * couvrir la zone du code-barres, et distribuer la hauteur au lieu d'entasser en haut.
 */

import { describe, expect, it } from "vitest";
import { ARCHETYPES } from "./charte.js";
import { expectedCoverGeometry } from "./geometry.js";
import { disposerBlocs, type ContenusCouverture } from "./mise-en-page.js";

const { geometry } = expectedCoverGeometry({
  trimWidthIn: 6,
  trimHeightIn: 9,
  pageCount: 120,
  paper: "white",
});

const contenus: ContenusCouverture = {
  title: "L'IA pour vendre et prospecter",
  subtitle: "Le guide pratique : 12 méthodes concrètes pour trouver des clients",
  authorName: "Camille Roy",
  banner: "Une méthode par fiche",
  back: {
    category: "Vente · Intelligence artificielle",
    hook: "Vos clients existent déjà. Vous ne leur avez simplement jamais écrit.",
    pitch:
      "Ce guide montre, cas réels à l'appui, comment un assistant transforme une liste dormante en rendez-vous pris.",
    bullets: ["Construire sa liste", "Écrire le premier contact", "Relancer sans harceler"],
    comparables: "Pour les lecteurs de Vendre à l'ère de l'IA",
    proof: "« Trois rendez-vous la première semaine. » — une lectrice",
    bio: "Camille Roy accompagne des indépendants depuis dix ans.",
    footer: "Axion-IA · axion-ia.com",
  },
};

const dedans = (r: { xMm: number; yMm: number; widthMm: number; heightMm: number }): boolean => {
  const { bleedMm, safetyMm, widthMm, heightMm } = geometry;
  return (
    r.xMm >= bleedMm + safetyMm - 0.01 &&
    r.yMm >= bleedMm + safetyMm - 0.01 &&
    r.xMm + r.widthMm <= widthMm - bleedMm - safetyMm + 0.01 &&
    r.yMm + r.heightMm <= heightMm - bleedMm - safetyMm + 0.01
  );
};

describe("mise en page — ce que le modèle n'arrivait pas à tenir", () => {
  it("AUCUN bloc ne sort de la surface de sécurité, pour les six archétypes", () => {
    for (const archetype of ARCHETYPES) {
      for (const bloc of disposerBlocs(geometry, archetype, contenus)) {
        // La zone du code-barres est fournie par la géométrie : elle a ses propres règles.
        if (bloc.layer === "back.barcode-safe") continue;
        expect(dedans(bloc.rect), `${archetype} / ${bloc.layer}`).toBe(true);
      }
    }
  });

  it("aucun bloc de TEXTE ne recouvre la zone du code-barres", () => {
    const zone = geometry.barcodeZone;
    for (const archetype of ARCHETYPES) {
      for (const bloc of disposerBlocs(geometry, archetype, contenus)) {
        if (bloc.kind !== "text") continue;
        const disjoint =
          bloc.rect.xMm + bloc.rect.widthMm <= zone.xMm ||
          zone.xMm + zone.widthMm <= bloc.rect.xMm ||
          bloc.rect.yMm + bloc.rect.heightMm <= zone.yMm ||
          zone.yMm + zone.heightMm <= bloc.rect.yMm;
        expect(disjoint, `${archetype} / ${bloc.layer}`).toBe(true);
      }
    }
  });

  it("la face avant n'a pas de BANDE MORTE — le défaut de la première couverture réelle", () => {
    /**
     * La couverture acceptée le 2026-08-11 tenait ses marges et son contraste, et laissait
     * un tiers de la face vide : personne ne mesurait l'équilibre. Ici : aucun intervalle
     * vertical libre de plus de 24 % de la hauteur utile entre deux blocs de la face — seuil
     * resserré après avoir REGARDÉ la deuxième couverture réelle : à 30 %, le trou se voyait
     * encore.
     */
    const utileY = geometry.bleedMm + geometry.safetyMm;
    const utileH = geometry.heightMm - 2 * utileY;
    for (const archetype of ARCHETYPES) {
      const avant = disposerBlocs(geometry, archetype, contenus)
        .filter((b) => b.panel === "front" && b.kind === "text")
        .map((b) => b.rect)
        .sort((a, b) => a.yMm - b.yMm);
      expect(avant.length, archetype).toBeGreaterThanOrEqual(3);
      let precedent = utileY;
      for (const r of avant) {
        expect((r.yMm - precedent) / utileH, `${archetype} : trou avant ${r.yMm}`).toBeLessThan(
          0.24,
        );
        precedent = r.yMm + r.heightMm;
      }
      // Et le pied ne bâille pas non plus.
      expect((utileY + utileH - precedent) / utileH, `${archetype} : pied`).toBeLessThan(0.24);
    }
  });

  it("un contenu VIDE ne crée pas de bloc fantôme", () => {
    const maigre: ContenusCouverture = {
      title: "Titre",
      authorName: "Auteur",
      back: {},
    };
    const blocs = disposerBlocs(geometry, "socle-or", maigre);
    expect(blocs.some((b) => b.layer === "front.subtitle")).toBe(false);
    expect(blocs.some((b) => b.layer === "back.hook")).toBe(false);
    // Le code-barres reste réservé, toujours.
    expect(blocs.some((b) => b.layer === "back.barcode-safe")).toBe(true);
  });

  it("est DÉTERMINISTE — deux appels rendent la même géométrie au centième", () => {
    const a = JSON.stringify(disposerBlocs(geometry, "cadre-editorial", contenus));
    const b = JSON.stringify(disposerBlocs(geometry, "cadre-editorial", contenus));
    expect(a).toBe(b);
  });
});
