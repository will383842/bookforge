import { describe, expect, it } from "vitest";
import { commandeSchema, empreintePerimee } from "@bookforge/shared";
import {
  accordDebut,
  accordLivreFini,
  accordSommaire,
  enCours,
} from "../../../../../packages/shared/src/console/exemples";
import { construireAccord, defautsAEtudier, peutContinuer } from "./accords";

const ID = "cmd-test-0001";

describe("accord Sommaire", () => {
  it("« Oui, continue » porte l'empreinte de l'accord affiché", () => {
    const r = construireAccord({ etat: accordSommaire, id: ID, decision: "continuer" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.commande).toMatchObject({
        type: "accord",
        accord: "sommaire",
        decision: "continuer",
        empreinte: accordSommaire.accordAttendu!.empreinte,
        livre: accordSommaire.id,
      });
      expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    }
  });
  it("la promesse et le sommaire se refusent séparément, chacun avec son empreinte", () => {
    const parties = accordSommaire.accordAttendu!.parties;
    expect(parties.map((p) => p.cle)).toEqual(["promesse", "sommaire"]);
    for (const p of parties) {
      const r = construireAccord({
        etat: accordSommaire,
        id: ID,
        decision: "a_revoir",
        partie: p.cle,
        remarque: "Trop vague.",
      });
      expect(r.ok && r.commande).toMatchObject({ partie: p.cle, empreinte: p.empreinte });
      if (r.ok) expect(empreintePerimee(r.commande, accordSommaire)).toBe(false);
    }
  });
  it("une partie inconnue est refusée", () => {
    const r = construireAccord({
      etat: accordSommaire,
      id: ID,
      decision: "a_revoir",
      partie: "autre",
      remarque: "x",
    });
    expect(r.ok).toBe(false);
  });
});

describe("« À revoir » exige une remarque", () => {
  it.each(["", "   ", undefined])("remarque %j refusée", (remarque) => {
    const r = construireAccord({
      etat: accordDebut,
      id: ID,
      decision: "a_revoir",
      ...(remarque === undefined ? {} : { remarque }),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toMatch(/remarque/i);
  });
  it("la remarque est gardée telle quelle, accents et guillemets compris", () => {
    const texte = "Le chapitre 1 est trop long : « c'est l'essentiel » — à resserrer.";
    const r = construireAccord({
      etat: accordDebut,
      id: ID,
      decision: "a_revoir",
      remarque: texte,
    });
    expect(r.ok && r.commande).toMatchObject({ remarque: texte });
  });
});

describe("accord Livre fini : une décision pour chaque défaut", () => {
  it("seuls les défauts en attente sont à étudier", () => {
    expect(defautsAEtudier(accordLivreFini).map((d) => d.id)).toEqual(["def-001"]);
  });
  it("un défaut sans décision bloque « Oui, continue »", () => {
    expect(peutContinuer(accordLivreFini, {})).toBe(false);
    expect(
      construireAccord({ etat: accordLivreFini, id: ID, decision: "continuer", decisions: {} }).ok,
    ).toBe(false);
  });
  it("accepter sans raison bloque encore ; avec raison, ça passe", () => {
    expect(
      peutContinuer(accordLivreFini, { "def-001": { action: "accepter", raison: "  " } }),
    ).toBe(false);
    expect(
      peutContinuer(accordLivreFini, { "def-001": { action: "accepter", raison: "Voulu." } }),
    ).toBe(true);
  });
  it("corriger et retirer n'exigent pas de raison", () => {
    for (const action of ["corriger", "retirer"] as const) {
      expect(peutContinuer(accordLivreFini, { "def-001": { action } })).toBe(true);
    }
  });
  it("la commande liste chaque défaut décidé et est valide", () => {
    const r = construireAccord({
      etat: accordLivreFini,
      id: ID,
      decision: "continuer",
      decisions: { "def-001": { action: "accepter", raison: "Voulu." } },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.commande).toMatchObject({
        defauts: [{ id: "def-001", action: "accepter", raison: "Voulu." }],
      });
      expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    }
  });
  it("ignore les décisions sur des défauts inconnus", () => {
    const r = construireAccord({
      etat: accordLivreFini,
      id: ID,
      decision: "continuer",
      decisions: { "def-001": { action: "retirer" }, "def-999": { action: "retirer" } },
    });
    expect(r.ok && r.commande.type === "accord" && r.commande.defauts?.map((d) => d.id)).toEqual([
      "def-001",
    ]);
  });
  it("« À revoir » n'exige pas de décision sur les défauts", () => {
    expect(
      construireAccord({
        etat: accordLivreFini,
        id: ID,
        decision: "a_revoir",
        remarque: "Reprends tout.",
      }).ok,
    ).toBe(true);
  });
});

describe("pas d'accord attendu", () => {
  it("refuse de construire une commande", () => {
    const r = construireAccord({ etat: enCours, id: ID, decision: "continuer" });
    expect(r.ok).toBe(false);
  });
});
