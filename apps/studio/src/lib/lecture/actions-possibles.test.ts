import { describe, expect, it } from "vitest";
import { actionsPossibles, toucheChoisitBloc } from "./actions-possibles";

describe("actionsPossibles (points 2 et 4)", () => {
  it("libre et en ligne : tout est permis", () => {
    expect(actionsPossibles({ enLigne: true, depuisCache: false, phase: "libre" })).toEqual({
      possible: true,
      raison: null,
    });
  });
  it("donnée ancienne : rien n'est permis, avec la raison dite", () => {
    const r = actionsPossibles({ enLigne: true, depuisCache: true, phase: "libre" });
    expect(r.possible).toBe(false);
    expect(r.raison).toBe("Donnée ancienne : tu peux lire, pas répondre.");
  });
  it("hors ligne : rien n'est permis, avec la raison dite", () => {
    const r = actionsPossibles({ enLigne: false, depuisCache: false, phase: "libre" });
    expect(r).toEqual({ possible: false, raison: "Pas d'internet. Tu peux lire, pas répondre." });
  });
  it("pendant l'envoi seulement, on verrouille (anti double clic)", () => {
    expect(actionsPossibles({ enLigne: true, depuisCache: false, phase: "envoi" }).possible).toBe(
      false,
    );
  });
  it("une commande en attente de prise en compte ne bloque PAS les suivantes", () => {
    expect(actionsPossibles({ enLigne: true, depuisCache: false, phase: "attente" })).toEqual({
      possible: true,
      raison: null,
    });
  });
  it.each(["acceptee", "refusee", "perimee"] as const)("phase %s : permis", (phase) => {
    expect(actionsPossibles({ enLigne: true, depuisCache: false, phase }).possible).toBe(true);
  });
});

describe("toucheChoisitBloc (point 3)", () => {
  it("Entrée choisit le bloc", () => {
    expect(toucheChoisitBloc("Enter", false)).toBe(true);
  });
  it("sur un lien, Entrée et Espace restent au navigateur", () => {
    expect(toucheChoisitBloc("Enter", true)).toBe(false);
    expect(toucheChoisitBloc(" ", true)).toBe(false);
  });
  it("Espace hors lien et les autres touches ne choisissent rien", () => {
    expect(toucheChoisitBloc(" ", false)).toBe(false);
    expect(toucheChoisitBloc("a", false)).toBe(false);
  });
});
