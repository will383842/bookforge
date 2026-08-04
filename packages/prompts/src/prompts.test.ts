/**
 * Gabarits, compilation et VÉRIF-PROMPTS niveau 1 (docs/07 §1, §2, §4).
 *
 * docs/16 §2 exige 100 % de couverture sur le linter de prompts. L'enjeu est économique :
 * chacun de ces défauts se paierait sinon en appels LLM ratés, sur les 57 prompts d'un
 * livre — une variable non résolue découverte à l'exécution coûte un chapitre.
 */

import { describe, expect, it } from "vitest";
import { BookForgeError } from "@bookforge/shared";
import { parseHeader, parseTemplate, splitFrontMatter, type PromptTemplate } from "./template";
import { compilePrompt, extractVariables } from "./compiler";
import { lintPrompt, lintPromptSet } from "./linter";

const SOURCE = `---
key: E3-redacteur-chapitre
phase: ecriture
model: sonnet
outputSchema: chapterDraftSchema
variables:
  - identityCard
  - targetWords
selfChecks:
  - "Le chapitre a un {{aretenir}}"
maxChars: 4000
---
RÔLE : rédacteur.
CONTEXTE : {{identityCard}} — {{targetWords}} mots.
RÈGLES : pas de superlatif.
FORMAT DE SORTIE : JSON conforme.
AUTO-VÉRIFICATIONS : relis avant de répondre.`;

function gabarit(overrides: Partial<PromptTemplate> = {}): PromptTemplate {
  return { ...parseTemplate(SOURCE), ...overrides };
}

/* ----------------------------------------------------------------------- gabarit */

describe("lecture d'un gabarit (docs/07 §1)", () => {
  it("lit l'en-tête et le corps", () => {
    const template = parseTemplate(SOURCE);
    expect(template.key).toBe("E3-redacteur-chapitre");
    expect(template.phase).toBe("ecriture");
    expect(template.model).toBe("sonnet");
    expect(template.outputSchema).toBe("chapterDraftSchema");
    expect(template.variables).toEqual(["identityCard", "targetWords"]);
    expect(template.selfChecks).toEqual(["Le chapitre a un {{aretenir}}"]);
    expect(template.maxChars).toBe(4000);
    expect(template.body.startsWith("RÔLE")).toBe(true);
  });

  it("accepte les fins de ligne Windows", () => {
    expect(parseTemplate(SOURCE.replace(/\n/g, "\r\n")).key).toBe("E3-redacteur-chapitre");
  });

  it("refuse un gabarit sans en-tête", () => {
    expect(() => parseTemplate("RÔLE : sans en-tête")).toThrow(/en-tête/);
  });

  it("refuse un champ obligatoire manquant ou vide", () => {
    const sans = SOURCE.replace("outputSchema: chapterDraftSchema\n", "");
    expect(() => parseTemplate(sans)).toThrow(/outputSchema/);
    expect(() => parseTemplate(SOURCE.replace("key: E3-redacteur-chapitre", 'key: ""'))).toThrow(
      /key/,
    );
  });

  it("refuse une phase inconnue", () => {
    expect(() => parseTemplate(SOURCE.replace("phase: ecriture", "phase: bricolage"))).toThrow(
      /phase inconnue/,
    );
  });

  it("REFUSE un identifiant de modèle en dur — le gabarit déclare une INTENTION", () => {
    // Laisser passer `claude-opus-5` ferait fuiter la résolution de modèle hors de son
    // unique point de vérité (docs/05 §3).
    expect(() => parseTemplate(SOURCE.replace("model: sonnet", "model: claude-opus-5"))).toThrow(
      /intention de modèle/,
    );
  });

  it("refuse un corps vide", () => {
    const vide = SOURCE.slice(0, SOURCE.indexOf("RÔLE"));
    expect(() => parseTemplate(vide)).toThrow(/corps vide/);
  });

  it("refuse une ligne d'en-tête illisible et une liste orpheline", () => {
    expect(() => parseHeader("ceci n'est pas une paire")).toThrow(/illisible/);
    expect(() => parseHeader("  - orpheline")).toThrow(/sans clé parente/);
  });

  it("ignore commentaires et lignes vides de l'en-tête", () => {
    expect(parseHeader("# commentaire\n\nkey: X")).toEqual({ key: "X" });
  });

  it("retire les guillemets simples comme doubles", () => {
    expect(parseHeader("a: \"x\"\nb: 'y'")).toEqual({ a: "x", b: "y" });
  });

  it("sépare en-tête et corps", () => {
    expect(splitFrontMatter("---\nkey: A\n---\ncorps").body).toBe("corps");
  });

  it("accepte une valeur scalaire là où une liste est possible", () => {
    const template = parseTemplate(
      SOURCE.replace("variables:\n  - identityCard\n  - targetWords", "variables: identityCard"),
    );
    expect(template.variables).toEqual(["identityCard"]);
  });
});

