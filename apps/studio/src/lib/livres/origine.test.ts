import { describe, expect, it } from "vitest";
import { messageOrigineInvalide } from "./origine";

describe("origine invalide", () => {
  it("message d'erreur propre, jamais « Ancien livre »", () => {
    const m = messageOrigineInvalide();
    expect(m.titre).not.toMatch(/ancien/i);
    expect(m.explication).not.toMatch(/ancien/i);
    expect(m.titre.length).toBeGreaterThan(0);
  });
});
