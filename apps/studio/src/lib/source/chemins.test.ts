import { describe, expect, it } from "vitest";
import {
  accordSommaire,
  enCours,
  termine,
} from "../../../../../packages/shared/src/console/exemples";
import type { EtatLivre } from "../../../../../packages/shared/src/console/etat";
import { cheminSur, encoderChemin, livreValide, resoudreCible } from "./chemins";
import type { RefContenu } from "./types";

describe("livreValide", () => {
  it("accepte un identifiant de forme simple, refuse le reste", () => {
    expect(livreValide("ex-termine")).toBe(true);
    for (const x of ["", "ab", "../x", "a/b", "-abc", 12, null, "x".repeat(65)])
      expect(livreValide(x)).toBe(false);
  });
});

describe("cheminSur : chemin strict", () => {
  it("découpe un chemin propre", () =>
    expect(cheminSur("publie/livre.pdf")).toEqual(["publie", "livre.pdf"]));
  it.each([
    ["vide", ""],
    ["trop long", `${"a".repeat(150)}/${"b".repeat(150)}/c`],
    ["remontée", "a/../b"],
    ["antislash", "a\\b"],
    ["pourcent", "a/%2e%2e/b"],
    ["point final", "a/b."],
    ["dossier .git", "a/.git/b"],
    ["segment vide", "a//b"],
    ["segment caché", "a/.cache"],
    ["deux-points", "a:b"],
  ])("refuse : %s", (_n, c) => expect(cheminSur(c)).toBeNull());
});

describe("encoderChemin", () => {
  it("encode chaque segment, jamais la barre", () =>
    expect(encoderChemin(["a b", "c.md"])).toBe("a%20b/c.md"));
});

describe("resoudreCible : tout vient de l'état validé", () => {
  const ref = (nature: string, cle: string): RefContenu => ({ nature, cle }) as RefContenu;

  it("refuse une référence mal formée", () => {
    for (const r of [
      null,
      "x",
      ref("evil", "0"),
      { nature: "chapitre", cle: 3 },
      ref("chapitre", "x".repeat(101)),
    ] as unknown[])
      expect(resoudreCible(termine, r as RefContenu)).toBeNull();
  });

  it("chapitre : chemin et empreinte de l'état ; inconnu = null", () => {
    const c = enCours.chapitres.find((x) => x.chemin !== null)!;
    const r = resoudreCible(enCours, ref("chapitre", String(c.numero)));
    expect(r?.chemin).toBe(c.chemin);
    expect(r?.empreinte).toBe(c.empreinte);
    expect(r?.release).toBe(false);
    expect(resoudreCible(enCours, ref("chapitre", "999"))).toBeNull();
  });

  it("partie de l'accord", () => {
    const p = accordSommaire.accordAttendu?.parties[0];
    if (p === undefined) throw new Error("exemple sans partie");
    const r = resoudreCible(accordSommaire, ref("partie", p.cle));
    expect(r?.chemin).toBe(p.chemin);
    expect(resoudreCible(accordSommaire, ref("partie", "inconnue"))).toBeNull();
    expect(resoudreCible(enCours, ref("partie", "x"))).toBeNull();
  });

  it("schéma", () => {
    const e: EtatLivre = {
      ...termine,
      schemas: [
        {
          id: "sch-1",
          nom: "Un schéma",
          chemin: "schemas/un.svg",
          etat: "pret",
          empreinte: termine.fichiersPublies[0]?.empreinte ?? null,
        },
      ] as EtatLivre["schemas"],
    };
    expect(resoudreCible(e, ref("schema", "sch-1"))?.chemin).toBe("schemas/un.svg");
    expect(resoudreCible(e, ref("schema", "autre"))).toBeNull();
  });

  it("couverture, demande d'image : chemin de l'état, nul = null", () => {
    const e = {
      ...termine,
      couverture: "couverture/face.png",
      demandeImage: "couverture/demande.md",
    };
    expect(resoudreCible(e, ref("couverture", "x"))?.chemin).toBe("couverture/face.png");
    expect(resoudreCible(e, ref("demande_image", "x"))?.chemin).toBe("couverture/demande.md");
    expect(resoudreCible({ ...e, couverture: null }, ref("couverture", "x"))).toBeNull();
    expect(resoudreCible({ ...e, demandeImage: null }, ref("demande_image", "x"))).toBeNull();
  });

  it("fiche Amazon : celle du livre, ou celle d'une langue", () => {
    const e = { ...termine, ficheAmazon: "amazon/fiche-fr.md" };
    expect(resoudreCible(e, ref("fiche", "amazon"))?.chemin).toBe("amazon/fiche-fr.md");
    expect(resoudreCible(e, ref("fiche", "en"))?.chemin).toBe("amazon/fiche-en.md");
    expect(resoudreCible(e, ref("fiche", "xx"))).toBeNull();
    expect(resoudreCible({ ...e, ficheAmazon: null }, ref("fiche", "amazon"))).toBeNull();
  });

  it("pièce publiée : Release, avec son empreinte ; inconnue = null", () => {
    const f = termine.fichiersPublies[0]!;
    const r = resoudreCible(termine, ref("publie", f.nom));
    expect(r).toMatchObject({ release: true, chemin: f.chemin, empreinte: f.empreinte });
    const sans = {
      ...termine,
      fichiersPublies: [{ nom: "A", chemin: "publie/a.pdf" }],
    } as unknown as EtatLivre;
    expect(resoudreCible(sans, ref("publie", "A"))?.empreinte).toBeNull();
    expect(resoudreCible(termine, ref("publie", "inconnue"))).toBeNull();
  });

  it("chemin refusé dans l'état : jamais de lecture", () => {
    const e = { ...termine, couverture: "../secret" };
    expect(resoudreCible(e, ref("couverture", "x"))).toBeNull();
  });
});
