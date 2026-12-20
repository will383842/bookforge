import { describe, expect, it } from "vitest";
import { optionsAuteurs } from "./auteurs";

const fiches = [
  { id: "a1", nom: "Camille", archive: false },
  { id: "a2", nom: "Dominique", archive: true },
];

describe("optionsAuteurs (point 8)", () => {
  it("auteur actif : la liste des fiches actives, aucun avertissement", () => {
    const r = optionsAuteurs(fiches, "a1");
    expect(r.options.map((o) => o.id)).toEqual(["a1"]);
    expect(r.avertissement).toBeNull();
  });
  it("auteur archivé : son option reste, marquée archivée, avec un avertissement", () => {
    const r = optionsAuteurs(fiches, "a2");
    expect(r.options.map((o) => o.id)).toEqual(["a1", "a2"]);
    expect(r.options.find((o) => o.id === "a2")?.nom).toBe("Dominique (archivé)");
    expect(r.avertissement).toMatch(/archiv/i);
  });
  it("auteur disparu : le dit, sans inventer de nom", () => {
    const r = optionsAuteurs(fiches, "zz");
    expect(r.options.map((o) => o.id)).toEqual(["a1"]);
    expect(r.avertissement).toMatch(/n'existe plus/);
  });
  it("aucun auteur choisi : rien à dire", () => {
    expect(optionsAuteurs(fiches, null).avertissement).toBeNull();
  });
});
