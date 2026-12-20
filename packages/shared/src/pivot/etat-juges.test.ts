import { describe, expect, it } from "vitest";
import {
  etatsDesJuges,
  suiteApresAccord,
  verdictDecisifDuJuge,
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
  it("accord sur V seul, tous les juges entendus sur CE texte : H redemandé", () => {
    const verdicts = [v("L12", 3, "passe"), v("H", 3, "refuse"), v("V", 3, "accord", T)];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "arbitrer", juges: ["H"] });
  });
  it("3e passage, D1 : un juge bloquant sans verdict sur CE texte → relecture, jamais d'arbitrage", () => {
    const verdicts = [
      v("L12", 3, "passe", AUTRE),
      v("H", 3, "refuse", AUTRE),
      v("V", 3, "accord", T),
    ];
    expect(suiteApresAccord(verdicts, T, BLOQUANTS, 3)).toEqual({ kind: "continuer" });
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

describe("3e passage, D3 : un seul départage du verdict décisif", () => {
  const t0 = new Date("2026-12-19T10:00:00Z");
  const t1 = new Date("2026-12-19T11:00:00Z");
  const a: VerdictDeJuge & { id: string } = {
    id: "a",
    judgeKey: "H",
    loop: 2,
    passed: true,
    humanOverride: false,
    textHash: T,
    createdAt: t0,
  };
  const b: VerdictDeJuge & { id: string } = {
    ...a,
    id: "b",
    passed: false,
    createdAt: t1,
  };

  it("même empreinte, même boucle : le plus récent (createdAt) décide, dans les deux ordres de lignes", () => {
    expect(verdictDecisifDuJuge([a, b], T, "H")?.verdict.id).toBe("b");
    expect(verdictDecisifDuJuge([b, a], T, "H")?.verdict.id).toBe("b");
    expect(etatsDesJuges([a, b], T, ["H"])).toEqual(etatsDesJuges([b, a], T, ["H"]));
    expect(verdictsArbitrables([a, b], T, ["H"]).map((x) => x.id)).toEqual(["b"]);
    expect(verdictsArbitrables([b, a], T, ["H"]).map((x) => x.id)).toEqual(["b"]);
  });

  it("même boucle et même date : l'identifiant le plus grand décide, dans les deux ordres", () => {
    const c = { ...a, id: "c", passed: false };
    const d = { ...a, id: "d", passed: false };
    expect(verdictDecisifDuJuge([c, d], T, "H")?.verdict.id).toBe("d");
    expect(verdictDecisifDuJuge([d, c], T, "H")?.verdict.id).toBe("d");
  });

  it("la boucle la plus haute prime sur la date ; l'empreinte du texte courant prime sur tout", () => {
    const tard = { ...a, id: "z", loop: 1, createdAt: new Date("2027-01-01T00:00:00Z") };
    expect(verdictDecisifDuJuge([tard, a], T, "H")?.verdict.id).toBe("a");
    const autreTexte = { ...a, id: "y", loop: 9, textHash: AUTRE };
    expect(verdictDecisifDuJuge([autreTexte, a], T, "H")?.verdict.id).toBe("a");
    expect(verdictDecisifDuJuge([autreTexte, a], T, "H")?.surCeTexte).toBe(true);
  });

  it("aucun verdict : rien", () => {
    expect(verdictDecisifDuJuge([], T, "H")).toBeUndefined();
  });
});
