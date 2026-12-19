import { describe, expect, it } from "vitest";
import { analyserFiche } from "./fiche";
import { phraseElements, phraseLimite, phraseStatut } from "./vue";

const f = (t: string) => analyserFiche(t).champs;

describe("phraseLimite", () => {
  it("limite confirmée : « 12 caractères sur 200 »", () => {
    const [t] = f("## Titre\nBonjour\n");
    expect(phraseLimite(t!)).toEqual({ texte: "7 caractères sur 200", ton: "normal" });
  });
  it("au singulier", () => {
    const [t] = f("## Titre\nx\n");
    expect(phraseLimite(t!).texte).toBe("1 caractère sur 200");
  });
  it("dépassement : dit de combien", () => {
    const [t] = f(`## Titre\n${"x".repeat(205)}\n`);
    expect(phraseLimite(t!)).toEqual({
      texte: "205 caractères sur 200 : 5 de trop, Amazon coupera la fin",
      ton: "alerte",
    });
  });
  it("limite non confirmée : « à confirmer », et le nombre de caractères reste donné", () => {
    const [a] = f("## Description\nUn texte\n");
    expect(phraseLimite(a!)).toEqual({ texte: "8 caractères · limite à confirmer", ton: "normal" });
  });
});

describe("phraseElements", () => {
  it("compte les mots-clés trouvés sur 7", () => {
    const k = f("## Mots-clés\n- a\n- b\n- c\n")[0]!;
    expect(phraseElements(k)).toEqual({
      texte: "3 mots-clés sur 7 : il en manque 4",
      ton: "alerte",
    });
  });
  it("7 sur 7 : tout va bien", () => {
    const k = f("## Mots-clés\n- a\n- b\n- c\n- d\n- e\n- f\n- g\n")[0]!;
    expect(phraseElements(k)).toEqual({ texte: "7 mots-clés sur 7", ton: "normal" });
  });
  it("trop de catégories", () => {
    const c = f("## Catégories\n- a\n- b\n- c\n- d\n")[0]!;
    expect(phraseElements(c)).toEqual({ texte: "4 catégories sur 3 : 1 de trop", ton: "alerte" });
  });
  it("champ sans éléments : rien", () => {
    expect(phraseElements(f("## Titre\nT\n")[0]!)).toBeNull();
  });
});

describe("phraseStatut", () => {
  it("attente, accord, refus : jamais « c'est fait » avant la prise en compte", () => {
    expect(phraseStatut({ statut: "en_attente" })).toBe("En attente de prise en compte.");
    expect(phraseStatut({ statut: "acceptee", le: "" })).toBe(
      "Prise en compte : ta publication est notée.",
    );
    expect(phraseStatut({ statut: "refusee", raison: "Livre pas terminé." })).toBe(
      "Refusée : Livre pas terminé.",
    );
  });
});
