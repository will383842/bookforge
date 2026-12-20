import { describe, expect, it } from "vitest";
import { verdictsArbitrables } from "@bookforge/shared";
import { selectionnerArbitrables, type VerdictAArbitrer } from "./arbitrage-chapitre";

const T = "texte-courant";
const AUTRE = "autre-texte";
const v = (
  patch: Partial<VerdictAArbitrer> & { id: string; judgeKey: string },
): VerdictAArbitrer => ({
  loop: 3,
  score: 5,
  passed: false,
  humanOverride: false,
  textHash: T,
  ...patch,
});
const DEFS = new Map([
  ["L12-clarte", true],
  ["H-harmonie", true],
  ["V-voix", true],
  ["L-lecteur", false],
]);

describe("arbitrer-chapitre : la sélection est celle du tribunal et de l'écran", () => {
  it("clarte-1 : un accord périmé redevient arbitrable, un accord valable ne l'est pas", () => {
    const verdicts = [
      v({ id: "h", judgeKey: "H-harmonie", humanOverride: true, textHash: AUTRE }),
      v({ id: "v", judgeKey: "V-voix", humanOverride: true }),
      v({ id: "l12", judgeKey: "L12-clarte", passed: true }),
      v({ id: "lec", judgeKey: "L-lecteur" }),
    ];
    const choisis = selectionnerArbitrables(verdicts, DEFS, T);
    expect(choisis.map((x) => x.id)).toEqual(["h"]);
    expect(choisis.map((x) => x.id)).toEqual(
      verdictsArbitrables(verdicts, T, ["L12-clarte", "H-harmonie", "V-voix"]).map((x) => x.id),
    );
  });

  it("clarte-1 sans texte connu : rien n'est arbitrable (aucun bouton sans texte)", () => {
    const verdicts = [v({ id: "h", judgeKey: "H-harmonie" })];
    expect(selectionnerArbitrables(verdicts, DEFS, undefined)).toEqual([]);
  });

  it("ancienne chaîne (verdicts sans empreinte) : refus bloquants non arbitrés de la dernière boucle", () => {
    const verdicts = [
      v({ id: "a1", judgeKey: "J4", loop: 1, textHash: null }),
      v({ id: "a2", judgeKey: "J4", loop: 2, textHash: null }),
      v({ id: "b", judgeKey: "J8", loop: 2, textHash: null, humanOverride: true }),
      v({ id: "c", judgeKey: "J9", loop: 2, textHash: null }),
    ];
    const defs = new Map([
      ["J4", true],
      ["J8", true],
      ["J9", false],
    ]);
    expect(selectionnerArbitrables(verdicts, defs, undefined).map((x) => x.id)).toEqual(["a2"]);
  });
});

describe("arbitrer-chapitre : même départage que le tribunal (PR 64, 3e passage, D3)", () => {
  it("deux verdicts de même boucle : le plus récent décide, dans les deux ordres de lignes", () => {
    const ancien = v({
      id: "a",
      judgeKey: "H-harmonie",
      passed: true,
      createdAt: new Date("2026-12-19T10:00:00Z"),
    });
    const recent = v({
      id: "b",
      judgeKey: "H-harmonie",
      createdAt: new Date("2026-12-19T11:00:00Z"),
    });
    expect(selectionnerArbitrables([ancien, recent], DEFS, T).map((x) => x.id)).toEqual(["b"]);
    expect(selectionnerArbitrables([recent, ancien], DEFS, T).map((x) => x.id)).toEqual(["b"]);
  });
});
