import { describe, expect, it } from "vitest";
import { exemplesAutorises } from "./mode";

describe("exemplesAutorises", () => {
  it("faux par défaut", () => expect(exemplesAutorises({})).toBe(false));
  it("vrai en test avec la variable", () =>
    expect(exemplesAutorises({ BOOKFORGE_CONSOLE_SOURCE: "exemples" })).toBe(true));
  it("refusé en production", () =>
    expect(
      exemplesAutorises({ BOOKFORGE_CONSOLE_SOURCE: "exemples", NODE_ENV: "production" }),
    ).toBe(false));
  it("accepté en production pour l'e2e", () =>
    expect(
      exemplesAutorises({
        BOOKFORGE_CONSOLE_SOURCE: "exemples",
        NODE_ENV: "production",
        BOOKFORGE_E2E: "1",
      }),
    ).toBe(true));
});
