import { describe, expect, it } from "vitest";

import { marketStudySchema } from "./strategie";

function sortie(extra: Record<string, unknown>): unknown {
  return {
    sources: [
      {
        url: "https://exemple.org/a",
        title: "Une source",
        consultedOn: "2026-12-01",
        quote: "Un extrait court.",
      },
    ],
    ...extra,
  };
}

describe("S3 : l'alerte d'homonymes ne rend jamais la sortie invalide", () => {
  it("une alerte mal formée (auteur nul, url vide, champ en trop) reste valide", () => {
    const lu = marketStudySchema.safeParse(
      sortie({ homonymes: [{ titre: "x", auteur: null, url: "", annee: 2020 }] }),
    );
    expect(lu.success).toBe(true);
  });

  it("un champ homonymes qui n'est pas une liste est ignoré", () => {
    const lu = marketStudySchema.safeParse(sortie({ homonymes: "n'importe quoi" }));
    expect(lu.success).toBe(true);
    if (lu.success) expect(lu.data.homonymes).toBeUndefined();
  });

  it("une alerte bien formée est gardée", () => {
    const lu = marketStudySchema.parse(
      sortie({ homonymes: [{ titre: "x", auteur: "A", url: "https://exemple.org/x" }] }),
    );
    expect(lu.homonymes).toHaveLength(1);
  });
});
