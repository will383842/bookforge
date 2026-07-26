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

  it("CASSEUR — masque un secret même au-delà de la limite de profondeur (docs/18 §1)", () => {
    // `redactValue` a un garde-fou `depth > 6 return value` destiné à éviter une
    // récursion infinie sur une structure cyclique. Mais au-delà de cette profondeur,
    // il renvoie la valeur ORIGINALE telle quelle (pas une copie non redigée : LA
    // valeur, secret inclus). Une structure de config/log métier avec 7+ niveaux
    // d'imbrication (courant pour des options LLM/pipeline riches) ferait fuiter le
    // secret intégralement, en violation directe de « une clé API ne doit JAMAIS
    // apparaître dans un log » (docs/18 §1).
    type Nested = { suivant?: Nested; secret?: string };
    let deep: Nested = { secret: "sk-proj-SECRETPROFOND999" };
    for (let i = 0; i < 8; i += 1) deep = { suivant: deep };
    const redacted = redactValue(deep);
    expect(JSON.stringify(redacted)).not.toContain("SECRETPROFOND999");
  });

  it("CASSEUR — masque un secret utilisé comme CLÉ d'un objet, pas seulement comme valeur", () => {
    // `redactValue` ne redige que les VALEURS (`out[key] = redactValue(inner, ...)`) ;
    // la clé elle-même est recopiée sans passer par `redactSecrets`. Si un objet est
    // indexé par un jeton/secret (ex. cache/idempotency keyed par une clé API), ce
    // secret apparaît en clair dans le log malgré la rédaction.
    const value = redactValue({ "sk-ant-api03-CLEDANSLACLE00": true });
    expect(JSON.stringify(value)).not.toContain("CLEDANSLACLE00");
  });
});

describe("CASSEUR — rédaction d'un secret séparé de sa clé par un saut de ligne", () => {
  it("masque un secret même quand la valeur est sur la ligne suivante (JSON indenté)", () => {
    // Le lookbehind `(?:...|api[_-]?key)["'\s:=]{1,4}` n'autorise que 1 à 4 caractères
    // de séparateur entre le mot-clé et la valeur. Un texte multi-lignes indenté (ex.
    // sortie de `JSON.stringify(x, null, 2)` quand la valeur provoque un retour à la
    // ligne, ou un message d'erreur de sous-processus pretty-printé) dépasse
    // facilement ces 4 caractères (guillemet + deux-points + saut de ligne +
    // indentation), et le secret n'est alors PAS masqué.
    const text = '{\n  "api_key":\n    "verysecretvalue1234"\n}';
    const out = redactSecrets(text);
    expect(out).not.toContain("verysecretvalue1234");
  });
});

describe("fichier de log tournant (docs/18 §3)", () => {
  it("nomme un fichier par jour, triable naturellement", () => {
    expect(logFileName(new Date("2026-07-26T23:59:59.000Z"))).toBe("bookforge-2026-07-26.log");
    expect(logFileName(new Date("2026-01-02T00:00:00.000Z"))).toBe("bookforge-2026-01-02.log");
  });
});
