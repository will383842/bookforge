/**
 * LE COMPTE DE PAGES QUI COMMANDE LE DOS, ET CE QU'UN ÉCART CONDAMNE VRAIMENT.
 *
 * Ce fichier existe à cause d'un livre réel dont la couverture portait un dos de 3,09 mm
 * pour un intérieur de 58 pages qui en réclamait 3,32. Trois chiffres coexistaient pour le
 * même ouvrage : 54 pages dans la composition archivée, 44 estimées au moment du contrôle,
 * 58 réellement imprimées. Le garde-fou comparait donc deux estimations dont aucune ne
 * valait la réalité — et refusait la re-fabrication au motif que la première ne collait pas
 * à la seconde.
 *
 * Deux corrections, deux familles de tests :
 *
 * 1. Le compte RÉEL du PDF fabriqué l'emporte sur l'estimation par les mots. `fabrication.ts`
 *    le faisait déjà pour la gouttière ; la couverture l'ignorait alors que le kit KDP
 *    affirme « dos calculé sur le pageCount réel » (docs/13 §2).
 * 2. Une dérive de COTES n'est pas une composition condamnée : les blocs sont replacés sur
 *    la géométrie réelle. Seul un changement d'AUTORISATION (`spineTextAllowed`) l'est,
 *    parce qu'I6 a écrit ou omis un texte de dos en fonction d'elle.
 */

import { describe, expect, it } from "vitest";
import { comptePagesPrintPourCouverture, decisionDeContenuInvalidee } from "./visuals";
import type { RunContext } from "./context";

/** Un contexte réduit à ce que la fonction lit : la carte des sorties d'étapes. */
function ctx(sorties: Record<string, unknown>): RunContext {
  return { outputs: new Map(Object.entries(sorties)) } as unknown as RunContext;
}

describe("comptePagesPrintPourCouverture — le RÉEL avant l'estimation", () => {
  it("lit le compte mesuré sur le PDF français", () => {
    expect(comptePagesPrintPourCouverture(ctx({ "FABRICATION:fr:print": { pageCount: 58 } }))).toBe(
      58,
    );
  });

  it("préfère le FRANÇAIS quand plusieurs langues ont été fabriquées", () => {
    const sorties = {
      "FABRICATION:en:print": { pageCount: 61 },
      "FABRICATION:fr:print": { pageCount: 58 },
    };
    expect(comptePagesPrintPourCouverture(ctx(sorties))).toBe(58);
  });

  it("se rabat sur une autre langue plutôt que sur rien", () => {
    expect(comptePagesPrintPourCouverture(ctx({ "FABRICATION:en:print": { pageCount: 61 } }))).toBe(
      61,
    );
  });

  it("rend `undefined` quand aucun intérieur n'a encore été fabriqué — le premier passage", () => {
    expect(comptePagesPrintPourCouverture(ctx({}))).toBeUndefined();
    expect(comptePagesPrintPourCouverture(ctx({ "FABRICATION:fr:ebook": { sizeBytes: 12 } }))).toBe(
      undefined,
    );
  });

  it("refuse une valeur qui n'est pas un compte de pages plausible", () => {
    for (const mauvais of [0, -3, 12.5, "58", null, undefined, {}]) {
      expect(
        comptePagesPrintPourCouverture(ctx({ "FABRICATION:fr:print": { pageCount: mauvais } })),
        `pageCount = ${String(mauvais)}`,
      ).toBeUndefined();
    }
  });

  it("ne confond pas l'EPUB avec le print — seul le print pagine", () => {
    const sorties = {
      "FABRICATION:fr:ebook": { pageCount: 999 },
      "FABRICATION:fr:print": { pageCount: 58 },
    };
    expect(comptePagesPrintPourCouverture(ctx(sorties))).toBe(58);
  });
});

describe("decisionDeContenuInvalidee — ce qu'un écart condamne, et ce qu'il ne condamne pas", () => {
  it("une dérive de cotes seule ne condamne RIEN : la mise en page replace les blocs", () => {
    // Le cas réel : 54 pages composées, 58 imprimées. Le dos bouge de 0,23 mm, le texte de
    // dos reste interdit des deux côtés (moins de 100 pages).
    expect(
      decisionDeContenuInvalidee({ spineTextAllowed: false }, { spineTextAllowed: false }),
    ).toBe(false);
  });

  it("un dos devenu imprimable condamne la composition : I6 n'y avait mis aucun texte", () => {
    expect(
      decisionDeContenuInvalidee({ spineTextAllowed: false }, { spineTextAllowed: true }),
    ).toBe(true);
  });

  it("un dos devenu trop mince condamne aussi : le texte composé ne tient plus sur la pliure", () => {
    expect(
      decisionDeContenuInvalidee({ spineTextAllowed: true }, { spineTextAllowed: false }),
    ).toBe(true);
  });

  it("deux gabarits d'accord sur l'autorisation ne posent pas de question", () => {
    expect(decisionDeContenuInvalidee({ spineTextAllowed: true }, { spineTextAllowed: true })).toBe(
      false,
    );
  });
});
