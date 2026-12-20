import { describe, expect, it } from "vitest";
import { commandeSchema, VERSION_ETAT } from "@bookforge/shared";
import { brouillonVide, type Brouillon } from "./brouillon";
import { construireCommandeLancer, estimerCout, resumeReponses } from "./commande";

function livre(extra: Partial<Brouillon> = {}): Brouillon {
  return {
    ...brouillonVide("b-test0001", "2026-12-19T10:00:00.000Z", "c-test0001"),
    titre: "Le prix du silence : « négocier » sans s’excuser — 100 % vrai",
    sousTitre: "Un guide pour ceux qui vendent",
    auteurId: "a-abc123",
    auteurNom: "Camille Essai",
    sujet: "Apprendre à négocier sans se justifier.",
    lecteur: "Un indépendant qui vend ses services.",
    typeCle: "histoires-et-lecons",
    styleCle: "voix-de-l-auteur",
    histoires: ["Mon premier client m’a dit non.", "  ", "Un mardi, j’ai relancé."],
    longueur: 20_000,
    formatPapier: "5.5x8.5",
    plafondCentimes: 7500,
    ...extra,
  };
}

describe("commande « lancer »", () => {
  it("produit une commande valide pour commandeSchema, identique aux réponses", () => {
    const r = construireCommandeLancer(livre());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    expect(r.commande).toMatchObject({
      version: VERSION_ETAT,
      type: "lancer",
      id: "c-test0001",
      livre: "b-test0001",
      titre: "Le prix du silence : « négocier » sans s’excuser — 100 % vrai",
      sousTitre: "Un guide pour ceux qui vendent",
      auteur: "Camille Essai",
      sujet: "Apprendre à négocier sans se justifier.",
      lecteur: "Un indépendant qui vend ses services.",
      typeLivre: "histoires-et-lecons",
      style: "voix-de-l-auteur",
      styleModele: null,
      mentionAxionIa: false,
      longueurVisee: 20_000,
      formatPapier: "5.5x8.5",
      paiement: "credits_api",
      plafondCentimes: 7500,
    });
  });

  it("garde le titre au caractère près (accents, guillemets, espaces insécables, nombre)", () => {
    const titre = "L’art du « non » : 7 règles\u00a0!";
    const r = construireCommandeLancer(livre({ titre }));
    expect(r.ok && r.commande.titre).toBe(titre);
  });

  it("retire les histoires vides et garde les autres dans l'ordre", () => {
    const r = construireCommandeLancer(livre());
    expect(r.ok && r.commande.histoires).toEqual([
      "Mon premier client m’a dit non.",
      "Un mardi, j’ai relancé.",
    ]);
  });

  it("sans histoire : liste vide, jamais d'invention", () => {
    const r = construireCommandeLancer(livre({ histoires: [] }));
    expect(r.ok && r.commande.histoires).toEqual([]);
  });

  it("sous-titre vide : nul", () => {
    const r = construireCommandeLancer(livre({ sousTitre: "   " }));
    expect(r.ok && r.commande.sousTitre).toBeNull();
  });

  it("style d'après un livre : le livre modèle voyage dans la commande", () => {
    const r = construireCommandeLancer(
      livre({
        styleCle: "d-apres-un-livre",
        styleModele: { titre: "Un livre", auteur: "Quelqu'un" },
      }),
    );
    expect(r.ok && r.commande.styleModele).toEqual({ titre: "Un livre", auteur: "Quelqu'un" });
  });

  it("style prêt : le livre modèle saisi puis abandonné ne part pas", () => {
    const r = construireCommandeLancer(livre({ styleModele: { titre: "Reste", auteur: "Reste" } }));
    expect(r.ok && r.commande.styleModele).toBeNull();
  });

  it("Axion-IA éteint par défaut ; allumé, la commande le dit", () => {
    const r = construireCommandeLancer(livre({ axion: { actif: true, place: "fin" } }));
    expect(r.ok && r.commande.mentionAxionIa).toBe(true);
  });

  it("refuse un brouillon incomplet en disant quoi", () => {
    const r = construireCommandeLancer(livre({ titre: "", typeCle: null }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.ecran).toBe("titre");
    expect(r.raison).toMatch(/titre/i);
  });

  it("refuse un texte trop long avec son dépassement", () => {
    const r = construireCommandeLancer(livre({ sujet: "s".repeat(2050) }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.raison).toContain("50 de trop");
  });

  it("reprend l'identifiant de la commande du brouillon : deux appels, une seule commande", () => {
    const a = construireCommandeLancer(livre());
    const b = construireCommandeLancer(livre());
    expect(a.ok && b.ok && a.commande.id === b.commande.id).toBe(true);
  });
});

describe("estimation du coût", () => {
  it("est une fourchette en centimes entiers, croissante avec la longueur", () => {
    const court = estimerCout(10_000);
    const long = estimerCout(40_000);
    for (const e of [court, long]) {
      expect(Number.isInteger(e.minCentimes)).toBe(true);
      expect(Number.isInteger(e.maxCentimes)).toBe(true);
      expect(e.minCentimes).toBeLessThan(e.maxCentimes);
    }
    expect(long.maxCentimes).toBeGreaterThan(court.maxCentimes);
  });
  it("reprend l'ordre de grandeur 35 à 70 $ pour la longueur par défaut", () => {
    expect(estimerCout(25_000)).toEqual({ minCentimes: 3500, maxCentimes: 7000 });
  });
});

describe("récapitulatif", () => {
  it("liste chaque réponse avec l'écran où la modifier, et dit « aucune » pour des histoires vides", () => {
    const lignes = resumeReponses(livre({ histoires: [] }));
    expect(lignes.map((l) => l.ecran)).toEqual(
      expect.arrayContaining([
        "titre",
        "sujet",
        "type",
        "style",
        "histoires",
        "axion",
        "longueur",
        "paiement",
      ]),
    );
    const h = lignes.find((l) => l.ecran === "histoires");
    expect(h?.valeur).toMatch(/n'inventera/);
  });
  it("affiche le plafond en dollars", () => {
    const p = resumeReponses(livre()).find((l) => l.cle === "plafond");
    expect(p?.valeur).toBe("75 $");
  });
});

describe("commande « lancer » : messages de refus", () => {
  it("nomme l'écran et le champ pour une histoire trop longue", () => {
    const r = construireCommandeLancer(livre({ histoires: ["ok", "h".repeat(5004)] }));
    expect(!r.ok && r.ecran).toBe("histoires");
    expect(!r.ok && r.raison).toMatch(/^Histoires : .*4 de trop/);
  });
  it("nomme le livre modèle manquant", () => {
    const r = construireCommandeLancer(livre({ styleCle: "d-apres-un-livre" }));
    expect(!r.ok && r.ecran).toBe("style");
    expect(!r.ok && r.raison).toMatch(/^Livre modèle : /);
  });
  it("refuse Axion-IA allumé sans place", () => {
    const r = construireCommandeLancer(livre({ axion: { actif: true, place: null } }));
    expect(!r.ok && r.ecran).toBe("axion");
  });
});
