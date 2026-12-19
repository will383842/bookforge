/**
 * Un livre SANS format choisi (`Book.trimFormat` absent : les livres d'avant la tâche 6.3)
 * se rend exactement comme avant. Le HTML print est figé par son empreinte : toute dérive
 * du rendu historique (page, marges, corps, gouttière, ordre des pièces) la change.
 */

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildPrintHtml, gutterIn, type PrintInput } from "./pdf.js";

const LIVRE: PrintInput = {
  title: "Guide de test",
  subtitle: "Sauvegarder ses fichiers",
  author: "Camille Verne",
  publisher: "Bee Éditions",
  language: "fr",
  year: "2026",
  aiMention: "Texte généré avec assistance d'une IA.",
  pieces: [
    {
      position: 0,
      kind: "message-aux-lecteurs",
      title: "Message aux lecteurs",
      content: "Merci.\n\nBonne lecture.",
    },
    {
      position: 1,
      kind: "avertissement",
      title: "Avertissement",
      content: "Rien ici ne remplace un conseil.",
    },
    {
      position: 2,
      kind: "chapitre",
      title: "La règle 3-2-1",
      content:
        "Un premier paragraphe assez long pour porter la lettrine du chapitre, avec de quoi remplir deux lignes au moins.\n\nUn second paragraphe.",
    },
    { position: 3, kind: "bio-auteur", title: "À propos de l'auteur", content: "Camille écrit." },
  ],
  glossary: [{ term: "restauration", definition: "Le retour d'un fichier." }],
};

const empreinte = (html: string): string => createHash("sha256").update(html).digest("hex");

describe("ancien livre (sans format) : rendu inchangé", () => {
  it("le HTML est identique octet pour octet à celui d'avant la tâche 6.3", () => {
    expect(empreinte(buildPrintHtml(LIVRE, new Map()))).toBe(
      "3ebdf520551823b6dc92b56478bb711e7eef39480b0fb1ad1258f9b6ceee4f54",
    );
  });

  it("avec un compte de pages connu, la gouttière historique s'applique", () => {
    const html = buildPrintHtml(LIVRE, new Map(), { pageCountOverride: 500 });
    expect(html).toContain(`--gouttiere: ${gutterIn(500)}in;`);
    expect(gutterIn(500)).toBe(0.75);
    expect(gutterIn(700)).toBe(0.75);
    expect(gutterIn(701)).toBe(0.75); // dette connue de l'ancien rendu, voir DECISIONS.md
  });
});
