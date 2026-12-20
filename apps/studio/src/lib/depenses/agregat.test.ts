import { describe, expect, it } from "vitest";
import type { EtatLivre } from "@bookforge/shared";
import { EXEMPLES } from "../../../../../packages/shared/src/console/exemples";
import { calculerDepenses, lignesLangues, plafondFrancais } from "./agregat";

const somme = (xs: { centimes: number }[]): number => xs.reduce((s, x) => s + x.centimes, 0);

describe("calculerDepenses", () => {
  it("le total est égal à la somme des livres, des langues et des comptes (12 exemples)", () => {
    const r = calculerDepenses(EXEMPLES, []);
    expect(r.totalCentimes).toBe(EXEMPLES.reduce((s, e) => s + e.depense.totalCentimes, 0));
    expect(somme(r.parLivre)).toBe(r.totalCentimes);
    expect(somme(r.parLangue)).toBe(r.totalCentimes);
    expect(somme(r.parCompte)).toBe(r.totalCentimes);
    expect(Number.isInteger(r.totalCentimes)).toBe(true);
  });

  it("la répartition par mois n'existe pas dans l'état : « non mesuré », jamais 0", () => {
    const r = calculerDepenses(EXEMPLES, []);
    expect(r.parMois).toEqual({ mesure: false });
  });

  it("un livre illisible est signalé manquant : le total n'est plus présenté comme complet", () => {
    const r = calculerDepenses(EXEMPLES, ["livre-casse"]);
    expect(r.complet).toBe(false);
    expect(r.manquants).toEqual(["livre-casse"]);
    expect(r.totalCentimes).toBe(calculerDepenses(EXEMPLES, []).totalCentimes);
  });

  it("sans livre : total 0 mesuré et complet, listes vides", () => {
    const r = calculerDepenses([], []);
    expect(r).toMatchObject({ totalCentimes: 0, complet: true, parLivre: [], parLangue: [] });
  });

  it("additionne une même langue sur plusieurs livres", () => {
    const termine = EXEMPLES.find((e) => e.depense.parLangue.length > 1) as EtatLivre;
    const r = calculerDepenses([termine, termine], []);
    const fr = termine.depense.parLangue.find((l) => l.langue === "fr");
    expect(r.parLangue.find((l) => l.langue === "fr")?.centimes).toBe((fr?.centimes ?? 0) * 2);
  });

  it("une valeur non entière dans un état est refusée : le livre est compté manquant", () => {
    const faux = {
      ...EXEMPLES[0],
      id: "ex-faux",
      depense: { ...EXEMPLES[0]!.depense, totalCentimes: 10.5 },
    } as EtatLivre;
    const r = calculerDepenses([faux], []);
    expect(r.manquants).toContain("ex-faux");
    expect(r.totalCentimes).toBe(0);
    expect(r.complet).toBe(false);
  });

  it("trie les livres du plus cher au moins cher", () => {
    const r = calculerDepenses(EXEMPLES, []);
    const c = r.parLivre.map((l) => l.centimes);
    expect(c).toEqual([...c].sort((a, b) => b - a));
  });
});

describe("plafond par langue (3.8i point 2)", () => {
  const termine = EXEMPLES.find((e) => e.id === "ex-termine") as EtatLivre;

  it("le plafond du français = le total moins la somme des plafonds des autres langues", () => {
    // 12 000 au total, trois langues à 2 000 chacune : 6 000 pour le français.
    expect(plafondFrancais(termine)).toBe(6000);
  });
  it("sans autre langue, le français garde tout le plafond", () => {
    const sans = { ...termine, langues: [] } as EtatLivre;
    expect(plafondFrancais(sans)).toBe(12000);
  });
  it("résultat négatif : « non mesuré » (null), jamais un montant inventé", () => {
    const trop = {
      ...termine,
      depense: { ...termine.depense, plafondCentimes: 5000 },
    } as EtatLivre;
    expect(plafondFrancais(trop)).toBeNull();
  });
  it("une ligne par langue, français d'abord : l'anglais est « 15 $ sur 20 $ »", () => {
    const l = lignesLangues(termine);
    expect(l[0]).toMatchObject({ code: "fr", centimes: 4400, plafondCentimes: 6000 });
    expect(l.find((x) => x.code === "en")).toMatchObject({
      centimes: 1500,
      plafondCentimes: 2000,
    });
    expect(l.map((x) => x.code)).toEqual(["fr", "en", "no", "de"]);
  });
  it("une langue au bord du plafond reste visible : 19,90 $ sur 20 $", () => {
    const bord = {
      ...termine,
      langues: termine.langues.map((x) => (x.code === "en" ? { ...x, depenseCentimes: 1990 } : x)),
      depense: {
        ...termine.depense,
        totalCentimes: termine.depense.totalCentimes + 490,
        parLangue: termine.depense.parLangue.map((x) =>
          x.langue === "en" ? { ...x, centimes: 1990 } : x,
        ),
      },
    } as EtatLivre;
    expect(lignesLangues(bord).find((x) => x.code === "en")).toMatchObject({
      centimes: 1990,
      plafondCentimes: 2000,
    });
  });
  it("calculerDepenses range ces lignes sous chaque livre", () => {
    const r = calculerDepenses([termine], []);
    expect(r.parLivre[0]?.langues.map((x) => x.code)).toEqual(["fr", "en", "no", "de"]);
  });
});
