import { describe, expect, it } from "vitest";
import { CROSS_CHECK_STATUSES } from "@bookforge/shared";
import { faitsUtilisables, type FaitR2, type FaitR3 } from "./faits.js";

const r2 = (id: string): FaitR2 => ({
  id,
  claim: `Affirmation ${id}`,
  source: { url: `https://exemple.test/${id}` },
});
const r3 = (factId: string, status: FaitR3["status"], note = "motif"): FaitR3 => ({
  factId,
  status,
  note,
});

describe("faitsUtilisables", () => {
  it("couvre chaque statut de CROSS_CHECK_STATUSES", () => {
    for (const status of CROSS_CHECK_STATUSES) {
      const r = faitsUtilisables({ facts: [r2("f1")] }, { facts: [r3("f1", status)] });
      expect(r.ecartes.length).toBe(status === "refute" ? 1 : 0);
      expect(r.faits.length).toBe(status === "refute" ? 0 : 1);
    }
  });

  it("deux verdicts pour un fait : le plus sévère l'emporte, quel que soit l'ordre", () => {
    for (const ordre of [
      [r3("f1", "refute"), r3("f1", "confirme")],
      [r3("f1", "confirme"), r3("f1", "refute")],
    ]) {
      const r = faitsUtilisables({ facts: [r2("f1")] }, { facts: ordre });
      expect(r.ecartes).toEqual(["f1"]);
      expect(r.faits).toEqual([]);
    }
  });

  it("confirmé : gardé sans réserve", () => {
    const r = faitsUtilisables({ facts: [r2("f1")] }, { facts: [r3("f1", "confirme")] });
    expect(r.faits).toHaveLength(1);
    expect(r.faits[0]?.reserve).toBeUndefined();
    expect(r.ecartes).toEqual([]);
  });

  it("réfuté : exclu et listé dans écartés", () => {
    const r = faitsUtilisables(
      { facts: [r2("f1"), r2("f2")] },
      { facts: [r3("f1", "refute"), r3("f2", "confirme")] },
    );
    expect(r.faits.map((f) => f.id)).toEqual(["f2"]);
    expect(r.ecartes).toEqual(["f1"]);
  });

  it("précaution : gardé avec réserve reprenant la note", () => {
    const r = faitsUtilisables(
      { facts: [r2("f1")] },
      { facts: [r3("f1", "precaution", "une seule source")] },
    );
    expect(r.faits[0]?.reserve).toContain("une seule source");
  });

  it("absent de R3 : gardé avec réserve", () => {
    const r = faitsUtilisables({ facts: [r2("f1")] }, { facts: [] });
    expect(r.faits).toHaveLength(1);
    expect(r.faits[0]?.reserve).toBeTruthy();
  });

  it("R3 absent entièrement : tous gardés avec réserve", () => {
    const r = faitsUtilisables({ facts: [r2("f1"), r2("f2")] }, null);
    expect(r.faits).toHaveLength(2);
    expect(r.faits.every((f) => f.reserve)).toBe(true);
  });

  it("R2 nul ou vide : rien", () => {
    expect(faitsUtilisables(null, null)).toEqual({ faits: [], ecartes: [] });
  });

  it("ne modifie pas ses entrées", () => {
    const a = { facts: [r2("f1")] };
    const b = { facts: [r3("f1", "refute")] };
    const copie = JSON.stringify([a, b]);
    faitsUtilisables(a, b);
    expect(JSON.stringify([a, b])).toBe(copie);
  });
});
