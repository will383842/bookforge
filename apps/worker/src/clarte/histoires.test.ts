import { describe, expect, it } from "vitest";
import { histoiresDuLivre, type HistoireR4, type RecitAuteur } from "./histoires.js";
import type { FaitR2, FaitR3 } from "./faits.js";

const hist = (id: string, url = `https://exemple.test/${id}`, extra = {}): HistoireR4 => ({
  id,
  title: `Titre ${id}`,
  summary: `Récit ${id}`,
  source: { url },
  ...extra,
});
const rien = { r2: null, r3: null };

describe("histoiresDuLivre", () => {
  it("R4 : statut sourcée", () => {
    const r = histoiresDuLivre({ stories: [hist("h1")] }, [], rien);
    expect(r).toHaveLength(1);
    expect(r[0]?.statut).toBe("sourcee");
    expect(r[0]?.texte).toBe("Récit h1");
  });

  it("récit de l'auteur : racontée, identifiants stables auteur-1, auteur-2", () => {
    const recits: RecitAuteur[] = [{ texte: "Un jour…" }, { texte: "Ensuite…" }];
    const r = histoiresDuLivre(null, recits, rien);
    expect(r.map((h) => h.id)).toEqual(["auteur-1", "auteur-2"]);
    expect(r.every((h) => h.statut === "racontee")).toBe(true);
    expect(r[0]?.consigne).toMatch(/rien (ne faut )?ajouter|n'ajoute/i);
  });

  it("récit sans accord : noms changés par défaut", () => {
    const [h] = histoiresDuLivre(null, [{ texte: "x" }], rien);
    expect(h?.consigne).toMatch(/noms? (sont )?chang/i);
  });

  it("récit avec accord de publication : vrais noms permis", () => {
    const [h] = histoiresDuLivre(null, [{ texte: "x", accordPublication: true }], rien);
    expect(h?.consigne).toContain("vrais noms sont permis");
  });

  it("sans accord de publication : noms changés, vrais noms non permis", () => {
    const [h] = histoiresDuLivre(null, [{ texte: "x", accordPublication: false }], rien);
    expect(h?.consigne).toContain("Les noms sont changés");
    expect(h?.consigne).not.toContain("vrais noms sont permis");
  });

  it("accord donné mais noms changés demandés : noms changés", () => {
    const [h] = histoiresDuLivre(
      null,
      [{ texte: "x", accordPublication: true, nomsChanges: true }],
      rien,
    );
    expect(h?.consigne).toMatch(/noms? (sont )?chang/i);
  });

  it("histoire inventée : toujours annoncée au lecteur", () => {
    const [h] = histoiresDuLivre(null, [{ texte: "x", nature: "inventee" }], rien);
    expect(h?.statut).toBe("inventee");
    expect(h?.consigne).toMatch(/imagine|prenons un exemple/i);
  });

  it("histoire fondée sur un fait réfuté (même source) : écartée", () => {
    const r2: { facts: FaitR2[] } = {
      facts: [{ id: "f1", claim: "c", source: { url: "https://exemple.test/commune" } }],
    };
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "refute", note: "n" }] };
    const r = histoiresDuLivre(
      { stories: [hist("h1", "https://exemple.test/commune"), hist("h2")] },
      [],
      { r2, r3 },
    );
    expect(r.map((h) => h.id)).toEqual(["h2"]);
  });

  it("histoire liée par identifiant de fait réfuté : écartée", () => {
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "refute", note: "n" }] };
    const r = histoiresDuLivre({ stories: [hist("h1", undefined, { factIds: ["f1"] })] }, [], {
      r2: null,
      r3,
    });
    expect(r).toEqual([]);
  });

  it("lien incertain (aucun id ni source commune) : gardée avec réserve", () => {
    const r2: { facts: FaitR2[] } = {
      facts: [{ id: "f1", claim: "c", source: { url: "https://autre.test/x" } }],
    };
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "refute", note: "n" }] };
    const r = histoiresDuLivre({ stories: [hist("h1")] }, [], { r2, r3 });
    expect(r).toHaveLength(1);
    expect(r[0]?.consigne).toContain("Réserve");
  });

  it("id de fait lié absent de R3 : gardée avec réserve", () => {
    const r = histoiresDuLivre({ stories: [hist("h1", undefined, { factIds: ["f9"] })] }, [], {
      r2: null,
      r3: { facts: [{ factId: "f1", status: "confirme", note: "n" }] },
    });
    expect(r[0]?.consigne).toContain("Réserve");
  });

  it("histoire sûre (id confirmé) : aucune réserve", () => {
    const r = histoiresDuLivre({ stories: [hist("h1", undefined, { factIds: ["f1"] })] }, [], {
      r2: null,
      r3: { facts: [{ factId: "f1", status: "confirme", note: "n" }] },
    });
    expect(r[0]?.consigne).not.toContain("Réserve");
  });

  it("R3 contient refute puis confirme pour le même fait : histoire écartée", () => {
    const r3: { facts: FaitR3[] } = {
      facts: [
        { factId: "f1", status: "refute", note: "n" },
        { factId: "f1", status: "confirme", note: "n" },
      ],
    };
    const r = histoiresDuLivre({ stories: [hist("h1", undefined, { factIds: ["f1"] })] }, [], {
      r2: null,
      r3,
    });
    expect(r).toEqual([]);
  });

  it("même source écrite avec http, www et barre finale : réfutée", () => {
    const r2: { facts: FaitR2[] } = {
      facts: [{ id: "f1", claim: "c", source: { url: "http://exemple.test/a" } }],
    };
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "refute", note: "n" }] };
    const r = histoiresDuLivre({ stories: [hist("h1", "https://www.exemple.test/a/")] }, [], {
      r2,
      r3,
    });
    expect(r).toEqual([]);
  });

  it("la casse du chemin compte : /A et /a sont deux pages", () => {
    const r2: { facts: FaitR2[] } = {
      facts: [{ id: "f1", claim: "c", source: { url: "https://exemple.test/A" } }],
    };
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "refute", note: "n" }] };
    const r = histoiresDuLivre({ stories: [hist("h1", "https://exemple.test/a")] }, [], { r2, r3 });
    expect(r.map((h) => h.id)).toEqual(["h1"]);
  });

  it("récit d'auteur blanc ignoré, numérotation d'origine gardée", () => {
    const r = histoiresDuLivre(null, [{ texte: "a" }, { texte: "   " }, { texte: "c" }], rien);
    expect(r.map((h) => h.id)).toEqual(["auteur-1", "auteur-3"]);
  });

  it("fait lié seulement précaution : histoire gardée avec réserve", () => {
    const r3: { facts: FaitR3[] } = { facts: [{ factId: "f1", status: "precaution", note: "n" }] };
    const r = histoiresDuLivre({ stories: [hist("h1", undefined, { factIds: ["f1"] })] }, [], {
      r2: null,
      r3,
    });
    expect(r).toHaveLength(1);
    expect(r[0]?.consigne).toMatch(/réserve|prudence|précaution/i);
  });

  it("ordre : histoires R4 puis récits de l'auteur", () => {
    const r = histoiresDuLivre({ stories: [hist("h1")] }, [{ texte: "a" }], rien);
    expect(r.map((h) => h.id)).toEqual(["h1", "auteur-1"]);
  });
});
