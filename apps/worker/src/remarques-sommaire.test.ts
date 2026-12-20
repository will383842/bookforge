/**
 * 3.5-b — les remarques sur le sommaire et la promesse, et les noms d'inspiration (fonctions pures).
 */

import { describe, expect, it } from "vitest";
import type { Remarque } from "@bookforge/shared";
import { controleInspiration } from "@bookforge/shared";
import {
  MESSAGE_INSPIRATION,
  nomsInterditsDuLivre,
  refusInspiration,
  remarquesPour,
} from "./remarques";

const r = (id: string, cible: Remarque["cible"], texte: string): Remarque => ({
  id,
  cible,
  ...(cible === "chapitre" ? { chapitre: 1 } : {}),
  texte,
  le: "2026-12-20T00:00:00.000Z",
});

describe("routage : les clés réelles du plan (A1:candidat:N)", () => {
  const promesse = r("p", "promesse", "PROMESSE");
  const sommaire = r("s", "sommaire", "SOMMAIRE");
  const toutes = [promesse, sommaire];

  it("les trois A1 reçoivent la promesse ET le sommaire", () => {
    for (const cle of ["A1:candidat:1", "A1:candidat:2", "A1:candidat:3"]) {
      expect(remarquesPour(cle, toutes), cle).toEqual(["PROMESSE", "SOMMAIRE"]);
    }
  });

  it("A2, A3, A4 reçoivent le sommaire seul ; S5 la promesse seule", () => {
    for (const cle of ["A2", "A3", "A4"])
      expect(remarquesPour(cle, toutes), cle).toEqual(["SOMMAIRE"]);
    expect(remarquesPour("S5", toutes)).toEqual(["PROMESSE"]);
  });

  it("A5, E1, R1 à R6 n'en reçoivent aucune : la recherche n'est pas refaite", () => {
    for (const cle of ["A5", "E1", "R1", "R2", "R3", "R4", "R5", "R6"]) {
      expect(remarquesPour(cle, toutes), cle).toEqual([]);
    }
  });
});

describe("noms d'inspiration interdits dans une remarque", () => {
  const livre = {
    launchBrief: {
      style: { cle: "x", livreModele: { titre: "Atomic Habits", auteur: "James Clear" } },
    },
    narration: { inspiredBy: "à la manière de Marc Dupont" },
  };

  it("réunit le livre modèle (titre et auteur) et la référence du profil", () => {
    expect(nomsInterditsDuLivre(livre)).toEqual([
      "Atomic Habits",
      "James Clear",
      "à la manière de Marc Dupont",
      // PR 47, point 9 : la suite de mots à majuscule de la référence s'ajoute (aucune fausse
      // alerte : les noms du livre modèle, eux, ne sont pas redécoupés).
      "Marc Dupont",
    ]);
  });

  it("un bref absent, illisible ou sans livre modèle ne donne aucun nom et ne lève pas", () => {
    expect(nomsInterditsDuLivre({ launchBrief: null, narration: null })).toEqual([]);
    expect(nomsInterditsDuLivre({ launchBrief: "n'importe quoi", narration: undefined })).toEqual(
      [],
    );
    expect(
      nomsInterditsDuLivre({
        launchBrief: { style: { cle: "x" } },
        narration: { inspiredBy: null },
      }),
    ).toEqual([]);
  });

  it("refuse une remarque qui cite un nom, avec la phrase exacte", () => {
    expect(refusInspiration("Écris comme James Clear.", livre)).toBe(MESSAGE_INSPIRATION);
    expect(MESSAGE_INSPIRATION).toBe(
      "Cette remarque cite un auteur ou un livre qui ne doit pas apparaître dans ton livre. Décris plutôt ce que tu veux.",
    );
  });

  it("applique LA règle partagée : accents, casse, mots entiers", () => {
    const noms = nomsInterditsDuLivre(livre);
    for (const texte of ["comme JAMES CLEAR", "un style à la Atomic habits", "James  Clear."]) {
      expect(controleInspiration("x", texte, noms).etat).toBe("echec");
      expect(refusInspiration(texte, livre), texte).toBe(MESSAGE_INSPIRATION);
    }
    // mot entier : « Clearly » ne contient pas « Clear » comme mot
    expect(
      refusInspiration("Sois clearly plus direct.", {
        launchBrief: { style: { cle: "x", livreModele: { titre: "Clear", auteur: "Z Z" } } },
      }),
    ).toBeUndefined();
  });

  it("PR 47 point 9 : « à la manière de Marc Dupont » dans inspiredBy arrête aussi « Marc Dupont »", () => {
    const profil = { narration: { inspiredBy: "à la manière de Marc Dupont" } };
    expect(refusInspiration("Écris comme Marc Dupont.", profil)).toBe(MESSAGE_INSPIRATION);
    expect(refusInspiration("Un ton à la manière de Marc Dupont.", profil)).toBe(
      MESSAGE_INSPIRATION,
    );
    // Un mot seul ne donne aucune alerte, ni le prénom, ni les mots courants de la phrase.
    expect(refusInspiration("Marc a raison, sois plus direct.", profil)).toBeUndefined();
    expect(refusInspiration("Dupont aurait fait court.", profil)).toBeUndefined();
    expect(refusInspiration("Sois à la manière d'une conversation.", profil)).toBeUndefined();
    // Une référence sans suite de mots à majuscule : seul le texte entier compte.
    expect(refusInspiration("Écris comme Dupont.", { narration: { inspiredBy: "Dupont" } })).toBe(
      MESSAGE_INSPIRATION,
    );
    expect(nomsInterditsDuLivre(profil)).toEqual(["à la manière de Marc Dupont", "Marc Dupont"]);
  });

  it("une remarque sans nom interdit passe", () => {
    expect(refusInspiration("Ouvre sur une scène de cuisine.", livre)).toBeUndefined();
  });
});
