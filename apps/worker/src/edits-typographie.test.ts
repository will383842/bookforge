/**
 * L'ANCRE ET LE TEXTE DOIVENT PARLER LA MÊME TYPOGRAPHIE (D-131).
 *
 * D-127 a posé `normaliserTypographie()` dans `upsertPiece()` : tout ce qui est stocké porte
 * désormais l'apostrophe courbe et les insécables françaises. Ce que D-127 n'a pas vu, c'est
 * qu'une ANCRE est un identifiant au même titre qu'une balise `{{lexique:…}}` — elle doit se
 * retrouver au caractère près. Or un modèle à qui l'on demande de citer un passage le RETAPE,
 * avec `'` et une espace ordinaire.
 *
 * Résultat mesuré sur « Le Second », chapitre 5, W2 boucle 2, le 2026-08-16 : deux éditions
 * proposées, deux ancres introuvables, `exigerApplication` lève, la boucle qualité meurt, et
 * le run passe `failed`. Les deux fixtures ci-dessous sont les DEUX divergences réelles,
 * recopiées de la base.
 *
 * Chacun de ces tests échoue sur la version d'avant.
 */

import { describe, expect, it } from "vitest";
import { appliquerEditions, exigerApplication } from "./edits";

/** Une pièce telle que `upsertPiece` la stocke : typographie de D-127 déjà appliquée. */
function pieceNormalisee(content: string) {
  return [
    {
      position: 5,
      kind: "chapitre",
      title: "Quatre revues de pipeline en quatre semaines",
      content,
      wordCount: 40,
      summary: "",
    },
  ];
}

describe("D-131 — l'ancre retapée par le modèle retrouve le texte normalisé", () => {
  it("apostrophe droite contre apostrophe courbe : l'édition s'applique", () => {
    // `l’export` en base (U+2019), `l'export` dans l'ancre. C'est 68 % du volume de
    // corrections de D-127 : sans ce rattrapage, presque aucune ancre ne survit.
    const resultat = appliquerEditions(
      pieceNormalisee("Quelles pièces. Pour la revue du lundi : l’export des affaires."),
      [
        {
          chapterId: "Quatre revues de pipeline en quatre semaines",
          before: "l'export des affaires.",
          after: "l'export des affaires ouvertes.",
        },
      ],
    );

    expect(resultat.rejected).toEqual([]);
    expect(resultat.applied).toBe(1);
    // Le texte posé est normalisé lui aussi : un manuscrit normalisé ne doit pas se retrouver
    // avec une apostrophe droite fraîchement réinjectée.
    expect(resultat.updated[0]?.content).toBe(
      "Quelles pièces. Pour la revue du lundi : l’export des affaires ouvertes.",
    );
  });

  it("espace ordinaire contre insécable devant `:` : l'édition s'applique", () => {
    const resultat = appliquerEditions(
      pieceNormalisee("Trois interdits. Premièrement : aucun chiffre absent des pièces."),
      [
        {
          chapterId: "Quatre revues de pipeline en quatre semaines",
          before: "Premièrement : aucun chiffre absent des pièces.",
          after: "Premièrement : aucun chiffre qui ne figure pas dans les pièces remises.",
        },
      ],
    );

    expect(resultat.rejected).toEqual([]);
    expect(resultat.applied).toBe(1);
    expect(resultat.updated[0]?.content).toContain(
      "Premièrement : aucun chiffre qui ne figure pas",
    );
  });

  it("une ancre RÉELLEMENT fausse reste refusée — le rattrapage ne relâche pas le contrôle", () => {
    // La garantie qui compte : on normalise, on ne compare pas « à peu près ». Une ancre dont
    // les MOTS diffèrent n'a pas cité le texte, et l'édition ancrée existe pour le voir.
    const resultat = appliquerEditions(
      pieceNormalisee("Quelles pièces. Pour la revue du lundi : l’export des affaires."),
      [
        {
          chapterId: "Quatre revues de pipeline en quatre semaines",
          before: "Pour la réunion du mardi : l'export des dossiers.",
          after: "peu importe",
        },
      ],
    );

    expect(resultat.applied).toBe(0);
    expect(resultat.rejected[0]?.reason).toContain("ancre introuvable");
  });

  it("une « correction » purement typographique est un no-op, pas un travail", () => {
    // Le modèle propose de courber une apostrophe que D-127 a déjà courbée. Compter cela
    // comme appliqué ferait passer une passe vide pour une passe utile.
    const resultat = appliquerEditions(pieceNormalisee("Le rapport de l’assistant."), [
      {
        chapterId: "Quatre revues de pipeline en quatre semaines",
        before: "l'assistant.",
        after: "l’assistant.",
      },
    ]);

    expect(resultat.applied).toBe(0);
    expect(resultat.rejected[0]?.reason).toContain("ne change rien");
  });

  it("l'ancre déjà exacte n'est jamais réécrite (l'exact passe avant le normalisé)", () => {
    // Une ancre qui contient une apostrophe DROITE légitime — dans une balise, que D-127 ne
    // touche pas — doit continuer à s'appliquer telle quelle.
    const resultat = appliquerEditions(
      pieceNormalisee("Le {{lexique:l'assistant}} rend son rapport."),
      [
        {
          chapterId: "Quatre revues de pipeline en quatre semaines",
          before: "{{lexique:l'assistant}} rend son rapport.",
          after: "{{lexique:l'assistant}} rend sa note.",
        },
      ],
    );

    expect(resultat.applied).toBe(1);
    expect(resultat.updated[0]?.content).toBe("Le {{lexique:l'assistant}} rend sa note.");
  });
});

