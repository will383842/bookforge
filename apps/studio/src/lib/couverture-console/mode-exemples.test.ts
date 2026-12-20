import { describe, expect, it } from "vitest";
import { modeExemples } from "./mode-exemples";

describe("modeExemples", () => {
  it("éteint par défaut", () => expect(modeExemples({})).toBe(false));
  it("allumé hors production", () =>
    expect(modeExemples({ BOOKFORGE_CONSOLE_SOURCE: "exemples", NODE_ENV: "test" })).toBe(true));
  it("refusé en production", () =>
    expect(modeExemples({ BOOKFORGE_CONSOLE_SOURCE: "exemples", NODE_ENV: "production" })).toBe(
      false,
    ));
  it("accepté en production seulement pour les tests de bout en bout", () =>
    expect(
      modeExemples({
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        NODE_ENV: "production",
        BOOKFORGE_E2E: "1",
      }),
    ).toBe(true));
  it("une autre valeur ne l'allume pas", () =>
    expect(modeExemples({ BOOKFORGE_CONSOLE_SOURCE: "github", NODE_ENV: "test" })).toBe(false));
});
