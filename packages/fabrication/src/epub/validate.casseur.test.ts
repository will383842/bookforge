/**
 * RELECTURE ADVERSARIALE — LES VALIDATIONS EPUB (docs/17 §5, rôle « casseur », lot 6).
 *
 * On attaque le JUGE : un check qui dit vert sur un livre cassé est pire que pas de
 * check ; un check qui dit rouge sur un livre sain bloque la fabrication pour rien.
 */

import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { buildEpub, type EpubBuildReport } from "./builder.js";
import {
  EPUB_WEIGHT_BUDGET_BYTES,
  epubcheckJar,
  findUnconsumedTags,
  runEpubcheck,
  validateEpubReport,
} from "./validate.js";
import { lexiqueAnchor } from "./xhtml.js";

const rapport = (surcharges: Partial<EpubBuildReport> = {}): EpubBuildReport => ({
  files: ["OEBPS/001-chapitre.xhtml"],
  tagsConsumed: {},
  figuresUsed: [],
  lexiqueTermsUsed: [],
  unconsumedTags: [],
  malformedXhtml: [],
  lexiqueLinked: false,
  anchors: [],
  bytes: 1024,
  ...surcharges,
});

const contexte = (
  surcharges: Partial<Parameters<typeof validateEpubReport>[1]> = {},
): Parameters<typeof validateEpubReport>[1] => ({
  plannedFigKeys: [],
  approvedFigKeys: [],
  glossaryTerms: [],
  ...surcharges,
});

const leCheck = (
  checks: ReturnType<typeof validateEpubReport>,
  nom: string,
): ReturnType<typeof validateEpubReport>[number] => {
  const trouve = checks.find((check) => check.check.includes(nom));
  if (trouve === undefined) throw new Error(`check « ${nom} » absent`);
  return trouve;
};

/* ================================================================ epubcheck */

describe("runEpubcheck — le jar absent", () => {
  it("jar introuvable (surcharge d'environnement) : message actionnable, jamais un crash Java — tient", () => {
    const avant = process.env.EPUBCHECK_JAR;
    process.env.EPUBCHECK_JAR = resolve("D:/nulle-part/epubcheck-fantome.jar");
    try {
      expect(() => runEpubcheck("D:/nulle-part/livre.epub")).toThrowError(
        /epubcheck introuvable.*install-tools/s,
      );
    } finally {
      if (avant === undefined) delete process.env.EPUBCHECK_JAR;
      else process.env.EPUBCHECK_JAR = avant;
    }
  });

  it("epubcheckJar : la surcharge d'environnement vide est IGNORÉE (retombe sur .tools) — tient", () => {
    expect(epubcheckJar("D:/racine", { EPUBCHECK_JAR: "" })).toContain(".tools");
    expect(epubcheckJar("D:/racine", { EPUBCHECK_JAR: "C:/ailleurs/e.jar" })).toBe(
      resolve("C:/ailleurs/e.jar"),
    );
  });
});

/* ==================================================== validateEpubReport */

describe("validateEpubReport — le poids au seuil exact", () => {
  it("exactement 5 Mo : ROUGE (strict) ; un octet de moins : vert — tient", () => {
    const pile = leCheck(
      validateEpubReport(rapport({ bytes: EPUB_WEIGHT_BUDGET_BYTES }), contexte()),
      "poids",
    );
    expect(pile.ok).toBe(false);
    const dessous = leCheck(
      validateEpubReport(rapport({ bytes: EPUB_WEIGHT_BUDGET_BYTES - 1 }), contexte()),
      "poids",
    );
    expect(dessous.ok).toBe(true);
  });
});

describe("validateEpubReport — figures en double et approbation", () => {
  it("une figure posée DEUX fois ne masque pas une figure planifiée manquante — tient", () => {
    const checks = validateEpubReport(
      rapport({ figuresUsed: ["schema-a", "schema-a"] }),
      contexte({ plannedFigKeys: ["schema-a", "schema-b"], approvedFigKeys: ["schema-a"] }),
    );
    expect(leCheck(checks, "planifiées").ok).toBe(false);
    expect(leCheck(checks, "planifiées").detail).toContain("schema-b");
  });

  it("figure utilisée non approuvée : rouge, nommée — tient", () => {
    const checks = validateEpubReport(
      rapport({ figuresUsed: ["schema-pirate"] }),
      contexte({ plannedFigKeys: [], approvedFigKeys: [] }),
    );
    expect(leCheck(checks, "approuvées").ok).toBe(false);
    expect(leCheck(checks, "approuvées").detail).toContain("schema-pirate");
  });
});

