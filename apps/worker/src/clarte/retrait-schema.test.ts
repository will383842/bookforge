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

  it("rien à retirer : le texte ressort octet pour octet", () => {
    const t = "\n\nUn paragraphe avec espaces en fin   \n\n\n\nAutre.\t\n";
    const d = retirerSchemaDetaille(t, "absente");
    expect(d.texte).toBe(t);
    expect(d.balisePresente).toBe(false);
    expect(retirerSchema(t, "absente", "Phrase introuvable.")).toBe(t);
  });

  it("balise absente et renvoi demandé mais absent : octet pour octet aussi", () => {
    const t = "A.  \n\n\n\nB.";
    expect(retirerSchemaDetaille(t, "x", "Voir x.").texte).toBe(t);
  });

  it("légende au format attendu (tiret long) collée sous la balise : retirée", () => {
    const d = retirerSchemaDetaille("A.\n\n{{fig:x}}\nFigure 1 — Les étapes.\n\nB.", "x");
    expect(d.texte).toBe("A.\n\nB.");
    expect(d.legendeIncertaine).toBe(false);
  });

  it("ligne « Figure 3 : … » sous la balise : doute, rien n'est retiré de la ligne, signalé", () => {
    const d = retirerSchemaDetaille("A.\n\n{{fig:x}}\nFigure 3 : voici le principe.\n\nB.", "x");
    expect(d.texte).toContain("Figure 3 : voici le principe.");
    expect(d.texte).not.toContain("{{fig:x}}");
    expect(d.legendeIncertaine).toBe(true);
  });

  it("ligne vide entre la balise et une légende : légende gardée, signalée", () => {
    const d = retirerSchemaDetaille("A.\n\n{{fig:x}}\n\n*Figure 1 — Les étapes.*\n\nB.", "x");
    expect(d.texte).toContain("Figure 1 — Les étapes.");
    expect(d.legendeIncertaine).toBe(true);
  });

  it("balise en milieu de ligne suivie d'une légende : légende gardée, signalée", () => {
    const d = retirerSchemaDetaille("Voici {{fig:x}} ok.\n*Figure 1 — Les étapes.*\nB.", "x");
    expect(d.texte).toBe("Voici ok.\n*Figure 1 — Les étapes.*\nB.");
    expect(d.legendeIncertaine).toBe(true);
  });

  it("pas de légende du tout : rien à signaler", () => {
    expect(retirerSchemaDetaille("A.\n\n{{fig:x}}\n\nB.", "x").legendeIncertaine).toBe(false);
  });

  it("renvoi contenu dans un mot plus long : pas retiré, signalé", () => {
    const t = "Voir le schéma 1.5 en annexe.\n\n{{fig:x}}\n\nFin.";
    const d = retirerSchemaDetaille(t, "x", "Voir le schéma 1");
    expect(d.texte).toContain("Voir le schéma 1.5 en annexe.");
    expect(d.renvoiIntrouvable).toBe(true);
  });

  it("renvoi précédé d'un mot collé : pas retiré", () => {
    const t = "Revoir le schéma.\n\n{{fig:x}}\n\nFin.";
    const d = retirerSchemaDetaille(t, "x", "Voir le schéma.");
    expect(d.texte).toContain("Revoir le schéma.");
    expect(d.renvoiIntrouvable).toBe(true);
  });

  it("renvoi éloigné de la balise : pas retiré, signalé", () => {
    const t = [
      "Voir le schéma.",
      "",
      "Un.",
      "",
      "Deux.",
      "",
      "Trois.",
      "",
      "{{fig:x}}",
      "",
      "Fin.",
    ].join("\n");
    const d = retirerSchemaDetaille(t, "x", "Voir le schéma.");
    expect(d.texte).toContain("Voir le schéma.");
    expect(d.renvoiIntrouvable).toBe(true);
    expect(d.texte).not.toContain("{{fig:x}}");
  });

  it("renvoi présent deux fois près de la balise : ambigu, rien n'est retiré, signalé", () => {
    const t = "Voir le schéma.\n\n{{fig:x}}\n\nVoir le schéma.\n\nFin.";
    const d = retirerSchemaDetaille(t, "x", "Voir le schéma.");
    expect(d.texte.match(/Voir le schéma\./g)).toHaveLength(2);
    expect(d.renvoiIntrouvable).toBe(true);
  });

  it("balise déjà partie : le renvoi n'est pas touché (rejeu)", () => {
    const t = "Voir le schéma.\n\nFin.";
    expect(retirerSchemaDetaille(t, "x", "Voir le schéma.").texte).toBe(t);
  });

  it("refuse une clé invalide", () => {
    expect(() => retirerSchema("x", "Pas Valide")).toThrow();
  });
});
