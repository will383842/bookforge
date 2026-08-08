/**
 * LE DIFF ENTRE VERSIONS D'UN CHAPITRE (docs/14 §2, onglet Manuscrit).
 *
 * « Diff entre versions » est la dernière moitié de l'onglet Manuscrit. Les données étaient
 * là depuis le lot 1 — `ChapterVersion.diffFromId` pointe la version précédente, et rien
 * n'est jamais écrasé (ADR-7) ; c'est l'affichage qui manquait.
 *
 * À quoi il sert vraiment : au point de contrôle, l'utilisateur doit pouvoir répondre à une
 * question précise — « qu'est-ce que la boucle de Tribunal a changé dans ce chapitre ? ».
 * Relire deux textes de 3 000 mots côte à côte ne répond pas à cette question ; un diff, oui.
 *
 * Le découpage est par LIGNE et non par mot. Le pivot est du Markdown : ses unités de sens
 * sont le paragraphe et la balise (`{{aretenir}}`, `{{fig:…}}`), et un diff de mots
 * disperserait une réécriture de paragraphe en trente micro-changements illisibles.
 */

import { describe, expect, it } from "vitest";
import { diffDeLignes, resumeDuDiff } from "./diff";

describe("diffDeLignes — ce qui a changé, et rien d'autre", () => {
  it("deux textes identiques ne rendent que des lignes inchangées", () => {
    const lignes = diffDeLignes("un\ndeux", "un\ndeux");
    expect(lignes.every((ligne) => ligne.type === "egal")).toBe(true);
    expect(lignes).toHaveLength(2);
  });

  it("repère un ajout SANS marquer le reste comme changé", () => {
    // C'est tout l'intérêt : un diff qui signalerait tout le texte à chaque retouche ne
    // servirait à rien — on relirait les 3 000 mots, ce qu'on voulait éviter.
    const lignes = diffDeLignes("un\ntrois", "un\ndeux\ntrois");
    expect(lignes.map((l) => `${l.type}:${l.texte}`)).toEqual([
      "egal:un",
      "ajout:deux",
      "egal:trois",
    ]);
  });

  it("repère une suppression", () => {
    const lignes = diffDeLignes("un\ndeux\ntrois", "un\ntrois");
    expect(lignes.map((l) => `${l.type}:${l.texte}`)).toEqual([
      "egal:un",
      "retrait:deux",
      "egal:trois",
    ]);
  });

  it("une ligne réécrite est UN retrait et UN ajout, dans cet ordre", () => {
    // Le retrait avant l'ajout, toujours : on lit « avant → après », jamais l'inverse.
    const lignes = diffDeLignes("le texte ancien", "le texte neuf");
    expect(lignes.map((l) => l.type)).toEqual(["retrait", "ajout"]);
  });

  it("préserve les BALISES du pivot comme des lignes à part entière", () => {
    // Une balise déplacée est un changement de structure, pas de prose : elle doit se voir
    // comme telle, et non se noyer dans un paragraphe recomposé.
    const avant = "Texte.\n\n{{aretenir}}\n- un\n{{/aretenir}}";
    const apres = "Texte.\n\n{{aretenir}}\n- un\n- deux\n{{/aretenir}}";
    const lignes = diffDeLignes(avant, apres);
    expect(lignes.filter((l) => l.type === "ajout").map((l) => l.texte)).toEqual(["- deux"]);
  });

  it("compte les lignes changées — le résumé qu'on lit avant d'ouvrir le détail", () => {
    const lignes = diffDeLignes("a\nb\nc", "a\nX\nc\nd");
    const ajouts = lignes.filter((l) => l.type === "ajout").length;
    const retraits = lignes.filter((l) => l.type === "retrait").length;
    expect({ ajouts, retraits }).toEqual({ ajouts: 2, retraits: 1 });
  });

  it("un texte VIDE d'un côté ne casse pas le calcul", () => {
    expect(diffDeLignes("", "une ligne").map((l) => l.type)).toEqual(["ajout"]);
    expect(diffDeLignes("une ligne", "").map((l) => l.type)).toEqual(["retrait"]);
    expect(diffDeLignes("", "")).toEqual([]);
  });

  it("tient sur un chapitre entier sans exploser", () => {
    /**
     * Le garde-fou qui manque le plus souvent dans un diff maison : la table de la plus
     * longue sous-séquence commune est quadratique. Sur deux chapitres de 3 000 mots — soit
     * quelques centaines de lignes — cela reste immédiat ; sur un manuscrit complet passé
     * par erreur, cela figerait l'écran. La borne est donc DANS la fonction, et au-delà elle
     * rend un diff grossier plutôt que rien.
     */
    const avant = Array.from({ length: 400 }, (_, i) => `ligne ${i}`).join("\n");
    const apres = Array.from({ length: 400 }, (_, i) =>
      i === 200 ? "changée" : `ligne ${i}`,
    ).join("\n");
    const debut = Date.now();
    const lignes = diffDeLignes(avant, apres);
    expect(Date.now() - debut).toBeLessThan(2_000);
    expect(lignes.filter((l) => l.type !== "egal")).toHaveLength(2);
  });
});

describe("resumeDuDiff — le chiffre qu'on lit avant d'ouvrir le détail", () => {
  it("compte séparément ajouts et retraits", () => {
    // Deux nombres et non un total : « 12 ajoutées, 9 retirées » dit qu'un paragraphe a été
    // étoffé ; « 21 lignes changées » ne dit rien du tout.
    const resume = resumeDuDiff(diffDeLignes("a\nb\nc", "a\nX\nY\nc"));
    expect(resume).toEqual({ ajouts: 2, retraits: 1, inchange: false });
  });

  it("dit INCHANGÉ quand rien n'a bougé, plutôt que de rendre des zéros", () => {
    // L'écran s'en sert pour afficher « texte identique » au lieu d'un diff vide, qui ferait
    // croire à un défaut d'affichage.
    const resume = resumeDuDiff(diffDeLignes("même texte", "même texte"));
    expect(resume.inchange).toBe(true);
  });

  it("une réécriture complète n'est pas « inchangée »", () => {
    const resume = resumeDuDiff(diffDeLignes("avant", "après"));
    expect(resume.inchange).toBe(false);
    expect(resume.ajouts).toBe(1);
    expect(resume.retraits).toBe(1);
  });

  it("un diff VIDE (deux textes vides) est inchangé, sans lever", () => {
    expect(resumeDuDiff([])).toEqual({ ajouts: 0, retraits: 0, inchange: true });
  });
});
