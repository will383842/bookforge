import { describe, expect, it } from "vitest";
import { commandeSchema } from "@bookforge/shared";
import { construireDeclaration } from "./commande";

const base = { id: "cmd-1111", livre: "ex-termine", lien: "https://www.amazon.fr/dp/B0ABCDEFGH" };

describe("construireDeclaration", () => {
  it("produit une commande declarer_publication valide pour le schéma partagé", () => {
    const r = construireDeclaration(base);
    if (!r.ok) throw new Error(r.raison);
    expect(commandeSchema.safeParse(r.commande).success).toBe(true);
    expect(r.commande).toEqual({
      version: 1,
      id: "cmd-1111",
      livre: "ex-termine",
      type: "declarer_publication",
      lien: base.lien,
    });
  });

  it("porte la langue quand ce n'est pas le français", () => {
    const r = construireDeclaration({ ...base, langue: "en" });
    if (!r.ok) throw new Error(r.raison);
    expect(r.commande).toMatchObject({ langue: "en" });
  });

  it("refuse un lien non Amazon sans produire de commande", () => {
    const r = construireDeclaration({ ...base, lien: "https://evil.com/x" });
    expect(r.ok).toBe(false);
  });

  it("refuse un identifiant ou un livre invalide", () => {
    expect(construireDeclaration({ ...base, id: "" }).ok).toBe(false);
    expect(construireDeclaration({ ...base, livre: "../x" }).ok).toBe(false);
  });
});
