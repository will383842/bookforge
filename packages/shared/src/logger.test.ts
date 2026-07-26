import { describe, expect, it } from "vitest";
import { REDACTED, logFileName, redactSecrets, redactValue } from "./logger";

describe("filtre de rédaction des secrets (docs/18 §1)", () => {
  it("masque une clé OpenAI dans un message", () => {
    const message = "appel refusé avec sk-proj-AbCdEf0123456789XYZ";
    const out = redactSecrets(message);
    expect(out).toContain(REDACTED);
    expect(out).not.toContain("AbCdEf0123456789XYZ");
  });

  it("masque une clé Anthropic et un jeton Bearer", () => {
    expect(redactSecrets("sk-ant-api03-ZZZZZZZZZZZZ")).not.toContain("ZZZZZZZZZZZZ");
    expect(redactSecrets("Authorization: Bearer abcdef0123456789")).not.toContain(
      "abcdef0123456789",
    );
  });

  it("masque une valeur derrière un mot-clé sensible", () => {
    expect(redactSecrets(`{"api_key":"tres-tres-secret"}`)).not.toContain("tres-tres-secret");
    expect(redactSecrets("password = motdepasse123")).not.toContain("motdepasse123");
  });

  it("laisse intact un texte sans secret", () => {
    const text = "chapitre 3 rédigé en 42 s (4 210 mots)";
    expect(redactSecrets(text)).toBe(text);
  });

  it("parcourt les objets et tableaux imbriqués", () => {
    const value = redactValue({
      niveau1: { liste: ["sk-proj-SECRETSECRET1234", "texte normal"] },
      nombre: 3,
      nul: null,
    });
    expect(JSON.stringify(value)).not.toContain("SECRETSECRET1234");
    expect(value.nombre).toBe(3);
    expect(value.nul).toBeNull();
  });

  it("ne boucle pas sur une structure très profonde", () => {
    type Nested = { suivant?: Nested; valeur?: string };
    let deep: Nested = { valeur: "sk-proj-AAAAAAAAAAAA" };
    for (let i = 0; i < 20; i += 1) deep = { suivant: deep };
    expect(() => redactValue(deep)).not.toThrow();
  });
});

describe("fichier de log tournant (docs/18 §3)", () => {
  it("nomme un fichier par jour, triable naturellement", () => {
    expect(logFileName(new Date("2026-07-26T23:59:59.000Z"))).toBe("bookforge-2026-07-26.log");
    expect(logFileName(new Date("2026-01-02T00:00:00.000Z"))).toBe("bookforge-2026-01-02.log");
  });
});
