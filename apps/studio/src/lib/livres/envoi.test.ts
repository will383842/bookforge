import { describe, expect, it } from "vitest";
import {
  appliquerResultat,
  commencerEnvoi,
  etatInitial,
  libelleEnvoi,
  type EtatEnvoi,
} from "./envoi";

describe("machine d'envoi d'une commande", () => {
  it("démarre une fois : le second clic ne crée rien", () => {
    const e1 = commencerEnvoi(etatInitial);
    expect(e1).not.toBeNull();
    expect(commencerEnvoi(e1 as EtatEnvoi)).toBeNull();
  });
  it("une commande envoyée est « en attente de prise en compte », jamais « faite »", () => {
    const e = appliquerResultat({ phase: "envoi" }, { statut: "envoyee", id: "cmd-1", passage: 4 });
    expect(e).toEqual({ phase: "en_attente", id: "cmd-1" });
    expect(libelleEnvoi(e)).toMatch(/En attente de prise en compte/);
    expect(libelleEnvoi(e)).not.toMatch(/c'est fait/i);
  });
  it("déjà envoyée : même attente, sans nouvelle commande", () => {
    expect(
      appliquerResultat({ phase: "envoi" }, { statut: "deja_envoyee", id: "cmd-1" }).phase,
    ).toBe("en_attente");
  });
  it("incertaine : on peut réessayer, avec le MÊME identifiant côté appelant", () => {
    const e = appliquerResultat({ phase: "envoi" }, { statut: "incertaine", id: "cmd-1" });
    expect(e.phase).toBe("incertaine");
    expect(commencerEnvoi(e)).not.toBeNull();
  });
  it("refusée : la raison du moteur est gardée et affichée telle quelle", () => {
    const e = appliquerResultat(
      { phase: "envoi" },
      { statut: "refusee", raison: "Le moteur refuse un plafond au-dessus de 500 $." },
    );
    expect(e).toEqual({
      phase: "refusee",
      raison: "Le moteur refuse un plafond au-dessus de 500 $.",
    });
    expect(libelleEnvoi(e)).toContain("500 $");
  });
  it("après un refus ou une attente confirmée, on peut recommencer ; pas pendant l'attente", () => {
    expect(commencerEnvoi({ phase: "refusee", raison: "x" })).not.toBeNull();
    expect(commencerEnvoi({ phase: "en_attente", id: "cmd-1" })).toBeNull();
  });
  it("une raison de refus de l'empreinte périmée est reconnue", () => {
    const e = appliquerResultat(
      { phase: "envoi" },
      {
        statut: "refusee",
        raison: "Le texte a changé depuis ta lecture : relis-le puis recommence.",
      },
    );
    expect(e.phase === "refusee" && e.perimee).toBe(true);
  });
});

import { libelleEnvoi as libelle2, peutAgir, peutRecommencer } from "./envoi";

describe("phases ajoutées par le suivi", () => {
  it("acceptée : dit « prise en compte », boutons de nouveau actifs", () => {
    const e: EtatEnvoi = { phase: "acceptee", id: "cmd-1" };
    expect(libelle2(e)).toMatch(/prise en compte/i);
    expect(commencerEnvoi(e)).not.toBeNull();
    expect(peutRecommencer(e)).toBe(true);
  });
  it("attente longue : propose d'actualiser, ne renvoie pas", () => {
    const e: EtatEnvoi = { phase: "attente_longue", id: "cmd-1" };
    expect(libelle2(e)).toMatch(/actualis/i);
    expect(commencerEnvoi(e)).toBeNull();
  });
});

describe("donnée du cache", () => {
  it("aucun geste sur une donnée venue du cache, même au repos", () => {
    expect(peutAgir({ phase: "repos" }, true)).toBe(false);
    expect(peutAgir({ phase: "repos" }, false)).toBe(true);
    expect(peutAgir({ phase: "en_attente", id: "cmd-1" }, false)).toBe(false);
  });
});
