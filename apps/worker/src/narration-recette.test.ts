/**
 * 4a.3-A : la recette d'un profil de narration ne part JAMAIS dans une consigne tant que
 * 4a.3-B ne l'a pas branchée. `narrationPourPrompt` rend le même objet avec ou sans recette.
 */
import { describe, expect, it } from "vitest";
import { narrationPourPrompt } from "./context";

const base = {
  structure: "Une histoire puis une règle.",
  rhythm: "Court.",
  readerRelation: "Vous.",
  devices: ["Un cas"],
  avoids: ["Le jargon"],
  analysisSources: ["Analyses publiques"],
};
const recette = {
  ouverture: "Une affirmation qui contredit le sens commun.",
  moteur: "L'objection la plus forte, démontée.",
  histoiresParChapitre: { min: 0, max: 1 },
  placeDuPrincipe: "Dans la toute première phrase.",
  fin: "Une chute d'une seule phrase.",
};

describe("narrationPourPrompt et la recette (4a.3-A)", () => {
  it("rend le même objet avec ou sans recette", () => {
    const sans = narrationPourPrompt({ name: "P", mechanics: base });
    const avec = narrationPourPrompt({ name: "P", mechanics: { ...base, recette } });
    expect(avec).toEqual(sans);
    expect(JSON.stringify(avec)).not.toContain("recette");
    expect(JSON.stringify(avec)).not.toContain("contredit");
  });
});
