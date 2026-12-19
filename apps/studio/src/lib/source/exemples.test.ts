import { describe, expect, it } from "vitest";
import { exemplesAutorises } from "./exemples";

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

import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import { livresExemples } from "./exemples";

describe("livresExemples", () => {
  it("rend tous les exemples, aucun livre illisible par défaut", () => {
    const r = livresExemples({});
    expect(r.livres).toHaveLength(EXEMPLES.length);
    expect(r.nonLus).toEqual([]);
  });
  it("déclare illisibles les identifiants demandés, et ignore les formes douteuses", () => {
    const r = livresExemples({ BOOKFORGE_EXEMPLES_NON_LUS: "ex-casse, ../etc,ex-b" });
    expect(r.nonLus.map((x) => x.livre)).toEqual(["ex-casse", "ex-b"]);
  });
});
