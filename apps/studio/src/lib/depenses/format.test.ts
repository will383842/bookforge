import { describe, expect, it } from "vitest";
import { quand } from "./format";

describe("quand", () => {
  it("formate en français", () =>
    expect(quand("2026-12-19T13:10:00Z")).toMatch(/19 décembre 2026 à 14 h 10/));
  it("date illisible", () => expect(quand("n'importe quoi")).toBe("date inconnue"));
});
