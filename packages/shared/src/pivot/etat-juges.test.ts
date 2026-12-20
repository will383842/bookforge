import { describe, expect, it } from "vitest";
import {
  etatsDesJuges,
  suiteApresAccord,
  verdictsArbitrables,
  type VerdictDeJuge,
} from "./etat-juges";

const T = "texte-courant";
const AUTRE = "autre-texte";
const BLOQUANTS = ["L12", "H", "V"] as const;

function v(
  judgeKey: string,
  loop: number,
  etat: "passe" | "refuse" | "accord",
  textHash: string | null = T,
): VerdictDeJuge & { id: string } {
  return {
    id: `${judgeKey}-${loop}-${etat}-${textHash ?? "nul"}`,
    judgeKey,
    loop,
    passed: etat === "passe",
    humanOverride: etat === "accord",
    textHash,
  };
}

describe("etatsDesJuges : l'état de chaque juge bloquant", () => {
  it("passé sur le texte courant : accepte", () => {
    expect(etatsDesJuges([v("H", 1, "passe")], T, ["H"])).toEqual({ H: "accepte" });
  });
  it("accord de Will sur le texte courant : accepte", () => {
    expect(etatsDesJuges([v("H", 3, "accord")], T, ["H"])).toEqual({ H: "accepte" });
  });
  it("refus sans accord sur le texte courant : refuse", () => {
    expect(etatsDesJuges([v("H", 3, "refuse")], T, ["H"])).toEqual({ H: "refuse" });
  });
  it("un accord donné sur un AUTRE texte ne vaut rien : refuse", () => {
    expect(etatsDesJuges([v("H", 3, "accord", AUTRE)], T, ["H"])).toEqual({ H: "refuse" });
  });
  it("sans verdict sur ce texte, le dernier verdict (toutes empreintes) qui a passé : accepte", () => {
    expect(etatsDesJuges([v("H", 2, "passe", AUTRE)], T, ["H"])).toEqual({ H: "accepte" });
  });
  it("sans verdict sur ce texte, le dernier verdict refusé : refuse", () => {
    expect(
      etatsDesJuges([v("H", 1, "passe", AUTRE), v("H", 2, "refuse", AUTRE)], T, ["H"]),
    ).toEqual({ H: "refuse" });
  });
  it("aucun verdict : jamais_entendu", () => {
    expect(etatsDesJuges([], T, ["H"])).toEqual({ H: "jamais_entendu" });
  });
  it("le verdict sans empreinte compte comme un verdict d'un autre texte", () => {
    expect(etatsDesJuges([v("H", 1, "refuse", null)], T, ["H"])).toEqual({ H: "refuse" });
  });
  it("un verdict sur ce texte prime sur un verdict plus récent d'un autre texte", () => {
    const verdicts = [v("H", 1, "passe", T), v("H", 3, "refuse", AUTRE)];
    expect(etatsDesJuges(verdicts, T, ["H"])).toEqual({ H: "accepte" });
  });
  it("un juge non bloquant n'a pas d'état", () => {
    expect(etatsDesJuges([v("L", 1, "refuse")], T, ["H"])).toEqual({ H: "jamais_entendu" });
  });
});

describe("verdictsArbitrables : le verdict que l'écran et le script savent accepter", () => {
  it("le dernier verdict de chaque juge refusé", () => {
    const verdicts = [v("H", 1, "refuse"), v("H", 3, "refuse"), v("V", 3, "passe")];
    expect(verdictsArbitrables(verdicts, T, BLOQUANTS).map((x) => x.id)).toEqual([
      "H-3-refuse-texte-courant",
    ]);
  });
  it("un accord périmé redevient arbitrable", () => {
    const verdicts = [v("H", 3, "accord", AUTRE), v("V", 3, "passe", AUTRE)];
    expect(verdictsArbitrables(verdicts, T, BLOQUANTS).map((x) => x.judgeKey)).toEqual(["H"]);
  });
  it("un accord valable n'est pas arbitrable", () => {
    expect(verdictsArbitrables([v("H", 3, "accord")], T, BLOQUANTS)).toEqual([]);
  });
});

describe("suiteApresAccord : quand l'accord conclut", () => {
  it("boucle en cours (une seule boucle, X jamais entendu) : jamais de conclusion", () => {
    const verdicts = [v("L12", 1, "passe"), v("H", 1, "accord")];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "continuer" });
  });
  it("boucles épuisées et complètes, tous acceptés : convergence", () => {
    const verdicts = [v("L12", 3, "passe"), v("H", 3, "accord"), v("V", 3, "passe")];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "converge" });
  });
  it("accord sur V seul : H redemandé", () => {
    const verdicts = [
      v("L12", 3, "passe", AUTRE),
      v("H", 3, "refuse", AUTRE),
      v("V", 3, "accord", T),
    ];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "arbitrer", juges: ["H"] });
  });
  it("tous acceptés sans aucun accord de Will : on ne conclut pas", () => {
    const verdicts = [v("L12", 3, "passe"), v("H", 3, "passe"), v("V", 3, "passe")];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "continuer" });
  });
});

describe("invariants sur toutes les combinaisons", () => {
  type Cas = "passe" | "refuse" | "accord" | "accord_autre" | "jamais";
  const CAS: readonly Cas[] = ["passe", "refuse", "accord", "accord_autre", "jamais"];
  const construire = (cle: string, cas: Cas, loop: number): VerdictDeJuge[] => {
    if (cas === "jamais") return [];
    if (cas === "accord_autre") return [v(cle, loop, "accord", AUTRE)];
    return [v(cle, loop, cas)];
  };

  it("jamais de convergence avec un juge refusé ou jamais entendu ; jamais d'arbitrage sans verdict arbitrable", () => {
    let combinaisons = 0;
    for (const boucle of [1, 2, 3]) {
      for (const a of CAS) {
        for (const b of CAS) {
          for (const c of CAS) {
            const verdicts = [
              ...construire("L12", a, boucle),
              ...construire("H", b, boucle),
              ...construire("V", c, boucle),
            ];
            const etats = etatsDesJuges(verdicts, T, BLOQUANTS);
            const suite = suiteApresAccord(verdicts, T, BLOQUANTS, 3);
            const arbitrables = verdictsArbitrables(verdicts, T, BLOQUANTS).map((x) => x.judgeKey);
            combinaisons += 1;
            if (suite.kind === "converge") {
              expect(Object.values(etats).every((e) => e === "accepte")).toBe(true);
              expect(boucle).toBe(3);
            }
            if (suite.kind === "arbitrer") {
              expect(suite.juges.length).toBeGreaterThan(0);
              for (const juge of suite.juges) {
                expect(etats[juge]).toBe("refuse");
                expect(arbitrables).toContain(juge);
              }
            }
            // Boucle en cours : l'accord ne conclut jamais.
            if (boucle < 3) expect(suite.kind).toBe("continuer");
            // Un juge jamais entendu : jamais de conclusion.
            if (Object.values(etats).includes("jamais_entendu")) {
              expect(suite.kind).toBe("continuer");
            }
          }
        }
      }
    }
    expect(combinaisons).toBe(375);
  });
});
