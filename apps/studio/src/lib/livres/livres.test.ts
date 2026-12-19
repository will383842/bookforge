import { describe, expect, it } from "vitest";
import {
  accordDebut,
  accordLivreFini,
  accordSommaire,
  ancien,
  arrete,
  brouillon,
  creditsEpuises,
  enCours,
  enPanne,
  plafondAtteint,
  termine,
  EXEMPLES,
} from "../../../../../packages/shared/src/console/exemples";
import { origineLivre } from "./origine";
import { FILTRES, compterParFiltre, filtrerLivres, resumerCarte } from "./cartes";
import { formaterDateHeure } from "./dates";

describe("origine d'un livre", () => {
  it("un cuid est un ancien livre, un identifiant du contrat est un livre GitHub", () => {
    expect(origineLivre("clx1abcd0000abcdefghijklm")).toBe("ancien");
    expect(origineLivre("ex-termine")).toBe("github");
    expect(origineLivre("le-second")).toBe("github");
  });
  it("refuse ce qui n'est ni l'un ni l'autre, sans lever d'exception", () => {
    for (const mauvais of ["", "..", "a/b", "x", "../etc", "a".repeat(100), " ex-termine"]) {
      expect(origineLivre(mauvais)).toBe("invalide");
    }
  });
});

describe("filtres de Mes livres", () => {
  it("range chaque exemple dans un seul filtre et compte juste", () => {
    const comptes = compterParFiltre(EXEMPLES);
    expect(comptes.toutes).toBe(EXEMPLES.length);
    const somme = FILTRES.filter((f) => f.cle !== "toutes").reduce((s, f) => s + comptes[f.cle], 0);
    expect(somme).toBe(EXEMPLES.length);
  });
  it("« À toi de jouer » ne contient que les livres qui attendent une réponse", () => {
    const ids = filtrerLivres(EXEMPLES, "a_toi_de_jouer").map((l) => l.id);
    expect(ids).toEqual(
      expect.arrayContaining([accordSommaire.id, accordDebut.id, accordLivreFini.id]),
    );
    expect(ids).not.toContain(enCours.id);
  });
  it("« En cours » reprend les livres arrêtés, sans crédit ou en panne : ils demandent encore du travail", () => {
    const ids = filtrerLivres(EXEMPLES, "en_cours").map((l) => l.id);
    for (const l of [enCours, arrete, creditsEpuises, plafondAtteint, enPanne, brouillon]) {
      expect(ids).toContain(l.id);
    }
  });
  it("Terminés et Anciens", () => {
    expect(filtrerLivres(EXEMPLES, "termines").map((l) => l.id)).toContain(termine.id);
    expect(filtrerLivres(EXEMPLES, "anciens").map((l) => l.id)).toEqual([ancien.id]);
  });
});

describe("carte d'un livre", () => {
  it("affiche la dépense sur le plafond en dollars", () => {
    expect(resumerCarte(enCours).depense).toBe("8,50 $ sur 60 $");
  });
  it("un brouillon n'affiche pas 0 $ mais dit qu'il n'est pas lancé", () => {
    expect(resumerCarte(brouillon).depense).toBe("Pas encore lancé");
  });
  it("liste les langues faites : le français puis les langues prêtes, jamais celles en cours", () => {
    const c = resumerCarte(termine);
    expect(c.langues.map((l) => l.code)).toEqual(["fr", "en"]);
    expect(c.peutAjouterLangue).toBe(true);
    expect(resumerCarte(enCours).peutAjouterLangue).toBe(false);
  });
  it("lie vers le suivi, ou vers l'accord quand le livre en attend un", () => {
    expect(resumerCarte(enCours).href).toBe("/livre/ex-en-cours/suivi");
    expect(resumerCarte(accordDebut).href).toBe("/livre/ex-accord-debut/accord");
  });
  it("garde la phrase d'état de l'état", () => {
    expect(resumerCarte(accordDebut).phrase).toBe(accordDebut.phraseEtat);
  });
});

describe("dates", () => {
  it("écrit la date en français, heure de Paris", () => {
    expect(formaterDateHeure("2026-01-12T16:30:00Z")).toBe("12 janvier à 17 h 30");
  });
  it("une date illisible devient « date inconnue », jamais un message technique", () => {
    expect(formaterDateHeure("pas une date")).toBe("date inconnue");
  });
});
