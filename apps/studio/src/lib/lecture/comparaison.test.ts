import { describe, expect, it } from "vitest";
import { comparerVersions } from "./comparaison";

describe("comparerVersions", () => {
  it("est absente sans deuxième version", () => {
    expect(comparerVersions("A", null)).toBeNull();
    expect(comparerVersions("A", undefined)).toBeNull();
  });
  it("est absente si les deux versions sont identiques", () => {
    expect(comparerVersions("A\n\nB", "A\n\nB")).toBeNull();
  });
  it("marque ajouts et retraits par paragraphe", () => {
    const r = comparerVersions("Un.\n\nDeux nouveau.", "Un.\n\nDeux.");
    expect(r).not.toBeNull();
    expect(r?.map((l) => l.type)).toEqual(["egal", "retrait", "ajout"]);
  });
});
