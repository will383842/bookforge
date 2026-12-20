/**
 * Tâche 3.3-c (D-189) : ce que l'assistant accepte, la commande l'accepte aussi ; promesse,
 * place d'Axion-IA.com, anciens brouillons.
 */
import { describe, expect, it } from "vitest";
import { LIMITES, brouillonSchema, brouillonVide, erreursEcran, type Brouillon } from "./brouillon";
import { construireCommandeLancer } from "./commande";
import { resumeReponses } from "./recap";
import { PLACES_AXION } from "./registres";

const livre = (extra: Partial<Brouillon> = {}): Brouillon => ({
  ...brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001"),
  titre: "Un titre",
  auteurNom: "Camille Essai",
  sujet: "Un sujet",
  lecteur: "Un lecteur",
  typeCle: "histoires-et-lecons",
  styleCle: "voix-de-l-auteur",
  ...extra,
});

describe("limites de l'assistant = limites du bref", () => {
  it("sujet, lecteur, auteur, histoires : 500, 500, 120, 30 de 2 000", () => {
    expect(LIMITES).toMatchObject({
      sujet: 500,
      lecteur: 500,
      promesse: 500,
      auteurNom: 120,
      histoire: 2000,
      histoires: 30,
    });
  });
  it("l'auteur trop long est nommé avec son dépassement", () => {
    const e = erreursEcran(livre({ auteurNom: "a".repeat(125) }), "titre");
    expect(e.auteurNom).toContain("5 de trop");
    expect(e.auteurNom).toContain("maximum 120");
  });
});

describe("ancien brouillon trop long : il s'ouvre, rien n'est coupé, l'écran dit de combien", () => {
  const ancien = () => {
    const { promesse: _p, ...sans } = livre({
      sujet: "s".repeat(2000),
      lecteur: "l".repeat(1500),
      auteurNom: "a".repeat(200),
      histoires: Array.from({ length: 50 }, () => "h".repeat(5000)),
    });
    return sans;
  };
  it("est lu par le schéma, sans promesse, avec une promesse vide par défaut", () => {
    const r = brouillonSchema.safeParse(ancien());
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.promesse).toBe("");
    expect(r.data.sujet).toHaveLength(2000);
    expect(r.data.histoires).toHaveLength(50);
  });
  it("les écrans nomment les dépassements", () => {
    const b = brouillonSchema.parse(ancien());
    expect(erreursEcran(b, "sujet").sujet).toContain("1500 de trop");
    expect(erreursEcran(b, "sujet").lecteur).toContain("1000 de trop");
    expect(erreursEcran(b, "titre").auteurNom).toContain("80 de trop");
    const h = erreursEcran(b, "histoires");
    expect(h.histoires).toContain("50");
    expect(h["histoires.0"]).toContain("3000 de trop");
  });
  it("plus de 30 histoires : refus nommé à l'écran et à l'envoi, rien de coupé", () => {
    const b = livre({ histoires: Array.from({ length: 31 }, () => "h") });
    expect(erreursEcran(b, "histoires").histoires).toMatch(/31.*30/);
    const r = construireCommandeLancer(b);
    expect(!r.ok && r.ecran).toBe("histoires");
    expect(b.histoires).toHaveLength(31);
  });
});

describe("promesse", () => {
  it("vide : absente de la commande (le sujet servira de promesse)", () => {
    const r = construireCommandeLancer(livre());
    expect(r.ok && r.commande.promesse).toBeUndefined();
  });
  it("remplie : part telle quelle, sans retouche", () => {
    const r = construireCommandeLancer(livre({ promesse: "Négocier un tarif sans s'excuser." }));
    expect(r.ok && r.commande.promesse).toBe("Négocier un tarif sans s'excuser.");
  });
  it("trop longue : l'écran du sujet nomme le dépassement", () => {
    const e = erreursEcran(livre({ promesse: "p".repeat(510) }), "sujet");
    expect(e.promesse).toContain("10 de trop");
    const r = construireCommandeLancer(livre({ promesse: "p".repeat(510) }));
    expect(!r.ok && r.ecran).toBe("sujet");
    expect(!r.ok && r.raison).toMatch(/^Promesse : /);
  });
  it("le récapitulatif la montre, ou dit que le sujet la remplace", () => {
    const l = (b: Brouillon) => resumeReponses(b).find((x) => x.cle === "promesse");
    expect(l(livre({ promesse: "Savoir négocier." }))?.valeur).toBe("Savoir négocier.");
    expect(l(livre())?.valeur).toMatch(/sujet/i);
    expect(l(livre())?.ecran).toBe("sujet");
  });
});

describe("place d'Axion-IA.com", () => {
  it("les places proposées sont celles du bref (hors « aucune »)", () => {
    expect(PLACES_AXION.map((p) => p.cle)).toEqual(["fin", "livre"]);
  });
  it.each(["fin", "livre"] as const)("place %s : envoyée dans la commande", (place) => {
    const r = construireCommandeLancer(livre({ axion: { actif: true, place } }));
    expect(r.ok && r.commande.placeMarque).toBe(place);
    expect(r.ok && r.commande.mentionAxionIa).toBe(true);
  });
  it("éteint : « aucune »", () => {
    const r = construireCommandeLancer(livre());
    expect(r.ok && r.commande.placeMarque).toBe("aucune");
    expect(r.ok && r.commande.mentionAxionIa).toBe(false);
  });
  it("ancienne place qui n'existe plus : à rechoisir, le brouillon s'ouvre", () => {
    const b = livre({ axion: { actif: true, place: "introduction" } });
    expect(erreursEcran(b, "axion").axionPlace).toMatch(/Choisis/);
    expect(construireCommandeLancer(b).ok).toBe(false);
  });
  it("le récapitulatif nomme la place choisie", () => {
    const l = resumeReponses(livre({ axion: { actif: true, place: "livre" } })).find(
      (x) => x.cle === "axion",
    );
    expect(l?.valeur).toMatch(/tout le livre/i);
    expect(l?.valeur).not.toMatch(/pas encore transmise/);
  });
});