describe("validateEpubReport — la casse et les accents des termes de lexique", () => {
  it("DÉFAUT TROUVÉ : « numerique » (sans accent) lié vers un glossaire qui porte « numérique » — le lien FONCTIONNE dans le livre, mais le check le déclare MORT et bloque la fabrication", () => {
    // Deux normalisations DIFFÉRENTES jugent la même chose : l'ancre écrase les
    // accents (lexiqueAnchor, xhtml.ts:26-33 : « numérique » et « numerique » → même
    // id), le check ne fait que toLowerCase (validate.ts:189-191). Le <a> pointe donc
    // vers une ancre qui EXISTE — livre correct — et la fabrication échoue quand même.
    // Preuve que les ancres coïncident :
    expect(lexiqueAnchor("numerique")).toBe(lexiqueAnchor("numérique"));
    const checks = validateEpubReport(
      rapport({ lexiqueLinked: true, lexiqueTermsUsed: ["numerique"] }),
      contexte({ glossaryTerms: ["numérique"] }),
    );
    expect(leCheck(checks, "lexique").ok).toBe(true);
  });

  it("« Café » utilisé vs « café » embarqué : ancres égales, check vert — tient", () => {
    const checks = validateEpubReport(
      rapport({ lexiqueLinked: true, lexiqueTermsUsed: ["Café"] }),
      contexte({ glossaryTerms: ["café"] }),
    );
    expect(leCheck(checks, "lexique").ok).toBe(true);
  });

  it("« œuvre » utilisé vs « oeuvre » embarqué : le lien est RÉELLEMENT mort (ancres différentes) et le check le dit — tient", () => {
    expect(lexiqueAnchor("œuvre")).not.toBe(lexiqueAnchor("oeuvre"));
    const checks = validateEpubReport(
      rapport({ lexiqueLinked: true, lexiqueTermsUsed: ["œuvre"] }),
      contexte({ glossaryTerms: ["oeuvre"] }),
    );
    expect(leCheck(checks, "lexique").ok).toBe(false);
  });
});

describe("validateEpubReport — « balises pivot consommées » (cassure trouvée puis corrigée en cours de lot)", () => {
  // HISTORIQUE CASSEUR : à b026518, ce check était `ok: true` CODÉ EN DUR — un
  // `{{ pas une balise }}` imprimé dans le livre passait toutes les validations
  // (docs/13 §1.4 le classe pourtant BLOQUANT). Corrigé pendant la relecture du lot
  // (I3) : le rapport porte désormais `unconsumedTags` et le check peut rougir. Les
  // tests ci-dessous sont les GARDES qui empêchent le retour du vert menteur.

  it("un résidu `{{…}}` dans le rapport rend le check ROUGE et bloquant, résidu nommé — garde", () => {
    const checks = validateEpubReport(
      rapport({ unconsumedTags: ["{{ pas une balise }}"] }),
      contexte(),
    );
    const check = leCheck(checks, "balises");
    expect(check.ok).toBe(false);
    expect(check.blocking).toBe(true);
    expect(check.detail).toContain("{{ pas une balise }}");
  });

  it("de bout en bout : un livre dont le texte contient `{{ pas une balise }}` sort de buildEpub avec le résidu au rapport, et la validation le BLOQUE — garde", async () => {
    // La chaîne réelle : le parseur pivot ne matche pas les accolades multi-mots et
    // les rend en TEXTE (prouvé dans xhtml.casseur.test.ts) — c'est ici, et seulement
    // ici, que la fabrication l'arrête avant le lecteur.
    const { report } = await buildEpub(
      {
        identifier: "casseur-residu",
        title: "Résidu",
        author: "Plume Test",
        language: "fr",
        description: "d.",
        publisher: "Bee Éditions",
        publishedDate: "2026-08-05",
        modifiedAt: "2026-08-05T12:00:00Z",
        pieces: [
          {
            position: 1,
            kind: "chapitre",
            title: "Un",
            content: "On écrit {{ pas une balise }} ici.",
          },
        ],
        glossary: [],
        css: "body{}",
      },
      [],
    );
    expect(report.unconsumedTags).toEqual(["{{ pas une balise }}"]);
    expect(leCheck(validateEpubReport(report, contexte()), "balises").ok).toBe(false);
  });

  it("findUnconsumedTags attrape le même résidu — l'outil reste cohérent avec le scan du rapport", () => {
    expect(findUnconsumedTags(["<p>On écrit {{ pas une balise }} sans lever.</p>"])).toEqual([
      "{{ pas une balise }}",
    ]);
  });
});
