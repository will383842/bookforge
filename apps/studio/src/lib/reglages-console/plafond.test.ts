import { describe, expect, it } from "vitest";
import { centimesDepuisTexte } from "./plafond";

describe("centimesDepuisTexte : règle stricte", () => {
  it.each([
    ["60", 6000],
    ["45,50", 4550],
    ["45.5", 4550],
    [" 12 ", 1200],
    ["0,01", 1],
    ["1000000", 100_000_000],
  ])("accepte %s", (t, c) => expect(centimesDepuisTexte(t)).toBe(c));
  it.each([
    "1e3",
    "0x10",
    "-5",
    "+5",
    "12,345",
    "",
    "  ",
    "abc",
    "1 000",
    "1,",
    ",5",
    "Infinity",
    "12,5x",
    "1_000",
  ])("refuse %j", (t) => expect(centimesDepuisTexte(t)).toBeNull());
});
