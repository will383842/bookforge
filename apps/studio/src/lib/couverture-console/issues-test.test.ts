import { afterEach, describe, expect, it } from "vitest";
import { termine } from "../../../../../packages/shared/src/console/exemples";
import { fusionnerIssuesDeTest, oublierIssuesDeTest, poserIssueDeTest } from "./issues-test";

const LE = "2026-12-19T10:00:00.000Z";

afterEach(() => oublierIssuesDeTest());

describe("issues posées par les tests de bout en bout (mode exemples seulement)", () => {
  it("sans issue posée : l'état est rendu tel quel", () => {
    expect(fusionnerIssuesDeTest(termine)).toBe(termine);
  });
  it("une issue posée apparaît dans commandesTraitees, sans toucher à l'exemple d'origine", () => {
    const avant = termine.commandesTraitees.length;
    poserIssueDeTest(termine.id, {
      id: "cmd-a",
      resultat: "refusee",
      raison: "Déjà refait.",
      le: LE,
    });
    const etat = fusionnerIssuesDeTest(termine);
    expect(etat.commandesTraitees).toHaveLength(avant + 1);
    expect(etat.commandesTraitees.at(-1)).toMatchObject({
      id: "cmd-a",
      resultat: "refusee",
      raison: "Déjà refait.",
      le: LE,
    });
    expect(termine.commandesTraitees).toHaveLength(avant);
  });
  it("une issue ne concerne que son livre", () => {
    poserIssueDeTest("ex-autre", { id: "cmd-a", resultat: "acceptee", raison: null, le: LE });
    expect(fusionnerIssuesDeTest(termine)).toBe(termine);
  });
  it("deux issues pour la même commande : la dernière remplace la première", () => {
    poserIssueDeTest(termine.id, { id: "cmd-a", resultat: "refusee", raison: "x", le: LE });
    poserIssueDeTest(termine.id, { id: "cmd-a", resultat: "acceptee", raison: null, le: LE });
    const t = fusionnerIssuesDeTest(termine).commandesTraitees.filter((c) => c.id === "cmd-a");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ resultat: "acceptee" });
  });
});
