import { describe, expect, it } from "vitest";
import { PORTS } from "@bookforge/shared";
import { resoudrePortWebsocket } from "./port-websocket";

describe("resoudrePortWebsocket", () => {
  it("rend le port du worker quand rien n'est demandé", () => {
    expect(resoudrePortWebsocket(undefined)).toBe(PORTS.websocket);
    expect(resoudrePortWebsocket("")).toBe(PORTS.websocket);
    expect(resoudrePortWebsocket("   ")).toBe(PORTS.websocket);
  });

  it("rend le port demandé — ce qui permet à la doublure des tests de vivre ailleurs", () => {
    expect(resoudrePortWebsocket("4881")).toBe(4881);
  });

  it("retombe sur le défaut plutôt que de composer une URL absurde", () => {
    // `ws://localhost:NaN` ne lève pas : il échoue silencieusement, et la timeline reste
    // muette sans que rien ne dise pourquoi.
    for (const absurde of ["quatre-mille", "0", "-1", "70000", "48.81"]) {
      expect(resoudrePortWebsocket(absurde), absurde).toBe(PORTS.websocket);
    }
  });
});
