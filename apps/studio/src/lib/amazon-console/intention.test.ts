import { describe, expect, it } from "vitest";
import { choisirAffichage } from "./intention";

const envoi = {
  id: "cmd-1",
  lien: "https://www.amazon.fr/dp/B0ABCDEFGH",
  le: "2026-01-02T10:00:00Z",
};
const traitees = (resultat: "acceptee" | "refusee") => ({
  commandesTraitees: [
    {
      id: "cmd-1",
      resultat,
      raison: resultat === "refusee" ? "Pas prêt." : null,
      le: "2026-01-03T09:00:00Z",
    },
  ],
});

describe("choisirAffichage (rechargement, refus, nouvel essai)", () => {
  it("aucun envoi connu : formulaire", () => {
    expect(choisirAffichage(null, {}).forme).toBe("formulaire");
  });
  it("envoi sans trace du moteur : en attente, formulaire fermé, lien rappelé", () => {
    const a = choisirAffichage(envoi, {});
    expect(a.forme).toBe("resultat");
    expect(a.statut).toEqual({ statut: "en_attente" });
    expect(a.envoi).toEqual(envoi);
  });
  it("acceptée : résultat avec la date, pas de formulaire", () => {
    const a = choisirAffichage(envoi, traitees("acceptee"));
    expect(a.forme).toBe("resultat");
    expect(a.statut).toEqual({ statut: "acceptee", le: "2026-01-03T09:00:00Z" });
  });
  it("refusée : la raison est dite, et le formulaire revient pour un nouvel essai", () => {
    const a = choisirAffichage(envoi, traitees("refusee"));
    expect(a.forme).toBe("refus");
    expect(a.statut).toEqual({ statut: "refusee", raison: "Pas prêt." });
  });
});