describe("D-146 — un lot entièrement SANS EFFET n'est pas une passe qui a échoué", () => {
  const piece = () => [
    {
      position: 5,
      kind: "chapitre",
      title: "Quatre revues, jamais la même",
      content: "Le rapport de l’assistant. Premièrement : rien.",
      wordCount: 8,
      summary: "",
    },
  ];

  it("W6 propose 23 corrections déjà faites par D-127 : la passe rend la main", () => {
    // Le cas RÉEL qui a condamné la branche de « Le Second » : 23 éditions proposées, 23
    // sans effet, zéro ancre absente. W6 n'a pas échoué — il a constaté que
    // `normaliserTypographie()` avait déjà appliqué la part mécanique, ce qui est
    // exactement ce que D-127 voulait.
    const resultat = appliquerEditions(
      piece(),
      Array.from({ length: 23 }, () => ({
        chapterId: "Quatre revues, jamais la même",
        before: "l'assistant.",
        after: "l’assistant.",
      })),
    );

    expect(resultat.applied).toBe(0);
    expect(resultat.rejected).toHaveLength(23);
    expect(resultat.rejected.every((rejet) => rejet.kind === "sans-effet")).toBe(true);
    expect(() => exigerApplication("W6 (typographie)", resultat)).not.toThrow();
  });

  it("mais UN seul vrai défaut au milieu des sans-effet fait toujours échouer", () => {
    // La garantie qui compte : l'assouplissement ne couvre que le no-op. Une ancre citée de
    // mémoire reste une passe qui a travaillé sur un manuscrit qu'elle a reconstruit.
    const resultat = appliquerEditions(piece(), [
      { chapterId: "Quatre revues, jamais la même", before: "l'assistant.", after: "l’assistant." },
      {
        chapterId: "Quatre revues, jamais la même",
        before: "phrase absente",
        after: "peu importe",
      },
    ]);

    expect(resultat.applied).toBe(0);
    expect(resultat.rejected.map((rejet) => rejet.kind).sort()).toEqual([
      "ancre-absente",
      "sans-effet",
    ]);
    expect(() => exigerApplication("W6 (typographie)", resultat)).toThrow(/1 en défaut/);
  });
});
