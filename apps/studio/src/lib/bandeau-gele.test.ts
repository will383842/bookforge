import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXTE_BANDEAU_GELE } from "./bandeau-gele";

describe("bandeau Studio gelé", () => {
  it("dit exactement la phrase demandée", () => {
    expect(TEXTE_BANDEAU_GELE).toBe(
      "Studio gelé : il sert à relire les anciens livres. Les nouveaux livres se lancent depuis GitHub.",
    );
  });

  it("est affiché dans la mise en page commune, hors de tout conditionnel", () => {
    const source = readFileSync(join(import.meta.dirname, "..", "app", "layout.tsx"), "utf8");
    expect(source).toContain("{TEXTE_BANDEAU_GELE}");
    expect(source).toContain('data-testid="bandeau-studio-gele"');
  });
});