/* -------------------------------------------------------------------- compilation */

describe("compilation d'un prompt (docs/07 §1)", () => {
  it("remplace les variables fournies", () => {
    const compiled = compilePrompt(gabarit(), {
      values: { identityCard: "Carte", targetWords: 25000 },
    });
    expect(compiled.content).toContain("Carte — 25000 mots");
    expect(compiled.unresolved).toEqual([]);
    expect(compiled.editedByUser).toBe(false);
  });

  it("SIGNALE une variable non fournie au lieu de l'effacer", () => {
    // Effacer produirait une phrase mutilée que le modèle interpréterait quand même.
    const compiled = compilePrompt(gabarit(), { values: { identityCard: "Carte" } });
    expect(compiled.unresolved).toEqual(["targetWords"]);
    expect(compiled.content).toContain("{{targetWords}}");
  });

  it("traite une valeur vide comme non fournie", () => {
    const compiled = compilePrompt(gabarit(), { values: { identityCard: "", targetWords: 1 } });
    expect(compiled.unresolved).toEqual(["identityCard"]);
  });

  it("signale les variables fournies mais jamais utilisées", () => {
    const compiled = compilePrompt(gabarit(), {
      values: { identityCard: "C", targetWords: 1, inutile: "x" },
    });
    expect(compiled.unused).toEqual(["inutile"]);
  });

  it("RESPECTE une édition manuelle sans jamais recompiler par-dessus", () => {
    // Garantie n°1 de docs/07 §1 : le travail de Will ne disparaît pas en silence.
    const compiled = compilePrompt(gabarit(), { values: { identityCard: "C" } }, "Texte corrigé.");
    expect(compiled.content).toBe("Texte corrigé.");
    expect(compiled.editedByUser).toBe(true);
    expect(compiled.unused).toEqual([]);
  });

  it("vérifie AUSSI les variables d'une édition manuelle", () => {
    const compiled = compilePrompt(gabarit(), { values: {} }, "Reste {{bible}} ici.");
    expect(compiled.unresolved).toEqual(["bible"]);
  });

  it("ne confond pas une balise du pivot avec une variable", () => {
    // `{{fig:schema-1}}` porte un `:` — c'est du pivot, pas une variable à substituer.
    expect(extractVariables("texte {{fig:schema-1}} et {{bible}}")).toEqual(["bible"]);
  });
});

/* --------------------------------------------------------------- VÉRIF-PROMPTS N1 */

const VALEURS = { identityCard: "Carte d'identité du livre", targetWords: 25000 };

function compileValide(): ReturnType<typeof compilePrompt> {
  return compilePrompt(gabarit(), { values: VALEURS });
}

