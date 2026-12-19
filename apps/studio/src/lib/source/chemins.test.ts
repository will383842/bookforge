import { describe, expect, it } from "vitest";
import { accordSommaire, termine } from "../../../../../packages/shared/src/console/exemples";
import type { EtatLivre } from "../../../../../packages/shared/src/console/etat";
import { cheminSur, encoderChemin, livreValide, resoudreCible } from "./chemins";

describe("cheminSur (règle 18)", () => {
  it("accepte un chemin simple et le découpe", () => {
    expect(cheminSur("chapitres/01.md")).toEqual(["chapitres", "01.md"]);
  });
  it.each([
    "",
    "..\\x",
    "%2e%2e/x",
    "a?ref=main",
    "a#b",
    "C:x",
    ".git/config",
    "//hote/x",
    "/abs",
    "a//b",
    "a/./b",
    "a/../b",
    "a\\b",
    "a/b.",
    ".caché",
    "x".repeat(301),
    `${"y".repeat(152)}/a`,
  ])("refuse %j", (c) => {
    expect(cheminSur(c)).toBeNull();
  });
  it("encode chaque segment", () => {
    expect(encoderChemin(["a b", "é.md"])).toBe("a%20b/%C3%A9.md");
  });
  it("valide l'identifiant de livre", () => {
    expect(livreValide("ex-termine")).toBe(true);
    for (const v of ["../x", "a", "", 3, null, "a/b"]) expect(livreValide(v)).toBe(false);
  });
});

describe("resoudreCible : le chemin vient de l'état, jamais du navigateur", () => {
  const e: EtatLivre = {
    ...termine,
    couverture: "couverture/face.png",
    ficheAmazon: "amazon/fiche-fr.md",
    demandeImage: "couverture/demande.md",
    fichiersPublies: [
      { nom: "Livre", chemin: "publie/livre.epub", empreinte: "9".repeat(64) } as never,
    ],
  };
  it("chaque nature", () => {
    expect(resoudreCible(e, { nature: "chapitre", cle: "1" })?.chemin).toBe("chapitres/01.md");
    expect(resoudreCible(e, { nature: "schema", cle: "sch-001" })?.chemin).toBe(
      "schemas/calendrier.svg",
    );
    expect(resoudreCible(e, { nature: "couverture", cle: "x" })?.chemin).toBe(
      "couverture/face.png",
    );
    expect(resoudreCible(e, { nature: "fiche", cle: "amazon" })?.chemin).toBe("amazon/fiche-fr.md");
    expect(resoudreCible(e, { nature: "fiche", cle: "en" })?.chemin).toBe("amazon/fiche-en.md");
    expect(resoudreCible(e, { nature: "fiche", cle: "zz" })).toBeNull();
    expect(resoudreCible(e, { nature: "demande_image", cle: "x" })?.chemin).toBe(
      "couverture/demande.md",
    );
    const p = resoudreCible(e, { nature: "publie", cle: "Livre" });
    expect(p).toMatchObject({ release: true, empreinte: "9".repeat(64) });
    expect(resoudreCible(e, { nature: "publie", cle: "Inconnu" })).toBeNull();
  });
  it("partie d'un accord", () => {
    const parties = accordSommaire.accordAttendu?.parties ?? [];
    expect(parties.length).toBeGreaterThan(0);
    const p0 = parties[0]!;
    expect(resoudreCible(accordSommaire, { nature: "partie", cle: p0.cle })?.chemin).toBe(
      p0.chemin,
    );
    expect(resoudreCible(accordSommaire, { nature: "partie", cle: "nope" })).toBeNull();
    expect(resoudreCible(termine, { nature: "partie", cle: p0.cle })).toBeNull();
  });
  it("sans chemin, cle trop longue, nature ou référence invalide : refus", () => {
    expect(
      resoudreCible({ ...e, couverture: null }, { nature: "couverture", cle: "x" }),
    ).toBeNull();
    expect(resoudreCible(e, { nature: "chapitre", cle: "x".repeat(101) })).toBeNull();
    expect(resoudreCible(e, { nature: "chapitre", cle: "99" })).toBeNull();
    expect(resoudreCible(e, null as never)).toBeNull();
    expect(resoudreCible(e, { nature: "chapitre", cle: 1 as never })).toBeNull();
  });
  it("refuse un chemin d'état hostile même s'il passe le schéma", () => {
    const h = { ...e, couverture: "a?x=1" };
    expect(resoudreCible(h, { nature: "couverture", cle: "x" })).toBeNull();
  });
});
