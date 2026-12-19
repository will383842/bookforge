import { describe, expect, it } from "vitest";
import { dollarsVersCentimes } from "./montants";
import { blocsDeTexte } from "./texte";

describe("dollarsVersCentimes", () => {
  it.each([
    ["60", 6000],
    ["12,50", 1250],
    ["12.5", 1250],
    ["0,07", 7],
    [" 100 ", 10000],
  ])("%j → %j centimes", (saisie, attendu) => {
    expect(dollarsVersCentimes(saisie)).toBe(attendu);
  });
  it.each(["", "abc", "-5", "1,234", "1e3", "12 $", "1 000", "9999999"])(
    "refuse %j sans lever",
    (saisie) => {
      expect(dollarsVersCentimes(saisie)).toBeNull();
    },
  );
  it("ne passe jamais par un flottant : 0,29 vaut 29", () => {
    expect(dollarsVersCentimes("0,29")).toBe(29);
    expect(dollarsVersCentimes("1,15")).toBe(115);
  });
});

describe("blocsDeTexte : un texte de livre reste du texte", () => {
  it("découpe titres, paragraphes et listes", () => {
    expect(blocsDeTexte("# Titre\n\nUn paragraphe.\n\n- un\n- deux")).toEqual([
      { type: "titre", texte: "Titre" },
      { type: "paragraphe", texte: "Un paragraphe." },
      { type: "liste", elements: ["un", "deux"] },
    ]);
  });
  it("garde le HTML hostile comme du texte, sans le toucher", () => {
    const hostile = '<script>alert(1)</script><img src=x onerror="alert(2)">';
    const blocs = blocsDeTexte(hostile);
    expect(blocs).toEqual([{ type: "paragraphe", texte: hostile }]);
  });
  it("garde accents et guillemets au caractère près", () => {
    const t = "« Où est l'été ? » — dit Zoë.";
    expect(blocsDeTexte(t)).toEqual([{ type: "paragraphe", texte: t }]);
  });
  it("un texte vide ne donne aucun bloc", () => {
    expect(blocsDeTexte("  \n\n ")).toEqual([]);
  });
});
