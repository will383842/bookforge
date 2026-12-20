import { describe, expect, it } from "vitest";
import { EXEMPLES, enCours } from "../../../../../packages/shared/src/console/exemples";
import { preparerVue, phraseDonneeAncienne } from "./vue";

const base = {
  ok: true as const,
  lueLe: "2026-12-19T10:00:00.000Z",
  depuisCache: false,
  horsLigne: false,
  limiteAtteinte: false,
};

describe("preparerVue : le total n'est jamais présenté comme complet à tort", () => {
  it("deux livres dont un illisible : total incomplet, le livre manquant est nommé", () => {
    const v = preparerVue({
      ...base,
      livres: [enCours],
      nonLus: [{ livre: "ex-casse", raison: "JSON cassé" }],
    });
    expect(v.resume.complet).toBe(false);
    expect(v.resume.manquants).toEqual(["ex-casse"]);
    expect(v.raisons.get("ex-casse")).toBe("JSON cassé");
    expect(v.resume.totalCentimes).toBe(enCours.depense.totalCentimes);
    expect(v.vide).toBe(false);
  });
  it("tous illisibles : jamais « aucune dépense pour l'instant »", () => {
    const v = preparerVue({ ...base, livres: [], nonLus: [{ livre: "a", raison: "x" }] });
    expect(v.vide).toBe(false);
    expect(v.resume.complet).toBe(false);
  });
  it("aucun livre et rien d'illisible : vide", () => {
    const v = preparerVue({ ...base, livres: [], nonLus: [] });
    expect(v.vide).toBe(true);
    expect(v.resume.complet).toBe(true);
  });
  it("tout est lu : complet", () => {
    const v = preparerVue({ ...base, livres: EXEMPLES, nonLus: [] });
    expect(v.resume.complet).toBe(true);
  });
});

describe("phraseDonneeAncienne", () => {
  it("rien à dire si tout est frais", () => {
    expect(phraseDonneeAncienne({ ...base, livres: [], nonLus: [] })).toBeNull();
  });
  it("coupure : « Pas d'internet »", () => {
    expect(phraseDonneeAncienne({ ...base, horsLigne: true, livres: [], nonLus: [] })).toContain(
      "Pas d'internet",
    );
  });
  it("limite atteinte : on le dit, sans parler d'internet", () => {
    const p = phraseDonneeAncienne({ ...base, limiteAtteinte: true, livres: [], nonLus: [] });
    expect(p).toContain("limite");
    expect(p).not.toContain("internet");
  });
  it("lecture du cache : la date de la dernière lecture", () => {
    const p = phraseDonneeAncienne({ ...base, depuisCache: true, livres: [], nonLus: [] });
    expect(p).toContain("dernière lecture");
  });
});
