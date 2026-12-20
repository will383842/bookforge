import { describe, expect, it } from "vitest";
import {
  DELAI_MAX_MS,
  delaiSuivi,
  phaseApresEnvoi,
  phaseApresSuivi,
  MAX_VERIFICATIONS,
} from "./suivi-refaire";

describe("phase après l'envoi d'un « À refaire »", () => {
  it("attente : jamais « fait »", () => {
    expect(phaseApresEnvoi({ statut: "attente", id: "cmd-1" })).toEqual({
      phase: "attente",
      id: "cmd-1",
    });
  });
  it("incertaine : reste incertaine, avec le même identifiant, et propose de réessayer", () => {
    const p = phaseApresEnvoi({ statut: "incertaine", id: "cmd-1" });
    expect(p).toEqual({ phase: "incertaine", id: "cmd-1" });
  });
  it("refusée : la raison ; empreinte périmée reconnue", () => {
    expect(phaseApresEnvoi({ statut: "refusee", raison: "Trop long." })).toEqual({
      phase: "erreur",
      raison: "Trop long.",
      perimee: false,
    });
    expect(
      phaseApresEnvoi({
        statut: "refusee",
        raison: "Le texte a changé depuis ta lecture : relis-le.",
      }),
    ).toMatchObject({ perimee: true });
  });
});

describe("phase après une lecture de l'issue", () => {
  it("en attente : on reste en attente", () => {
    expect(phaseApresSuivi({ phase: "attente", id: "c" }, { statut: "en_attente" })).toEqual({
      phase: "attente",
      id: "c",
    });
  });
  it("inconnue (livre pas relu) : on reste en attente, jamais acceptée", () => {
    expect(phaseApresSuivi({ phase: "attente", id: "c" }, { statut: "inconnue" })).toEqual({
      phase: "attente",
      id: "c",
    });
  });
  it("acceptée", () => {
    expect(phaseApresSuivi({ phase: "attente", id: "c" }, { statut: "acceptee" })).toEqual({
      phase: "acceptee",
      id: "c",
    });
  });
  it("refusée par le moteur : la raison du moteur", () => {
    expect(
      phaseApresSuivi({ phase: "attente", id: "c" }, { statut: "refusee", raison: "Déjà refait." }),
    ).toEqual({
      phase: "refusee_moteur",
      id: "c",
      raison: "Déjà refait.",
    });
  });
  it("une phase finale ne change plus", () => {
    const f = { phase: "acceptee" as const, id: "c" };
    expect(phaseApresSuivi(f, { statut: "refusee", raison: "x" })).toBe(f);
  });
});

describe("rythme de la lecture", () => {
  it("espacée, jamais serrée, plafonnée", () => {
    expect(delaiSuivi(0)).toBeGreaterThanOrEqual(3000);
    expect(delaiSuivi(5)).toBeGreaterThanOrEqual(delaiSuivi(0));
    expect(delaiSuivi(1000)).toBe(DELAI_MAX_MS);
  });
  it("borne : le nombre de lectures est limité", () => {
    expect(MAX_VERIFICATIONS).toBeGreaterThan(10);
    expect(MAX_VERIFICATIONS).toBeLessThan(500);
  });
});
