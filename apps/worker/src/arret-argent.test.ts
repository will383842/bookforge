/**
 * TDD (CLAUDE.md : argent) — un arrêt pour plafond, plafond absent, modèle sans prix ou échéance
 * est une DÉCISION D'ARGENT : le motif est enregistré, et rien ne remet le run en route seul.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import {
  MOTIFS_ARRET_DUR,
  erreurQuota,
  estArretDur,
  motifDeLErreur,
  phraseArretArgent,
  statutDePause,
} from "./arret-argent";

describe("arrêts d'argent : liste fermée", () => {
  it("plafond, plafond_absent et modele_sans_prix sont durs ; echeance, commande_en_attente, reserve_impossible non", () => {
    expect([...MOTIFS_ARRET_DUR].sort()).toEqual(
      ["modele_sans_prix", "plafond", "plafond_absent"].sort(),
    );
    expect(estArretDur("echeance")).toBe(false);
    expect(estArretDur("commande_en_attente")).toBe(false);
    expect(statutDePause("echeance")).toBe("paused_quota");
    expect(statutDePause("commande_en_attente")).toBe("paused_quota");
    expect(estArretDur("reserve_impossible")).toBe(false);
    expect(estArretDur(undefined)).toBe(false);
    expect(estArretDur("n'importe quoi")).toBe(false);
  });

  it("statut de pause : dur = paused_user (jamais réveillé), sinon paused_quota", () => {
    for (const m of MOTIFS_ARRET_DUR) expect(statutDePause(m)).toBe("paused_user");
    expect(statutDePause("reserve_impossible")).toBe("paused_quota");
    expect(statutDePause(undefined)).toBe("paused_quota");
  });

  it("la phrase enregistrée nomme le motif et le message", () => {
    const phrase = phraseArretArgent("plafond", "Plafond de 60,00 $ atteint.");
    expect(phrase).toContain("plafond");
    expect(phrase).toContain("Plafond de 60,00 $ atteint.");
    expect(phrase).toMatch(/pas de reprise automatique|à la main/i);
  });
});

describe("le motif voyage dans l'erreur de quota", () => {
  it("erreurQuota garde le motif de la passerelle dans `details.motifGarde`", () => {
    const e = erreurQuota(
      "Quota atteint.",
      { stepKey: "E3:1" },
      { kind: "quota_exhausted", motif: "plafond" },
    );
    expect(e).toBeInstanceOf(BookForgeError);
    expect(e.code).toBe("LLM_QUOTA_REACHED");
    expect(motifDeLErreur(e)).toBe("plafond");
    expect(e.details["stepKey"]).toBe("E3:1");
  });

  it("sans motif (fenêtre Claude fermée) : aucun motif", () => {
    const e = erreurQuota("Quota atteint.", {}, { kind: "quota_exhausted" });
    expect(motifDeLErreur(e)).toBeUndefined();
    expect(motifDeLErreur(new Error("x"))).toBeUndefined();
    expect(motifDeLErreur(null)).toBeUndefined();
  });
});
