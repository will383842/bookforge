import { describe, expect, it } from "vitest";
import { nomsPropres } from "./inspiration";

describe("nomsPropres", () => {
  it("une suite de deux mots à majuscule est gardée telle quelle", () => {
    expect(nomsPropres("à la manière de Marc Dupont")).toEqual(["Marc Dupont"]);
  });
  it("PR 47, second passage, point 4 : « Comme Marc Dupont » donne aussi « Marc Dupont »", () => {
    expect(nomsPropres("Comme Marc Dupont")).toEqual(["Comme Marc Dupont", "Marc Dupont"]);
  });
  it("une suite de deux mots n'est pas amputée de son premier mot", () => {
    expect(nomsPropres("Marc Dupont écrit")).toEqual(["Marc Dupont"]);
  });
  it("un mot seul n'est jamais extrait", () => {
    expect(nomsPropres("Comme marc dupont, Marc")).toEqual([]);
  });
});
