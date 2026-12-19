import { describe, expect, it } from "vitest";
import { AIDE_LIEN, validerLienAmazon } from "./lien";

describe("validerLienAmazon", () => {
  it.each([
    "https://www.amazon.fr/dp/B0ABCDEFGH",
    "https://amazon.com/dp/B0ABCDEFGH",
    "https://www.amazon.co.uk/dp/B0ABCDEFGH?ref=x",
    "https://www.amazon.de/dp/B0ABCDEFGH",
    "https://www.amazon.com.au/dp/B0ABCDEFGH",
    "https://smile.amazon.fr/dp/B0ABCDEFGH",
  ])("accepte %s", (lien) => {
    const r = validerLienAmazon(lien);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.lien).toBe(lien);
  });

  it.each([
    "https://www.amazon.fr/Le-petit-potager/dp/B0ABCDEFGH",
    "https://www.amazon.fr/gp/product/B0ABCDEFGH",
    "https://www.amazon.com/dp/2123456789/ref=sr_1_1",
  ])("accepte une page produit %s", (lien) => {
    expect(validerLienAmazon(lien).ok).toBe(true);
  });

  it.each([
    "https://www.amazon.fr/",
    "https://www.amazon.fr",
    "https://www.amazon.fr/gp/cart",
    "https://www.amazon.fr/ap/signin",
    "https://www.amazon.fr/s?k=potager",
    "https://www.amazon.fr/dp/",
    "https://www.amazon.fr/dp/B0ABCDEFG",
    "https://www.amazon.fr/dp/B0ABCDEFGHI",
    "https://www.amazon.fr/gp/product/court",
  ])("refuse %s : ce n'est pas une page de livre (identifiant à 10 caractères)", (lien) => {
    const r = validerLienAmazon(lien);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison).toMatch(/livre|page/i);
  });

  it("dit que la console ne peut pas savoir si c'est bien le livre de Will", () => {
    expect(AIDE_LIEN).toMatch(/ne peut pas (savoir|vérifier)/i);
  });

  it("enlève les espaces autour sans rien changer d'autre", () => {
    const r = validerLienAmazon("  https://www.amazon.fr/dp/B0ABCDEFGH \n");
    expect(r).toEqual({ ok: true, lien: "https://www.amazon.fr/dp/B0ABCDEFGH" });
  });

  it.each([
    ["javascript:alert(1)", "https"],
    ["JavaScript:alert(1)", "https"],
    ["http://www.amazon.fr/dp/B0ABCDEFGH", "https"],
    ["data:text/html,<b>x</b>", "https"],
    ["ftp://amazon.fr/x", "https"],
    ["//www.amazon.fr/dp/x", "https"],
    ["www.amazon.fr/dp/x", "https"],
  ])("refuse %s (pas en https)", (lien) => {
    const r = validerLienAmazon(lien);
    expect(r.ok).toBe(false);
  });

  it.each([
    "https://amazon.fr.evil.com/dp/x",
    "https://evilamazon.fr/dp/x",
    "https://www.amazon.fr@evil.com/dp/x",
    "https://amazon.evil.com/dp/x",
    "https://www.amazon.xyz/dp/x",
    "https://example.com/amazon.fr",
    "https://www.amazon.fr.evil.com/",
    "https://xn--amazn-ora.fr/dp/x",
  ])("refuse le faux domaine %s", (lien) => {
    const r = validerLienAmazon(lien);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.raison.length).toBeGreaterThan(5);
  });

  it("refuse un identifiant, un mot de passe ou un port dans le lien", () => {
    expect(validerLienAmazon("https://user:pw@www.amazon.fr/dp/x").ok).toBe(false);
    expect(validerLienAmazon("https://www.amazon.fr:8443/dp/x").ok).toBe(false);
  });

  it("refuse le vide, un lien illisible ou trop long", () => {
    expect(validerLienAmazon("").ok).toBe(false);
    expect(validerLienAmazon("   ").ok).toBe(false);
    expect(validerLienAmazon("https://").ok).toBe(false);
    expect(validerLienAmazon(`https://www.amazon.fr/${"a".repeat(2000)}`).ok).toBe(false);
  });

  it("refuse un caractère de contrôle ou un espace dans le lien", () => {
    expect(validerLienAmazon("https://www.amazon.fr/dp/x y").ok).toBe(false);
    expect(validerLienAmazon("https://www.amazon.fr/dp/x\u0000").ok).toBe(false);
  });

  it("le message de refus ne contient ni le lien saisi ni jargon technique", () => {
    const r = validerLienAmazon("javascript:alert(1)");
    if (r.ok) throw new Error("devait refuser");
    expect(r.raison).not.toContain("alert");
    expect(r.raison).not.toMatch(/URL|protocol|hostname/i);
  });
});
