import { describe, expect, it } from "vitest";
import { retirerSchema, retirerSchemaDetaille } from "./retrait-schema.js";

const TEXTE = [
  "Premier paragraphe du chapitre.",
  "",
  "Le schéma ci-dessous résume les trois étapes.",
  "",
  "{{fig:schema-etapes}}",
  "*Figure 1 — Les trois étapes.*",
  "",
  "Suite du chapitre, qui continue sans le schéma.",
  "",
  "{{fig:schema-autre}}",
  "*Figure 2 — Un autre schéma.*",
  "",
  "Fin.",
].join("\n");

describe("retirerSchema", () => {
  it("ôte la balise et la légende, sans ligne orpheline", () => {
    const r = retirerSchema(TEXTE, "schema-etapes");
    expect(r).not.toContain("schema-etapes");
    expect(r).not.toContain("Figure 1");
    expect(r).not.toMatch(/\n{3,}/);
    expect(r).toContain("Suite du chapitre");
  });

  it("laisse les autres balises intactes", () => {
    const r = retirerSchema(TEXTE, "schema-etapes");
    expect(r).toContain("{{fig:schema-autre}}");
    expect(r).toContain("*Figure 2 — Un autre schéma.*");
  });

  it("ôte la phrase de renvoi quand elle est trouvée telle quelle", () => {
    const d = retirerSchemaDetaille(
      TEXTE,
      "schema-etapes",
      "Le schéma ci-dessous résume les trois étapes.",
    );
    expect(d.texte).not.toContain("Le schéma ci-dessous");
    expect(d.renvoiIntrouvable).toBe(false);
    expect(d.texte).not.toMatch(/\n{3,}/);
    expect(d.texte.startsWith("Premier paragraphe du chapitre.\n\nSuite")).toBe(true);
  });

  it("phrase de renvoi dans un paragraphe : n'ôte que la phrase", () => {
    const t = "Avant. Voir le schéma 1. Après.\n\n{{fig:a}}\n\nFin.";
    const d = retirerSchemaDetaille(t, "a", "Voir le schéma 1.");
    expect(d.texte).toBe("Avant. Après.\n\nFin.");
  });

  it("phrase de renvoi introuvable : ôte la balise, signale, ne devine pas", () => {
    const d = retirerSchemaDetaille(TEXTE, "schema-etapes", "Cette phrase n'existe pas.");
    expect(d.renvoiIntrouvable).toBe(true);
    expect(d.texte).not.toContain("{{fig:schema-etapes}}");
    expect(d.texte).toContain("Le schéma ci-dessous résume les trois étapes.");
  });

  it("sans phrase de renvoi demandée : pas de signalement", () => {
    expect(retirerSchemaDetaille(TEXTE, "schema-etapes").renvoiIntrouvable).toBe(false);
  });

  it("rejoué sans effet", () => {
    const une = retirerSchema(
      TEXTE,
      "schema-etapes",
      "Le schéma ci-dessous résume les trois étapes.",
    );
    const deux = retirerSchema(
      une,
      "schema-etapes",
      "Le schéma ci-dessous résume les trois étapes.",
    );
    expect(deux).toBe(une);
    expect(retirerSchemaDetaille(une, "schema-etapes").balisePresente).toBe(false);
  });

  it("ne confond pas deux clés dont l'une préfixe l'autre", () => {
    const t = "A.\n\n{{fig:abc}}\n\nB.\n\n{{fig:abc-2}}\n\nC.";
    expect(retirerSchema(t, "abc")).toBe("A.\n\nB.\n\n{{fig:abc-2}}\n\nC.");
  });

  it("balise au milieu d'une ligne de texte : ôte la balise seule", () => {
    expect(retirerSchema("Voici {{fig:x}} et la suite.", "x")).toBe("Voici et la suite.");
  });

  it("une légende qui n'appartient pas à la balise reste", () => {
    const t = "A.\n\n{{fig:x}}\n\n*Figure 9 — Autre.*\n\nB.";
    expect(retirerSchema(t, "x")).toContain("Figure 9");
  });

  it("refuse une clé invalide", () => {
    expect(() => retirerSchema("x", "Pas Valide")).toThrow();
  });
});
