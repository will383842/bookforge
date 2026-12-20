/**
 * Test d'accord (3.3-c, D-189) : ce que l'assistant produit aux limites exactes, le moteur
 * (`briefDepuisLancer`) l'accepte ; un caractère de plus est refusé par l'assistant AVANT
 * l'envoi. Aucune base ni réseau : il relie seulement deux modules, d'où son nom.
 */
import { describe, expect, it } from "vitest";
import { briefDepuisLancer } from "./lancer";
import {
  LIMITES,
  brouillonVide,
  erreursEcran,
  type Brouillon,
} from "../../../apps/studio/src/lib/nouveau/brouillon";
import { construireCommandeLancer } from "../../../apps/studio/src/lib/nouveau/commande";

const biographie = { texte: "Camille écrit des guides pratiques.", versionFiche: 3 };

const livre = (extra: Partial<Brouillon> = {}): Brouillon => ({
  ...brouillonVide("b-accord001", "2026-12-20T10:00:00.000Z", "c-accord001"),
  titre: "Un titre",
  auteurNom: "Camille Essai",
  sujet: "Un sujet",
  lecteur: "Un lecteur",
  typeCle: "histoires-et-lecons",
  styleCle: "voix-de-l-auteur",
  ...extra,
});

const limites = (): Partial<Brouillon> => ({
  auteurNom: "a".repeat(LIMITES.auteurNom),
  sujet: "s".repeat(LIMITES.sujet),
  lecteur: "l".repeat(LIMITES.lecteur),
  promesse: "p".repeat(LIMITES.promesse),
  histoires: Array.from({ length: LIMITES.histoires }, () => "h".repeat(LIMITES.histoire)),
  axion: { actif: true, place: "livre" },
});

describe("accord assistant / moteur aux limites exactes", () => {
  it("les nombres sont 500, 2 000, 30 et 120", () => {
    expect([LIMITES.sujet, LIMITES.histoire, LIMITES.histoires, LIMITES.auteurNom]).toEqual([
      500, 2000, 30, 120,
    ]);
  });

  it("la commande aux limites exactes est acceptée par le moteur", () => {
    const r = construireCommandeLancer(livre(limites()));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const brief = briefDepuisLancer(r.commande, { biographie });
    expect(brief.ok).toBe(true);
    if (!brief.ok) return;
    expect(brief.brief.promesse).toBe("p".repeat(500));
    expect(brief.brief.placeMarque).toBe("livre");
    expect(brief.options.brand).toBe("livre-de-marque");
    expect(brief.avis).toEqual([]);
  });

  it("sans promesse ni place : acceptée, le sujet sert de promesse", () => {
    const r = construireCommandeLancer(livre());
    if (!r.ok) throw new Error("attendu : ok");
    const brief = briefDepuisLancer(r.commande, { biographie });
    if (!brief.ok) throw new Error("attendu : ok");
    expect(brief.brief.promesse).toBe("Un sujet");
    expect(brief.brief.placeMarque).toBe("aucune");
  });

  it.each<[string, keyof ReturnType<typeof limites>, number]>([
    ["auteur", "auteurNom", 121],
    ["sujet", "sujet", 501],
    ["lecteur", "lecteur", 501],
    ["promesse", "promesse", 501],
  ])("%s : un caractère de plus est refusé par l'assistant, avant l'envoi", (_nom, cle, n) => {
    const r = construireCommandeLancer(livre({ ...limites(), [cle]: "x".repeat(n) }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toMatch(/1 de trop/);
  });

  it("histoire de 2 001 caractères ou 31 histoires : refusé avant l'envoi", () => {
    const longue = construireCommandeLancer(livre({ histoires: ["x".repeat(2001)] }));
    expect(!longue.ok && longue.ecran).toBe("histoires");
    const nombreuses = construireCommandeLancer(
      livre({ histoires: Array.from({ length: 31 }, () => "x") }),
    );
    expect(!nombreuses.ok && nombreuses.ecran).toBe("histoires");
    expect(
      Object.keys(erreursEcran(livre({ histoires: ["x".repeat(2001)] }), "histoires")),
    ).toEqual(["histoires.0"]);
  });
});
