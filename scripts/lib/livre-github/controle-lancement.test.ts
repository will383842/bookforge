import { describe, expect, it } from "vitest";
import { controlerLancement } from "./resume";
import { MESSAGE_BIOGRAPHIE_MANQUE } from "./commun";

const lancer = (surcharge: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    id: "cmd-ctrl-001",
    livre: "livre-ctrl-001",
    type: "lancer",
    titre: "Dormir mieux, pas plus",
    sousTitre: null,
    auteur: "Camille Exemple",
    sujet: "Retrouver un sommeil réparateur sans médicament",
    lecteur: "Des adultes fatigués, curieux",
    typeLivre: "guide",
    style: "conversation",
    histoires: ["Une nuit de février secrète où tout a changé."],
    longueurVisee: 40000,
    formatPapier: "6x9",
    paiement: "credits_api",
    plafondCentimes: 6000,
    biographie: { texte: "Camille écrit des guides.", versionFiche: 2 },
    ...surcharge,
  });

describe("controlerLancement (tâche sans secret)", () => {
  it("une demande valide : résumé avec titre, plafond, empreinte, jamais les histoires", () => {
    const r = controlerLancement(lancer());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resume).toContain("Dormir mieux, pas plus");
    expect(r.resume).toContain("60.00");
    expect(r.resume).toMatch(/[0-9a-f]{12}/);
    expect(r.resume).not.toContain("secrète");
    expect(r.resume).not.toContain("Camille écrit");
  });

  it("sans biographie : refus au message fixe", () => {
    const r = controlerLancement(lancer({ biographie: undefined }));
    expect(r).toEqual({ ok: false, raison: MESSAGE_BIOGRAPHIE_MANQUE });
  });

  it("plafond à 0 ou au-dessus du maximum : refus", () => {
    expect(controlerLancement(lancer({ plafondCentimes: 0 })).ok).toBe(false);
    expect(controlerLancement(lancer({ plafondCentimes: 100_001 })).ok).toBe(false);
  });

  it("une autre commande que lancer : sans objet, ok sans résumé", () => {
    const r = controlerLancement(
      JSON.stringify({ version: 1, id: "c1", livre: "l1", type: "reprendre" }),
    );
    expect(r).toEqual({ ok: true, resume: null });
  });

  it("texte illisible : refus", () => {
    expect(controlerLancement("{pas du json").ok).toBe(false);
  });
});
