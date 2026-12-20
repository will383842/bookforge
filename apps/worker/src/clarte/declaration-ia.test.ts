import { describe, expect, it } from "vitest";
import { aiDisclosureSchema } from "@bookforge/shared";
import { deduireDeclarationIa, type FaitsDuLivre, type Provenance } from "./declaration-ia.js";

const TOUTES: Provenance[] = ["ia", "ia-mise-en-forme-par-code", "code", "humain", "inconnue"];
const base: FaitsDuLivre = {
  langue: "fr",
  texte: "ia",
  imagesInterieures: [],
  couverture: "humain",
  traduction: "aucune",
};
const ok = (f: FaitsDuLivre) => {
  const r = deduireDeclarationIa(f);
  if (!r.ok) throw new Error(`refusé : ${r.inconnus.join(", ")}`);
  return r;
};
const estIa = (p: Provenance) => p === "ia" || p === "ia-mise-en-forme-par-code";

describe("deduireDeclarationIa : table des provenances", () => {
  for (const p of TOUTES) {
    it(`texte « ${p} »`, () => {
      const r = deduireDeclarationIa({ ...base, texte: p });
      if (p === "inconnue") return expect(r).toEqual({ ok: false, inconnus: ["texte"] });
      expect(ok({ ...base, texte: p }).declaration.text).toBe(estIa(p) ? "ai-generated" : "human");
    });
    it(`couverture « ${p} »`, () => {
      const r = deduireDeclarationIa({ ...base, texte: "humain", couverture: p });
      if (p === "inconnue") return expect(r).toEqual({ ok: false, inconnus: ["couverture"] });
      expect(ok({ ...base, texte: "humain", couverture: p }).declaration.images).toBe(
        estIa(p) ? "ai-generated" : "human",
      );
    });
    it(`une image intérieure « ${p} »`, () => {
      const f = { ...base, texte: "humain" as const, imagesInterieures: [p] };
      const r = deduireDeclarationIa(f);
      if (p === "inconnue")
        return expect(r).toEqual({ ok: false, inconnus: ["image intérieure 1"] });
      expect(ok(f).declaration.images).toBe(estIa(p) ? "ai-generated" : "human");
    });
    it(`traduction « ${p} »`, () => {
      const f = { ...base, traduction: p };
      const r = deduireDeclarationIa(f);
      if (p === "inconnue") return expect(r).toEqual({ ok: false, inconnus: ["traduction"] });
      expect(ok(f).declaration.translation).toBe(estIa(p) ? "ai-generated" : "human");
    });
  }

  it("une seule image IA suffit pour le champ images", () => {
    const f = {
      ...base,
      texte: "humain" as const,
      imagesInterieures: ["code", "humain", "ia"] as Provenance[],
    };
    expect(ok(f).declaration.images).toBe("ai-generated");
  });

  it("une image ChatGPT est « ia », même avec un titre posé par l'outil", () => {
    const f: FaitsDuLivre = { ...base, couverture: "ia-mise-en-forme-par-code" };
    const r = ok(f);
    expect(r.declaration.images).toBe("ai-generated");
    expect(r.declaration.statement).not.toMatch(/couverture composée|cover composed/i);
    expect(r.mentionLivre).not.toMatch(/composée/i);
  });

  it("toutes les inconnues sont listées, aucune déclaration", () => {
    const r = deduireDeclarationIa({
      langue: "fr",
      texte: "inconnue",
      imagesInterieures: ["ia", "inconnue"],
      couverture: "inconnue",
      traduction: "inconnue",
    });
    expect(r).toEqual({
      ok: false,
      inconnus: ["texte", "image intérieure 2", "couverture", "traduction"],
    });
    expect(r).not.toHaveProperty("declaration");
  });
});

describe("deduireDeclarationIa : cohérence texte et valeurs", () => {
  const combinaisons: FaitsDuLivre[] = [];
  for (const langue of ["fr", "en"] as const)
    for (const texte of TOUTES.slice(0, 4))
      for (const couverture of TOUTES.slice(0, 4))
        for (const traduction of [...TOUTES.slice(0, 4), "aucune" as const])
          combinaisons.push({ langue, texte, imagesInterieures: [], couverture, traduction });

  it("le schéma du kit accepte toujours la déclaration", () => {
    for (const f of combinaisons) {
      expect(aiDisclosureSchema.safeParse(ok(f).declaration).success).toBe(true);
    }
  });

  it("traduction aucune : valeur none et le mot n'apparaît nulle part", () => {
    for (const f of combinaisons.filter((c) => c.traduction === "aucune")) {
      const r = ok(f);
      expect(r.declaration.translation).toBe("none");
      expect(`${r.declaration.statement}\n${r.mentionLivre}`).not.toMatch(
        /traduction|translation/i,
      );
    }
  });

  it("traduction par IA : elle est nommée dans la mention et la formulation", () => {
    for (const langue of ["fr", "en"] as const) {
      const r = ok({ ...base, langue, traduction: "ia" });
      const mot = langue === "fr" ? /traduction/i : /translat/i;
      expect(r.mentionLivre).toMatch(mot);
      expect(r.declaration.statement).toMatch(mot);
    }
  });

  it("rien n'est généré par IA : aucune mention d'IA dans le livre", () => {
    const r = ok({ ...base, texte: "humain", couverture: "code" });
    expect(r.declaration.text).toBe("human");
    expect(r.declaration.images).toBe("human");
    expect(r.mentionLivre).toBe("");
  });

  it("texte IA : la mention en parle, dans la langue du livre", () => {
    expect(ok(base).mentionLivre).toMatch(/intelligence artificielle/i);
    expect(ok({ ...base, langue: "en" }).mentionLivre).toMatch(/artificial intelligence/i);
    expect(ok({ ...base, langue: "en" }).mentionLivre).not.toMatch(/intelligence artificielle/i);
  });

  it("couverture IA : elle est nommée, couverture humaine : elle ne l'est pas", () => {
    expect(ok({ ...base, couverture: "ia" }).mentionLivre).toMatch(/couverture/i);
    expect(ok({ ...base, couverture: "humain" }).mentionLivre).not.toMatch(/couverture/i);
  });

  it("déterministe", () => {
    expect(ok(base)).toEqual(ok({ ...base }));
  });

  it("aucune mention d'un contrôle humain : aucun fait enregistré ne la prouve", () => {
    for (const langue of ["fr", "en"] as const)
      for (const traduction of ["aucune", "ia"] as const) {
        const r = ok({ ...base, langue, traduction, couverture: "ia", imagesInterieures: ["ia"] });
        const tout = `${r.declaration.statement}\n${r.mentionLivre}`;
        expect(tout).not.toMatch(/humain|human|supervis|dirigé|validé|judged|validated|directed/i);
      }
  });

  it("chaque phrase est accordée en genre et en nombre (français)", () => {
    const r = ok({ ...base, texte: "humain", couverture: "humain", traduction: "humain" });
    expect(r.declaration.statement).toBe(
      "Texte : non généré par IA. Images : non générées par IA. Traduction : non générée par IA.",
    );
  });
});
