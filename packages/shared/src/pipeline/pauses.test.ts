import { describe, expect, it } from "vitest";
import { PHRASE_ARBITRAGE, PHRASE_VALIDATION_HUMAINE, naturePause } from "./pauses";

describe("naturePause — les trois attentes que `paused_user` confond", () => {
  it("reconnaît un point de contrôle humain", () => {
    expect(
      naturePause(`L'étape CHECKPOINT-FINAL ${PHRASE_VALIDATION_HUMAINE} (ADR-9, docs/06 §2).`),
    ).toBe("validation");
  });

  it("reconnaît un arbitrage de verdict", () => {
    expect(naturePause(`Double jury : J4 refuse (docs/08 §2.4). ${PHRASE_ARBITRAGE}.`)).toBe(
      "arbitrage",
    );
  });

  it("retombe sur « utilisateur » sans motif, ou sur un motif inconnu", () => {
    // Le repli le moins alarmant : annoncer une validation qui n'est pas demandée enverrait
    // l'auteur chercher un bouton qui n'existe pas.
    expect(naturePause(null)).toBe("utilisateur");
    expect(naturePause(undefined)).toBe("utilisateur");
    expect(naturePause("mise en pause depuis la bibliothèque")).toBe("utilisateur");
  });

  it("la validation PRIME sur l'arbitrage quand les deux phrases coexistent", () => {
    // Cas limite volontairement figé : un motif portant les deux mène au point de contrôle,
    // qui est l'écran où l'on décide de la suite du livre entier.
    expect(naturePause(`${PHRASE_VALIDATION_HUMAINE} et ${PHRASE_ARBITRAGE}`)).toBe("validation");
  });
});
