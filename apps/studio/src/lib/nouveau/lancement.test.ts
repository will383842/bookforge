import { describe, expect, it } from "vitest";
import { MESSAGE_LANCEMENT_ABSENT, lancementBranche } from "./lancement";

describe("lancement", () => {
  it("n'est pas branché tant que la source GitHub et livre.yml n'existent pas", () => {
    expect(lancementBranche()).toBe(false);
  });
  it("dit la vérité en français simple", () => {
    expect(MESSAGE_LANCEMENT_ABSENT).toBe(
      "Ton livre est prêt. Le lancement n'est pas encore branché.",
    );
  });
});
