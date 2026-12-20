import { describe, expect, it } from "vitest";
import { statutCommande } from "./etat-commande";

describe("statutCommande", () => {
  it("absente tant que le moteur ne l'a pas prise en compte", () => {
    expect(statutCommande({}, "cmd-1")).toEqual({ statut: "en_attente" });
    expect(statutCommande({ commandesTraitees: [] }, "cmd-1")).toEqual({ statut: "en_attente" });
    expect(statutCommande(null, "cmd-1")).toEqual({ statut: "en_attente" });
  });

  it("acceptée", () => {
    const e = {
      commandesTraitees: [
        { id: "cmd-1", resultat: "acceptee", raison: null, le: "2026-01-02T10:00:00Z" },
      ],
    };
    expect(statutCommande(e, "cmd-1")).toEqual({ statut: "acceptee", le: "2026-01-02T10:00:00Z" });
  });

  it("refusée avec sa raison", () => {
    const e = {
      commandesTraitees: [
        {
          id: "cmd-1",
          resultat: "refusee",
          raison: "Livre pas terminé.",
          le: "2026-01-02T10:00:00Z",
        },
      ],
    };
    expect(statutCommande(e, "cmd-1")).toEqual({ statut: "refusee", raison: "Livre pas terminé." });
  });

  it("une entrée mal formée ou d'une autre commande est ignorée", () => {
    const e = {
      commandesTraitees: [
        { id: "cmd-2", resultat: "acceptee" },
        "x",
        { id: "cmd-1", resultat: "bizarre" },
      ],
    };
    expect(statutCommande(e, "cmd-1")).toEqual({ statut: "en_attente" });
  });

  it("un refus sans raison n'affiche pas de texte technique", () => {
    const e = {
      commandesTraitees: [
        { id: "cmd-1", resultat: "refusee", raison: null, le: "2026-01-02T10:00:00Z" },
      ],
    };
    const r = statutCommande(e, "cmd-1");
    expect(r.statut).toBe("refusee");
    if (r.statut === "refusee") expect(r.raison).toBe("Le moteur a refusé, sans dire pourquoi.");
  });
});
