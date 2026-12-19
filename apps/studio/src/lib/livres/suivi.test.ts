import { describe, expect, it } from "vitest";
import {
  accordDebut,
  creditsEpuises,
  enCours,
  enPanne,
  termine,
} from "../../../../../packages/shared/src/console/exemples";
import { jaugeDepense, libelleControle, lignesEtapes, resumeChapitres } from "./suivi";

describe("les sept lignes du suivi", () => {
  it("a toujours sept lignes dans l'ordre de la maquette", () => {
    for (const livre of [enCours, termine, enPanne]) {
      expect(lignesEtapes(livre).map((l) => l.libelle)).toEqual([
        "Questionnaire",
        "Sommaire",
        "Début du livre",
        "Chapitres",
        "Relecture du livre",
        "Schémas et couverture",
        "Prêt pour Amazon",
      ]);
    }
  });
  it("livre en cours : questionnaire et sommaire faits, début en cours, le reste à faire", () => {
    expect(lignesEtapes(enCours).map((l) => l.etat)).toEqual([
      "fait",
      "fait",
      "en_cours",
      "a_faire",
      "a_faire",
      "a_faire",
      "a_faire",
    ]);
  });
  it("début du livre fait quand l'introduction et le chapitre 1 sont prêts", () => {
    const l = lignesEtapes({
      ...enCours,
      etapes: enCours.etapes.map((e) => (e.nom === "ecriture" ? { ...e, etat: "en_cours" } : e)),
      chapitres: [
        { ...enCours.chapitres[0]!, etat: "pret" },
        { ...enCours.chapitres[1]!, etat: "pret" },
        enCours.chapitres[2]!,
      ],
    });
    expect(l[2]!.etat).toBe("fait");
    expect(l[3]!.etat).toBe("en_cours");
  });
  it("une étape en panne rend sa ligne en panne", () => {
    expect(lignesEtapes(enPanne).some((l) => l.etat === "en_panne")).toBe(true);
  });
  it("schémas et couverture : faite seulement quand les deux le sont", () => {
    const faits = (schemas: string, couverture: string) =>
      lignesEtapes({
        ...termine,
        etapes: termine.etapes.map((e) =>
          e.nom === "schemas"
            ? { ...e, etat: schemas as "fait" }
            : e.nom === "couverture"
              ? { ...e, etat: couverture as "fait" }
              : e,
        ),
      })[5]!.etat;
    expect(faits("fait", "fait")).toBe("fait");
    expect(faits("fait", "a_faire")).toBe("en_cours");
    expect(faits("a_faire", "a_faire")).toBe("a_faire");
  });
});

describe("chapitres", () => {
  it("compte chaque état, y compris ceux à zéro", () => {
    expect(resumeChapitres(enCours.chapitres)).toEqual({
      a_ecrire: 1,
      en_ecriture: 1,
      en_relecture: 0,
      pret: 1,
      a_revoir: 0,
    });
  });
});

describe("contrôles", () => {
  it("un contrôle non exécuté s'écrit « non fait »", () => {
    expect(libelleControle("non_fait")).toBe("non fait");
    expect(libelleControle("reussi")).toBe("réussi");
    expect(libelleControle("echoue")).toBe("échoué");
  });
});

describe("jauge de dépense", () => {
  it("dit la dépense sur le plafond et la part utilisée", () => {
    const j = jaugeDepense(enCours.depense);
    expect(j.texte).toBe("8,50 $ sur 60 $");
    expect(j.fraction).toBeCloseTo(0.1417, 3);
    expect(j.atteint).toBe(false);
  });
  it("plafond atteint ou dépassé : fraction bornée à 1 et drapeau levé", () => {
    const j = jaugeDepense({
      ...creditsEpuises.depense,
      totalCentimes: 7000,
      plafondCentimes: 6000,
    });
    expect(j.fraction).toBe(1);
    expect(j.atteint).toBe(true);
  });
  it("plafond nul : pas de part, jamais de division par zéro", () => {
    const j = jaugeDepense({ ...accordDebut.depense, plafondCentimes: 0 });
    expect(j.fraction).toBeNull();
    expect(j.texte).toContain("plafond non fixé");
  });
});