describe("VÉRIF-PROMPTS niveau 1 — linter mécanique (docs/07 §4)", () => {
  it("ne signale rien sur un prompt conforme", () => {
    expect(
      lintPrompt(gabarit(), compileValide(), {
        knownSchemas: ["chapterDraftSchema"],
        language: "fr",
      }),
    ).toEqual([]);
  });

  it("BLOQUE une variable non résolue", () => {
    const compiled = compilePrompt(gabarit(), { values: { identityCard: "C" } });
    const codes = lintPrompt(gabarit(), compiled).map((i) => i.code);
    expect(codes).toContain("VARIABLE_NON_RESOLUE");
  });

  it("contrôle les bornes de longueur dans les deux sens", () => {
    const court = lintPrompt(gabarit({ minChars: 10_000 }), compileValide());
    expect(court.map((i) => i.code)).toContain("TROP_COURT");

    const long = lintPrompt(gabarit({ maxChars: 10 }), compileValide());
    expect(long.map((i) => i.code)).toContain("TROP_LONG");
  });

  it("refuse un schéma de sortie inexistant", () => {
    const codes = lintPrompt(gabarit(), compileValide(), { knownSchemas: ["autre"] }).map(
      (i) => i.code,
    );
    expect(codes).toContain("SCHEMA_INCONNU");
  });

  it("exige les CINQ sections du contrat, édition manuelle comprise", () => {
    // C'est justement en réécrivant un prompt à la main qu'on oublie une section.
    const ampute = compilePrompt(gabarit(), { values: VALEURS }, "RÔLE : seul.");
    const codes = lintPrompt(gabarit(), ampute).map((i) => i.code);
    expect(codes.filter((c) => c === "SECTION_MANQUANTE")).toHaveLength(4);
  });

  it("détecte une consigne française restée dans un prompt anglais", () => {
    const anglais = compilePrompt(
      gabarit(),
      { values: {} },
      "ROLE. CONTEXTE. RÈGLES. FORMAT DE SORTIE. AUTO-VÉRIFICATIONS. You must write the chapitre.",
    );
    const codes = lintPrompt(gabarit(), anglais, { language: "en" }).map((i) => i.code);
    expect(codes).toContain("LANGUE_INCOHERENTE");
  });

  it("détecte une consigne anglaise restée dans un prompt français", () => {
    const francais = compilePrompt(
      gabarit(),
      { values: {} },
      "RÔLE. CONTEXTE. RÈGLES. FORMAT DE SORTIE. AUTO-VÉRIFICATIONS. You must obey.",
    );
    const codes = lintPrompt(gabarit(), francais, { language: "fr" }).map((i) => i.code);
    expect(codes).toContain("LANGUE_INCOHERENTE");
  });

  it("ne confond pas un mot français avec un fragment d'un mot anglais", () => {
    const anglais = compilePrompt(
      gabarit(),
      { values: {} },
      "ROLE. CONTEXTE. RÈGLES. FORMAT DE SORTIE. AUTO-VÉRIFICATIONS. Nouseless housing.",
    );
    const codes = lintPrompt(gabarit(), anglais, { language: "en" }).map((i) => i.code);
    expect(codes).not.toContain("LANGUE_INCOHERENTE");
  });

  it("ne contrôle pas la langue quand elle n'est pas précisée", () => {
    expect(lintPrompt(gabarit(), compileValide())).toEqual([]);
  });

  it("exige que les interdits du moule soient réellement injectés", () => {
    const codes = lintPrompt(gabarit(), compileValide(), {
      moldForbidden: ["jamais de promesse de gain"],
    }).map((i) => i.code);
    expect(codes).toContain("INTERDIT_NON_INJECTE");
  });

  it("accepte un interdit présent dans le prompt", () => {
    const avec = compilePrompt(
      gabarit(),
      { values: {} },
      "RÔLE CONTEXTE RÈGLES FORMAT DE SORTIE AUTO-VÉRIFICATIONS : jamais de promesse de gain.",
    );
    expect(lintPrompt(gabarit(), avec, { moldForbidden: ["jamais de promesse de gain"] })).toEqual(
      [],
    );
  });
});

describe("VÉRIF-PROMPTS sur l'ENSEMBLE du jeu (docs/07 §4)", () => {
  it("rend un rapport unique et bloquant", () => {
    const rapport = lintPromptSet([{ template: gabarit(), compiled: compileValide() }], {
      knownSchemas: ["chapterDraftSchema"],
    });
    expect(rapport.ok).toBe(true);
    expect(rapport.errors).toEqual([]);
  });

  it("bloque dès qu'UN prompt est fautif", () => {
    const rapport = lintPromptSet([
      { template: gabarit(), compiled: compileValide() },
      { template: gabarit({ key: "E4" }), compiled: compilePrompt(gabarit(), { values: {} }) },
    ]);
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.some((e) => e.promptKey === "E4")).toBe(true);
  });

  it("AVERTIT sans bloquer sur une variable inutilisée", () => {
    const compiled = compilePrompt(gabarit(), { values: { ...VALEURS, orpheline: "x" } });
    const rapport = lintPromptSet([{ template: gabarit(), compiled }]);
    expect(rapport.ok).toBe(true);
    expect(rapport.warnings.map((w) => w.code)).toContain("VARIABLE_INUTILISEE");
  });

  it("REFUSE deux gabarits de même clé", () => {
    // Deux clés identiques rendraient le référentiel de 57 faux, et le `PromptSnapshot` du
    // run ne saurait plus lequel il a figé.
    const entree = { template: gabarit(), compiled: compileValide() };
    const rapport = lintPromptSet([entree, entree]);
    expect(rapport.ok).toBe(false);
    expect(rapport.errors.map((e) => e.code)).toContain("CLE_EN_DOUBLE");
  });

  it("accepte un jeu vide sans lever", () => {
    expect(lintPromptSet([]).ok).toBe(true);
  });
});

describe("erreurs du domaine", () => {
  it("toutes les erreurs de gabarit sont des BookForgeError", () => {
    expect(() => parseTemplate("pas d'en-tête")).toThrow(BookForgeError);
  });
});
