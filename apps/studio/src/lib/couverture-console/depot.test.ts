import { describe, expect, it, vi } from "vitest";
import { POIDS_MAX_OCTETS } from "./controle-image";
import { traiterDepot, type DependancesDepot } from "./depot";
import { faussePng } from "./images-test";

const COTES = { largeurPx: 3900, hauteurPx: 2850 };

function dependances(surcharge: Partial<DependancesDepot> = {}): DependancesDepot {
  return {
    lireLivre: vi.fn(async () => ({ statut: "ok" as const, cotes: COTES })),
    garder: vi.fn(async () => undefined),
    ...surcharge,
  };
}

/** Un fichier dont on peut compter les lectures (`arrayBuffer`) et fixer la taille annoncée. */
function fichier(octets: Uint8Array, tailleAnnoncee = octets.length) {
  const lire = vi.fn(async () =>
    octets.buffer.slice(octets.byteOffset, octets.byteOffset + octets.byteLength),
  );
  return { lire, valeur: { size: tailleAnnoncee, arrayBuffer: lire } };
}

describe("dépôt d'une image : gardes avant l'écriture", () => {
  it("la taille est contrôlée AVANT de lire le fichier", async () => {
    const f = fichier(new Uint8Array(4), POIDS_MAX_OCTETS + 1);
    const d = dependances();
    const r = await traiterDepot("ex-termine", f.valeur, d);
    expect(r).toMatchObject({ etat: "refusee" });
    expect(f.lire).not.toHaveBeenCalled();
    expect(d.garder).not.toHaveBeenCalled();
  });

  it("un livre inconnu : refusé, rien n'est écrit", async () => {
    const d = dependances({ lireLivre: vi.fn(async () => ({ statut: "introuvable" as const })) });
    const r = await traiterDepot("ex-inconnu", fichier(faussePng(3900, 2850)).valeur, d);
    expect(r).toMatchObject({
      etat: "refusee",
      raison: expect.stringMatching(/livre.*(introuvable|existe)/i),
    });
    expect(d.garder).not.toHaveBeenCalled();
  });

  it("un livre illisible (réseau, réponse abîmée) : refusé, rien n'est écrit, jamais de « fait » sans cotes", async () => {
    const d = dependances({ lireLivre: vi.fn(async () => ({ statut: "illisible" as const })) });
    const r = await traiterDepot("ex-termine", fichier(faussePng(3900, 2850)).valeur, d);
    expect(r).toMatchObject({ etat: "refusee", raison: expect.stringMatching(/pas lisible/i) });
    expect(d.garder).not.toHaveBeenCalled();
  });

  it("un ancien livre ou un identifiant douteux : refusé sans lire le livre", async () => {
    for (const id of ["cm1abcdefghijklmnopqrstuv", "../x", ""]) {
      const d = dependances();
      const r = await traiterDepot(id, fichier(faussePng(3900, 2850)).valeur, d);
      expect(r.etat).toBe("refusee");
      expect(d.lireLivre).not.toHaveBeenCalled();
    }
  });

  it("pas de fichier : refusé", async () => {
    const d = dependances();
    expect(await traiterDepot("ex-termine", null, d)).toMatchObject({ etat: "refusee" });
    expect(d.garder).not.toHaveBeenCalled();
  });

  it("une image qui ne passe pas le contrôle n'est pas gardée", async () => {
    const d = dependances();
    const r = await traiterDepot("ex-termine", fichier(faussePng(3900, 3900)).valeur, d);
    expect(r).toMatchObject({ etat: "refusee", raison: expect.stringMatching(/proportions/i) });
    expect(d.garder).not.toHaveBeenCalled();
  });

  it("image saine, livre lisible : gardée, proportions « fait »", async () => {
    const d = dependances();
    const r = await traiterDepot("ex-termine", fichier(faussePng(3900, 2850)).valeur, d);
    expect(r).toMatchObject({ etat: "gardee", format: "png", proportions: "fait" });
    expect(d.garder).toHaveBeenCalledTimes(1);
  });

  it("livre lisible sans cotes de demande : gardée, proportions « non fait »", async () => {
    const d = dependances({
      lireLivre: vi.fn(async () => ({ statut: "ok" as const, cotes: null })),
    });
    const r = await traiterDepot("ex-termine", fichier(faussePng(3900, 2850)).valeur, d);
    expect(r).toMatchObject({ etat: "gardee", proportions: "non fait" });
  });

  it("l'écriture échoue : phrase claire, pas d'erreur brute", async () => {
    const d = dependances({
      garder: vi.fn(async () => {
        throw new Error("EACCES /home/x");
      }),
    });
    const r = await traiterDepot("ex-termine", fichier(faussePng(3900, 2850)).valeur, d);
    expect(r).toMatchObject({ etat: "refusee" });
    expect(JSON.stringify(r)).not.toMatch(/EACCES|\/home/);
  });
});
