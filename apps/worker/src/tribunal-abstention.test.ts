/**
 * UNE PASSE QUI SE TAIT ÉCHOUE ; UNE PASSE QUI MOTIVE SON REFUS REND LA MAIN (D-142).
 *
 * Le garde-fou d'origine lisait le NOMBRE d'éditions rendues par une passe W, et faisait
 * échouer l'étape dès qu'il valait zéro. Son motif était juste — une passe qui ne change rien
 * laisse la boucle suivante rejouer les mêmes juges sur le même texte — et son critère ne
 * distinguait pas les deux seuls cas qui comptent.
 *
 * Il a tué la fabrication des liminaires de « Le Second » le 2026-08-16, sur une abstention
 * PARFAITEMENT fondée : le reproche du juge demandait d'insérer un chiffre sourcé absent du
 * texte, et W2 a refusé de l'inventer — ce que le dépôt exige partout ailleurs.
 *
 * `motifsDAbstention` est le point de décision. Ces tests le figent, y compris contre le
 * contournement facile : un `unaddressed` sans raison ne vaut pas une abstention.
 */

import { describe, expect, it } from "vitest";
import { motifsDAbstention } from "./tribunal";

describe("D-142 — motifsDAbstention distingue le silence du refus motivé", () => {
  it("lit `unaddressed` (W1, W2) et rend les raisons", () => {
    // La sortie RÉELLE qui a fait tomber le run, réduite à ce qui compte.
    const sortie = {
      content: "…",
      changes: [],
      unaddressed: [
        {
          chargeQuote: "Vous avez rouvert l'outil trois fois…",
          reason:
            "Corriger ce reproche exige d'insérer un chiffre d'inaction sourcé qui n'existe " +
            "nulle part dans le texte reçu. L'inventer produirait une donnée fictive.",
        },
      ],
    };
    expect(motifsDAbstention(sortie)).toHaveLength(1);
    expect(motifsDAbstention(sortie)[0]).toContain("chiffre d'inaction sourcé");
  });

  it("lit aussi `untouched` (W6), qui dit la même chose sous un autre nom", () => {
    const sortie = {
      untouched: [{ reason: "Tiret d'incise ou trait d'union : demande de lire." }],
    };
    expect(motifsDAbstention(sortie)).toEqual([
      "Tiret d'incise ou trait d'union : demande de lire.",
    ]);
  });

  it("une passe MUETTE ne produit aucune abstention — c'est elle que le garde-fou doit voir", () => {
    expect(motifsDAbstention({ content: "…", changes: [] })).toEqual([]);
    expect(motifsDAbstention({ content: "…", changes: [], unaddressed: [] })).toEqual([]);
  });

  it("une raison VIDE ne vaut pas une abstention — le contournement est fermé", () => {
    // Sans ce refus, rendre `unaddressed: [{reason: ""}]` suffirait à désarmer le contrôle,
    // et l'abstention motivée redeviendrait une abstention tout court.
    expect(motifsDAbstention({ unaddressed: [{ reason: "" }, { reason: "   " }] })).toEqual([]);
    expect(motifsDAbstention({ unaddressed: [{ chargeQuote: "x" }] })).toEqual([]);
  });

  it("ne casse sur aucune sortie mal formée", () => {
    expect(motifsDAbstention(null)).toEqual([]);
    expect(motifsDAbstention(undefined)).toEqual([]);
    expect(motifsDAbstention({ unaddressed: "pas un tableau" })).toEqual([]);
    expect(motifsDAbstention({ unaddressed: [null, 42, "texte"] })).toEqual([]);
  });
});
