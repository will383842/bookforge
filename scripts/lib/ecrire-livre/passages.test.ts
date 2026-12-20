/** Lecture des passages GitHub (PR 48, point 6) : doublon et passage en attente, fonctions pures. */
import { describe, expect, it } from "vitest";
import { estDoublon, passageEnAttenteParmi, nomDePassage } from "./passages";

const NOM = "livre mon-livre · cmd-0001";
const l = (
  databaseId: number,
  displayTitle: string,
  conclusion: string | null = "success",
  status = "completed",
) => ({
  databaseId,
  displayTitle,
  conclusion,
  status,
});

describe("nom d'un passage", () => {
  it("« livre <livre> · <commande> », comme le run-name", () => {
    expect(nomDePassage("mon-livre", "cmd-0001")).toBe(NOM);
  });
});

describe("doublon", () => {
  it("compte si un passage de numéro INFÉRIEUR porte le même nom et n'a pas échoué", () => {
    expect(estDoublon([l(10, NOM)], 20, NOM)).toBe(true);
    expect(estDoublon([l(10, NOM, null, "in_progress")], 20, NOM)).toBe(true);
  });
  it("ne compte pas un passage de numéro supérieur ou égal (le tout premier n'est pas un doublon de lui-même)", () => {
    expect(estDoublon([l(30, NOM)], 20, NOM)).toBe(false);
    expect(estDoublon([l(20, NOM)], 20, NOM)).toBe(false);
  });
  it("ne compte pas un passage qui a échoué avant d'appliquer la commande", () => {
    for (const c of ["failure", "cancelled", "startup_failure", "timed_out"]) {
      expect(estDoublon([l(10, NOM, c)], 20, NOM)).toBe(false);
    }
  });
  it("ne compte pas un autre nom", () => {
    expect(estDoublon([l(10, "livre mon-livre · autre")], 20, NOM)).toBe(false);
  });
});

describe("passage en attente", () => {
  it("ignore le passage lui-même et les passages en attente qui portent le nom de la commande en cours", () => {
    const lignes = [l(20, NOM, null, "queued"), l(25, NOM, null, "queued")];
    expect(passageEnAttenteParmi(lignes, { livre: "mon-livre", propreId: 20, nom: NOM })).toBe(
      false,
    );
  });
  it("voit une autre demande du même livre", () => {
    const lignes = [l(25, "livre mon-livre · cmd-0002", null, "queued")];
    expect(passageEnAttenteParmi(lignes, { livre: "mon-livre", propreId: 20, nom: NOM })).toBe(
      true,
    );
  });
  it("ignore un autre livre", () => {
    const lignes = [l(25, "livre autre · cmd-0002", null, "queued")];
    expect(passageEnAttenteParmi(lignes, { livre: "mon-livre", propreId: 20, nom: NOM })).toBe(
      false,
    );
  });
});
